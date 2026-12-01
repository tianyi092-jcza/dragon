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
  // Enter through the same GameBar method as the city list, then use real pointer input.
  const ids = await page.evaluate(async () => {
    const {gamebar:b, scenario:s} = window.__app, f = s.factions[s.player_faction];
    const cap = s.cities[f.capital], city = s.cities.find(c => c.faction === f.idx && c.idx !== cap.idx);
    city.type=cap.type; city.prod=cap.prod;
    await b.showRelocateCapitalAudience(city); return [cap.idx,city.idx];
  });
  const step = () => page.evaluate(()=>window.__app.gamebar.proposalAudience?.step);
  const capital = () => page.evaluate(()=>{const s=window.__app.scenario;return s.factions[s.player_faction].capital});
  async function advance(expected) { await page.mouse.click(480,180); await page.waitForFunction(step=>window.__app.gamebar.proposalAudience?.step===step,expected); }
  assert.equal(await step(),'greet'); await advance('advisor_propose'); await advance('done');
  await page.mouse.click(480,180,{button:'right'}); assert.equal(await step(),'done'); assert.equal(await capital(),ids[0]);
  await advance('declaration'); assert.equal(await capital(),ids[1]);
  await page.mouse.click(480,180); await page.waitForFunction(()=>!window.__app.gamebar.proposalAudience);
  const before = await page.evaluate(async()=>{const {scenario:s,gamebar:b}=window.__app;const f=s.factions[s.player_faction];f.gold=20000;f.reserve_cav=f.reserve_inf=f.reserve_arc=300;await b.showMonarchDeployAudience();return s.legions.length});
  await advance('advisor_propose');await advance('done');assert.equal(await page.evaluate(()=>window.__app.scenario.legions.length),before);
  await page.mouse.click(480,180);await page.waitForFunction(()=>!window.__app.gamebar.proposalAudience);
  assert.equal(await page.evaluate(()=>window.__app.scenario.legions.length),before+1);
  assert.deepEqual(errors,[]);console.log('native royal audiences: relocation declaration and monarch legion after final line OK');
} finally { await browser?.close(); await server.close(); }
