import { drawPortraitSpeech } from "./speechlayout.js";
import { loadImage, portrait } from '../core/assets.js';
import { quoteFor } from '../game/talk.js';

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
    if (g?.bounds) {
      const { x, y, w, h } = g.bounds;
      return px >= x && px < x + w && py >= y && py < y + h;
    }
    return !!g && px >= g.px - 8 && px < g.px + g.w + 8 && py >= g.py - 8 && py < g.py + g.h + 8;
  }

  draw(frame, ctx) {
    const g = this.card;
    if (g) g.bounds = drawGeneralCardBox(frame, ctx, g.px, g.py, g.w, g.h, g.img, g.lines);
  }
}

export function drawGeneralCardBox(frame, ctx, px, py, w, h, img, lines) {
  return drawPortraitSpeech(frame, ctx, px - 8, py - 8, w, h, img, lines);
}
