import { clickSfx } from '../core/speaker.js';
import { FONT, DIN } from './gamebarstyle.js';

// Local to the window's inner origin. Drawing and picking share the same keys.
const keys = [
  ['7','8','9','◀','取消'],
  ['4','5','6','0','最大'],
  ['1','2','3','00','決定'],
].flatMap((row, r) => row.map((label, c) => ({ label, x: c * 24, y: (r + 1) * 24, w: c === 4 ? 48 : 24 })));

export class NumberKeypad {
  dialog = null;

  constructor(syncClock, redraw) {
    this.syncClock = syncClock;
    this.redraw = redraw;
  }

  open(type, initial, max, ox, oy, barX, confirm) {
    const bx = barX ?? Math.max(0, Math.round((innerWidth - 640) / 2));
    const wTiles = 10, hTiles = 7;
    this.dialog = {
      type, val: Math.min(max, initial ?? 0), max, wTiles, hTiles,
      ox: Math.min(bx + 640 - (wTiles + 1) * 16 + 8, Math.max(bx + 8, ox)),
      oy: Math.min(innerHeight - (hTiles + 1) * 16 + 8, Math.max(32, oy)),
      confirm,
    };
    this.syncClock();
    this.redraw();
  }

  close() {
    if (!this.dialog) return;
    this.dialog = null;
    this.syncClock();
    this.redraw();
  }

  click(px, py) {
    const k = this.dialog;
    if (!k) return false;
    const x = px - k.ox - 8, y = py - k.oy - 8;
    const key = keys.find(b => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + 24);
    if (!key) return true;
    clickSfx();
    switch (key.label) {
      case '決定': k.confirm(k.val); return true;
      case '取消': k.val = 0; break; // clear, not dismiss
      case '最大': k.val = k.max; break;
      case '◀': k.val = Math.floor(k.val / 10); break;
      case '00': k.val = Math.min(k.max, k.val * 100); break;
      default: k.val = Math.min(k.max, k.val * 10 + Number(key.label));
    }
    this.redraw();
    return true;
  }

  draw(frame, ctx) {
    const k = this.dialog;
    if (!k) return;
    const win = frame.drawWindow(ctx, k.ox, k.oy, k.wTiles, k.hTiles, 'black');
    const x = win ? win.x : k.ox + 8, y = win ? win.y : k.oy + 8;
    const width = (k.wTiles - 1) * 16;
    ctx.fillStyle = '#000000';
    ctx.fillRect(x, y, width, 24);
    ctx.font = DIN;
    ctx.fillStyle = '#ffffff';
    ctx.textBaseline = 'middle';
    const text = String(k.val);
    ctx.fillText(text, x + Math.round((width - ctx.measureText(text).width) / 2), y + 12.5);
    for (const key of keys) {
      const bx = x + key.x, by = y + key.y;
      const numeric = /^\d+$/.test(key.label);
      ctx.fillStyle = numeric ? '#509040' : '#c08030';
      ctx.fillRect(bx, by, key.w, 24);
      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 1;
      ctx.strokeRect(bx + 0.5, by + 0.5, key.w - 1, 23);
      if (key.label === '◀') {
        ctx.beginPath();
        ctx.moveTo(bx + 16, by + 6);
        ctx.lineTo(bx + 7, by + 12);
        ctx.lineTo(bx + 16, by + 18);
        ctx.closePath();
        ctx.fillStyle = '#000000';
        ctx.fill();
      } else {
        ctx.font = numeric ? DIN : FONT;
        ctx.fillStyle = '#000000';
        ctx.textBaseline = 'middle';
        ctx.fillText(key.label, bx + (key.w - ctx.measureText(key.label).width) / 2, by + 12.5);
      }
    }
  }
}
