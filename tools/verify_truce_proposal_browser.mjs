// Fresh built-in campaign. Seed evaluation inputs in memory; no save access.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startBrowserTestServer } from './browser_test_server.mjs';
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'C:/Users/fczll/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright');
const server = await startBrowserTestServer();
const origin = `http://127.0.0.1:${server.port}`;
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ viewport: { width: 1024, height: 768 } });
  const errors = [];
  await context.route('**/*', route => {
    const u = new URL(route.request().url());
    if (u.origin === origin && !/save\.dat|\/api\//i.test(u.pathname)) return route.continue();
    errors.push(u.href); return route.abort();
  });
  const page = await context.newPage();
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !m.location().url?.endsWith('/favicon.ico')) errors.push(m.text()); });
  await page.goto(origin);
  await page.locator('#skip-button').click();
  await page.waitForFunction(() => !!window.__app?.startMenu?._onClick);
  for (const [x,y] of [[468,360],[512,234],[512,234]]) {
    await page.evaluate(() => { window.__oldClick = window.__app.startMenu._onClick; });
    await page.mouse.click(x,y);
    await page.waitForFunction(() => window.__app.startMenu._onClick && window.__app.startMenu._onClick !== window.__oldClick);
  }
  await page.mouse.click(584,455);
  await page.waitForFunction(() => window.__app.gameStarted && window.__app.runtimeEnabled);
  // Seed the proposal inputs and a free destination slot, not the verdict or the outcome.
  const target = await page.evaluate(() => {
    const s = window.__app.scenario, me = s.factions[s.player_faction];
    const t = s.factions.find(f => f && f.idx !== me.idx && f.n_cities > 0);
    me.bellicosity = 10; me.money = -1; t.target_faction = 0xff;
    me.n_cities = 1; t.n_cities = 10;
    t.diplomat_idx = s.advisor_idx ?? 0;
    return t.idx;
  });
  const open = raw => page.evaluate(async ([target, raw]) => {
    const {scenario:s,gamebar:b} = window.__app, a = s.player_faction;
    s.diplomacy[a][target] = raw; s.diplomacy[target][a] = 12; s.trust = 200;
    await b.showTruceProposalAudience(s.factions[target]);
  },[target,raw]);
  const state = () => page.evaluate(t => {
    const {scenario:s} = window.__app, a = s.player_faction;
    return { trust:s.trust, relations:[s.diplomacy[a][t],s.diplomacy[t][a]],
      envoys:s.strategicEventSlots.flatMap((e,i) => e?.type === 6 ? [[i,e.arg0,e.arg1,e.arg2]] : []) };
  },target);
  const waitStep = step => page.waitForFunction(expected => window.__app.gamebar.proposalAudience?.step === expected, step);
  async function advance(step) { await page.mouse.click(490,180); await waitStep(step); }
  async function reason(i, result) {
    const point = await page.evaluate(i => {
      const r = window.__app.gamebar.proposalAudience.reasonsRect;
      return [r.x + r.w/2, r.y + (i + 0.5)*r.h/r.items.length];
    },i);
    await page.mouse.click(...point);
    await waitStep('reason_speak');
    await advance(result);
  }
  for (const [raw,choice,trust] of [[0x80,null,180],[2,null,180],[0x20,4,200],[0x20,2,180]]) {
    await open(raw); await waitStep('greet'); await advance('advisor_propose');
    await advance(choice === null ? 'done' : 'choose_reason');
    if (choice !== null) await reason(choice,'done');
    await page.mouse.click(490,180);
    await page.waitForFunction(() => !window.__app.gamebar.proposalAudience);
    assert.deepEqual(await state(),{trust,relations:[raw,12],envoys:[]});
  }
  await open(0x20); await advance('advisor_propose'); await advance('choose_reason');
  await reason(0,'need_more_reason'); await advance('choose_reason');
  await reason(0,'repeating_reason'); await advance('choose_reason');
  assert.deepEqual(await state(),{trust:200,relations:[32,12],envoys:[]});
  const slot = await page.evaluate(() => {
    const s=window.__app.scenario;
    return s.strategicEventSlots.findIndex((e,i) => i >= s._strategicEventCursor + 0x14 && e === null);
  });
  assert.notEqual(slot,-1);
  await reason(3,'done');
  const accepted = {trust:210,relations:[32,12],envoys:[[slot,target,0,0]]};
  assert.deepEqual(await state(),accepted,'acceptance posts type 6, not a peace agreement');
  await page.mouse.click(490,180,{button:'right'}); await waitStep('done');
  await page.mouse.click(490,180);
  await page.waitForFunction(() => !window.__app.gamebar.proposalAudience && !!window.__app.gamebar.generalCard);
  assert.deepEqual(await state(),accepted,'TALK59 is a dispatch notice, not settlement');
  await page.mouse.click(490,180,{button:'right'});
  await page.waitForFunction(() => !window.__app.gamebar.generalCard);
  assert.deepEqual(await state(),accepted);
  // A type-6 in flight takes precedence over a missing diplomat; with the
  // isolated event removed, the same target gets TALK55 instead of TALK73.
  for (const index of [73,55]) {
    const notice = await page.evaluate(async ([t,index]) => {
      const {gamebar:b, scenario:s} = window.__app, faction = s.factions[t];
      faction.diplomat_idx = null;
      if (index === 55) s.strategicEventSlots[s.strategicEventSlots.findIndex(e=>e?.type===6)] = null;
      await b.showTruceProposalAudience(faction);
      const {formatTalkTokens} = await import('/src/game/talk.js');
      return {actual:b.generalCard.lines, expected:await formatTalkTokens(index,faction.monarch.trim(),''), audience:!!b.proposalAudience};
    },[target,index]);
    assert.equal(notice.audience,false); assert.deepEqual(notice.actual,notice.expected);
    await page.mouse.click(490,180,{button:'right'});
    await page.waitForFunction(() => !window.__app.gamebar.generalCard);
  }
  assert.deepEqual(errors,[]);
  console.log('active truce proposal: rejection/withdrawal/repeated reasons and single delayed envoy, no early settlement');
} finally { await browser?.close(); await server.close(); }
