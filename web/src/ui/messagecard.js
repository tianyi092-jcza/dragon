import { loadImage, portrait } from '../core/assets.js';
import { quoteFor } from '../game/talk.js';
import { FONT, DIN } from './gamebarstyle.js';

// The visible card owns one timer and (for notices) one continuation. The bar
// owns input priority, strategic message ordering and clock holds.
export class MessageCard {
  card = null;
  timer = null;

  constructor(app, { list, npcImage, generation, afterClose }) {
    this.app = app;
    this.list = list;
    this.npcImage = npcImage;
    this.generation = generation;
    this.afterClose = afterClose;
  }

  // Replacement, title reset and report hand-off do not acknowledge a notice.
  discard() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.card = null;
  }

  close() {
    if (!this.card) return;
    const { onClose } = this.card;
    this.discard();
    const list = this.list();
    if (list) list.selectedRow = -1;
    if (onClose) onClose();
    else this.afterClose();
  }

  async showDetail(gen) {
    if (!gen) return;
    const { lines } = await quoteFor(gen);
    const img = await portrait(gen, this.app.world).catch(() => null);
    const w = 256, h = 80;
    const d = this.list();
    const px = d ? d.px + d.w - w - 24 : Math.round((innerWidth - w) / 2);
    const py = d ? d.py + d.h - h - 36 : Math.round((innerHeight - h) / 2);
    this.discard();
    this.card = { gen, img, lines, px, py, w, h };
    this.app.view.draw();
  }

  async showNpc({ lines, onClose = null, generation = this.generation(), ...layout } = {}) {
    const parts = Array.isArray(lines) ? lines.flat(Infinity) : [lines];
    if (!parts.some(part => String(part && typeof part === 'object' ? part.text ?? '' : part ?? '').trim().length > 0)) {
      onClose?.();
      return false;
    }
    const img = this.npcImage() || await loadImage('grf/ui/message_npc.png').catch(() => null);
    if (generation !== this.generation()) return false;
    this.showNotice(null, img, lines, onClose, layout);
    return true;
  }

  async showSpeech(gen, text, onClose = null, { generation = this.generation(), ...layout } = {}) {
    if (!gen) return;
    const img = await portrait(gen, this.app.world).catch(() => null);
    if (generation !== this.generation()) return;
    this.showNotice(gen, img, [text], onClose, layout);
  }

  showNotice(gen, img, lines, onClose, { px, py, w = 304, h = 80, autoClose = 3000 }) {
    if (px == null || py == null) {
      const d = this.list();
      px = d ? d.px + d.w - w - 8 : Math.round((innerWidth - w) / 2);
      py = d ? d.py + 76 : Math.round((innerHeight - h) / 2);
    }
    this.discard();
    const card = { gen, img, lines, px, py, w, h, onClose };
    this.card = card;
    if (autoClose) this.timer = setTimeout(() => {
      if (this.card === card) this.close();
    }, autoClose);
    this.app.view.draw();
  }

  contains(px, py) {
    const g = this.card;
    return !!g && px >= g.px - 8 && px < g.px + g.w + 8 && py >= g.py - 8 && py < g.py + g.h + 8;
  }

  draw(frame, ctx) {
    const g = this.card;
    if (g) drawGeneralCardBox(frame, ctx, g.px, g.py, g.w, g.h, g.img, g.lines);
  }
}

export function drawGeneralCardBox(frame, ctx, px, py, w, h, img, lines) {
  const tw = Math.ceil((w + 16) / 16);
  const th = Math.ceil((h + 16) / 16);
  const win = frame.drawWindow(ctx, px - 8, py - 8, tw, th, "black");
  const x = win ? win.x : px;
  const y = win ? win.y : py;
  const cw = win ? win.w : (tw - 1) * 16;
  const ch = win ? win.h : (th - 1) * 16;

  // 左侧武将/NPC 头像 64×64 (垂直居中于黑框内，避免溢出到边框)
  const imgY = y + Math.max(0, Math.floor((ch - 64) / 2));
  if (img) {
    ctx.drawImage(img, x + 8, imgY, 64, 64);
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(x + 8, imgY, 64, 64);
  }

  // 右侧对白文字
  ctx.textBaseline = "top";
  const tx = x + 8 + 64 + 14;
  const maxTextW = Math.max(40, cw - 8 - 64 - 14 - 8);

  // 提示框内自动回行：原版TALK固定分行不断行，全部文本拼成一股按框宽
  // measure折行（用户确认：武将对话框/通用提示框自动回行、不强行换行）。
  const fragments = [];
  const pushText = (text, color, isNum) => {
    const clean = String(text ?? "").replace(/\r?\n/g, "");
    if (clean) fragments.push({ text: clean, color, isNum });
  };
  for (const raw of Array.isArray(lines) ? lines : [lines]) {
    if (Array.isArray(raw)) {
      for (const token of raw) {
        if (typeof token === "string") pushText(token, "#ffffff", false);
        else if (token && typeof token === "object")
          pushText(token.text, token.color || "#ffffff", token.isNum);
      }
    } else {
      pushText(raw, "#ffffff", false);
    }
  }
  const renderLines = [];
  let curLine = [];
  let curW = 0;
  const measureFrag = (text, isNum) => {
    ctx.font = isNum ? DIN : FONT;
    return ctx.measureText(text).width;
  };
  for (const frag of fragments) {
    let rest = frag.text;
    while (rest) {
      let take = 0;
      for (let i = 1; i <= rest.length; i++) {
        if (curW + measureFrag(rest.slice(0, i), frag.isNum) > maxTextW) break;
        take = i;
      }
      if (take === 0) {
        if (curLine.length) {
          renderLines.push(curLine);
          curLine = [];
          curW = 0;
          continue;
        }
        take = 1;
      }
      const piece = rest.slice(0, take);
      curLine.push({ text: piece, color: frag.color, isNum: frag.isNum });
      curW += measureFrag(piece, frag.isNum);
      rest = rest.slice(take);
      if (rest) {
        renderLines.push(curLine);
        curLine = [];
        curW = 0;
      }
    }
  }
  if (curLine.length) renderLines.push(curLine);

  const lineH = 18;
  const totalH = renderLines.length * lineH;
  const startY = y + Math.max(8, Math.floor((ch - totalH) / 2));
  for (let li = 0; li < renderLines.length; li++) {
    const line = renderLines[li];
    const ly = startY + li * lineH;
    if (Array.isArray(line)) {
      let curX = tx;
      for (const token of line) {
        if (typeof token === "string") {
          ctx.font = FONT;
          ctx.fillStyle = "#ffffff";
          ctx.fillText(token, curX, ly);
          curX += ctx.measureText(token).width;
        } else if (token && typeof token === "object") {
          ctx.font = token.isNum ? DIN : FONT;
          ctx.fillStyle = token.color || "#ffffff";
          const text = String(token.text ?? "");
          ctx.fillText(text, curX, ly);
          curX += ctx.measureText(text).width;
        }
      }
    } else {
      ctx.font = FONT;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(line ?? ""), tx, ly);
    }
  }
}
