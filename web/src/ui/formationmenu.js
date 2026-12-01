import { portrait } from '../core/assets.js';
import { clickSfx, warnSfx } from '../core/speaker.js';
import { playerFaction } from '../game/commands.js';
import { getAdvisor } from '../game/advisor.js';
import { quoteForFormation, quoteForIndex } from '../game/talk.js';
import { commitPlayerFormation } from '../game/playerformation.js';
import { formationButtonAt } from './formationview.js';

export class FormationMenu {
  dialog = null;
  quote = null;

  constructor(app, currentList) {
    this.app = app;
    this.currentList = currentList;
  }

  reset() {
    this.dialog = this.quote = null;
  }

  alignToList(d) {
    if (this.dialog) {
      const formationW = (this.dialog.wTiles ?? 15) * 16;
      this.dialog.ox = d.px + Math.round((d.w - formationW) / 2) + 8;
      this.dialog.oy = d.py + 28;
      if (this.quote) {
        this.quote.ox = this.dialog.ox;
        this.quote.oy =
          this.dialog.oy +
          (this.dialog.hTiles ?? 12) * 16 +
          12;
      }
    }
  }

  /** 军师子菜单「編成」: 部队编成面板 (15×12 tiles = 240×192, inner 224×176) */
  async open(gen) {
    if (!gen) return;
    const sc = this.app.scenario;
    const f = playerFaction(sc);
    if (!f) return;

    const img = await portrait(gen, this.app.world).catch(() => null);

    // 势力总可用预备兵池 (实际人数: reserve_* * 10)
    const totalRes = [
      (f.reserve_cav ?? 0) * 10, // 0: 騎兵
      (f.reserve_inf ?? 0) * 10, // 1: 步兵
      (f.reserve_arc ?? 0) * 10, // 2: 弓兵
    ];

    // 默认初始分配:
    // 0: 主將 (騎兵 type: 0)
    // 1: 前鋒 (騎兵 type: 0)
    // 2: 左翼 (步兵 type: 1)
    // 3: 右翼 (步兵 type: 1)
    // 4: 左備 (弓兵 type: 2)
    // 5: 右備 (弓兵 type: 2)
    const units = [
      { name: "主將", type: 0, troops: 0 },
      { name: "前鋒", type: 0, troops: 0 },
      { name: "左翼", type: 1, troops: 0 },
      { name: "右翼", type: 1, troops: 0 },
      { name: "左備", type: 2, troops: 0 },
      { name: "右備", type: 2, troops: 0 },
    ];

    const d = this.currentList();
    if (d?.footer) d.footer.text = "請下達各部隊編成之指示。";

    this.dialog = {
      gen,
      portraitImg: img,
      totalRes,
      remRes: [0, 0, 0],
      units,
      totalTroops: 0,
      ox: Math.round((innerWidth - 240) / 2),
      oy: Math.round((innerHeight - 192) / 2),
      wTiles: 15,
      hTiles: 12,
    };

    if (d) this.alignToList(d);
    this.recalculate();
    this.app.view.draw();
  }

  recalculate() {
    const f = this.dialog;
    if (!f) return;

    // 对 3 个兵种分别计算:
    // 0: 骑兵 (cav), 1: 步兵 (inf), 2: 弓兵 (arc)
    for (let t = 0; t < 3; t++) {
      const indices = [];
      for (let i = 0; i < 6; i++) {
        if (f.units[i].type === t) indices.push(i);
      }
      const k = indices.length;
      const totalAvailable = f.totalRes[t];

      if (k === 0) {
        f.remRes[t] = totalAvailable;
      } else {
        const needed = k * 1000;
        if (totalAvailable >= needed) {
          for (const idx of indices) f.units[idx].troops = 1000;
          f.remRes[t] = totalAvailable - needed;
        } else {
          // 不足 1000 时平均分配
          const base = Math.floor(totalAvailable / k);
          const rem = totalAvailable % k;
          for (let order = 0; order < indices.length; order++) {
            f.units[indices[order]].troops = base + (order < rem ? 1 : 0);
          }
          f.remRes[t] = 0;
        }
      }
    }

    f.totalTroops = f.units.reduce((sum, u) => sum + u.troops, 0);
  }

  close() {
    this.quote = null;
    if (!this.dialog) return;
    this.dialog = null;
    const list = this.currentList();
    if (list) {
      list.selectedRow = -1;
      if (list.footer) {
        list.footer.text = "進行軍隊編組。\n請選擇武將。";
      }
    }
    this.app.view.draw();
  }

  back() {
    if (this.quote) {
      clickSfx();
      const isSuccess = this.quote.type === "success";
      this.quote = null;
      if (isSuccess) {
        // 编成成功后，右键关闭发言弹窗同时关闭编成面板，回到编成列表
        this.close();
        this.app.hud?.showFormation?.();
      }
      this.app.view.draw();
      return true;
    }
    if (this.dialog) {
      clickSfx();
      this.close();
      return true;
    }
    return false;
  }

  click(px, py) {
    if (this.quote) return true;
    const button = formationButtonAt(this.dialog, px, py);
    if (button === 'confirm') this.confirm();
    else if (button !== null) {
      clickSfx();
      const unit = this.dialog.units[button];
      unit.type = (unit.type + 1) % 3;
      this.recalculate();
      this.app.view.draw();
    }
    return true;
  }

  async confirm() {
    const f = this.dialog;
    if (!f) return;
    const { gen, totalTroops, units } = f;
    const sc = this.app.scenario;
    const fac = playerFaction(sc);
    if (!fac || !sc) return;

    // 1. 检查主将 (units[0]) 或 前锋 (units[1]) 兵力是否 <= 0
    if (units[0].troops <= 0 || units[1].troops <= 0) {
      warnSfx();
      const advGen = getAdvisor(sc, fac);
      const pImg = advGen
        ? await portrait(advGen, this.app.world).catch(() => null)
        : null;
      const { lines } = await quoteForIndex(62);
      this.quote = {
        type: "warning",
        img: pImg,
        lines,
        ox: f.ox,
        oy: f.oy + (f.hTiles ?? 12) * 16 + 12,
        wTiles: 20,
        hTiles: 5,
      };
      this.app.view.draw();
      return;
    }

    if (totalTroops <= 0) {
      warnSfx();
      this.app.hud?.flashEvent?.("兵力不足，無法編成軍團！");
      return;
    }

    clickSfx();

    const cap = commitPlayerFormation(sc, fac, f);
    if (!cap) {
      warnSfx();
      this.app.hud?.flashEvent?.("無可用首都或據點！");
      return;
    }

    // 5. 弹出编成对白（选句索引见075B；quoteForFormation回退策略未证全等）
    const { lines } = await quoteForFormation(gen);
    this.quote = {
      type: "success",
      gen,
      img: f.portraitImg,
      lines,
      ox: f.ox,
      oy: f.oy + (f.hTiles ?? 12) * 16 + 12,
      wTiles: 20,
      hTiles: 5,
      cap,
    };
    this.app.view.draw();
  }
}
