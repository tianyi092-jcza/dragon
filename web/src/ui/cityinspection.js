import { cityPictureURL, loadImage } from '../core/assets.js';
import { clickSfx } from '../core/speaker.js';
import { cityTypeLabel } from '../game/world.js';
import { DIN, FONT, GOLD, NAVY } from './gamebarstyle.js';

// Own the city card and its garrison chooser, not the legion list it opens.
export class CityInspection {
  card = null;
  choice = null;

  constructor(app, ports) {
    this.app = app;
    this.ports = ports;
  }

  reset() {
    this.card = this.choice = null;
  }

  discardCard() {
    this.card = null; // A list replaces the card without clearing the selected map city.
  }

  garrisonAt(city) {
    return this.app.scenario.legions.find(l => !l.dead && l._active !== false && l.faction != null && l.x === city.x && l.y === city.y);
  }

  inspect(city) {
    this.app.view.selectedCity = city;
    const legion = this.garrisonAt(city);
    if (legion) this.showGarrisonChoice(city, legion);
    else this.showCityCard(city);
    this.ports.syncClock();
    this.app.view.draw();
  }

  backToGarrison() {
    const parentCity = this.card?.garrisonChoice?.city;
    if (parentCity) {
      clickSfx();
      const legion = this.garrisonAt(parentCity);
      if (legion) {
        this.showGarrisonChoice(parentCity, legion);
        return true;
      }
    }
    return false;
  }

  showCityCard(city) {
    if (this.app?.view) this.app.view.selectedCity = city;
    this.card = {
      city,
      w: 352,
      h: 160,
      img: null,
    };
    this._recalcCityCard();
    const view = city.view ?? 0;
    loadImage(cityPictureURL(view, this.app?.world)).then((img) => {
      if (this.card && this.card.city === city) {
        this.card.img = img;
        this.app.view.draw();
      }
    });
    this.ports.syncClock();
    this.app.view.draw();
  }

  closeCityCard() {
    if (!this.card) return;
    if (this.app?.view?.selectedCity === this.card.city) {
      this.app.view.selectedCity = null;
    }
    this.card = null;
    this.app.view.draw();
  }

  /** 驻军据点点击后的选择菜单：与行军目标指示菜单同为24px行高。 */
  showGarrisonChoice(city, legion) {
    // 关闭可能冲突的弹窗
    this.closeCityCard();
    this.ports.leaveRoster();
    if (this.app?.view) this.app.view.selectedCity = city;

    this.choice = {
      city,
      legion,
      w: 96,
      h: 48,
      wTiles: 7,
      hTiles: 4,
      items: ["據點", "軍團"],
      hover: -1,
    };
    this._recalcChoice();
    this.app.hud.dialogCount = (this.app.hud.dialogCount ?? 0) + 1;
    this.ports.syncClock();
    this.app.view.draw();
  }

  closeChoiceDialog() {
    if (!this.choice) return;
    if (this.app?.view?.selectedCity === this.choice.city) {
      this.app.view.selectedCity = null;
    }
    this.choice = null;
    this.ports.deselectMenu(); // 取消子菜单被选项
    this.app.hud.dialogCount = Math.max(0, (this.app.hud.dialogCount ?? 1) - 1);
    this.ports.syncClock(); // 开始计时
    this.app.view.draw();
  }

  _recalcChoice() {
    const d = this.choice;
    if (!d) return;
    const view = this.app.view;
    const [wxp, wyp] = view.cityPixel(d.city);
    const sx = view.sx(wxp);
    const sy = view.sy(wyp);
    // 面板位于城市中心偏右下（112×64外框，96×48内区）。
    const w = d.wTiles * 16;
    const h = d.hTiles * 16;
    d.ox = Math.max(8, Math.min(innerWidth - w - 8, sx - 16));
    d.oy = Math.max(8, Math.min(innerHeight - h - 8, sy + 8));
    d.px = d.ox + 8;
    d.py = d.oy + 8;
  }

  hitChoice(px, py) {
    const d = this.choice;
    if (!d) return -1;
    this._recalcChoice();
    const { px: x, py: y, w, h, items } = d;
    if (px >= x && px < x + w && py >= y && py < y + h) {
      const rowH = h / items.length;
      const i = Math.floor((py - y) / rowH);
      return i >= 0 && i < items.length ? i : -1;
    }
    return -1;
  }

  hoverChoice(px, py) {
    const old = this.choice.hover;
    this.choice.hover = this.hitChoice(px, py);
    return old !== this.choice.hover;
  }

  clickChoice(px, py, btn) {
    if (btn !== 0) return true;
    const i = this.hitChoice(px, py);
    if (i < 0) {
      // 点击在选择弹窗外：消费事件，不做任何操作（只有右键才能取消关闭）
      return true;
    }
    clickSfx();
    const { city, legion } = this.choice;
    // 切换时不调用 closeChoiceDialog()，避免其中间同步导致计时瞬间恢复
    this.app.hud.dialogCount = Math.max(0, (this.app.hud.dialogCount ?? 1) - 1);
    this.choice = null;
    if (i === 0) {
      this.showCityCard(city);
      this.card.garrisonChoice = { city, legion };
    } else {
      this.ports.showRoster(city);
    }
    return true;
  }

  drawChoice(ctx, frame) {
    const d = this.choice;
    if (!d) return;
    this._recalcChoice();
    const { ox, oy, wTiles, hTiles, items, hover } = d;
    const win = frame.drawWindow(ctx, ox, oy, wTiles, hTiles, "black");
    const x = win ? win.x : ox + 8;
    const y = win ? win.y : oy + 8;
    const w = win ? win.w : (wTiles - 1) * 16;
    const h = win ? win.h : (hTiles - 1) * 16;
    const rowH = h / items.length;
    ctx.font = FONT;
    ctx.textBaseline = "top";

    items.forEach((item, i) => {
      const iy = y + i * rowH;
      const isHover = hover === i;
      if (isHover) {
        ctx.fillStyle = "#ffe000";
        ctx.fillRect(x + 1, iy + 1, w - 2, rowH - 2);
        ctx.fillStyle = "#0000bb";
      } else {
        ctx.fillStyle = "#ffffff";
      }
      const label = `${item[0]}　${item[1]}`;
      const tw = ctx.measureText(label).width;
      ctx.fillText(label, x + (w - tw) / 2, iy + (rowH - 16) / 2 + 1);
    });
  }

  _recalcCityCard() {
    const c = this.card;
    if (!c) return;
    c.px = 12;
    c.py = innerHeight - c.h - 12;
  }

  hitCard(px, py) {
    const c = this.card;
    if (!c) return false;
    return (
      px >= c.px - 8 &&
      px < c.px + c.w + 8 &&
      py >= c.py - 8 &&
      py < c.py + c.h + 8
    );
  }

  drawCard(ctx, frame) {
    const c = this.card;
    if (!c) return;
    this._recalcCityCard();
    const { px, py, w, h, city, img } = c;
    const tw = Math.ceil((w + 16) / 16),
      th = Math.ceil((h + 16) / 16);
    // 金框 + 黑底
    if (frame.hasTiles) {
      frame.drawWindow(ctx, px - 8, py - 8, tw, th, "black");
    } else {
      ctx.fillStyle = NAVY;
      ctx.fillRect(px, py, w, h);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, w - 2, h - 2);
    }
    const sc = this.app.scenario;
    const f = city.faction == null ? null : sc.factions[city.faction];
    const isCapital = f && f.capital === city.idx;

    // 布局：左右 10 边距，城市图 140×140 占满纵向，右侧信息列
    const pad = 10;
    const iw = 140,
      ih = 140;
    const gap = 16;
    const tx = px + pad + iw + gap;
    const right = px + w - pad;
    const top = py + pad;
    let y = top;

    // 左侧：城市图黑底衬
    ctx.fillStyle = "#000000";
    ctx.fillRect(px + pad, top, iw, ih);
    if (img) {
      ctx.drawImage(img, px + pad, top, iw, ih);
    }

    // 右侧文字统一白色
    ctx.textBaseline = "top";
    ctx.font = FONT;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(city.name, tx, y);
    if (isCapital) {
      const nm = ctx.measureText(city.name).width;
      ctx.fillText("首都", tx + nm + 8, y);
    }
    // 据点类型：与名称同行，靠右对齐
    const tlabel = cityTypeLabel(city.type);
    if (tlabel) {
      const twd = ctx.measureText(tlabel).width;
      ctx.fillText(tlabel, right - twd, y);
    }
    y += 22;
    const lordY = y;
    if (f) {
      ctx.fillText(f.monarch, tx, y);
    } else {
      ctx.fillText("中立", tx, y);
    }
    // 所属州郡：与君主同行，靠右对齐；空则不画（Web 展示，非原版机制）。
    const region = typeof city.region === "string" ? city.region : "";
    if (region) {
      const rwd = ctx.measureText(region).width;
      ctx.fillStyle = "#9fe3ff";
      ctx.fillText(region, right - rwd, lordY);
      ctx.fillStyle = "#ffffff";
    }
    y += 22;

    // 数据区：黑底框
    const boxH = h - pad * 2 - 22 * 2;
    const boxY = y;
    ctx.fillStyle = "#000000";
    ctx.fillRect(tx, boxY, right - tx, boxH);

    const drawRow = (label, value, opts = {}) => {
      ctx.font = FONT;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(label, tx + 8, y);
      const v = `${value}`;
      ctx.font = DIN;
      ctx.fillStyle = opts.color ?? "#ffffff";
      const vw = ctx.measureText(v).width;
      ctx.fillText(v, right - 8 - vw, y);
      y += 20;
    };

    y = boxY + 8;
    const troops =
      (city.sim ? city.sim.troops : city.troops) ?? city.troops ?? 0;
    const rise = ((city.sim ? city.sim.morale : city.growth) ?? 100) - 100;
    const defence = (city.sim ? city.sim.food : city.defence) ?? 0;
    drawRow("城兵數", troops * 10);
    drawRow("生產力", city.prod ?? 0);
    drawRow("上昇值", rise, { color: rise < 0 ? "#ff4444" : "#ffffff" });
    drawRow("防災值", defence);
  }
}
