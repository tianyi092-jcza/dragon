import { clickSfx } from "../core/speaker.js";
import { FONT } from "./gamebarstyle.js";
import { drawReliefButton } from "./reliefbutton.js";

export class ExitPrompt {
  dialog = null;

  constructor(app, { syncClock, drawWindow }) {
    this.app = app;
    this.syncClock = syncClock;
    this.drawWindow = drawWindow;
  }

  click(px, py, btn) {
    const i = this.hit(px, py);
    if (btn === 0 && i === 0) this.confirm();
    else if (btn === 0 && i === 1) this.close();
    return true;
  }

  hover(px, py) {
    const old = this.dialog.hover;
    this.dialog.hover = this.hit(px, py);
    return old !== this.dialog.hover;
  }

  // ── 刷新或关闭防丢失确认弹窗规格 (352×128 px, 内部 336×112 px) ──
  rect() {
    const W = innerWidth;
    const H = innerHeight;
    const wTiles = Math.min(Math.floor(W / 16), Math.max(22, Math.ceil(((this.dialog?.textWidth ?? 0) + 32) / 16)));
    const hTiles = 8; // 外框 128px
    const w = wTiles * 16;
    const h = hTiles * 16;
    const x = Math.round((W - w) / 2);
    const y = Math.round((H - h) / 2);
    return { x, y, w, h, wTiles, hTiles };
  }

  hit(px, py) {
    if (!this.dialog) return -1;
    const { x, y, wTiles } = this.rect();
    const innerX = x + 8;
    const innerY = y + 8;
    const innerW = (wTiles - 1) * 16;
    const btnW = 84;
    const btnH = 22;
    const btnY = innerY + 74;
    const btn0X = innerX + Math.floor(innerW / 2) - btnW - 16;
    const btn1X = innerX + Math.floor(innerW / 2) + 16;

    if (py >= btnY && py < btnY + btnH) {
      if (px >= btn0X && px < btn0X + btnW) return 0; // 确定退出
      if (px >= btn1X && px < btn1X + btnW) return 1; // 返回游戏
    }
    return -1;
  }

  open(action = "reload") {
    if (this.dialog) return;
    clickSfx();
    this.dialog = {
      hover: -1,
      action,
      message: "刷新或关闭会丢失当前进度，请检查是否已存档。",
      buttons: ["确定退出", "返回游戏"],
      defaultButton: 1,
    };
    this.syncClock();
    if (this.app.view) {
      this.app.view.hoverTarget = null;
    }
    const bctl = document.querySelector("#bctl");
    const bbar = document.querySelector("#battle-bottom-bar");
    if (bctl) bctl.style.pointerEvents = "none";
    if (bbar) bbar.style.pointerEvents = "none";
    if (this.app.battleView?.active) {
      this.app.battleView.drag = null;
      this.app.battleView.draw();
    } else {
      this.app.view?.draw?.();
    }
  }

  close() {
    if (!this.dialog) return;
    clickSfx();
    this.dialog = null;
    const bctl = document.querySelector("#bctl");
    const bbar = document.querySelector("#battle-bottom-bar");
    if (bctl) bctl.style.pointerEvents = "";
    if (bbar) bbar.style.pointerEvents = "";
    this.syncClock();
    if (this.app.battleView?.active) {
      this.app.battleView.draw();
    } else {
      this.app.view?.draw?.();
    }
  }

  confirm() {
    clickSfx();
    this.app.exitConfirmed = true;
    const action = this.dialog?.action || "reload";
    this.app.lastExitAction = action;
    this.dialog = null;
    const bctl = document.querySelector("#bctl");
    const bbar = document.querySelector("#battle-bottom-bar");
    if (bctl) bctl.style.pointerEvents = "";
    if (bbar) bbar.style.pointerEvents = "";
    this.syncClock();
    if (action === "reload") {
      location.reload();
    } else {
      try {
        window.close();
      } catch {}
      if (!window.closed) {
        location.reload();
      }
    }
  }

  draw(ctx) {
    const d = this.dialog;
    if (!d) return;
    ctx.font = FONT;
    d.textWidth = ctx.measureText(d.message).width;
    const { x, y, wTiles, hTiles } = this.rect();
    const inner = this.drawWindow(ctx, x, y, wTiles, hTiles, "cloud");

    const width = Math.min(d.textWidth, inner.w - 16);
    ctx.font = FONT.replace(/([\d.]+)px/, (_, n) => `${Number(n) * width / d.textWidth}px`);
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(d.message, inner.x + (inner.w - width) / 2, inner.y + 36, width);
    ctx.font = FONT;

    // 细白分割线
    const lineY = inner.y + 64;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(inner.x + 8, lineY + 0.5);
    ctx.lineTo(inner.x + inner.w - 8, lineY + 0.5);
    ctx.stroke();

    // 按钮
    const btnW = 84;
    const btnH = 22;
    const btnY = inner.y + 74;
    const btn0X = inner.x + Math.floor(inner.w / 2) - btnW - 16;
    const btn1X = inner.x + Math.floor(inner.w / 2) + 16;

    const isHov0 = d.hover === 0;
    const isHov1 = d.hover === 1;

    drawReliefButton(
      ctx,
      btn0X,
      btnY,
      btnW,
      btnH,
      "确定退出",
      isHov0,
      false,
    );

    drawReliefButton(
      ctx,
      btn1X,
      btnY,
      btnW,
      btnH,
      "返回游戏",
      isHov1,
      false,
    );

    // 突出默认按钮（返回游戏）
    ctx.strokeStyle = "#ffd700";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(btn1X - 1.5, btnY - 1.5, btnW + 3, btnH + 3);
  }
}
