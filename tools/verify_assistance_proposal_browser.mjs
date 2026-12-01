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
  // Only seed campaign inputs. R receives the envoy; A is the military target.
  const [r,a] = await page.evaluate(() => {
    const s=window.__app.scenario;
    return s.factions.filter(f=>f && f.idx!==s.player_faction && f.n_cities>0).slice(0,2).map(f=>f.idx);
  });
  const state = () => page.evaluate(() => {
    const s=window.__app.scenario;
    return { trust:s.trust, relations:JSON.stringify(s.diplomacy),
      orders:s.strategicEventSlots.flatMap((e,i)=>e && [1,2,7].includes(e.type)?[[i,e.type,e.arg0,e.arg1,e.arg2]]:[]) };
  });
  for (const mode of ['reject-ally','reject-target','false','withdraw','reasons','direct']) {
    await page.evaluate(([r,a,mode])=>{
      const s=window.__app.scenario, me=s.factions[s.player_faction], ally=s.factions[r], target=s.factions[a];
      me.bellicosity=10; me.n_cities=1; ally.n_cities=3; target.n_cities=4;
      s.trust=200; s.diplomacy[me.idx][r]=mode==='reject-ally'?128:235;
      s.diplomacy[me.idx][a]=mode==='reject-target'?128:24;
      target.target_faction=mode==='direct'?me.idx:255;
      ally.diplomat_idx=s.advisor_idx??0; target.diplomat_idx=null;
    },[r,a,mode]);
    const before=await state();
    const slot=await page.evaluate(()=>{const s=window.__app.scenario;return s.strategicEventSlots.findIndex((e,i)=>i>=s._strategicEventCursor+0x14 && e===null);});
    await page.evaluate(([r,a])=>{const {gamebar:b,scenario:s}=window.__app;return b.showAssistanceProposalAudience(s.factions[r],s.factions[a]);},[r,a]);
    await waitStep('greet'); await advance('advisor_propose');
    await advance(mode==='direct'||mode.startsWith('reject')?'done':'choose_reason');
    if (mode==='false') await reason(3,'done');
    if (mode==='withdraw') await reason(4,'done');
    if (mode==='reasons') {
      await reason(0,'need_more_reason'); await advance('choose_reason');
      await reason(0,'repeating_reason'); await advance('choose_reason');
      assert.deepEqual(await state(),before);
      await reason(2,'done');
    }
    const success=mode==='direct'||mode==='reasons';
    const expected={...before,trust:success?(mode==='direct'?220:210):mode==='withdraw'?200:180};
    if(success) expected.orders=[...before.orders,[slot,7,r,a,0]].sort((l,r)=>l[0]-r[0]);
    assert.deepEqual(await state(),expected,mode);
    await page.mouse.click(490,180,{button:'right'}); await waitStep('done');
    await page.mouse.click(490,180);
    await page.waitForFunction(()=>!window.__app.gamebar.proposalAudience);
    if(success){
      await page.waitForFunction(()=>!!window.__app.gamebar.generalCard);
      assert.deepEqual(await state(),expected,'dispatch notice does not declare war');
      await page.mouse.click(490,180,{button:'right'});
      await page.waitForFunction(()=>!window.__app.gamebar.generalCard);
      assert.deepEqual(await state(),expected);
      if(mode==='reasons') await page.evaluate(slot=>{window.__app.scenario.strategicEventSlots[slot]=null;},slot);
    }
  }
  for(const index of [74,55]) {
    const notice=await page.evaluate(async ([r,a,index])=>{
      const {gamebar:b,scenario:s}=window.__app, ally=s.factions[r];
      ally.diplomat_idx=null; if(index===55) s.strategicEventSlots[s.strategicEventSlots.findIndex(e=>e?.type===7)]=null;
      await b.showAssistanceProposalAudience(ally,s.factions[a]);
      const {formatTalkTokens}=await import('/src/game/talk.js');
      return {actual:b.generalCard.lines,expected:await formatTalkTokens(index,ally.monarch.trim(),''),open:!!b.proposalAudience};
    },[r,a,index]);
    assert.deepEqual(notice.actual,notice.expected); assert.equal(notice.open,false);
    await page.mouse.click(490,180,{button:'right'});
    await page.waitForFunction(()=>!window.__app.gamebar.generalCard);
  }
  assert.deepEqual(errors,[]);
  console.log('active assistance: two rejections, reasons and direct acceptance, delayed [7,R,A], no early war, TALK74/55');
} finally { await browser?.close(); await server.close(); }
