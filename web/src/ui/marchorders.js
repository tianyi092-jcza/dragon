import { clickSfx } from '../core/speaker.js';
import { playerFaction } from '../game/commands.js';
import { assignPlayerMarch, sendPlayerLegionHomeToDisband } from '../game/playermarch.js';
import { hitAdvisorMenu } from './advisormenuview.js';

// Returning for disband is still a march; only the arrival path removes the legion.
export function orderDisbandAtCapital(app, legion, capital) {
  if (!sendPlayerLegionHomeToDisband(app.scenario, legion, capital)) return false;
  app.hud?.flashEvent?.(`「${legion.leader}」隊返「${capital.name.trim()}」後解體。`);
  return true;
}

export class MarchOrders {
  order = null;
  menu = null;

  constructor(app, ports) {
    this.app = app;
    this.ports = ports;
  }

  reset() { this.order = this.menu = null; }

  begin(legion, sourceCity) {
    this.order = { legion, step: 'pick_target', targetCity: null, sourceCity };
    this.ports.leaveList();
  }

  closeMenu() {
    if (!this.menu) return;
    this.menu = null;
    this.app.view.draw();
  }

  close() {
    this.closeMenu();
    this.order = null;
    this.app.view.draw();
  }

  back() {
    clickSfx();
    const sourceCity = this.order?.sourceCity;
    if (!sourceCity) {
      this.ports.exitAdvisor(); // 不重开军师的军团列表
    } else if (this.menu) {
      this.closeMenu();
      this.order.step = 'pick_target';
      this.order.targetCity = null;
      this.app.view.draw();
    } else {
      this.close();
      this.ports.returnToList(sourceCity);
    }
    return true;
  }

  click(px, py, btn, target) {
    if (btn !== 0) return true;
    const {legion, sourceCity, targetCity} = this.order;
    if (this.menu) {
      // 点在命令窗外也消费，不再导航或替换目标。
      const index = hitAdvisorMenu(this.menu, px, py);
      if (index < 0) return true;
      clickSfx();
      if (index === 2) {
        if (!orderDisbandAtCapital(this.app, legion, targetCity)) return true;
      } else {
        const delegated = index === 1;
        if (!assignPlayerMarch(this.app.scenario, legion, targetCity, delegated)) return true;
        this.app.hud?.flashEvent?.(delegated
          ? `「${legion.leader}」隊委任向「${targetCity.name.trim()}」進軍。`
          : `「${legion.leader}」隊向「${targetCity.name.trim()}」出發。`);
      }
      this.close();
      this.ports.returnToList(sourceCity);
      return true;
    }

    if (this.ports.navigateMinimap(px, py)) return true;
    const { scenario, view } = this.app;
    const city = (target?.type === 'city' ? target.city : null) ?? scenario?.cities?.find(c => {
      const [wx, wy] = view.cityPixel(c);
      return Math.hypot(px - view.sx(wx), py - view.sy(wy)) <= 18;
    });
    if (!city) return true;
    clickSfx();
    this.order.targetCity = city;
    this.order.step = 'choose_order';
    // 0x7FDB..804E：只有目标为本方首都时列出解体命令。
    const me = playerFaction(scenario);
    const items = me && city.idx === me.capital
      ? ['戰鬥指揮', '委　　任', '解　　體'] : ['戰鬥指揮', '委　　任'];
    const wTiles = 7, hTiles = items.length + 2;
    const [wx, wy] = view.cityPixel(city);
    const ox = Math.max(8, Math.min(innerWidth - wTiles * 16 - 8, view.sx(wx) + 16));
    const oy = Math.max(40, Math.min(innerHeight - hTiles * 16 - 8, view.sy(wy) - 8));
    this.menu = { city, items, ox, oy, wTiles, hTiles, hover: -1 };
    view.draw();
    return true;
  }

  hover(px, py) {
    const old = this.menu.hover;
    this.menu.hover = hitAdvisorMenu(this.menu, px, py);
    return this.menu.hover !== old;
  }
}
