import { clickSfx } from "../core/speaker.js";
import { MUSIC_TYPE_LABELS } from "../core/music.js";
import { STRATEGIC_SPEED_LABELS } from "../game/clock.js";
import {
  TACTICAL_SPEED_FACTORS,
  TACTICAL_SPEED_LABELS,
} from "../game/tacticalclock.js";
import { SaveLoadMenu } from "./saveloadmenu.js";
import { FONT, GOLD } from "./gamebarstyle.js";
import { drawReliefButton } from "./reliefbutton.js";

export class SystemMenu {
  open = false;
  hovered = -1;

  constructor(app, ports) {
    this.app = app;
    this.syncClock = ports.syncClock;
    this.drawWindow = ports.drawWindow;
    this.records = new SaveLoadMenu(app, ports, open => { this.open = open; });
  }

  get active() { return this.open || this.records.active; }

  reset() {
    this.open = false;
    this.hovered = -1;
    this.records.reset();
  }

  toggle() {
    this.open = !this.open;
    if (!this.open) this.records.reset();
    this.syncClock();
  }

  back() {
    if (this.records.back()) return true;
    if (!this.open) return false;
    clickSfx();
    this.open = false;
    this.syncClock();
    this.app.view.draw();
    return true;
  }

  click(px, py, btn) {
    if (this.records.click(px, py, btn)) return true;
    if (!this.open) return false;
    const i = this.hit(px, py);
    if (btn === 0 && i >= 0) this.select(i);
    return true;
  }

  hover(px, py) {
    if (this.records.active) return this.records.hover(px, py);
    const old = this.hovered;
    this.hovered = this.hit(px, py);
    return old !== this.hovered;
  }

  draw(ctx) {
    if (this.open) this.drawSettings(ctx);
    this.records.draw(ctx);
  }

  // ── 系统选单：「音效」是原CF9音量档，不是可切换的SFX音色 ──
  rect() {
    const W = innerWidth;
    const H = innerHeight;
    const wTiles = 14; // 外框 224px (内部 208px = 13 tiles)
    const hTiles = 13; // 六行设置，外框208px，内部192px
    const w = wTiles * 16;
    const h = hTiles * 16;
    const x = Math.round((W - w) / 2);
    const y = Math.round((H - h) / 2);
    return { x, y, w, h, wTiles, hTiles, rows: 6 };
  }

  hit(px, py) {
    if (!this.open) return -1;
    const { x, y, wTiles, hTiles, rows } = this.rect();
    const cx = x + 8;
    const cy = y + 8;
    const cw = (wTiles - 1) * 16;
    const ch = (hTiles - 1) * 16;
    if (px < cx || py < cy || px >= cx + cw || py >= cy + ch) return -1;
    const startRowY = cy + 30;
    const rowStep = 26;
    for (let i = 0; i < rows; i++) {
      const ry = startRowY + i * rowStep;
      if (py >= ry && py < ry + rowStep) return i;
    }
    return -1;
  }

  select(i) {
    const hud = this.app.hud;
    if (this.app.canPersist === false && (i === 0 || i === 1)) {
      hud?.flashEvent?.("草稿試運行禁止正式存讀檔。");
      return;
    }
    if (i === 0) {
      // 資料儲存：打开居中 SAVE DATA 弹窗，保持计时停止
      this.records.openSave();
    } else if (i === 1) {
      this.records.askLoad();
    } else if (i === 2) {
      // KI:1756「音效」→5FF6/6056→60A1→02D0，TYPE只设音乐衰减。
      const music = this.app.music;
      if (music) music.setType((music.type + 1) % 5);
      clickSfx(); // 原PC确认声不受CF9控制（0CDE→EB11）。
      hud.flashEvent(`音效：${MUSIC_TYPE_LABELS[music?.type ?? 1]}`);
    } else if (i === 3) {
      // 戰略速度：最低速 -> 低速 -> 普通 -> 高速 -> 最高速 循环切换
      const c = this.app.clock;
      if (c) {
        c.strategicSpeed = ((c.strategicSpeed ?? 2) + 1) % 5;
      }
      clickSfx();
      hud.flashEvent(
        `戰略速度：${STRATEGIC_SPEED_LABELS[this.app.clock?.strategicSpeed ?? 2]}`,
      );
    } else if (i === 4) {
      // 戰術速度：最低速 -> 低速 -> 普通 -> 高速 -> 最高速 循环切换
      this.app.tacticalSpeed = ((this.app.tacticalSpeed ?? 2) + 1) % 5;
      // 旧调试兼容字段；BattleView正式推进只读取tacticalSpeed的IRQ门控。
      this.app.tacticalSpeedFactor =
        TACTICAL_SPEED_FACTORS[this.app.tacticalSpeed];
      clickSfx();
      hud.flashEvent(
        `戰術速度：${TACTICAL_SPEED_LABELS[this.app.tacticalSpeed]}`,
      );
    } else if (i === 5) {
      // 遊戲結束：返回首页
      clickSfx();
      this.open = false;
      this.syncClock();
      this.app.returnToTitle();
    }
    this.app.view.draw();
  }

  drawSettings(ctx) {
    if (!this.open) return;
    const { x, y, wTiles, hTiles } = this.rect();
    const inner = this.drawWindow(ctx, x, y, wTiles, hTiles, "cloud");

    // 标题：系 統 選 單（实际绘制字符串保留原版全角间隔）
    ctx.font = FONT;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    const title = "系　統　選　單";
    const tw = ctx.measureText(title).width;
    ctx.fillText(title, inner.x + (inner.w - tw) / 2, inner.y + 14);

    // 标题下方细白横线
    const lineY = inner.y + 26;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(inner.x + 4, lineY + 0.5);
    ctx.lineTo(inner.x + inner.w - 4, lineY + 0.5);
    ctx.stroke();

    // 单一「音效」行复用原CF9，保留现有Web保存/读取入口。
    const startRowY = inner.y + 30;
    const rowStep = 26;
    const btnW = 66;
    const btnH = 20;
    const btnX = inner.x + inner.w - btnW - 10;

    const labels = [
      "資料儲存",
      "存檔讀取",
      "音　　效",
      "戰略速度",
      "戰術速度",
      "遊戲結束",
    ];

    const c = this.app.clock;
    const stratIdx = c?.strategicSpeed ?? 2;
    const tactIdx = this.app.tacticalSpeed ?? 2;
    const stratText = STRATEGIC_SPEED_LABELS[stratIdx] ?? "普通";
    const tactText = TACTICAL_SPEED_LABELS[tactIdx] ?? "普通";

    const musicType = this.app.music?.type ?? 1;
    const btnTexts = [
      this.app.canPersist === false ? "停用" : "OK",
      this.app.canPersist === false ? "停用" : "OK",
      MUSIC_TYPE_LABELS[musicType],
      stratText,
      tactText,
      "OK",
    ];

    const hov = this.hovered ?? -1;

    for (let i = 0; i < labels.length; i++) {
      const ry = startRowY + i * rowStep;
      const isRowHover = i === hov;

      // 悬停行微高亮
      if (isRowHover) {
        ctx.fillStyle = "rgba(40, 80, 20, 0.4)";
        ctx.fillRect(inner.x + 4, ry, inner.w - 8, rowStep);
      }

      // 左侧文字标签 (金黄色)
      ctx.font = FONT;
      ctx.fillStyle = GOLD;
      ctx.textBaseline = "middle";
      ctx.fillText(labels[i], inner.x + 12, ry + rowStep / 2);

      // 右侧绿底 3D 浮雕按钮
      const by = ry + Math.floor((rowStep - btnH) / 2);
      drawReliefButton(
        ctx,
        btnX,
        by,
        btnW,
        btnH,
        btnTexts[i],
        isRowHover,
        i === 2 && musicType !== 0, // TYPE英文，關閉中文
      );
    }
  }
}
