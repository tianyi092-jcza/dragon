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
  // Isolated opening: seed asymmetric peace bytes and two true reasons; remove
  // only the pending type-1/player shortcut. All subsequent input is real.
  await page.evaluate(async () => {
    const { scenario: s, gamebar: b } = window.__app;
    const me = s.factions[s.player_faction], target = s.factions.find(f => f && f.idx !== me.idx && f.n_cities > 0);
    window.__sides = [me.idx, target.idx];
    s.trust = 200;
    s.diplomacy[me.idx][target.idx] = 0x84;
    s.diplomacy[target.idx][me.idx] = 0xa0;
    target.money = -1;
    for (const event of [...s.strategicEventSlots, ...(s.strategicEventSchedule?.entries ?? [])]) {
      if (event?.type === 1 && event.arg0 === me.idx) event.arg0 = target.idx;
    }
    await b.showHostileProposalAudience(target);
  });
  const state = () => page.evaluate(() => {
    const {scenario:s} = window.__app, [a,b] = window.__sides;
    return [s.trust, s.nativeDiplomacyMatrix.rows[a][b], s.nativeDiplomacyMatrix.rows[b][a]];
  });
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
  await waitStep('greet'); await advance('advisor_propose'); await advance('choose_reason');
  await reason(0,'need_more_reason'); await advance('choose_reason');
  await reason(0,'repeating_reason'); await advance('choose_reason');
  assert.deepEqual(await state(),[200,0x84,0xa0]);
  await reason(3,'done');
  assert.deepEqual(await state(),[210,0x84,0xa0], 'accepted, before audience closes');
  await page.mouse.click(490,180,{button:'right'}); await waitStep('done');
  await page.mouse.click(490,180);
  await page.waitForFunction(() => !window.__app.gamebar.proposalAudience && !!window.__app.gamebar.generalCard);
  assert.deepEqual(await state(),[210,0x84,0xa0], 'declaration is visible but not yet committed');
  await page.mouse.click(490,180,{button:'right'});
  await page.waitForFunction(() => !window.__app.gamebar.generalCard);
  assert.deepEqual(await state(),[210,2,2], 'both directed bytes committed on card return');
  // The three terminal alternatives must never enqueue a declaration.
  for (const [raw, choice, expectedTrust] of [[0x25,null,180],[0xfc,null,180],[0x84,4,200],[0x84,3,180]]) {
    await page.evaluate(async raw => {
      const { gamebar:b, scenario:s } = window.__app, [a,t] = window.__sides;
      s.trust = 200; s.diplomacy[a][t] = raw; s.diplomacy[t][a] = raw;
      s.factions[t].money = 100; s.factions[a].bellicosity = 10;
      await b.showHostileProposalAudience(s.factions[t]);
    }, raw);
    await advance('advisor_propose');
    await advance(choice === null ? 'done' : 'choose_reason');
    if (choice !== null) await reason(choice,'done');
    await page.mouse.click(490,180);
    await page.waitForFunction(() => !window.__app.gamebar.proposalAudience);
    assert.deepEqual(await state(),[expectedTrust,raw,raw]);
    assert.equal(await page.evaluate(() => Boolean(window.__app.gamebar.generalCard || window.__app.gamebar._strategicMessageQueue.length)),false);
  }
  // A pending type 1 for the player skips reasons; acceptance is still not the commit.
  await page.evaluate(async () => {
    const { gamebar:b, scenario:s } = window.__app, [a,t] = window.__sides;
    s.strategicEventSlots[s._strategicEventCursor ?? 0] = { type:1, arg0:a, arg1:t, arg2:0 };
    s.trust = 245;
    await b.showHostileProposalAudience(s.factions[t]);
  });
  await advance('advisor_propose'); await advance('done');
  assert.deepEqual(await state(),[255,0x84,0x84]);
  await page.mouse.click(490,180);
  await page.waitForFunction(() => !!window.__app.gamebar.generalCard);
  assert.deepEqual(await state(),[255,0x84,0x84]);
  // This time allow the normal 3-second card return, not a right click.
  await page.waitForFunction(() => !window.__app.gamebar.generalCard);
  assert.deepEqual(await state(),[255,2,2]);
  assert.deepEqual(errors,[]);
  console.log('hostile audience: more/repeated/accepted reasons, right-click containment and declaration return OK');
} finally { await browser?.close(); await server.close(); }
