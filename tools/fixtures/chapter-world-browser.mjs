// Fresh Chromium context; only the isolated reader and local player tree are routed.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createStaticAssets} from '../../vps/player-server.mjs';
import {appendMenuRecord} from '../player_record_menu_probe.mjs';

export async function verifyChapterWorldBrowser({origin,transport,gameId,ids,cityNames}) {
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'C:/Users/fczll/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright');
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try {
    const context=await browser.newContext({serviceWorkers:'block'}), assets=createStaticAssets('web');
    const errors=[],slots=[];
    // Without an injected rehearsal transport, use the real HTTPS player and a fresh private context.
    if (!transport) assert.equal(origin,'https://dragon.720108.xyz');
    else await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==origin) {errors.push('external '+url.origin);return route.abort();}
      const res=url.pathname.startsWith('/play-api/') ? await transport(req.url(),{headers:await req.allHeaders()}) : await assets.fetch(new Request(req.url()));
      if(res.status>=400) errors.push(`${url.pathname} ${res.status}`);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    for(const mode of ['new','load']) for(const i of [0,1]) {
      const page=await context.newPage();page.setDefaultTimeout(transport?45000:180000);
      if(!transport)console.log('public title',mode,i);
      page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
      page.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED') errors.push(r.url());});
      const restoreRequests=[]; let listingAt, chosenAt;
      if(mode==='load') page.on('request', req=>{const url=new URL(req.url()); if(url.pathname.startsWith('/play-api/v1/')) restoreRequests.push(url);});
      const click=async(x,y)=>{const b=await page.locator('#startv').boundingBox();await page.mouse.click(b.x+x*b.width/640,b.y+y*b.height/400);};
      await page.goto(origin+'/');
      await page.waitForFunction(()=>window.__dragonApp?.startMenu?._onClick && !document.querySelector('.player-public-catalog').hidden);
      await page.getByLabel('選擇遊戲').selectOption(gameId);listingAt=Date.now();await click(302,mode==='new'?176:200);
      if(mode==='load') {
        try {
          const dialog = page.getByRole('dialog', {name:'正式讀檔'});
          const record = dialog.locator(`[data-save-slot="${slots[i]}"]`);
          await dialog.waitFor();
          await page.setViewportSize({width:1130,height:757}); // DevTools opening while there is no map
          await record.waitFor();
          const admitted = restoreRequests.filter(url=>url.pathname.endsWith('/admissions')).map(url=>url.searchParams.get('chapter'));
          assert.deepEqual(admitted.sort(),[ids[0],ids.at(-1)].sort(),'only chapters with local records need preflight');
          console.log('restore list:', Date.now()-listingAt,'ms,',admitted.length, 'admissions,',restoreRequests.filter(url=>url.pathname.endsWith('/file')).length,'file reads');
          restoreRequests.length=0;
          const box = await dialog.boundingBox(), viewport = page.viewportSize();
          assert.equal(box.width,320); assert.equal(box.height,256);
          assert.ok(Math.abs(box.x + 160 - viewport.width / 2) <= 1 && Math.abs(box.y + 128 - viewport.height / 2) <= 1);
          assert.equal(await dialog.locator('h2').textContent(),'LOAD  DATA');
          await page.waitForFunction(() => document.querySelector('.player-restore > canvas')?.getContext('2d').getImageData(16,16,1,1).data[3] === 255);
          const dateColor = () => record.locator('canvas').evaluate(node => [...node.getContext('2d').getImageData(170,26,1,1).data].join(','));
          await page.mouse.move(1,1); assert.equal(await dateColor(), '80,144,64,255');
          await record.hover(); assert.equal(await dateColor(), '98,170,78,255');
          // Observe the real handoff to App: the menu must not uncover its yes/no canvas
          // between capture, repository.load(), and the awaited map installation.
          await page.evaluate(()=>{
            const app=window.__dragonApp, begin=app.beginSavedGame, list=document.querySelector('.player-restore');
            app.beginSavedGame=async function(...args){
              const mask=list.querySelector('dialog.start-loading:modal');
              window.restoreHandoff=Boolean(list.isConnected && mask?.querySelector('progress:not([value])') && list.querySelector('[data-save-slot]'));
              try {return await begin.apply(this,args);}
              finally {window.restoreHandoff &&= list.isConnected && mask.matches(':modal');}
            };
          });
          chosenAt=Date.now();await record.click();
        }
        catch(e){console.error('title restore',slots,await page.locator('body').innerText(),errors);throw e;}
      }
      else {
        await page.waitForFunction(n=>window.__dragonApp?.startMenu?._sortedScenarios?.length===n,ids.length);
        if(i) for(let n=0;n<ids.length-12;n++) await click(535,375); // bottom scroll arrow
        await click(200,58+(i?11:0)*28);
        await page.waitForFunction(()=>window.__dragonApp?.startMenu?._banners.length===2);await click(180,54);
        await page.waitForFunction(()=>document.querySelector('#advisor-input-overlay input') || document.querySelector('#startv').getContext('2d').getImageData(370,267,1,1).data[0]===192);
        const name=page.locator('#advisor-input-overlay input').first();
        if(await name.count()){await name.fill('子明');await name.press('Enter');} else await click(390,268);
      }
      await page.waitForFunction(()=>window.__dragonApp?.gameStarted && window.__dragonApp.runtimeEnabled);
      const live=await page.evaluate(()=>{const a=window.__dragonApp;return [a.content.chapter(0).reference.chapterId,a.scenario.cities[0].name,a.loadedSaveSlot];});
      assert.deepEqual(live.slice(0,2),[ids.at(i?-1:0),cityNames[i]]);
      if(mode==='new') slots.push(await appendMenuRecord(page)); else {
        await page.waitForFunction(()=>!document.querySelector('.player-restore-layer'));
        assert.equal(await page.evaluate(()=>window.restoreHandoff),true);
        assert.equal(live[2],slots[i]);
        assert.deepEqual(restoreRequests.filter(url=>url.pathname.endsWith('/admissions')).map(url=>url.searchParams.get('chapter')),[live[0]]);
        console.log('restore choice:',Date.now()-chosenAt,'ms,',restoreRequests.filter(url=>url.pathname.endsWith('/file')).length,'file reads');
      }
      await page.close();
    }
    assert.equal(new Set(slots).size,2);assert.deepEqual(errors,[]);
    console.log('PASS Chromium new/save/reopen/restore first and last chapters',cityNames,slots);
  } finally {await browser.close();}
}
