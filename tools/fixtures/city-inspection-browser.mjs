import assert from 'node:assert/strict';

// Run in a live isolated game just after the player's first formation, with no open list.
export async function checkCityInspection(page) {
  const state = () => page.evaluate(() => {
    const { gamebar:b, view, hud, clock } = window.__app;
    return { card:b.cityCard?.city.idx ?? null, choice:b.choiceDialog?.city.idx ?? null,
      selected:view.selectedCity?.idx ?? null, list:!!b.listDialog, count:hud.dialogCount, hold:clock.hold };
  });
  const back = () => page.mouse.click(510,390,{button:'right'});
  for (const garrison of [false,true]) {
    const {idx,x,y} = await page.evaluate(garrison => {
      const {view,scenario:sc} = window.__app;
      const capital = sc.cities[sc.factions[sc.player_faction].capital];
      const city = garrison ? capital : sc.cities.find(c=>c.idx!==capital.idx && Math.abs(c.x-capital.x)<40 && Math.abs(c.y-capital.y)<40);
      const [wx,wy] = view.cityPixel(city);
      view.cam.x=innerWidth/2-wx*view.cam.scale; view.cam.y=innerHeight/2-wy*view.cam.scale;
      view.clampCam(); view.draw();
      return {idx:city.idx,x:view.sx(wx),y:view.sy(wy)};
    },garrison);
    // The fixture recentres the camera without dragging. Leave the previous snapped icon first.
    await page.mouse.move(x+80,y+60);
    await page.mouse.move(x,y,{steps:4});
    await page.mouse.click(x,y);
    if (!garrison) {
      assert.deepEqual(await state(),{card:idx,choice:null,selected:idx,list:false,count:0,hold:true});
      await back();
      assert.equal((await state()).selected,null);
      assert.equal((await state()).card,null);
      continue;
    }
    const choice = {card:null,choice:idx,selected:idx,list:false,count:1,hold:true};
    assert.deepEqual(await state(),choice);
    const row = async i => {
      const [x,y] = await page.evaluate(i=>{ const d=window.__app.gamebar.choiceDialog; return [d.px+16,d.py+12+i*24]; },i);
      await page.mouse.click(x,y);
    };
    // Record every sync during the transition, not just hold after the new card opens.
    await page.evaluate(() => {
      const b=window.__app.gamebar, sync=b.syncClock;
      window.__cityHolds=[];
      b.syncClock=function(){
        sync.call(this);
        window.__cityHolds.push(this.app.clock.hold && Boolean(this.cityCard || this.choiceDialog));
      };
    });
    await row(0);
    const holds=await page.evaluate(()=>{delete window.__app.gamebar.syncClock; return window.__cityHolds;});
    assert.ok(holds.length && holds.every(Boolean));
    assert.deepEqual(await state(),{card:idx,choice:null,selected:idx,list:false,count:0,hold:true});
    await back();
    assert.deepEqual(await state(),choice);
    await row(1);
    assert.deepEqual(await state(),{card:null,choice:null,selected:idx,list:true,count:1,hold:true});
    await back();
    const final = await state();
    assert.equal(final.selected,null); assert.equal(final.count,0); assert.equal(final.list,false);
  }
}
