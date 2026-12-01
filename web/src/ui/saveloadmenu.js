import { clickSfx, warnSfx } from "../core/speaker.js";
import { saveChoices } from "../core/savecatalog.js";
import { canSnapshotState } from "../game/savegame.js";
import { withLoading } from "./loading.js";
import { FONT, GOLD } from "./gamebarstyle.js";
import { drawReliefButton } from "./reliefbutton.js";

export class SaveLoadMenu {
  saveDialog = null;
  loadDialog = null;
  loadConfirm = null;

  constructor(app, { syncClock, drawWindow }, showSettings) {
    this.app = app;
    this.syncClock = syncClock;
    this.drawWindow = drawWindow;
    this.showSettings = showSettings;
  }

  reset() {
    this.saveDialog = this.loadDialog = this.loadConfirm = null;
  }

  get active() { return Boolean(this.saveDialog || this.loadDialog || this.loadConfirm); }

  back() {
    if (!this.active) return false;
    clickSfx();
    if (this.loadConfirm) this.cancelLoadConfirm();
    else if (this.saveDialog) this.closeSave();
    else this.closeLoad();
    return true;
  }

  click(px, py, btn) {
    if (this.loadConfirm) {
      const hit = this.hitConfirm(px, py);
      if (btn === 0 && hit === 0) this.acceptLoadConfirm();
      else if (btn === 0 && hit === 1) this.cancelLoadConfirm();
      return true;
    }
    const d = this.saveDialog ?? this.loadDialog;
    if (!d) return false;
    const { x, y, wTiles } = this.slotsRect();
    const right = x + 8 + (wTiles - 1) * 16;
    if (btn === 0 && d.rows.length > 4 && px >= right - 14 && px < right && py >= y + 36 && py < y + 236) {
      d.scroll = Math.round((py - y - 36) / 200 * (d.rows.length - 4));
      d.hover = -1;
      this.app.view.draw();
    } else {
      const row = this.hitRow(d, px, py);
      if (btn === 0 && row >= 0) {
        if (this.saveDialog) this.save(row);
        else this.load(row);
      }
    }
    return true;
  }

  hover(px, py) {
    const d = this.loadConfirm ?? this.saveDialog ?? this.loadDialog;
    const old = d.hover;
    d.hover = this.loadConfirm ? this.hitConfirm(px, py) : this.hitRow(d, px, py);
    return old !== d.hover;
  }

  wheel(px, py, dy) {
    const d = this.saveDialog ?? this.loadDialog;
    if (!d) return false;
    const { x, y, wTiles, hTiles } = this.slotsRect();
    if (px >= x && px < x + wTiles * 16 && py >= y && py < y + hTiles * 16) {
      d.scroll = Math.max(0, Math.min(Math.max(0, d.rows.length - 4), d.scroll + Math.sign(dy)));
      d.hover = -1;
      this.app.view.draw();
    }
    return true;
  }

  draw(ctx) {
    if (this.saveDialog) this.drawSlots(ctx, this.saveDialog, "SAVE  DATA");
    if (this.loadDialog) this.drawSlots(ctx, this.loadDialog, "LOAD  DATA");
    if (this.loadConfirm) this.drawLoadConfirm(ctx);
  }

  // ── SAVE DATA / LOAD DATA 弹窗公共规格 (320×256 px, 内部 288×224 px) ──
  slotsRect() {
    const W = innerWidth;
    const H = innerHeight;
    const wTiles = 20; // 外框 320px
    const hTiles = 16; // 外框 256px
    const w = wTiles * 16;
    const h = hTiles * 16;
    const x = Math.round((W - w) / 2);
    const y = Math.round((H - h) / 2);
    return { x, y, w, h, wTiles, hTiles };
  }

  // ── 系统选单「存檔讀取」防丢失确认弹窗规格 (352×128 px, 内部 336×112 px) ──
  confirmRect() {
    const W = innerWidth;
    const H = innerHeight;
    const wTiles = 22; // 外框 352px
    const hTiles = 8; // 外框 128px
    const w = wTiles * 16;
    const h = hTiles * 16;
    const x = Math.round((W - w) / 2);
    const y = Math.round((H - h) / 2);
    return { x, y, w, h, wTiles, hTiles };
  }

  hitConfirm(px, py) {
    if (!this.loadConfirm) return -1;
    const { x, y, wTiles } = this.confirmRect();
    const innerX = x + 8;
    const innerY = y + 8;
    const innerW = (wTiles - 1) * 16;
    const btnW = 76;
    const btnH = 22;
    const btnY = innerY + 74;
    const btn0X = innerX + Math.floor(innerW / 2) - btnW - 16;
    const btn1X = innerX + Math.floor(innerW / 2) + 16;

    if (py >= btnY && py < btnY + btnH) {
      if (px >= btn0X && px < btn0X + btnW) return 0; // 確認
      if (px >= btn1X && px < btn1X + btnW) return 1; // 取消
    }
    return -1;
  }

  askLoad() {
    if (this.app.canPersist === false) return false;
    clickSfx();
    this.showSettings(false);
    this.saveDialog = null;
    this.loadConfirm = {
      hover: -1,
    };
    this.syncClock();
    this.app.view.draw();
  }

  cancelLoadConfirm() {
    if (!this.loadConfirm) return;
    clickSfx();
    this.loadConfirm = null;
    this.showSettings(true); // 返回上一级系统选单
    this.syncClock();
    this.app.view.draw();
  }

  async acceptLoadConfirm() {
    clickSfx();
    this.loadConfirm = null;
    this.showSettings(false);
    if (this.app._formalEntry?.records || this.app.playRelease !== undefined) {
      await this.openLoad();
      return;
    }
    if (this.app._formalEntry) {
      await this.app.returnToTitle('load');
      return;
    }
    if (!this.app.startMenu && this.app.canPersist !== false) {
      await this.openLoad();
      return;
    }
    this.syncClock();
    let played = false;
    try {
      const saves = await this.app.saveRepository?.load?.();
      if (saves) this.app.saves = saves;
      played = (saves?.slots ?? []).some((x) => x?.played);
    } catch {
      played = false;
    }
    if (!played) {
      await this.openLoad();
      return;
    }
    await this.app.returnToTitle(1);
  }

  hitRow(dlg, px, py) {
    if (!dlg) return -1;
    const { x, y, wTiles, hTiles } = this.slotsRect();
    const cx = x + 8;
    const cy = y + 8;
    const cw = (wTiles - 1) * 16;
    const ch = (hTiles - 1) * 16;
    if (px < cx || py < cy || px >= cx + cw || py >= cy + ch) return -1;
    if (dlg.rows.length > 4 && px >= cx + cw - 14) return -1;
    const startSlotY = cy + 28;
    const slotStep = 50;
    for (let i = 0; i < 4; i++) {
      const sy = startSlotY + i * slotStep;
      if (py >= sy && py < sy + slotStep) {
        const index = i + (dlg.scroll ?? 0);
        return index < dlg.rows.length ? index : -1;
      }
    }
    return -1;
  }

  buildSaveSlotRows() {
    const slots = this.app.saves?.slots ?? [];
    const rows = this.app.playRelease === undefined ? saveChoices(slots) : slots.filter(s => {
      const ref = s.webMeta?.scenarioAssembly?.content;
      return s.played && ref?.packId === this.app.content.id && ref.revision === this.app.content.revision &&
        (s.webMeta.playRelease === undefined || s.webMeta.playRelease === this.app.playRelease);
    }).sort((a, b) => a.slot - b.slot);
    return rows.map((s) => {
      const i = s.slot;
      let infoText = "";
      let dateStr = "";
      if (s && s.played) {
        const scState = s.state;
        const d = scState?.save_date || s.date;
        if (d) {
          const p = (n) => (n >= 10 ? `${n}` : ` ${n}`);
          dateStr = `${d.era === 'bc' ? '前' : ''}${d.year}年${p(d.month)}月${p(d.day)}日`;
        } else {
          dateStr = "184年 1月 1日";
        }
        if (s.label && s.label.includes("勢力：")) {
          infoText = s.label.trim();
        } else {
          const chNum = (s.scenario_idx ?? 0) + 1;
          const chStr =
            ["一", "二", "三", "四", "五"][s.scenario_idx ?? 0] ?? chNum;
          const fName =
            scState?.factions?.[scState?.player_faction]?.name ||
            scState?.rulerName ||
            "－－";
          const advName =
            scState?.player_advisor?.name || scState?.advisorName || "－－";
          infoText = `第${chStr}章勢力：${fName}　　軍師：${advName}`;
        }
      } else {
        infoText = "（未使用）";
        dateStr = "－－－－－－－－－－";
      }
      return {
        slot: i,
        infoText,
        dateStr,
        played: !!(s && s.played),
      };
    });
  }

  openSave() {
    if (this.app.canPersist === false) return false;
    if (!canSnapshotState(this.app)) {
      this.app.hud?.flashEvent?.("戰鬥處理中，現在無法存檔。");
      warnSfx();
      return false;
    }
    clickSfx();
    const formal = this.app._formalEntry;
    this.showSettings(false);
    const rows = formal ? [] : this.buildSaveSlotRows();
    this.saveDialog = {
      rows, message: formal ? '正在存檔…' : '',
      scroll: 0,
      hover: -1,
    };
    this.syncClock();
    this.app.view.draw();
    if (formal || this.app.playRelease !== undefined) void this.save();
    return true;
  }

  closeSave() {
    if (!this.saveDialog) return;
    clickSfx();
    this.saveDialog = null;
    this.showSettings(true); // 返回上一级系统选单
    this.syncClock();
    this.app.view.draw();
  }

  async save(rowIdx) {
    const dialog = this.saveDialog;
    const formal = Boolean(this.app._formalEntry);
    const append = formal || this.app.playRelease !== undefined;
    const row = dialog?.rows[rowIdx];
    if (!dialog || (append ? rowIdx !== undefined : !row)) return;
    if (!canSnapshotState(this.app)) {
      this.app.hud?.flashEvent?.("戰鬥處理中，現在無法存檔。");
      warnSfx();
      return;
    }
    clickSfx();
    const slotIdx = append ? null : row.slot;
    const sc = this.app.scenario;
    const chNum = (this.app.scenarioIdx ?? 0) + 1;
    const chStr =
      ["一", "二", "三", "四", "五"][this.app.scenarioIdx ?? 0] ?? chNum;
    const meF = sc.factions?.[sc.player_faction];
    const rulerName = meF?.monarch || meF?.name || sc.rulerName || "－－";
    const advName = sc.player_advisor?.name || sc.advisorName || "－－";
    const chapterName = formal ? this.app.data.scenarios[0].name : `第${chStr}章`;
    const label = `${chapterName}　勢力：${rulerName.trim()}　　軍師：${advName.trim()}`;

    if (append) {
      const result = await this.app.saveGame(slotIdx, label);
      if (this.saveDialog !== dialog) return;
      if (result.saved !== 'local') { this.closeSave(); return; }
      try {
        dialog.rows = this.app._formalEntry?.records ? await this.app._formalEntry.records.list() : this.buildSaveSlotRows().filter(row => row.played);
        dialog.message = '';
        dialog.scroll = Math.max(0, dialog.rows.length - 4);
      } catch (error) {
        console.error('[wolong] saved record list failed', error);
        dialog.message = '已存檔，記錄列表讀取失敗。';
      }
      if (this.saveDialog === dialog) this.app.view.draw();
      return;
    }
    // 关闭弹窗并返回上一级系统选单
    this.saveDialog = null;
    this.showSettings(true);
    this.syncClock();
    this.app.view.draw();

    // 执行存档
    await this.app.saveGame(slotIdx, label);
  }


  async openLoad() {
    if (this.app.canPersist === false) return false;
    clickSfx();
    this.showSettings(false);
    const records = this.app._formalEntry?.records;
    const dialog = this.loadDialog = { rows: [], scroll: 0, hover: -1, message: records ? '讀取記錄中…' : '' };
    this.syncClock();
    this.app.view.draw();
    try {
      if (records) {
        dialog.rows = await records.list();
        if (this.loadDialog !== dialog) return false;
        dialog.message = dialog.rows.length ? '' : '尚無存檔記錄。';
        this.app.view.draw();
        return true;
      }
      const saves = await this.app.saveRepository?.load?.();
      if (this.loadDialog !== dialog) return false;
      if (saves) this.app.saves = saves;
    } catch (error) {
      console.error('[wolong] local save list failed', error);
      if (this.loadDialog !== dialog) return false;
      if (records) { dialog.message = '記錄列表讀取失敗。'; this.app.view.draw(); return false; }
    }
    dialog.rows = this.buildSaveSlotRows();
    this.app.view.draw();
    return true;
  }

  closeLoad() {
    if (!this.loadDialog) return;
    // 回标题后无处可退：必须选档，不响应取消，避免黑屏 limbo。
    if (!this.app.scenario) return;
    clickSfx();
    this.loadDialog = null;
    if (this.app._formalEntry?.records || this.app.playRelease !== undefined) this.showSettings(true);
    this.syncClock();
    this.app.view.draw();
  }

  async load(rowIdx) {
    const row = this.loadDialog?.rows?.[rowIdx];
    if (!row || !row.played) {
      warnSfx();
      return;
    }
    clickSfx();
    const slotIdx = row.slot;
    this.loadDialog = null;
    this.syncClock();
    this.app.view.draw();
    try {
      await withLoading('正在讀取存檔…', () => this.app._formalEntry?.records
        ? this.app.loadFormalRecord(row) : this.app.beginSavedGame(slotIdx));
    } catch (error) {
      console.error('[wolong] local load failed', error);
      this.app.hud?.flashEvent?.("讀檔失敗，請重試。");
      this.app.view.draw();
      await this.openLoad();
    }
  }

  drawLoadConfirm(ctx) {
    const d = this.loadConfirm;
    if (!d) return;
    const { x, y, wTiles, hTiles } = this.confirmRect();
    const inner = this.drawWindow(ctx, x, y, wTiles, hTiles, "cloud");

    // 提示文字（两行居中）
    ctx.font = FONT;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    const line1 = "讀取存檔將會遺失目前未儲存的進度，";
    const tw1 = ctx.measureText(line1).width;
    ctx.fillText(line1, inner.x + (inner.w - tw1) / 2, inner.y + 24);

    const line2 = "是否確定？";
    const tw2 = ctx.measureText(line2).width;
    ctx.fillText(line2, inner.x + (inner.w - tw2) / 2, inner.y + 48);

    // 细白分割线
    const lineY = inner.y + 64;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(inner.x + 8, lineY + 0.5);
    ctx.lineTo(inner.x + inner.w - 8, lineY + 0.5);
    ctx.stroke();

    // 按钮
    const btnW = 76;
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
      "確　認",
      isHov0,
      false,
    );

    drawReliefButton(
      ctx,
      btn1X,
      btnY,
      btnW,
      btnH,
      "取　消",
      isHov1,
      false,
    );
  }

  drawSlots(ctx, d, titleText) {
    const { x, y, wTiles, hTiles } = this.slotsRect();
    const inner = this.drawWindow(ctx, x, y, wTiles, hTiles, "cloud");

    // 标题：SAVE DATA / LOAD DATA (英文居中大写)
    ctx.font = '300 18px "Oswald", "Noto Serif TC", serif';
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    const tw = ctx.measureText(titleText).width;
    ctx.fillText(titleText, inner.x + (inner.w - tw) / 2, inner.y + 14);

    // 标题下方细白横线
    const lineY = inner.y + 26;
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(inner.x + 4, lineY + 0.5);
    ctx.lineTo(inner.x + inner.w - 4, lineY + 0.5);
    ctx.stroke();

    if (d.message) {
      ctx.font = FONT;
      ctx.fillText(d.message, inner.x + 8, inner.y + 48);
    }
    // Four visible rows; storage capacity is independent of this viewport.
    const startSlotY = inner.y + 28;
    const slotStep = 50;
    const btnW = 140;
    const btnH = 20;
    const btnX = inner.x + inner.w - btnW - (d.rows.length > 4 ? 22 : 8);
    const scroll = d.scroll ?? 0;
    if (d.rows.length > 4) {
      const trackX = inner.x + inner.w - 12;
      const trackH = slotStep * 4;
      const thumbH = Math.max(12, trackH * 4 / d.rows.length);
      ctx.fillStyle = '#222222';
      ctx.fillRect(trackX, startSlotY, 8, trackH);
      ctx.fillStyle = '#4a7828';
      ctx.fillRect(trackX, startSlotY + (trackH - thumbH) * scroll / (d.rows.length - 4), 8, thumbH);
    }

    d.rows.slice(scroll, scroll + 4).forEach((row, i) => {
      const sy = startSlotY + i * slotStep;
      const isSlotHover = i + scroll === d.hover;

      // 槽位高亮
      if (isSlotHover) {
        ctx.fillStyle = "rgba(40, 80, 20, 0.45)";
        ctx.fillRect(inner.x + 4, sy, inner.w - 8, slotStep - 2);
      }

      // 第一行：第X章势力：XX  军师：XXX
      ctx.font = FONT;
      ctx.fillStyle = row.played ? GOLD : "#888888";
      ctx.textBaseline = "top";
      ctx.fillText(row.infoText, inner.x + 8, sy + 3);

      // 第二行右侧：绿底 3D 浮雕日期按钮
      const by = sy + 22;
      drawReliefButton(
        ctx,
        btnX,
        by,
        btnW,
        btnH,
        row.dateStr,
        isSlotHover,
        true, // 使用 Oswald 优雅数字字体
      );
    });
  }
}
