import assert from 'node:assert/strict';
import { dragAtomicTile,confirmMapSaved } from '../map_atomic_browser_helpers.mjs';
import { createRequire } from 'node:module';

export async function verifyChapterWorkspaceBrowser(ctx,origin,definitions){
  const {chromium}=createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'C:/Users/fczll/AppData/Roaming/npm/node_modules/@playwright/cli/node_modules/playwright');
  const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
  try {
    const context=await browser.newContext({viewport:{width:1440,height:900},serviceWorkers:'block'}),errors=[],requests=[];
    await context.addCookies([{name:'__Secure-dragon-editor',value:ctx.ownerToken,url:origin,secure:true}]);
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());assert.equal(url.origin,origin);
      const res=await ctx.fetch(new Request(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postDataBuffer()??undefined}));
      if(res.status>=400)errors.push(`${url.pathname}: ${res.status}`);
      requests.push(req.method()+' '+url.pathname+url.search);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});page.setDefaultTimeout(12000);
    try {
      await page.goto(origin+'/');await page.locator('#menu [data-view="chapters-editor"]').click();
      await page.locator('.current-game').getByRole('button',{name:'重新整理'}).click();
      await page.locator('.current-game .el-select').click();await page.locator('[role=option]:visible:not([aria-disabled=true])').last().click();
      const panel=page.locator('#chapters-editor');await panel.locator('#chapters-load').click();
      await panel.getByRole('tab',{name:'章節地圖',exact:true}).click();
      await page.waitForFunction(()=>document.querySelector('#chapters-editor .base-map-panel')?.textContent.includes('已重新讀取遊戲地圖'));
      assert.ok(requests.some(r=>r.includes('/copy/chapter-world?chapterId=')));
      const mapPanel=panel.locator('.base-map-panel');await dragAtomicTile(page,mapPanel,definitions,12,20,20);
      await panel.getByRole('tab',{name:'章節管理',exact:true}).click();assert.equal(await panel.getByRole('tab',{name:'章節地圖',exact:true}).getAttribute('aria-selected'),'true');
      await mapPanel.getByRole('button',{name:'保存',exact:true}).click();await confirmMapSaved(page);
      assert.ok(requests.some(r=>r.startsWith('POST ') && r.endsWith('/copy/chapter-world')));
      for(const width of [1440,1024]){await page.setViewportSize({width,height:900});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));}
      await panel.getByRole('tab',{name:'勢力據點',exact:true}).click();
      const first=panel.locator('#chapter-stronghold-table .el-table__row').first();
      await first.getByRole('button',{name:'編輯',exact:true}).click();await first.locator('[data-input="name"]').fill('章城驗證');
      await first.getByRole('button',{name:'保存',exact:true}).click();await first.getByText('章城驗證',{exact:true}).waitFor();
      await panel.getByRole('tab',{name:'章節管理',exact:true}).click();assert.ok(await panel.locator('[data-chapter-reset]').isEnabled());
      let dismissed=false;page.once('dialog',async d=>{assert.match(d.message(),/解散本章/);dismissed=true;await d.dismiss();});
      const before=requests.length;await panel.locator('[data-chapter-reset]').click();assert.ok(dismissed);assert.ok(!requests.slice(before).some(r=>r.startsWith('POST')));
      assert.deepEqual(errors,[]);
    }catch(error){console.error(errors,requests.slice(-12),await page.locator('#status').allTextContents());throw error;}
  }finally{await browser.close();}
}
