import { portrait } from '../core/assets.js';
import { clickSfx } from '../core/speaker.js';
import { getAdvisor } from '../game/advisor.js';
import { confirmFiscalPolicy, playerFaction } from '../game/commands.js';
import { drawFinanceDialog } from './financeview.js';

// Hit bands are half-open; the keypad opens just below the clicked value.
const fields = [
  { type: 'tax', top: 68, bottom: 84, keypadY: 88 },
  { type: 'cav', top: 84, bottom: 99, keypadY: 104 },
  { type: 'arc', top: 99, bottom: 114, keypadY: 119 },
  { type: 'inf', top: 114, bottom: 132, keypadY: 134 },
];

export class FinanceMenu {
  dialog = null;

  constructor(app, keypad) {
    this.app = app;
    this.keypad = keypad;
  }

  open(bx) {
    this.dialog = { wTiles: 21, hTiles: 10, infoWTiles: 30, infoHTiles: 5, advisorImg: null };
    this.layout(bx);
    const sc = this.app.scenario;
    if (sc) {
      const advisor = getAdvisor(sc, playerFaction(sc));
      if (advisor && advisor.portrait != null) {
        portrait(advisor, this.app.world).then(img => {
          if (this.dialog) {
            this.dialog.advisorImg = img;
            this.app.view.draw();
          }
        }).catch(() => {});
      }
    }
    this.app.view.draw();
  }

  layout(bx) {
    const d = this.dialog;
    d.ox = bx + Math.round((640 - d.wTiles * 16) / 2);
    d.oy = Math.max(36, Math.round((innerHeight - d.hTiles * 16) / 2));
    d.infoOx = Math.round((innerWidth - d.infoWTiles * 16) / 2);
    d.infoOy = innerHeight - d.infoHTiles * 16 - 8;
  }

  close() {
    this.keypad.close();
    if (!this.dialog) return;
    this.dialog = null;
    this.app.view.draw();
  }

  click(px, py, bx) {
    const fx = this.dialog.ox + 8, fy = this.dialog.oy + 8;
    if (px < fx + 220 || px >= fx + 312) return true;
    const i = fields.findIndex(f => py >= fy + f.top && py < fy + f.bottom);
    if (i === -1) return true;
    clickSfx();
    const { type, keypadY } = fields[i];
    const sc = this.app.scenario;
    const tax = type === 'tax';
    this.keypad.open(type, tax ? sc.next_tax ?? sc.tax ?? 18 : sc.next_conscription?.[i-1] ?? 0,
      tax ? 100 : 10000, fx + 252, fy + keypadY, bx, value => {
        confirmFiscalPolicy(this.app.scenario, type, value);
        this.keypad.close();
        this.app.view.draw();
      });
    return true;
  }

  draw(frame, ctx, imgs) {
    drawFinanceDialog(frame, ctx, this.dialog, this.app.scenario, imgs);
    this.keypad.draw(frame, ctx);
  }
}
