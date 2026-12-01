// Fresh built-in campaign; only the player's reserve pools are seeded, in memory.
import assert from 'node:assert/strict';
import { checkCityInspection } from './fixtures/city-inspection-browser.mjs';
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
  const bx = await page.evaluate(() => window.__app.gamebar.bx);
  await page.mouse.click(bx + 8 + 3 * 78 + 20, 52);
  await page.waitForFunction(() => window.__app.gamebar.listDialog?.rows.length);
  const [rx,ry] = await page.evaluate(() => {
    const {listDialog:d} = window.__app.gamebar;
    window.__gen = d.rows[0]._gen;
    return [d.px + 18, d.py + d.top + 6];
  });
  const snapshot = () => page.evaluate(() => {
    const {scenario:sc} = window.__app, f = sc.factions[sc.player_faction];
    return { reserves:[f.reserve_cav,f.reserve_inf,f.reserve_arc], status:window.__gen.status,
      count:f.n_legions, records:JSON.stringify(sc.nativeLegionSlots.records) };
  });
  for (const mode of ['warning','cancel','confirm']) {
    await page.evaluate(mode => {
      const sc = window.__app.scenario, f = sc.factions[sc.player_faction];
      [f.reserve_cav,f.reserve_inf,f.reserve_arc] = mode === 'warning' ? [0,240,205] : [230,240,205];
    },mode);
    const before = await snapshot();
    await page.mouse.click(rx,ry);
    await page.waitForFunction(() => !!window.__app.gamebar.formationDialog);
    const [x,y] = await page.evaluate(() => { const f=window.__app.gamebar.formationDialog; return [f.ox+8,f.oy+8]; });
    await page.mouse.click(x + 50,y + 70 + 16 + 2); // 前鋒：騎 → 步
    assert.equal(await page.evaluate(() => window.__app.gamebar.formationDialog.units[1].type),1);
    assert.deepEqual(await snapshot(),before,'preview does not write back');
    if (mode !== 'cancel') {
      await page.mouse.click(x+130,y+150);
      await page.waitForFunction(type => window.__app.gamebar.formationQuote?.type === type,mode === 'warning' ? 'warning' : 'success');
      if (mode === 'warning') {
        await page.mouse.click(rx,ry,{button:'right'});
        assert.ok(await page.evaluate(() => window.__app.gamebar.formationDialog && !window.__app.gamebar.formationQuote));
      }
    }
    await page.mouse.click(rx,ry,{button:'right'});
    assert.ok(await page.evaluate(() => { const b=window.__app.gamebar; return !b.formationDialog && !b.formationQuote && b.listDialog && b.selectedSubmenu===3 && window.__app.clock.hold; }));
    const after = await snapshot();
    if (mode !== 'confirm') assert.deepEqual(after,before,'warning/cancel do not write back');
    else {
      assert.deepEqual(after.reserves,[130,0,5]);
      assert.equal(after.status,1);
      assert.equal(after.count,before.count+1);
      const written = await page.evaluate(() => {
        const sc=window.__app.scenario, cap=sc.cities[sc.factions[sc.player_faction].capital];
        const army=sc.legions.find(a=>a.generalIdx===window.__gen.idx);
        const slot=sc.nativeLegionSlots.records.find(a=>a.slot===army.slot);
        return { preferred:army.slot===window.__gen.idx, atCapital:slot.x===cap.x && slot.y===cap.y, troops:slot.troops, units:slot.units };
      });
      assert.deepEqual(written,{preferred:true,atCapital:true,troops:540,units:[1,3,3,3,2,2].map((type,i)=>({type,troops:[1000,800,800,800,1000,1000][i]}))});
    }
  }
  await page.mouse.click(rx,ry,{button:'right'});
  assert.ok(await page.evaluate(() => !window.__app.gamebar.listDialog && window.__app.gamebar.selectedSubmenu == null));
  await checkCityInspection(page);
  assert.deepEqual(errors,[]);
  console.log('formation UI: preview, warning, cancel, six-team commit, native slot and list return OK');
} finally { await browser?.close(); await server.close(); }
