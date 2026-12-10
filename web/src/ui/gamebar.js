// 游戏主界面 UI — 顶部工具栏 + 军师子菜单 + 小地图 + 资源面板 + 设置菜单
//
// 布局逆向依据:
//   - tool_bar.png 640×32 原大置于顶部水平居中; 四图标 30×25 烙于栏内
//     模板匹配实测: ico1@(336,3) ico2@(368,3) ico3@(400,3) ico4@(432,3), 32px 步进
//   - 日期区深蓝框 x459..578, 年/月/日金字 x496/529/562, 数字白色补于各字之前
//   - 扇=军师子菜单(進言/人事/財政/編成/軍團/據點/武將/勢力), 旗=资源面板,
//     地图=小地图, 书=设置
//   - 小地图: MMAP.MAP 解码 384×256 与城池网格一致 → 世界数据微缩渲染
//     (minimap.png 160×107 由 map_full.png 1920×1280 NEAREST 缩出), 城点按势力着色,
//     点击导航大地图, 遇袭城点闪烁+警示音
//   - 时钟联动: 仅模态弹窗(進言/列表/存读档)打开时冻结计时, 菜单条/悬停不影响
import { loadImage, portraitURL } from "../core/assets.js";
import { mapPanelLayout, insidePanel } from "./mappanellayout.js";
// M1 自动小地图：统一正逆变换（实际地图矩形，留边不导航），不再各处手写 208/6144 常量。
const MINIMAP_WORLD = Object.freeze({ width: 384, height: 256, tileSize: 16 });
import { SystemMenu } from "./systemmenu.js";
import { ExitPrompt } from "./exitprompt.js";
import * as cmd from "../game/commands.js";
import * as adv from "../game/advisor.js";
import { formatTalkTokens } from "../game/talk.js";
import { StrategicMessageQueue } from './strategicmessagequeue.js';
import { CityInspection } from "./cityinspection.js";
import { clickSfx, warnSfx, unlockSfx } from "../core/speaker.js";
import { relation } from "../game/diplomacy.js";
import {
  hasNativeDiplomacyMatrix,
  nativeDiplomacyAt,
} from "../game/nativediplomacy.js";
import { prepareIncomingAudience, answerIncomingAudience, clickIncomingAudience, isIncomingAudience } from './incomingaudience.js';
import { showEnvoyReport } from './envoyreport.js';
import { prepareAssistanceProposal, assistanceAdvisorLines, reactToAssistanceProposal, evaluateAssistanceReason } from './assistanceproposal.js';
import { prepareRoyalProposal, presentRoyalAdvice } from "./royalproposal.js";
import { prepareHostileProposal, hostileAdvisorLines, reactToHostileProposal, evaluateHostileReason } from './hostileproposal.js';
import { prepareTruceProposal, truceAdvisorLines, reactToTruceProposal, evaluateTruceReason } from './truceproposal.js';
import { assignPlayerMarch } from '../game/playermarch.js';
import { MarchOrders, orderDisbandAtCapital } from './marchorders.js';
import { legionRoster } from './legionroster.js';
import {
  DEFAULT_LEGION_UNIT_TYPES,
  LEGION_RESERVE_FIELD_BY_TYPE,
} from "../game/legionunits.js";
import { BudgetAudience, isBudgetAudience, commitBudgetAudience, abandonBudgetAudience } from './budgetaudience.js';
import { calendarDisplayDay } from "../game/clock.js";
import { FONT, DIN, NAVY, GOLD, CREAM, BEIGE } from "./gamebarstyle.js";
import {
  createListDialog, layoutListDialog, sortListDialog, hitListDialog,
  listClickAction, hoverListDialog, drawListDialog, LIST_ROW_GAP,
} from "./listdialog.js";
import { hitAdvisorMenu, drawAdvisorMenu } from "./advisormenuview.js";
import { drawMinimap, clickMinimap } from "./gamebarminimap.js";
import { MessageCard } from './messagecard.js';
import { drawProposalAudience } from "./audienceview.js";
import { FormationMenu } from "./formationmenu.js";
import { containsFormationPanel, drawFormationDialog } from "./formationview.js";
import { FinanceMenu } from "./financemenu.js";
import { NumberKeypad } from "./numberkeypad.js";
import {
  hasPendingStrategicEvent,
} from "../game/ai.js";

const SUBMENU = [
  "進言",
  "人事",
  "財政",
  "編成",
  "軍團",
  "據點",
  "武將",
  "勢力",
];

import { createGameBarImageResources } from "./gamebarimages.js";


export class GameBar {
  constructor(app, resourcePorts = null) {
    this.app = app;
    this.bx = 0; // 工具栏左缘 (窗口宽变化时重算)
    this.panelPositions = {};
    this.miniOpen = false;
    this.resOpen = false;
    this.selFaction = null; // 小地图当前选择查看的势力
    this.submenuOpen = false;
    this.selectedSubmenu = null; // 军师子菜单当前被选项索引 (0..7, 激活时停止计时)
    this.initMenuWorkflows();
    this.hoverAct = null;
    this.portraitImg = null;
    this.portraitKey = null;
    this.listDialog = null; // 当前 canvas 列表弹窗
    this._scenarioUiGeneration = 0;
    this.baseMenu = null; // 军师子菜单「據點」二级下拉菜单 (首都確認 / 據點一覽)
    this.personnelMenu = null; // 军师子菜单「人事」二级下拉菜单
    this.adviceMenu = null; // 军师子菜单「進言」二级下拉菜单 (敵對提案 / 停戰提案 / 請求協助 / 遷都 / 請求君主出陣)
    this.proposalAudience = null; // 敌对提案进言对话系统
    this.legionMenu = null; // 军师子菜单「軍團」二级下拉菜单 (位置確認 / 行軍指示)
    this.viewingLegion = null; // 非玩家军团查看状态 (右侧显示军团信息)
    this._legionListSourceCity = null; // 军团列表来源据点，右键/命令完成后返回该列表
    this._clockHoldRequested = false;
    this._legionPortraitImg = null;
    this._legionPortraitKey = null;
    this._barImageResources = null;
    this._barImageGeneration = 0;
    this._barImageLoading = false;
    if (resourcePorts !== null) {
      this._barImageResources = createGameBarImageResources(app, resourcePorts);
      this._assets = this.loadImageResources();
      void this._assets.catch(() => {}); // Explicit await still receives the failure.
      return;
    }
    this._assets = Promise.all([
      loadImage("grf/ui/tool_bar.png"),
      loadImage("grf/ui/tool_ico1.png"),
      loadImage("grf/ui/tool_ico2.png"),
      loadImage("grf/ui/tool_ico3.png"),
      loadImage("grf/ui/tool_ico4.png"),
      loadImage("grf/ui/ico_money.png"),
      loadImage("grf/ui/ico_cavalry.png"),
      loadImage("grf/ui/ico_archer.png"),
      loadImage("grf/ui/ico_infantry.png"),
      loadImage("grf/ui/cloud.png"),
      loadImage("grf/ui/frame_sq.png"),
      loadImage("grf/ui/frame_col.png"),
      loadImage("grf/ui/frame_cap.png"),
      this._loadMinimapImage("base"),
      loadImage("grf/ui/message_npc.png"),
      loadImage("grf/ivent_0.png"),
      loadImage("grf/ivent_1.png"),
      loadImage("grf/ivent_2.png"),
      this._loadMinimapImage("large"),
    ]).then(
      ([
        bar,
        i1,
        i2,
        i3,
        i4,
        money,
        cav,
        arc,
        inf,
        cloud,
        sq,
        col,
        cap,
        mbg,
        messageNpc,
        ivent0,
        ivent1,
        ivent2,
        mbgLarge,
      ]) => {
        this.imgs = {
          bar,
          i1,
          i2,
          i3,
          i4,
          money,
          cav,
          arc,
          inf,
          mbg,
          mbgLarge,
          messageNpc,
          ivent0,
          ivent1,
          ivent2,
        };
        this._gf = { cloud, sq, col, cap }; // 金框+云纹 (与弹窗同源资产)
        this.app.view.draw();
        // Both map sizes came from this world's immutable compiled manifest.
        // No manual image or another revision is installed as fallback.
      },
    );
  }

  loadImageResources() {
    const resources = this._barImageResources;
    if (!resources) return this._assets;
    if (this._barImageLoading) return this._assets;
    const generation = ++this._barImageGeneration;
    this._barImageLoading = true;
    this.imgs = undefined;
    this._gf = undefined;
    const current = () => {
      resources.assertCurrent();
      if (this._barImageResources !== resources || this._barImageGeneration !== generation) {
        throw new Error("GAMEBAR_IMAGE_STALE");
      }
    };
    const task = Promise.resolve().then(async () => {
      current();
      const [bar, i1, i2, i3, i4, money, cav, arc, inf, cloud, sq, col, cap,
        mbg, messageNpc, ivent0, ivent1, ivent2, mbgLarge] = await resources.loadImages();
      current();
      this.imgs = { bar, i1, i2, i3, i4, money, cav, arc, inf, mbg, mbgLarge,
        messageNpc, ivent0, ivent1, ivent2 };
      this._gf = { cloud, sq, col, cap };
      current();
      this.app.view.draw();
      current();
    }).catch(error => {
      if (this._barImageResources === resources && this._barImageGeneration === generation) {
        this.disposeImageResources();
      }
      throw error;
    }).finally(() => {
      if (this._barImageGeneration === generation) this._barImageLoading = false;
    });
    this._assets = task;
    void task.catch(() => {});
    return task;
  }

  disposeImageResources() {
    if (!this._barImageResources) return;
    this._barImageGeneration++;
    this._barImageLoading = false;
    this.imgs = undefined;
    this._gf = undefined;
    this._barImageResources.close();
  }

  _loadMinimapImage(size) {
    const world = this.app.world;
    const url = world?.definition.assets.minimap?.[size];
    if (!url) return Promise.reject(new Error(`missing compiled minimap ${size}`));
    return loadImage(url).then((image) => {
      if (this.app.world !== world) throw new Error("stale minimap world");
      return image;
    });
  }

  // ── 金框 + 云纹窗 (与 startmenu prompt 同款, 供右侧面板用) ──
  get _panelFrame() {
    return { hasTiles: Boolean(this._gf), drawWindow: (...args) => this._drawWindow(...args) };
  }

  _frame(ctx, ox, oy, wTiles, hTiles) {
    this._barImageResources?.assertCurrent();
    const { sq, col, cap } = this._gf;
    const x = ox,
      y = oy,
      w = wTiles * 16,
      h = hTiles * 16;
    for (const by of [y, y + h - 8])
      for (let px = 8; px < w - 8; px += 8) ctx.drawImage(sq, x + px, by);
    for (const cx of [x, x + w - 8]) {
      ctx.drawImage(cap, cx, y);
      for (let by = y + 8; by < y + h - 8; by += 8) ctx.drawImage(col, cx, by);
      ctx.drawImage(cap, cx, y + h - 8);
    }
  }

  _cloud(ctx, x, y, w, h) {
    this._barImageResources?.assertCurrent();
    ctx.fillStyle = ctx.createPattern(this._gf.cloud, "repeat");
    ctx.fillRect(x, y, w, h);
  }

  // ── 通用窗口构造：金框 + 可选背景（1黑 / 2米黄 / 3云纹）──
  _drawWindow(ctx, ox, oy, wTiles, hTiles, bgStyle = "cloud") {
    this._frame(ctx, ox, oy, wTiles, hTiles);
    const cx = ox + 8,
      cy = oy + 8,
      cw = (wTiles - 1) * 16,
      ch = (hTiles - 1) * 16;
    if (bgStyle === "black") {
      ctx.fillStyle = "#000000";
      ctx.fillRect(cx, cy, cw, ch);
    } else if (bgStyle === "beige") {
      ctx.fillStyle = BEIGE;
      ctx.fillRect(cx, cy, cw, ch);
    } else {
      this._cloud(ctx, cx, cy, cw, ch);
    }
    return { x: cx, y: cy, w: cw, h: ch };
  }

  // ── canvas 列表弹窗 (米黄底 + 黑表头 + 黑字，右键关闭) ──
  openListDialog(opt) {
    this.settingsOpen = false;
    this.cityInspection.discardCard();
    if (!this.listDialog) {
      this.app.hud.dialogCount = (this.app.hud.dialogCount ?? 0) + 1;
    }
    this.listDialog = createListDialog(opt);
    this.layout();
    this._recalcListDialog();
    this.app.view.draw();
  }

  _sortListDialog(column) {
    return sortListDialog(this.listDialog, column);
  }

  _clickListDialog(px, py, btn) {
    const d = this.listDialog;
    const action = listClickAction(d, px, py, btn);
    if (!action) return true;
    if (action.type === 'sort') {
      if (this._sortListDialog(action.column)) {
        clickSfx();
        this.app.view.draw();
      }
    } else {
      clickSfx();
      if (action.type === 'scroll') {
        d.scroll = action.scroll;
        this.app.view.draw();
      } else if (action.type === 'cell') {
        d.onPickCell(action.ri, action.ci);
      } else {
        d.selectedRow = action.ri;
        d.onPick(action.ri);
      }
    }
    return true;
  }

  closeListDialog(force = false) {
    if (!this.listDialog) return;
    const cancelCb = force ? null : this.listDialog.onCancel;
    this.closeGeneralCard();
    this.formation.close();
    this.listDialog = null;
    if (cancelCb) {
      cancelCb();
    }
    this.viewingLegion = null;
    this._legionListSourceCity = null;
    this.selectedSubmenu = null; // 取消子菜单被选项，恢复未选中状态
    this.app.hud.dialogCount = Math.max(0, (this.app.hud.dialogCount ?? 1) - 1);
    this.syncClock(); // 开始计时
    if (this.app?.view) this.app.view.selectedCity = null;
    this.app.view.draw();
  }

  _recalcListDialog() {
    const d = this.listDialog;
    if (!d) return;
    layoutListDialog(d, this.bx, this.submenuOpen);
    if (this.formationDialog) this.formation.alignToList(d);
  }

  _hitListDialog(px, py) {
    return hitListDialog(this.listDialog, px, py);
  }

  _drawListDialog(ctx) {
    drawListDialog(ctx, this.listDialog, this._panelFrame, this.imgs?.messageNpc);
  }

  // ── 左下角据点信息弹窗（黑底 + 金框 + 城市图） ──
  get cityCard() { return this.cityInspection.card; }
  get choiceDialog() { return this.cityInspection.choice; }
  showCityCard(city) { this.cityInspection.showCityCard(city); }
  closeCityCard() { this.cityInspection.closeCityCard(); }
  closeChoiceDialog() { this.cityInspection.closeChoiceDialog(); }

  /** 军团信息弹窗（ beige 列表，scrollbar: right，10行原版规格）
   *  大地图点击据点/军团入口：
   *  - 我方据点：点击军团进入行军目标指示，命令完成后返回本列表。
   *  - 非我方据点：点击军团在右侧显示查看面板，列表保持选中，右键返回列表。
   */
  showLegionCard(target) {
    this.closeCityCard();
    this.closeChoiceDialog();
    this.viewingLegion = null;
    this._legionListSourceCity = null;
    const sc = this.app.scenario;
    if (!sc) return;

    let targetCity = null;
    let legions = [];

    // 如果传入的是据点
    if (target && sc.cities.includes(target)) {
      targetCity = target;
      legions = sc.legions.filter(
        (L) =>
          !L.dead &&
          L._active !== false &&
          L.faction != null &&
          L.x === target.x &&
          L.y === target.y,
      );
    } else if (target && target.leader != null) {
      // 传入的是军团
      const L = target;
      targetCity = sc.cities.find((c) => c.x === L.x && c.y === L.y) || null;
      legions = sc.legions.filter(
        (l) =>
          !l.dead &&
          l._active !== false &&
          l.faction != null &&
          l.x === L.x &&
          l.y === L.y,
      );
      if (!legions.includes(L)) legions.unshift(L);
    }

    if (targetCity && this.app?.view) {
      this.app.view.selectedCity = targetCity;
    }
    this._legionListSourceCity = targetCity;

    const me = cmd.playerFaction(sc);
    const isPlayerCity = targetCity && me && targetCity.faction === me.idx;

    const list = legionRoster(sc, legions, isPlayerCity ? "請選擇進行行軍指示之軍團。" : "請選擇要查看之軍團。");
    this.openListDialog({
      ...list,
      onPick: (ri) => {
        const row = list.rows[ri];
        const L = row?._legion;
        if (!L) return;
        if (L.faction === me?.idx) {
          // 我方军团：进入行军目标指示
          this.march.begin(L, targetCity);
        } else {
          // 非我方军团：右侧查看面板 + 列表选中 + 底部提示
          this.viewingLegion = L;
          if (this.listDialog) this.listDialog.selectedRow = ri;
          this.syncClock();
          this.app.view.draw();
        }
      },
      onCancel: () => {
        this.viewingLegion = null;
        this._legionListSourceCity = null;
        if (this.app?.view) this.app.view.selectedCity = null;
        this.syncClock();
        this.app.view.draw();
      },
    });
    this.syncClock();
  }

  closeLegionCard() {
    this.viewingLegion = null;
    this._legionListSourceCity = null;
    this.closeListDialog();
  }

  /** 军师子菜单「軍團」: 展开二级菜单 (位置確認 / 行軍指示) */
  showLegionMenu() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.closeProposalAudience();
    this.closeMarchingOrder();
    this.selectedSubmenu = 4;
    this.syncClock();

    const cellW = 78;
    const btnX = this.bx + 8 + 4 * cellW;
    const wTiles = 7;
    const hTiles = 4;
    const ox = Math.round(btnX + (cellW - wTiles * 16) / 2);
    const oy = 72;

    this.legionMenu = {
      ox,
      oy,
      wTiles,
      hTiles,
      items: ["位置確認", "行軍指示"],
      hover: -1,
    };
    this.app.view.draw();
  }

  closeLegionMenu() {
    if (!this.legionMenu) return;
    this.legionMenu = null;
    this.app.view.draw();
  }

  /** 「位置確認」: 列出我方军团，点击居中到军团位置 (KI.EXE 0x62A4 & 0x716D) */
  showLegionLocate() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.closeProposalAudience();
    this.closeMarchingOrder();
    this.selectedSubmenu = 4; // 軍團
    this.syncClock();

    const sc = this.app.scenario;
    const me = cmd.playerFaction(sc);
    if (!sc || !me) return;

    const myLegions = (sc.legions ?? []).filter(
      (L) => !L.dead && L._active !== false && L.faction === me.idx,
    );

    const list = legionRoster(sc, myLegions, "將游標移動至軍團的現在位置。");
    this.openListDialog({
      ...list,
      onPick: (ri) => {
        const row = list.rows[ri];
        const L = row?._legion;
        if (!L) return;
        this.closeListDialog(true);

        const view = this.app.view;
        const curCity = row._curCity;
        let wxp, wyp;
        if (curCity) {
          [wxp, wyp] = view.cityPixel(curCity);
          view.selectedCity = null;
        } else {
          const t = this.app.clock?.dayProgress?.() ?? 1;
          const pos = view.getLegionRenderPos(L, t);
          wxp = pos.wxp;
          wyp = pos.wyp;
          view.selectedCity = null;
        }

        view.cam.x = innerWidth / 2 - wxp;
        view.cam.y = innerHeight / 2 - wyp;
        view.clampCam();

        this.selectedSubmenu = null;
        this.syncClock();
        this.app.view.draw();
      },
      onCancel: () => {
        this.selectedSubmenu = null;
        this.syncClock();
        this.app.view.draw();
      },
    });
  }

  /** 「行軍指示」: 列出我方军团并进入目标据点指示模式 (KI.EXE 0x62D2 & 0x7F90) */
  showLegionMarchOrders() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.closeProposalAudience();
    this.closeMarchingOrder();
    this.selectedSubmenu = 4; // 軍團
    this.syncClock();

    const sc = this.app.scenario;
    const me = cmd.playerFaction(sc);
    if (!sc || !me) return;

    const myLegions = (sc.legions ?? []).filter(
      (L) => !L.dead && L._active !== false && L.faction === me.idx,
    );

    const list = legionRoster(sc, myLegions, "請選擇進行行軍指示之軍團。");
    this.openListDialog({
      ...list,
      onPick: (ri) => {
        const row = list.rows[ri];
        const L = row?._legion;
        if (!L) return;

        // 进入目标据点指示模式 (大地图可平移拖拽，右侧显示军团详细面板，底部提示 Talk 3)
        this.selectedSubmenu = 4;
        this.march.begin(L);
      },
      onCancel: () => {
        this.selectedSubmenu = null;
        this.syncClock();
        this.app.view.draw();
      },
    });
  }

  get marchingOrder() { return this.march.order; }
  get orderChoiceMenu() { return this.march.menu; }
  closeMarchingOrder() { this.march.close(); }

  /** 羽扇关闭与右键回退共用：清理军师菜单的全部子孙/选择，不重开列表。 */
  resetAdvisorDescendants() {
    this.closeProposalAudience?.();
    this.closeAdviceMenu?.();
    this.closeLegionMenu?.();
    this.closeMarchingOrder?.();
    this.closeBaseMenu?.();
    this.closePersonnelMenu?.();
    this.keypad.close();
    this.finance.close();
    this.formation.close();
    this.closeGeneralCard?.();
    this.closeListDialog?.(true);
    this.closeChoiceDialog?.();
    this.closeCityCard?.();
    this.viewingLegion = null;
    this._legionListSourceCity = null;
    this.selectedSubmenu = null;
    if (this.app?.view) this.app.view.selectedCity = null;
    const doc = globalThis.document;
    for (const el of doc?.querySelectorAll?.(".panel") ?? []) {
      if (el.id && el.style.display !== "none") el.remove();
    }
    this.syncClock();
    this.app.view.draw();
  }

  assignMarchOrder(legion, targetCity, delegated) {
    return assignPlayerMarch(this.app.scenario, legion, targetCity, delegated);
  }

  /** 获取军团 6 队编制信息 */
  _getLegionUnits(legion) {
    if (Array.isArray(legion.units) && legion.units.length === 6) {
      return legion.units;
    }
    const tot = (legion.troops ?? 0) * 10;
    const per = Math.floor(tot / 6);
    const rem = tot % 6;
    const units = DEFAULT_LEGION_UNIT_TYPES.map((type, idx) => ({
      name: ["主將", "前鋒", "左翼", "右翼", "左備", "右備"][idx],
      type,
      troops: per + (idx < rem ? 1 : 0),
    }));
    legion.units = units;
    return units;
  }

  /**
   * 玩家在首都外选择「解體」时，原版状态11必须先返首都；抵达后的
   * 0x44D6/aiTick 才归还兵员并清除军团，不能在当前据点瞬间删除。
   */
  _orderDisbandAtCapital(legion, capital) {
    return orderDisbandAtCapital(this.app, legion, capital);
  }

  /** 军团解体: 将兵力全额返还势力预备兵池 (KI.EXE 0x463E & 0x4717) */
  _disbandLegion(legion) {
    const sc = this.app.scenario;
    const me = cmd.playerFaction(sc);
    if (!me || !legion) return;

    const units = this._getLegionUnits(legion);
    for (const u of units) {
      const count = u.troops || 0;
      const poolAdd = Math.floor(count / 10);
      const reserveField = LEGION_RESERVE_FIELD_BY_TYPE[u.type];
      if (reserveField) me[reserveField] = (me[reserveField] ?? 0) + poolAdd;
    }

    const gen = sc.generals?.find((g) => g.name === legion.leader);
    if (gen) {
      gen.status = 0;
      gen.is_monarch = false;
    }
    const monarch = sc.monarchOf(me);
    if (monarch && monarch.name === legion.leader) {
      monarch.status = 0;
      monarch.is_monarch = false;
    }

    legion.dead = true;
    sc.legions = sc.legions.filter((l) => !l.dead && l !== legion);

    this.app.hud?.flashEvent?.(
      `「${legion.leader}」軍團已解體，兵員轉為預備兵。`,
    );
    this.app.hud?.refreshInfo?.();
  }

  /** 绘制行军指示/军团查看全套 UI (右侧军团详细信息面板 + 底部 NPC 提示窗口) */
  _drawMarchingOrder(ctx) {
    const m = this.marchingOrder;
    const v = this.viewingLegion;
    const legion = m?.legion ?? v;
    if (!legion) return;

    // 1. 绘制右侧 14×13 tiles 军团详细信息面板
    this._drawLegionDetailPanel(ctx, legion);

    // 2. 绘制底部 NPC 提示窗口
    let promptText;
    if (v) {
      promptText = "以滑鼠的右鍵回復。";
    } else if (m.step === "choose_order" && m.targetCity) {
      promptText = `向${m.targetCity.name.trim()}移動下。請下達戰鬥指示。`;
    } else {
      promptText = "請指示行軍目標之據點。";
    }
    this._drawBottomPromptWindow(ctx, promptText);
  }

  /** 绘制军团详细信息面板 (14×15 tiles = 224×240, KI.EXE 0x807B & 0x812A) */
  _drawLegionDetailPanel(ctx, legion) {
    if (!legion) return;
    const sc = this.app.scenario;
    if (!sc) return;

    const res = this.panelRect("res");
    const pw = res?.w ?? this.panelRect("mini")?.w ?? 256;
    const ph = 224;
    const px = res ? res.x : innerWidth - pw + 4;
    const targetY = res ? res.y + res.h + 8 : 36;
    let py = targetY;
    if (targetY + ph > innerHeight - 8) {
      py = res ? res.y : 36;
    }

    if (this._gf) {
      this._drawWindow(ctx, px - 8, py - 8, pw / 16, ph / 16, "cloud");
    } else {
      ctx.fillStyle = NAVY;
      ctx.fillRect(px, py, pw, ph);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.strokeRect(px + 1, py + 1, pw - 2, ph - 2);
    }
    const x = px;
    const y = py;

    // 使用军团所属势力信息；若无法确定（如查看非玩家军团），使用军团.faction
    const legionFaction =
      legion.faction == null
        ? cmd.playerFaction(sc)
        : sc.factions.find((f) => f.idx === legion.faction);
    const gen = Number.isInteger(legion.generalIdx)
      ? sc.generals?.find((g) => g.idx === legion.generalIdx)
      : sc.generals?.find((g) => g.name === legion.leader);
    const monarch = legionFaction ? sc.monarchOf(legionFaction) : null;
    const isMonarch = legion.is_monarch || gen?.name === monarch?.name;

    // 1. 头像 64x64
    const world = this.app.world;
    const portraitKey = portraitURL(gen ?? monarch, world);
    if (this._legionPortraitKey !== portraitKey) {
      this._legionPortraitKey = portraitKey;
      this._legionPortraitImg = null;
      loadImage(portraitKey)
        .then((img) => {
          if (this.app.scenario !== sc || this.app.world !== world || this._legionPortraitKey !== portraitKey) return;
          this._legionPortraitImg = img;
          this.app.view.draw();
        })
        .catch(() => {});
    }
    const avatarY = y + 14;
    if (this._legionPortraitImg) {
      ctx.drawImage(
        this._legionPortraitImg,
        0,
        0,
        128,
        128,
        x + 8,
        avatarY,
        64,
        64,
      );
    } else {
      ctx.fillStyle = "#000000";
      ctx.fillRect(x + 8, avatarY, 64, 64);
    }

    // 2. 右侧信息: 將軍/君主, 首都, 總兵力, 士氣值
    const cap = legionFaction ? sc.city(legionFaction.capital) : null;
    ctx.font = FONT;
    ctx.textBaseline = "top";
    const infoRows = [
      [isMonarch ? "君主" : "將軍", legion.leader || "？", false],
      ["首都", cap?.name?.trim() ?? "無", false],
      ["總兵力", `${(legion.troops ?? 0) * 10}`, true],
      ["士氣值", `${legion.morale ?? 200}`, true],
    ];

    infoRows.forEach(([label, val, isNum], i) => {
      const iy = y + 14 + i * 16;
      ctx.fillStyle = CREAM;
      ctx.fillText(label, x + 76, iy);
      ctx.fillStyle = "#ffffff";
      if (isNum) {
        ctx.font = DIN;
        ctx.fillText(val, x + 150, iy);
        ctx.font = FONT;
      } else {
        ctx.fillText(val, x + 150, iy);
      }
    });

    // 竖直分隔白线
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x + 142.5, y + 12);
    ctx.lineTo(x + 142.5, y + 80);
    ctx.stroke();

    // 3. 下方 6 队编制
    ctx.fillStyle = "#000000";
    ctx.fillRect(x + 8, y + 86, pw - 32, 120);

    const unitNames = ["主將", "前鋒", "左翼", "右翼", "左備", "右備"];
    const units = this._getLegionUnits(legion);
    const { cav, arc, inf } = this.imgs;
    const typeImgs = [null, cav, arc, inf]; // 原始码：1=騎兵, 2=弓兵, 3=步兵

    units.forEach((u, i) => {
      const uy = y + 90 + i * 18;
      ctx.fillStyle = CREAM;
      ctx.fillText(unitNames[i] || "隊伍", x + 16, uy);

      const rx = x + 95;
      const ry = uy + 1;
      const rw = 22;
      const rh = 14;
      ctx.fillStyle = "#d00000";
      ctx.fillRect(rx, ry, rw, rh);
      const img = typeImgs[u.type ?? 0];
      if (img) {
        ctx.drawImage(img, rx, ry, rw, rh);
      }

      ctx.font = DIN;
      ctx.fillStyle = "#ffffff";
      const s = `${u.troops ?? 0}`;
      ctx.fillText(s, x + pw - 28 - ctx.measureText(s).width, uy);
      ctx.font = FONT;
    });
  }

  _hitLegionDetailPanel(px, py) {
    if (!this.marchingOrder && !this.viewingLegion) return false;
    const res = this.panelRect("res");
    const pw = res?.w ?? this.panelRect("mini")?.w ?? 256;
    const ph = 224;
    const px0 = res ? res.x : innerWidth - pw + 4;
    const targetY = res ? res.y + res.h + 8 : 36;
    let py0 = targetY;
    if (targetY + ph > innerHeight - 8) {
      py0 = res ? res.y : 36;
    }
    return px >= px0 - 8 && px < px0 - 8 + pw && py >= py0 - 8 && py < py0 - 8 + ph;
  }

  /** 绘制底部统一规格信息提示窗口 (480×80, 30×5 tiles, 黑底金框 + NPC 头像 + 白字折行) */
  _drawBottomPromptWindow(ctx, rawText) {
    if (!this.imgs?.messageNpc) return;
    const fw = 480;
    const fh = 64;
    const fx = Math.round((innerWidth - fw) / 2);
    const fy = innerHeight - (fh + 16) - 24; // 底部留 24px 间距
    const ftw = Math.ceil((fw + 16) / 16);
    const fth = Math.ceil((fh + 16) / 16);
    const { x, y } = this._drawWindow(ctx, fx, fy, ftw, fth, "black");
    const ph = 64;
    ctx.drawImage(this.imgs.messageNpc, x, y, ph, ph);
    ctx.font = FONT;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff";
    const tx = x + ph + 14;
    const maxTextW = Math.max(40, (ftw - 1) * 16 - ph - 28);

    const lines = [];
    for (const paragraph of String(rawText ?? "").split("\n")) {
      if (!paragraph) {
        lines.push("");
        continue;
      }
      let cur = "";
      for (const char of paragraph) {
        if (ctx.measureText(cur + char).width > maxTextW) {
          lines.push(cur);
          cur = char;
        } else {
          cur += char;
        }
      }
      if (cur) lines.push(cur);
    }

    const lineH = 18;
    const totalH = lines.length * lineH;
    const textStartY = y + Math.max(0, Math.floor((ph - totalH) / 2));
    lines.forEach((line, li) => {
      ctx.fillText(line, tx, textStartY + li * lineH);
    });
  }

  _hitBottomPromptWindow(px, py) {
    if (!this.marchingOrder) return false;
    const fw = 480;
    const fh = 64;
    const fx = Math.round((innerWidth - fw) / 2);
    const fy = innerHeight - (fh + 16) - 24;
    return px >= fx - 8 && px < fx + fw + 8 && py >= fy - 8 && py < fy + fh + 8;
  }

  /** 军师子菜单「據點」二级下拉菜单 (首都確認 / 據點一覽) */
  showBaseMenu() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.selectedSubmenu = 5;
    this.syncClock();

    const cellW = 78;
    const btnX = this.bx + 8 + 5 * cellW;
    const wTiles = 7;
    const hTiles = 4;
    const ox = Math.round(btnX + (cellW - wTiles * 16) / 2);
    const oy = 72;

    this.baseMenu = {
      ox,
      oy,
      wTiles,
      hTiles,
      items: ["首都確認", "據點一覽"],
      hover: -1,
    };
    this.app.view.draw();
  }

  closeBaseMenu() {
    if (!this.baseMenu) return;
    this.baseMenu = null;
    this.app.view.draw();
  }

  /** 军师子菜单「人事」二级下拉菜单 (內政官任命 / 內政官解任 / 外交官任命 / 外交官解任) */
  showPersonnelMenu() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.selectedSubmenu = 1;
    this.syncClock();

    const cellW = 78;
    const btnX = this.bx + 8 + 1 * cellW;
    const wTiles = 8;
    const hTiles = 6;
    const ox = Math.round(btnX - 22);
    const oy = 72;

    this.personnelMenu = {
      ox,
      oy,
      wTiles,
      hTiles,
      items: ["內政官任命", "內政官解任", "外交官任命", "外交官解任"],
      hover: -1,
    };
    this.app.view.draw();
  }

  closePersonnelMenu() {
    if (!this.personnelMenu) return;
    this.personnelMenu = null;
    this.app.view.draw();
  }

  /** 军师子菜单「進言」二级下拉菜单 (敵對提案 / 停戰提案 / 請求協助 / 遷都 / 請求君主出陣) */
  async showAdviceMenu() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeProposalAudience();
    this.selectedSubmenu = 0;
    this.syncClock();

    // 622B→87FF selects the player's monarch; 622E tests G17 before
    // 624A opens any of the five proposals. No legion location test.
    const sc = this.app.scenario;
    const monarch = sc.monarchOf(cmd.playerFaction(sc));
    if (monarch.status !== 0) {
      this.closeAdviceMenu();
      const generation = this._scenarioUiGeneration;
      const lines = await formatTalkTokens(64);
      if (this.selectedSubmenu !== 0) return;
      return this.showNpcMessageDialog({ lines, generation, onClose: () => {
        this.selectedSubmenu = null;
        this.syncClock();
        this.app.view.draw();
      } });
    }

    const btnX = this.bx + 8;
    const wTiles = 8;
    const hTiles = 7;
    const ox = Math.round(btnX - 22);
    const oy = 72;

    this.adviceMenu = {
      ox,
      oy,
      wTiles,
      hTiles,
      items: ["敵對提案", "停戰提案", "請求協助", "遷都", "請求君主出陣"],
      hover: -1,
    };
    this.app.view.draw();
  }

  closeAdviceMenu() {
    if (!this.adviceMenu) return;
    this.adviceMenu = null;
    this.app.view.draw();
  }

  /**
   * 0x30CB/0x3119：提案判定的关系字节。native 场景读 24×24 原始矩阵；
   * 否则 v1 镜像（v1 场景非 native 权威，仅作显示/近似输入）。
   */
  _proposalRelationByte(sc, a, b, at) {
    if (hasNativeDiplomacyMatrix(sc)) return nativeDiplomacyAt(sc, a, b, at);
    return relation(sc, a, b) & 0xff;
  }

  /**
   * 提案入口门（停战/协助专用）：6605/676F 事件环查重（type6→TALK73、
   * type7→TALK74，304E 任意参数在途即拒）先于外交官门（目标diplomat_idx
   * ==null→TALK55，\3=目标君主名）。敌对提案无此门（v1 dist实证：
   * showHostileProposalFactions onPick直进audience；用户m2895一致），
   * 故showHostileProposalAudience不调用本函数。返回 true=已拒绝。
   */
  async _proposalEntryGate(sc, me, target, dupType, dupTalk, dupName) {
    let talk = null;
    let name = "";
    if (dupType != null && hasPendingStrategicEvent(sc, dupType)) {
      talk = dupTalk;
      name = dupName ?? "";
    } else if (target?.diplomat_idx == null) {
      talk = 55; // 0x65EF：CX=0x37。\3=目标君主名（hydrated faction.monarch）。
      name = (target?.monarch ?? "").trim();
    }
    if (talk == null) return false;
    warnSfx();
    const lines = await formatTalkTokens(talk, name, "");
    await this.showNpcMessageDialog({ lines, autoClose: 3000 });
    this.selectedSubmenu = null;
    this.syncClock();
    this.app.view.draw();
    return true;
  }

  /** 敌对提案进言对话系统 (100% 逆向复刻 KI.EXE 0x6475, 0x3830, 0x3B5A, 0x3BA9, 0x3C1E) */
  async showHostileProposalAudience(targetFaction) {
    const request = (this._proposalRequest = {});
    this.closeCityCard();
    this.closeListDialog(true);
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.selectedSubmenu = 0;
    this.syncClock();

    const sc = this.app.scenario;
    const p = await prepareHostileProposal(this.app, targetFaction, this._proposalRelationByte);

    if (!p || this._proposalRequest !== request || this.app.scenario !== sc || this.selectedSubmenu !== 0) return;
    this.proposalAudience = this._audienceWithMusic(p);

    this.app.view.draw();

    // 延时 3 秒自动进入军师进言，或玩家点击左键立即进入
    this._setProposalTimer(3000, async () => {
      await this._advanceToAdvisorPropose();
    });
  }

  /** 停战提案进言对话系统 (100% 逆向复刻 KI.EXE 0x64F1, 0x6577, 0x3830, 0x3B5A, 0x3BA9, 0x3C1E) */
  async showTruceProposalAudience(targetFaction) {
    const request = (this._proposalRequest = {});
    this.closeCityCard();
    this.closeListDialog(true);
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.selectedSubmenu = 0;
    this.syncClock();

    const sc = this.app.scenario;
    const me = cmd.playerFaction(sc);
    if (!me || !targetFaction) return;
    // 0x64F1 入口校验：0x6605 环查重(type6→TALK73)先于 0x65EF 外交官门（查目标侧）。
    if (
      await this._proposalEntryGate(
        sc,
        me,
        targetFaction,
        6,
        73,
        (targetFaction.monarch ?? "").trim(),
      )
    )
      return;

    const p = await prepareTruceProposal(sc, me, targetFaction, this.app, this._proposalRelationByte);
    if (this._proposalRequest !== request || this.app.scenario !== sc || this.selectedSubmenu !== 0) return;
    this.proposalAudience = this._audienceWithMusic(p);

    this.app.view.draw();

    // 延时 3 秒自动进入军师进言，或玩家点击左键立即进入
    this._setProposalTimer(3000, async () => {
      await this._advanceToAdvisorPropose();
    });
  }

  /** 请求协助进言对话系统 (100% 逆向复刻 KI.EXE 0x6623, 0x66D9, 0x6695, 0x301C) */
  async showAssistanceProposalAudience(allyFaction, targetFaction) {
    const request = (this._proposalRequest = {});
    this.closeCityCard();
    this.closeListDialog(true);
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.selectedSubmenu = 0;
    this.syncClock();

    const sc = this.app.scenario;
    const me = cmd.playerFaction(sc);
    if (!me || !allyFaction || !targetFaction) return;
    // 0x6623 入口校验：0x676F 环查重(type7→TALK74)先于 0x65EF 外交官门（查协助方R侧）。
    if (
      await this._proposalEntryGate(
        sc,
        me,
        allyFaction,
        7,
        74,
        (allyFaction.monarch ?? "").trim(),
      )
    )
      return;

    const p = await prepareAssistanceProposal(sc, me, allyFaction, targetFaction, this.app, this._proposalRelationByte);
    if (
      this._proposalRequest !== request ||
      this.app.scenario !== sc ||
      this.selectedSubmenu !== 0
    )
      return;
    this.proposalAudience = this._audienceWithMusic(p);

    this.app.view.draw();

    this._setProposalTimer(3000, async () => {
      await this._advanceToAdvisorPropose();
    });
  }

  showRelocateCapitalAudience(targetCity) {
    return this._openRoyalProposal('relocate', targetCity);
  }

  showMonarchDeployAudience() {
    return this._openRoyalProposal('monarch_deploy');
  }

  async _openRoyalProposal(type, targetCity) {
    const request = (this._proposalRequest = {});
    this.closeCityCard();
    this.closeListDialog(true);
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.closeBaseMenu();
    this.closePersonnelMenu();
    this.closeAdviceMenu();
    this.selectedSubmenu = 0;
    this.syncClock();

    const sc = this.app.scenario;
    const p = await prepareRoyalProposal(this.app, type, targetCity);
    if (!p || this._proposalRequest !== request || this.app.scenario !== sc || this.selectedSubmenu !== 0) return;
    this.proposalAudience = this._audienceWithMusic(p);
    this.app.view.draw();
    const schedule = action => this._setProposalTimer(3000, action);
    const finish = (city, selected = null) => {
      this.closeProposalAudience();
      if (city) {
        const view = this.app.view;
        const [wxp, wyp] = view.cityPixel(city);
        view.cam.x = innerWidth / 2 - wxp;
        view.cam.y = innerHeight / 2 - wyp;
        view.clampCam();
        this.showCityCard(city);
      }
      this.selectedSubmenu = selected;
      this.syncClock();
      this.app.view.draw();
    };
    schedule(() => presentRoyalAdvice(this.app, p, schedule, finish));
  }

  _audienceWithMusic(audience) {
    this.app.score?.beginAudience(audience);
    return audience;
  }

  _proposalTiming() {
    const release = () => {
      this.selectedSubmenu = null;
      this.syncClock();
      this.app.view.draw();
    };
    return {
      schedule: (ms, action) => this._setProposalTimer(ms, action),
      finish: () => { this.closeProposalAudience(); release(); },
      finishWithNotice: async (getLines) => {
        this.closeProposalAudience();
        const lines = await getLines();
        await this.showNpcMessageDialog({ lines, autoClose: 3000, onClose: release });
      },
    };
  }

  _setProposalTimer(ms, action) {
    if (!this.proposalAudience) return;
    if (this.proposalAudience.timer) {
      clearTimeout(this.proposalAudience.timer);
    }
    this.proposalAudience.timerAction = action;
    this.proposalAudience.timer = setTimeout(() => {
      if (this.proposalAudience) {
        this.proposalAudience.timer = null;
        action();
      }
    }, ms);
  }

  async _advanceToAdvisorPropose() {
    const p = this.proposalAudience;
    if (!p) return;
    p.step = "advisor_propose";
    if (p.type === "truce") {
      p.advLines = await truceAdvisorLines(p);
    } else if (p.type === "assistance") {
      p.advLines = await assistanceAdvisorLines(p);
    } else if (p.type === "hostile") {
      p.advLines = await hostileAdvisorLines(p);
    }
    this.app.view.draw();

    this._setProposalTimer(3000, async () => {
      await this._advanceToMonarchReaction();
    });
  }

  async _advanceToMonarchReaction() {
    const p = this.proposalAudience;
    if (!p) return;
    if (p.type === "hostile") return reactToHostileProposal(this.app, p, this._proposalTiming());
    if (p.type === "truce") return reactToTruceProposal(this.app, p, this._proposalTiming());
    if (p.type === "assistance") return reactToAssistanceProposal(this.app, p, this._proposalTiming());
  }

  async _selectProposalReason(ri) {
    const p = this.proposalAudience;
    if (!p) return;

    p.step = "reason_speak";
    if (p.type === "truce") {
      p.advLines = await truceAdvisorLines(p, ri);
    } else if (p.type === "assistance") {
      p.advLines = await assistanceAdvisorLines(p, ri);
    } else if (p.type === "hostile") {
      p.advLines = await hostileAdvisorLines(p, ri);
    }
    this.app.view.draw();

    this._setProposalTimer(1500, async () => {
      await this._evaluateProposalReason(ri);
    });
  }

  async _evaluateProposalReason(ri) {
    const p = this.proposalAudience;
    if (!p) return;
    if (p.type === "hostile") return evaluateHostileReason(this.app, p, ri, this._proposalTiming());
    if (p.type === "truce") return evaluateTruceReason(this.app, p, ri, this._proposalTiming());
    if (p.type === "assistance") return evaluateAssistanceReason(this.app, p, ri, this._proposalTiming());
  }

  showTruceNegotiationResult({ targetFaction, envoyName }) {
    return this._showEnvoyReport({ kind: 'truce', recipientFaction: targetFaction, envoyName });
  }

  showAssistanceNegotiationResult({ allyFaction, targetFaction, envoyName }) {
    return this._showEnvoyReport({ kind: 'assistance', recipientFaction: allyFaction, targetFaction, envoyName });
  }

  _showEnvoyReport(report) {
    return showEnvoyReport(this.app, report, {
      showCard: options => this.showNpcMessageDialog(options),
      syncClock: () => this.syncClock(),
    });
  }

  async _showIncomingDiplomacyRequest(message) {
    const generation = message.generation ?? this._scenarioUiGeneration;
    const p = await prepareIncomingAudience(this.app, message);
    if (!p || generation !== this._scenarioUiGeneration) return false;
    this._proposalRequest = null;
    p.advImg = this.imgs?.messageNpc ?? null;
    this.proposalAudience = p;
    this.app.score?.beginAudience(this.proposalAudience);
    this.syncClock();
    this.app.view.draw();
    return true;
  }

  /** 0x3220/0x3262：入站外交与其它战略模态共用FIFO。 */
  enqueueIncomingDiplomacyRequest(payload) {
    if (!payload?.requesterFaction || !payload?.result) return;
    this.strategicMessages.enqueue({ ...payload, audienceType: payload.type, type: 'incoming-diplomacy' });
  }

  _finishIncomingDiplomacy(choice, amount = 0) {
    const p = this.proposalAudience;
    if (!isIncomingAudience(p)) return;
    return answerIncomingAudience(this.app, p, choice, amount, () => {
      this._setProposalTimer(3000, () => this._closeIncomingDiplomacy());
      this.app.view.draw();
    });
  }

  _closeIncomingDiplomacy() {
    const commit = this.proposalAudience?.incomingCommit;
    try {
      commit?.();
    } finally {
      this.closeProposalAudience();
      this.strategicMessages.complete(() => {
        this.app.hud?.refreshInfo?.();
        this.app.hud?.buildLegend?.();
      });
    }
  }


  closeProposalAudience() {
    this._proposalRequest = null;
    if (!this.proposalAudience) return;
    const p = this.proposalAudience;
    abandonBudgetAudience(p);
    this.app.score?.endAudience(this.proposalAudience);
    if (this.proposalAudience.timer) {
      clearTimeout(this.proposalAudience.timer);
    }
    this.proposalAudience = null;
    this.app.view.draw();
    // 采纳时排入的后继对白（如敌对接受的 3526 宣战 TALK，其 onClose 才是提交）
    // 在 audience 存续期间被 _canShowStrategicMessage 拦下；关闭时补一次 drain
    // （同 _closeBudgetAudience 尾段模式），否则提交无限期滞留队列。
    this._drainStrategicMessages();
  }

  /** 返回标题时丢弃旧剧本的异步对白/计时器，不执行其 onClose 状态回调。 */
  resetScenarioUi() {
    this.panelPositions = {};
    this._proposalRequest = null;
    this.app.score?.discardAudience();
    this._scenarioUiGeneration++;
    if (this.proposalAudience?.timer) {
      clearTimeout(this.proposalAudience.timer);
    }
    this.messageCard.discard();
    this.proposalAudience = null;
    this.exitPrompt.dialog = null;
    this.strategicMessages.reset();
    this._clockHoldRequested = true;
  }

  _hitProposalReasons(px, py) {
    const p = this.proposalAudience;
    if (
      !p ||
      ![
        "choose_reason",
        "envoy_budget_choice",
        "incoming_diplomacy_choice",
      ].includes(p.step) ||
      !p.reasonsRect
    )
      return -1;
    const { x, y, w, h, items } = p.reasonsRect;
    if (px >= x && px < x + w && py >= y && py < y + h) {
      const rowH = h / items.length;
      const i = Math.floor((py - y) / rowH);
      return i >= 0 && i < items.length ? i : -1;
    }
    return -1;
  }

  _clickProposalAudience(px, py, btn = 0) {
    const p = this.proposalAudience;
    if (!p) return false;
    if (isBudgetAudience(p)) {
      const row = btn === 0 && p.step === 'envoy_budget_choice' ? this._hitProposalReasons(px, py) : -1;
      return this.budget.click(p, btn, row, this.keypad, this.bx);
    }
    if (isIncomingAudience(p)) {
      const row = btn === 0 && p.step === 'incoming_diplomacy_choice' ? this._hitProposalReasons(px, py) : -1;
      return clickIncomingAudience(p, btn, row, {
        keypad: this.keypad, barX: this.bx,
        answer: (choice, amount) => this._finishIncomingDiplomacy(choice, amount),
        close: () => this._closeIncomingDiplomacy(),
      });
    }
    if (btn === 2) {
      clickSfx();
      // 最终结果框的右键与3秒自动关闭等价：先执行原版返回边界回调；
      // 其它阶段（有交互顺序，m2985/m2990）右键一律无效，不取消进言。
      if (p.step === "done" && p.timer) {
        clearTimeout(p.timer);
        p.timer = null;
        const action = p.timerAction;
        p.timerAction = null;
        action?.();
      }
      // 有交互顺序阶段右键无效：消费，不关闭、不恢复计时（m2985/m2990）。
      return true;
    }
    if (btn !== 0) return true;


    // 如果当前处于选择理由状态，优先检测点击理由项
    if (p.step === "choose_reason") {
      const ri = this._hitProposalReasons(px, py);
      if (ri >= 0) {
        clickSfx();
        this._selectProposalReason(ri);
        return true;
      }
      return true; // 处于选理由阶段时，点外面不快进
    }

    // 其它阶段（有等待计时器时）：左键点击任意位置立即触发下一步
    if (p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
      if (typeof p.timerAction === "function") {
        p.timerAction();
      }
      return true;
    }

    return true;
  }

  _drawProposalAudience(ctx) {
    drawProposalAudience(this._panelFrame, ctx, this.proposalAudience, this.imgs);
  }

  get generalCard() { return this.messageCard.card; }
  showGeneralCard(gen) { return this.messageCard.showDetail(gen); }
  showNpcMessageDialog(options) { return this.messageCard.showNpc(options); }
  showGeneralMessageDialog(gen, text, onClose, options) {
    return this.messageCard.showSpeech(gen, text, onClose, options);
  }
  closeGeneralCard() { this.messageCard.close(); }

  /** AI 宣战等战略通知：高优先模态关闭后按 FIFO 显示，3秒或右键关闭。 */
  enqueueStrategicMessage(message) {
    if (!message?.text) return;
    this.strategicMessages.enqueue(message);
  }

  /** 已确认TALK索引的战略通知；type10与规则事件共用格式化/FIFO。 */
  enqueueTalkMessage(message) {
    this.strategicMessages.enqueueTalk(message);
  }

  /** type10：SAVE尾部事件轮中的通用TALK通知。 */
  enqueueGenericTalkEvent(event) {
    if (!Number.isInteger(event?.talkIndex)) return;
    this.strategicMessages.enqueue({ type: 'talk-message', generic: true, ...event });
  }

  /** 0x5715 type-4：内政官按月回京申请治理预算。 */
  enqueueDomesticBudgetReport(report) {
    if (report?.cityIdx == null) return;
    this.strategicMessages.enqueue({ type: 'domestic-budget', ...report });
  }

  /** 0x578F type-5：外交官按月回京申请外交维持费。 */
  enqueueEnvoyBudgetReport(report) {
    if (report?.targetIdx == null) return;
    this.strategicMessages.enqueue({ type: 'envoy-budget', ...report });
  }

  async _showBudgetAudience(message, generation) {
    const audience = await this.budget.prepare(message);
    if (!audience || generation !== this._scenarioUiGeneration) return false;
    this.proposalAudience = audience;
    const reportShown = await this._showBudgetReportCard(audience, audience.monarchLines, generation);
    if (generation !== this._scenarioUiGeneration) return false;
    if (!reportShown) await this.budget.advance();
    else {
      this._setProposalTimer(3000, () => void this.budget.advance());
      this.syncClock();
    }
    return true;
  }

  async _showBudgetReportCard(audience, lines, generation) {
    const w = 480;
    const h = 80;
    const shown = await this.showNpcMessageDialog({
      lines,
      w,
      h,
      px: Math.round((innerWidth - w) / 2),
      py: Math.max(40, innerHeight - h - 24),
      autoClose: 0,
      generation,
    });
    if (shown && this.proposalAudience === audience && this.generalCard) {
      this.generalCard.budgetReportAudience = audience;
      return true;
    }
    return false;
  }

  _dismissBudgetReportCard(audience) {
    if (this.generalCard?.budgetReportAudience !== audience) return;
    this.messageCard.discard();
  }

  _closeBudgetAudience() {
    const p = this.proposalAudience;
    this._dismissBudgetReportCard(p);
    commitBudgetAudience(p);
    this.closeProposalAudience();
    this.strategicMessages.complete(() => this.app.hud?.refreshInfo?.());
  }

  _canShowStrategicMessage() {
    return !this._strategicMessageActive && this._messageSurfaceFree();
  }

  _messageSurfaceFree() {
    return !(
      this.generalCard ||
      this.app.battleView?.active ||
      this.app.engageTransition?.active ||
      this.systemModalOpen ||
      this.listDialog ||
      this.choiceDialog ||
      this.proposalAudience ||
      this.formationDialog ||
      this.financeDialog ||
      this.keypadDialog
    );
  }

  get _strategicMessageQueue() { return this.strategicMessages.pending; }
  get _strategicMessageActive() { return this.strategicMessages.active; }
  _drainStrategicMessages() { return this.strategicMessages.drain(); }

  async _showStrategicNotice(message, generation, finish) {
    const w = 480;
    const h = 80;
    const px = Math.round((innerWidth - w) / 2);
    const py = Math.max(40, innerHeight - h - 24);
    // 0x237E按受灾玩家城逐条执行0xCE7；等该FIFO条目真正可见时再响，
    // 避免同轮入队的多个城市把警告音并发叠在一起。
    if (message.sound === "warn") warnSfx();
    if (message.gen) {
      await this.showGeneralMessageDialog(message.gen, message.text, finish, {
        w,
        h,
        px,
        py,
        autoClose: 3000,
        generation,
      });
    } else {
      await this.showNpcMessageDialog({
        lines: message.lines ?? [message.text],
        w,
        h,
        px,
        py,
        autoClose: 3000,
        onClose: finish,
        generation,
      });
    }
  }

  get formationDialog() { return this.formation.dialog; }
  get formationQuote() { return this.formation.quote; }
  showFormationDialog(gen) { return this.formation.open(gen); }

  showFinanceDialog() {
    this.closeCityCard();
    this.closeListDialog();
    this.closeGeneralCard();
    this.closeChoiceDialog();
    this.formation.close();
    this.closeBaseMenu();
    this.keypad.close();

    this.selectedSubmenu = 2;
    this.syncClock();

    this.finance.open(this.bx);
  }

  get financeDialog() { return this.finance.dialog; }
  get keypadDialog() { return this.keypad.dialog; }

  resetFinanceDialogs() {
    // Title teardown: do not confirm, resume a conversation or redraw.
    this.finance.dialog = this.keypad.dialog = null;
  }

  wheel(px, py, dy) {
    this.layout();
    if (this.systemMenu.records.wheel(px, py, dy)) return true;
    if (!this.listDialog) return false;
    const d = this.listDialog;
    if (!this._hitListDialog(px, py)) return false;
    if (
      d.footer &&
      px >= d.fx &&
      px < d.fx + d.fw &&
      py >= d.fy &&
      py < d.fy + d.fh
    )
      return true;
    if (d.rows.length <= d.cap) return true;
    const step = 3;
    const ns = Math.max(
      0,
      Math.min(d.rows.length - d.cap, d.scroll + (dy > 0 ? step : -step)),
    );
    if (ns !== d.scroll) {
      d.scroll = ns;
      d.hover = -1;
      this.app.view.draw();
    }
    return true;
  }

  /** 面板几何 (窗口像素): 右侧两面板(小地图+资源)成列, 页面右缘对齐, 垂直居中 */
  layout() {
    const W = innerWidth;
    this.bx = Math.max(0, Math.round((W - 640) / 2));
    // MAP-EXT E6: minimap panel tracks the live world bounds, not the fixed origin.
    const def = this.app.world?.definition;
    const liveWorld = def && Number.isInteger(def.width) && Number.isInteger(def.height)
      ? { width: def.width, height: def.height, tileSize: def.tileSize ?? 16, minX: def.minX ?? 0, minY: def.minY ?? 0 }
      : MINIMAP_WORLD;
    this.panels = mapPanelLayout({ width: W, height: innerHeight,
      miniOpen: this.miniOpen, resOpen: this.resOpen, world: liveWorld, positions: this.panelPositions });

    if (this.financeDialog) {
      this.finance.layout(this.bx);
    }
  }

  movablePanelAt(px, py) {
    // System dialogs, advisor workflows and tactical input retain ownership.
    if (!this._canShowStrategicMessage() || this.app.endView?.active || this.app.victoryModal?.active ||
        this.selectedSubmenu != null || this.viewingLegion || this.marchingOrder || this.orderChoiceMenu ||
        this.legionMenu || this.baseMenu || this.adviceMenu || this.personnelMenu || this.formationQuote ||
        (this.cityCard && this.cityInspection.hitCard(px, py)) || this._hitAdvisorBar(px, py) ||
        (py < 32 && px >= this.bx && px < this.bx + 640)) return null;
    return this.panels.findLast(p => insidePanel(p, px, py));
  }

  beginPanelDrag(px, py) {
    this.layout();
    const panel = this.movablePanelAt(px, py);
    if (!panel) return;
    const positions = this.panelPositions;
    return (dx, dy) => {
      if (positions === this.panelPositions && this._canShowStrategicMessage())
        positions[panel.kind] = {x: panel.frame.x + dx, y: panel.frame.y + dy};
    };
  }

  panelRect(kind) {
    return this.panels?.find((p) => p.kind === kind);
  }

  onModalClosed() {
    this.selectedSubmenu = null; // 模态弹窗关闭 → 取消子菜单被选项
    this.syncClock(); // 开始计时
    this.app.view.draw();
    this._drainStrategicMessages();
  }

  /** 菜单/弹窗打开时冻结战略时钟 (原版 [0xD2A]=1 主循环跳过时钟进位链)。 */
  isMenuOpen() {
    return this.submenuOpen || this.systemModalOpen;
  }

  /** 每帧合并战斗/模态、军师工作流与地图鼠标静止等待各自持有的暂停。 */
  syncClock() {
    const c = this.app.clock;
    if (!c) return;
    const modalOpen =
      (this.app.hud?.dialogCount ?? 0) > 0 ||
      !!(
        this.systemModalOpen ||
        this.listDialog ||
        this.choiceDialog ||
        this.baseMenu ||
        this.personnelMenu ||
        this.adviceMenu ||
        this.proposalAudience ||
        this.formationDialog ||
        this.formationQuote ||
        this.financeDialog ||
        this.keypadDialog ||
        this.legionMenu ||
        this.marchingOrder ||
        this.viewingLegion ||
        this.orderChoiceMenu ||
        this.cityCard ||
        this.generalCard ||
        this._strategicMessageActive
      );
    const subActive = this.selectedSubmenu != null;
    const battleActive = Boolean(
      this.app.battleView?.active || this.app.engageTransition?.active,
    );
    c.hold =
      battleActive ||
      this._clockHoldRequested ||
      modalOpen ||
      subActive ||
      this.app.mapPointerHold === true ||
      this.app.runtimeEnabled === false ||
      !!this.app._scenarioAssemblyPending ||
      !!this.app._scenarioAssemblyIncomplete ||
      !!this.app._strategicCityRequest ||
      !!this.app._legionSlotBatch ||
      !!this.app._strategicBattleFailure ||
      !!this.app.endView?.active;
  }

  /** 军师一级菜单条仅遮挡自身640×48区域；同高度的左右地图仍可交互。 */
  _hitAdvisorBar(px, py) {
    return (
      this.submenuOpen &&
      py >= 32 &&
      py < 80 &&
      px >= this.bx &&
      px < this.bx + 640
    );
  }

  // ── 命中测试: 返回 true = 坐标在 UI 上, 地图交互不处理 ──
  hitTest(px, py) {
    this.layout();
    // 查看非玩家军团时锁定地图，仅列表和右侧面板可交互
    if (this.viewingLegion) return true;
    // 行军目标选择阶段需要在大地图上拖拽寻址；只让右侧军团面板、
    // 底部提示、命令选择菜单和实体工具栏区域占用输入，其余地图区域
    // 继续交给地图拖拽/据点拾取。命令菜单展开后作为子层模态锁住地图。
    if (this.orderChoiceMenu) return true;
    if (this.marchingOrder) {
      return (
        this._hitLegionDetailPanel(px, py) ||
        this._hitBottomPromptWindow(px, py) ||
        this.hitMapChrome(px, py)
      );
    }

    // ★军师菜单下任何一个菜单被选中打开时，整个游戏地图锁定不可移动，地图上的操作全部无效。
    if (this.selectedSubmenu != null) return true;
    if (this.proposalAudience) return true;
    if (this.adviceMenu) return true;
    if (this.legionMenu) return true;
    if (this.choiceDialog) return true;
    if (this.baseMenu) return true;
    if (this.personnelMenu) return true;
    if (this.listDialog) return true;
    if (this.generalCard) return true;
    if (this.formationDialog) return true;
    if (this.financeDialog) return true;
    if (this.keypadDialog) return true;
    if (this.systemModalOpen) return true;

    return this.hitMapChrome(px, py);
  }

  // Physical canvas chrome only: modal input ownership must not hide exposed
  // map movement from the independent pointer-idle hold.
  hitMapChrome(px, py) {
    this.layout();
    if (this.cityCard && this.cityInspection.hitCard(px, py)) return true;
    // 军师子菜单带
    if (this._hitAdvisorBar(px, py)) return true;
    if (py < 32 && px >= this.bx && px < this.bx + 640) return true; // 工具栏
    if (
      this.panels.some(
        (p) => insidePanel(p, px, py),
      )
    )
      return true;
    return false;
  }

  /** 点击分发: 消费返回 true */
  click(px, py, btn = 0, target = null) {
    this.layout();

    if (btn === 2) return this._clickRight(px, py, btn);

    // 刷新或关闭防丢失确认弹窗优先级最高：拦截所有左键点击
    if (this.exitConfirmDialog) return this.exitPrompt.click(px, py, btn);

    // 羽扇是唯一开关且优先级最高：即使子层正在消费全部点击，也必须先命中。
    const fanHit =
      btn === 0 &&
      py >= 3 &&
      py < 28 &&
      px - this.bx >= 336 &&
      px - this.bx < 366;
    if (fanHit) {
      if (
        this.proposalAudience?.type === "envoy-budget" ||
        this.proposalAudience?.type === "domestic-budget"
      ) {
        return true;
      }
      clickSfx();
      this.submenuOpen = !this.submenuOpen;
      this.resetAdvisorDescendants();
      return true;
    }

    if (this.keypadDialog && this.proposalAudience) {
      return this.keypad.click(px, py);
    }

    if (this.proposalAudience) {
      return this._clickProposalAudience(px, py, btn);
    }

    if (this.adviceMenu) return this._clickAdviceMenu(px, py, btn);
    if (this.legionMenu) return this._clickLegionMenu(px, py, btn);
    if (this.marchingOrder) return this.march.click(px, py, btn, target);
    if (this.baseMenu) return this._clickBaseMenu(px, py, btn);
    if (this.personnelMenu) return this._clickPersonnelMenu(px, py, btn);

    if (this.formationDialog) {
      return this.formation.click(px, py);
    }

    if (this.keypadDialog) {
      return this.keypad.click(px, py);
    }

    if (this.financeDialog) {
      return this.finance.click(px, py, this.bx);
    }

    if (this.generalCard) {
      // 项目统一交互：NPC/武将提示只允许3秒自动关闭或右键立即关闭。
      return true;
    }

    if (this.listDialog && this._hitListDialog(px, py)) {
      return this._clickListDialog(px, py, btn);
    }

    // 非玩家军团查看模式：点击列表外（含右侧面板/地图）均消费，不触发地图交互
    if (this.viewingLegion) {
      return true;
    }

    if (this.cityCard && this.cityInspection.hitCard(px, py)) {
      return true;
    }
    if (this.choiceDialog) {
      return this.cityInspection.clickChoice(px, py, btn);
    }
    unlockSfx();
    if (this._clickMapChrome(px, py)) return true;
    return this.systemMenu.click(px, py, btn);
  }

  _clickRight(px, py, btn) {
    if (this.exitConfirmDialog) {
      clickSfx();
      this.closeExitConfirmDialog();
      return true;
    }
    if (this.systemMenu.back()) return true;
    // System dialogs/settings stay above tactical speech in the global
    // hierarchy. Consume even an empty battle click; never reach the map or
    // manufacture native local message input (IDs27/28/29).
    if (this.app.battleView?.active) {
      this.app.battleView.dismissBattleDialogue?.();
      return true;
    }
    if (this.orderChoiceMenu || this.marchingOrder) return this.march.back();
    if (this.viewingLegion) {
      clickSfx();
      this.viewingLegion = null;
      if (this.listDialog) {
        this.listDialog.selectedRow = -1;
        const sc = this.app.scenario;
        const me = cmd.playerFaction(sc);
        const src = this._legionListSourceCity;
        this.listDialog.footer.text =
          src && me && src.faction === me.idx
            ? "請選擇進行行軍指示之軍團。"
            : "請選擇要查看之軍團。";
      }
      this.syncClock();
      this.app.view.draw();
      return true;
    }
    if (this.legionMenu) {
      clickSfx();
      this.closeLegionMenu();
      this.selectedSubmenu = null;
      this.syncClock();
      this.app.view.draw();
      return true;
    }
    if (this.keypadDialog) {
      // 有交互顺序对话框（m2985/m2990）：数字键盘属预算/外交接见序列一步，
      // 右键一律无效（消费，不后退、不关闭；强制外交费分支本就屏蔽）。
      // 提示框类不受此限（generalCard等保持原右键关闭）。
      return true;
    }
    if (this.proposalAudience) {
      if (
        this.proposalAudience.type === "envoy-budget" ||
        this.proposalAudience.type === "domestic-budget"
      ) {
        return this._clickProposalAudience(px, py, btn);
      }
      // 有交互顺序对话框（m2985/m2990）：进言audience与外交接见序列中，
      // 右键一律无效（消费，不视为拒绝、不关闭、不恢复计时）。
      return true;
    }
    if (this.adviceMenu) {
      clickSfx();
      this.closeAdviceMenu();
      this.selectedSubmenu = null;
      this.syncClock();
      this.app.view.draw();
      return true;
    }
    if (this.formation.back()) return true;
    if (this.financeDialog) {
      clickSfx();
      this.finance.close();
      this.selectedSubmenu = null;
      this.syncClock();
      this.app.view.draw();
      return true;
    }
    if (this.generalCard) {
      clickSfx();
      this.closeGeneralCard();
      return true;
    }

    const panel = this.movablePanelAt(px, py);
    if (panel) {
      if (panel.kind === 'mini') { this.miniOpen = false; this.selFaction = null; }
      else this.resOpen = false;
      this.app.view.draw();
      return true;
    }
    if (this.cityInspection.backToGarrison()) return true;
    const hadSelectedCity = Boolean(this.app?.view?.selectedCity);
    const hadBaseMenu = Boolean(this.baseMenu);
    const hadPersonnelMenu = Boolean(this.personnelMenu);
    const hadAdviceMenu = Boolean(this.adviceMenu);
    const hadLegionMenu = Boolean(this.legionMenu);
    const hadMarchingOrder = Boolean(this.marchingOrder);
    const hadOrderChoice = Boolean(this.orderChoiceMenu);
    const hadProposal = Boolean(this.proposalAudience);
    const hadSubActive = this.selectedSubmenu != null;
    const hadList = Boolean(this.listDialog);
    const hadChoice = Boolean(this.choiceDialog);
    const hadCard = Boolean(this.cityCard);
    const hadFormation = Boolean(this.formationDialog);
    const hadFinance = Boolean(this.financeDialog);
    const hadKeypad = Boolean(this.keypadDialog);
    const domDlgs = Array.from(document.querySelectorAll(".panel")).filter(
      (el) => el.id && el.style.display !== "none",
    );
    const hadDomDlg = domDlgs.length > 0;

    if (
      hadAdviceMenu ||
      hadLegionMenu ||
      hadMarchingOrder ||
      hadOrderChoice ||
      hadProposal ||
      hadBaseMenu ||
      hadPersonnelMenu ||
      hadSubActive ||
      hadList ||
      hadChoice ||
      hadCard ||
      hadFormation ||
      hadFinance ||
      hadKeypad ||
      hadDomDlg ||
      hadSelectedCity
    ) {
      clickSfx();
      if (hadProposal) {
        if (isIncomingAudience(this.proposalAudience))
          void this._finishIncomingDiplomacy("refuse");
        else this.closeProposalAudience();
      }
      if (hadAdviceMenu) this.closeAdviceMenu();
      if (hadLegionMenu) this.closeLegionMenu();
      if (hadOrderChoice) this.march.closeMenu();
      if (hadMarchingOrder) this.closeMarchingOrder();
      if (hadKeypad) this.keypad.close();
      if (hadFinance) this.finance.close();
      if (hadFormation) this.formation.close();
      if (hadBaseMenu) this.closeBaseMenu();
      if (hadPersonnelMenu) this.closePersonnelMenu();
      this.viewingLegion = null;
      this._legionListSourceCity = null;
      if (hadList) this.closeListDialog();
      if (hadChoice) this.closeChoiceDialog();
      if (hadCard) this.closeCityCard();
      for (const el of domDlgs) el.remove();
      this.selectedSubmenu = null; // 取消菜单上所有的被选项
      if (this.app?.view) this.app.view.selectedCity = null; // 取消据点选中状态
      this.syncClock(); // 开始计时!
      this.app.view.draw();
      return true;
    }

    // 空白处的右键不关闭羽扇菜单条。
    return false;
  }

  _clickAdviceMenu(px, py, btn) {
    const i = hitAdvisorMenu(this.adviceMenu, px, py);
    if (btn === 0) {
      if (i === 0) {
        // 敵對提案
        clickSfx();
        this.closeAdviceMenu();
        this.selectedSubmenu = 0;
        this.syncClock();
        this.app.hud.showHostileProposalFactions();
        this.selectedSubmenu = 0;
        this.app.view.draw();
        return true;
      }
      if (i === 1) {
        // 停戰提案
        clickSfx();
        this.closeAdviceMenu();
        this.selectedSubmenu = 0;
        this.syncClock();
        this.app.hud.showTruceProposalFactions();
        this.selectedSubmenu = 0;
        this.app.view.draw();
        return true;
      }
      if (i === 2) {
        // 請求協助
        clickSfx();
        this.closeAdviceMenu();
        this.selectedSubmenu = 0;
        this.syncClock();
        this.app.hud.showAssistanceAllyFactions();
        this.selectedSubmenu = 0;
        this.app.view.draw();
        return true;
      }
      if (i === 3) {
        // 遷都
        clickSfx();
        this.closeAdviceMenu();
        this.selectedSubmenu = 0;
        this.syncClock();
        this.app.hud.showRelocateCapitalCities();
        this.selectedSubmenu = 0;
        this.app.view.draw();
        return true;
      }
      if (i === 4) {
        // 請求君主出陣
        clickSfx();
        this.closeAdviceMenu();
        this.selectedSubmenu = 0;
        this.syncClock();
        this.showMonarchDeployAudience();
        this.selectedSubmenu = 0;
        this.app.view.draw();
        return true;
      }
      if (i > 0 && i < this.adviceMenu.items.length) {
        clickSfx();
        this.closeAdviceMenu();
        this.selectedSubmenu = 0;
        this.syncClock();
        this.app.hud.flashEvent(
          `「${this.adviceMenu.items[i]}」界面還原中…（右鍵取消返回）`,
        );
        this.app.view.draw();
        return true;
      }
    }
    return true;
  }

  _clickLegionMenu(px, py, btn) {
    const i = hitAdvisorMenu(this.legionMenu, px, py);
    if (btn === 0) {
      if (i === 0) {
        // 位置確認
        clickSfx();
        this.closeLegionMenu();
        this.selectedSubmenu = 4;
        this.syncClock();
        this.showLegionLocate();
        return true;
      }
      if (i === 1) {
        // 行軍指示
        clickSfx();
        this.closeLegionMenu();
        this.selectedSubmenu = 4;
        this.syncClock();
        this.showLegionMarchOrders();
        return true;
      }
    }
    return true;
  }

  _clickBaseMenu(px, py, btn) {
    const i = hitAdvisorMenu(this.baseMenu, px, py);
    if (btn === 0) {
      if (i === 0) {
        // 首都確認
        clickSfx();
        this.closeBaseMenu();
        const sc = this.app.scenario;
        const me = cmd.playerFaction(sc);
        const cap = me && me.capital != null ? sc.cities[me.capital] : null;
        if (cap) {
          const view = this.app.view;
          const [wxp, wyp] = view.cityPixel(cap);
          view.cam.x = innerWidth / 2 - wxp;
          view.cam.y = innerHeight / 2 - wyp;
          view.clampCam();
          this.showCityCard(cap);
          this.selectedSubmenu = 5;
          this.syncClock();
        }
        this.app.view.draw();
        return true;
      }
      if (i === 1) {
        // 據點一覽
        clickSfx();
        this.closeBaseMenu();
        this.selectedSubmenu = 5;
        this.syncClock();
        this.app.hud.showBaseCities();
        this.selectedSubmenu = 5;
        this.app.view.draw();
        return true;
      }
    }
    // 点击在二级菜单外：消费事件，不做任何操作（只有右键才能取消关闭）
    return true;
  }

  _clickPersonnelMenu(px, py, btn) {
    const i = hitAdvisorMenu(this.personnelMenu, px, py);
    if (btn === 0) {
      if (i === 0) {
        // 內政官任命
        clickSfx();
        this.closePersonnelMenu();
        this.selectedSubmenu = 1;
        this.syncClock();
        this.app.hud.showAppointGovernorCities();
        this.selectedSubmenu = 1;
        this.app.view.draw();
        return true;
      }
      if (i === 1) {
        // 內政官解任
        clickSfx();
        this.closePersonnelMenu();
        this.selectedSubmenu = 1;
        this.syncClock();
        this.app.hud.showDismissGovernorCities();
        this.selectedSubmenu = 1;
        this.app.view.draw();
        return true;
      }
      if (i === 2) {
        // 外交官任命
        clickSfx();
        this.closePersonnelMenu();
        this.selectedSubmenu = 1;
        this.syncClock();
        this.app.hud.showAppointEnvoyFactions();
        this.selectedSubmenu = 1;
        this.app.view.draw();
        return true;
      }
      if (i === 3) {
        // 外交官解任
        clickSfx();
        this.closePersonnelMenu();
        this.selectedSubmenu = 1;
        this.syncClock();
        this.app.hud.showDismissEnvoyFactions();
        this.selectedSubmenu = 1;
        this.app.view.draw();
        return true;
      }
    }
    // 点击在二级菜单外：消费事件，不做任何操作
    return true;
  }

  _clickMapChrome(px, py) {
    // 工具栏图标
    if (py >= 0 && py < 32 && px >= this.bx && px < this.bx + 640) {
      const ix = px - this.bx;
      const icons = [
        ["fan", 336],
        ["flag", 368],
        ["map", 400],
        ["book", 432],
      ];
      for (const [act, ix0] of icons) {
        if (ix >= ix0 && ix < ix0 + 30 && py >= 3 && py < 28) {
          clickSfx();
          if (act === "fan") {
            // 普通层的羽扇命中；子层优先命中已在click入口处理。
            this.submenuOpen = !this.submenuOpen;
            this.resetAdvisorDescendants();
          }
          if (act === "flag") this.resOpen = !this.resOpen;
          if (act === "map") {
            this.miniOpen = !this.miniOpen;
            if (!this.miniOpen) {
              this.selFaction = null;
              this.closeListDialog?.();
            }
          }
          if (act === "book") this.systemMenu.toggle();
          this.app.view.draw();
          return true;
        }
      }
      // 日期区无交互
      return true;
    }
    // 军师菜单带交互 (单选机制: 当有任意子项被选中时，禁止点击其他项)
    if (this._hitAdvisorBar(px, py)) {
      if (this.selectedSubmenu != null) {
        // 当前已有子菜单项被选中，不可点击其他子项
        return true;
      }
      const cellW = 78;
      const i = Math.floor((px - this.bx - 8) / cellW);
      if (i >= 0 && i < 8) {
        clickSfx();
        this.submenuClick(i);
      }
      return true;
    }
    // 资源面板后画，重叠区域也先消费点击。
    const res = this.panelRect("res");
    if (
      res && insidePanel(res, px, py)
    )
      return true;

    if (this._miniHit(px, py)) return true;
    return false;
  }


  /** 悬停: 更新 hoverAct, 返回是否需要重绘 */
  hover(px, py) {
    this.layout();
    let changed = false;
    if (this.proposalAudience) {
      const p = this.proposalAudience;
      // 三选项菜单悬停：进言理由 / 预算批准（内政/外交） / 外交来使选项
      // 共用 reasonsHover 高亮绘制；缺了门则 hover 恒 -1（用户报障：批准資料无悬停）。
      if (
        p.step === "choose_reason" ||
        p.step === "envoy_budget_choice" ||
        p.step === "incoming_diplomacy_choice"
      ) {
        const old = p.reasonsHover;
        p.reasonsHover = this._hitProposalReasons(px, py);
        if (old !== p.reasonsHover) changed = true;
      }
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.adviceMenu) {
      const old = this.adviceMenu.hover;
      this.adviceMenu.hover = hitAdvisorMenu(this.adviceMenu, px, py);
      if (old !== this.adviceMenu.hover) changed = true;
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.orderChoiceMenu) {
      changed = this.march.hover(px, py) || changed;
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.legionMenu) {
      const old = this.legionMenu.hover;
      this.legionMenu.hover = hitAdvisorMenu(this.legionMenu, px, py);
      if (old !== this.legionMenu.hover) changed = true;
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.baseMenu) {
      const old = this.baseMenu.hover;
      this.baseMenu.hover = hitAdvisorMenu(this.baseMenu, px, py);
      if (old !== this.baseMenu.hover) changed = true;
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.personnelMenu) {
      const old = this.personnelMenu.hover;
      this.personnelMenu.hover = hitAdvisorMenu(this.personnelMenu, px, py);
      if (old !== this.personnelMenu.hover) changed = true;
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.formationQuote) {
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.messageCard.contains(px, py)) {
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.formationDialog && containsFormationPanel(this.formationDialog, this.formationQuote, px, py)) {
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.choiceDialog) return this.cityInspection.hoverChoice(px, py);
    if (this.exitConfirmDialog || this.systemMenu.active) {
      changed = this.exitConfirmDialog ? this.exitPrompt.hover(px, py) : this.systemMenu.hover(px, py);
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
      return changed;
    }
    if (this.listDialog && this._hitListDialog(px, py)) {
      changed = hoverListDialog(this.listDialog, px, py);
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
    } else {
      if (this.listDialog?.onPickCell && this.listDialog.hover !== -1) {
        this.listDialog.hover = this.listDialog.hoverCol = -1;
        changed = true;
      }
      if (this.hoverAct) {
        this.hoverAct = null;
        changed = true;
      }
    }
    return changed;
  }

  submenuClick(i) {
    const hud = this.app.hud;
    // 点击子菜单项: 记录被选状态, 停止计时 (用户定稿规则)
    this.selectedSubmenu = i;
    this.syncClock(); // 立即停止计时!
    this.hoverAct = null;
    this.app.view.draw();

    if (i === 0) return this.showAdviceMenu(); // 進言
    if (i === 1) return this.showPersonnelMenu(); // 人事
    if (i === 2) return this.showFinanceDialog(); // 財政
    if (i === 3) return hud.showFormation(); // 編成
    if (i === 4) return this.showLegionMenu(); // 軍團
    if (i === 5) return this.showBaseMenu(); // 據點
    if (i === 6) return hud.showGenerals(); // 武將
    if (i === 7) return hud.showFactions(); // 勢力
    // 人事/財政/編成/軍團/據點 — 占位或实现
    hud.flashEvent(`「${SUBMENU[i]}」界面还原中…（右鍵取消返回）`);
  }

  initMenuWorkflows() {
    const ports = {
      syncClock: () => this.syncClock(),
      drawWindow: (...args) => this._drawWindow(...args),
    };
    this.cityInspection = new CityInspection(this.app, {
      syncClock: ports.syncClock,
      leaveRoster: () => {
        this.closeLegionCard();
        this.closeListDialog(); // onCancel can have restored a parent list.
      },
      showRoster: city => this.showLegionCard(city),
      deselectMenu: () => { this.selectedSubmenu = null; },
    });
    this.march = new MarchOrders(this.app, {
      leaveList: () => {
        this.closeListDialog(true);
        this.syncClock();
        this.app.view.draw();
      },
      returnToList: sourceCity => {
        if (sourceCity) this.showLegionCard(sourceCity);
        else {
          this.selectedSubmenu = 4;
          this.showLegionMarchOrders();
        }
      },
      exitAdvisor: () => this.resetAdvisorDescendants(),
      navigateMinimap: (px, py) => !this._hitLegionDetailPanel(px, py) &&
        !this._hitBottomPromptWindow(px, py) && this._miniHit(px, py, { allowFactionPicker: false }),
    });
    this.strategicMessages = new StrategicMessageQueue(this.app, {
      canPresent: () => this._messageSurfaceFree(),
      generation: () => this._scenarioUiGeneration,
      syncHold: () => {
        const { active, pending } = this.strategicMessages;
        if (active || !pending.length) this._clockHoldRequested = active;
        this.syncClock();
      },
      notice: (message, generation, finish) => this._showStrategicNotice(message, generation, finish),
      incoming: async message => {
        const opened = await this._showIncomingDiplomacyRequest(message);
        if (!opened && message.generation === this._scenarioUiGeneration) this._closeIncomingDiplomacy();
      },
      budget: async (message, generation) => {
        const opened = await this._showBudgetAudience(message, generation);
        if (!opened && generation === this._scenarioUiGeneration) {
          // No worker/monarch to display: return the suspended native budget before advancing.
          message.nativeBudget?.commit?.(0, 2);
          this._closeBudgetAudience();
        }
      },
    });
    this.messageCard = new MessageCard(this.app, {
      list: () => this.listDialog,
      npcImage: () => this.imgs?.messageNpc,
      generation: () => this._scenarioUiGeneration,
      afterClose: () => {
        this.syncClock();
        this.app.view.draw();
        this._drainStrategicMessages();
      },
    });
    this.keypad = new NumberKeypad(ports.syncClock, () => this.app.view.draw());
    this.budget = new BudgetAudience(this.app, {
      current: () => this.proposalAudience,
      schedule: (ms, action) => this._setProposalTimer(ms, action),
      dismissReport: p => this._dismissBudgetReportCard(p),
      close: () => this._closeBudgetAudience(),
    });
    this.finance = new FinanceMenu(this.app, this.keypad);
    this.formation = new FormationMenu(this.app, () => this.listDialog);
    this.systemMenu = new SystemMenu(this.app, ports);
    this.exitPrompt = new ExitPrompt(this.app, ports);
  }

  get systemModalOpen() { return this.systemMenu.active || this.exitPrompt.dialog !== null; }

  // Public integration points for game/battle input and the player-site menus.
  // Dialog state lives in the workflow, never in a second GameBar field.
  get settingsOpen() { return this.systemMenu.open; }
  set settingsOpen(open) { this.systemMenu.open = open; }
  get systemSaveDialog() { return this.systemMenu.records.saveDialog; }
  get systemLoadDialog() { return this.systemMenu.records.loadDialog; }
  get systemLoadConfirmDialog() { return this.systemMenu.records.loadConfirm; }
  get exitConfirmDialog() { return this.exitPrompt.dialog; }

  resetSystemDialogs() {
    this.systemMenu.reset();
    this.exitPrompt.dialog = null;
  }

  settingsClick(i) { return this.systemMenu.select(i); }
  _settingsRect() { return this.systemMenu.rect(); }
  _hitSettings(px, py) { return this.systemMenu.hit(px, py); }
  _drawSettings(ctx) { return this.systemMenu.drawSettings(ctx); }

  openSystemSaveDialog() { return this.systemMenu.records.openSave(); }
  closeSystemSaveDialog() { return this.systemMenu.records.closeSave(); }
  openSystemLoadDialog() { return this.systemMenu.records.openLoad(); }
  openSystemLoadConfirmDialog() { return this.systemMenu.records.askLoad(); }
  _systemSaveDialogRect() { return this.systemMenu.records.slotsRect(); }
  _systemLoadConfirmDialogRect() { return this.systemMenu.records.confirmRect(); }
  _hitSystemSaveOrLoadDialog(dialog, px, py) { return this.systemMenu.records.hitRow(dialog, px, py); }

  openExitConfirmDialog(action) { return this.exitPrompt.open(action); }
  closeExitConfirmDialog() { return this.exitPrompt.close(); }
  _exitConfirmDialogRect() { return this.exitPrompt.rect(); }
  _hitExitConfirmDialog(px, py) { return this.exitPrompt.hit(px, py); }
  _drawExitConfirmDialog(ctx) { return this.exitPrompt.draw(ctx); }

  /** UI 层绘制 (MapView.draw 末尾回调) */
  draw(ctx) {
    this._barImageResources?.assertCurrent();
    if (!this.imgs) return;
    this.layout();
    if (this.miniOpen) this.drawMini(ctx);
    if (this.resOpen) this.drawRes(ctx);
    const { bar, i1, i2, i3, i4 } = this.imgs;
    // 工具栏原大顶部居中
    ctx.drawImage(bar, this.bx, 0);
    for (const [img, ix] of [
      [i1, 336],
      [i2, 368],
      [i3, 400],
      [i4, 432],
    ])
      ctx.drawImage(img, this.bx + ix, 3);
    // 日期: 白色数字补于 年/月/日 (x496/529/562) 之前
    const c = this.app.clock;
    if (c) {
      ctx.font = DIN;
      ctx.fillStyle = c.hold ? "#aaaaaa" : "#ffffff"; // 暂停(鼠标活动)时灰显
      ctx.textBaseline = "top";
      const put = (txt, rightEdge, maxWidth = 32) => {
        const w = Math.min(ctx.measureText(txt).width, maxWidth);
        ctx.fillText(txt, this.bx + rightEdge - w, 8, maxWidth);
      };
      put(`${c.era === 'bc' ? '前' : ''}${c.year}`, 494, 35);
      put(`${c.month}`, 527);
      put(`${calendarDisplayDay(c)}`, 560);
    }
    // 军师子菜单带 — 窗口构造：与 banner 同宽的金框 + 黑底 + 无分隔线 + 白字垂直居中
    if (this.submenuOpen) {
      const sx = this.bx,
        sy = 32,
        wTiles = 40,
        hTiles = 3;
      const { x, y, w, h } = this._drawWindow(
        ctx,
        sx,
        sy,
        wTiles,
        hTiles,
        "black",
      );
      const cellW = w / 8;
      // 按钮文字
      ctx.font = FONT;
      ctx.textBaseline = "top";
      SUBMENU.forEach((t, i) => {
        const sel = this.selectedSubmenu === i;
        const ix = x + i * cellW;
        if (sel) {
          // 被选状态: 实心米黄底 + 黑字
          ctx.fillStyle = CREAM;
          ctx.fillRect(ix + 1, y + 1, cellW - 2, h - 2);
          ctx.fillStyle = "#000000";
        } else {
          ctx.fillStyle = "#ffffff";
        }
        const tw = ctx.measureText(t).width;
        ctx.fillText(t, ix + (cellW - tw) / 2, y + (h - 16) / 2 + 1);
      });
    }
    // 设置菜单
    this.systemMenu.draw(ctx);
    this._drainStrategicMessages();
    if (this.listDialog) {
      this._recalcListDialog();
      this._drawListDialog(ctx);
    }
    if (this.generalCard) {
      this.messageCard.draw(this._panelFrame, ctx);
    }
    if (this.formationDialog) {
      drawFormationDialog(this._panelFrame, ctx, this.formationDialog, this.formationQuote, this.imgs);
    }
    if (this.financeDialog) {
      this.finance.draw(this._panelFrame, ctx, this.imgs);
    }
    if (this.cityCard) {
      this.cityInspection.drawCard(ctx, this._panelFrame);
    }
    if (this.choiceDialog) {
      this.cityInspection.drawChoice(ctx, this._panelFrame);
    }
    if (this.baseMenu) {
      drawAdvisorMenu(this._panelFrame, ctx, this.baseMenu);
    }
    if (this.personnelMenu) {
      drawAdvisorMenu(this._panelFrame, ctx, this.personnelMenu);
    }
    if (this.adviceMenu) {
      drawAdvisorMenu(this._panelFrame, ctx, this.adviceMenu);
    }
    if (this.legionMenu) {
      drawAdvisorMenu(this._panelFrame, ctx, this.legionMenu);
    }
    if (this.marchingOrder || this.viewingLegion) {
      this._drawMarchingOrder(ctx);
    }
    if (this.orderChoiceMenu) {
      drawAdvisorMenu(this._panelFrame, ctx, this.orderChoiceMenu);
    }
    if (this.proposalAudience) {
      this._drawProposalAudience(ctx);
      if (this.keypadDialog) this.keypad.draw(this._panelFrame, ctx);
    }
    if (this.exitConfirmDialog) {
      this._drawExitConfirmDialog(ctx);
    }
  }

  /** 小地图面板: 金框云窗 + 路网/海域底图 + 据点方块 + 军团路线 */
  drawMini(ctx) {
    this._barImageResources?.assertCurrent();
    drawMinimap(ctx, this.panelRect("mini"), this.app, this.imgs, this.selFaction, this._panelFrame);
  }

  /** 设置小地图默认查看的势力: 本章第一个有城的非玩家势力 */
  setDefaultSelFaction() {
    const sc = this.app.scenario;
    if (!sc) return;
    const me = cmd.playerFaction(sc);
    const first = sc.factions.find((f) => f.idx !== me?.idx && f.n_cities > 0);
    this.selFaction = first ? first.idx : (me?.idx ?? null);
  }

  /** 路网层 (离屏缓存): 地形图块 20(道路)/200(过河段) → 1px 网格 */
  _drawRoads(ctx, mx, my, mw, mh) {
    if (!this._roadCv) {
      const cv = document.createElement("canvas");
      cv.width = mw;
      cv.height = mh;
      const c2 = cv.getContext("2d");
      c2.fillStyle = "#e8d060"; // 原版小地图路网土黄
      const build = (u8) => {
        for (let cy = 0; cy < 256; cy++)
          for (let cx = 0; cx < 384; cx++) {
            const t = u8[cy * 384 + cx];
            if (t === 20 || t === 200)
              c2.fillRect(
                mx - mx + Math.round(cx / 2),
                Math.round(cy / 2),
                1,
                1,
              );
          }
        this._roadCv = cv;
      };
      fetch("mmap_map.bin")
        .then((r) => r.arrayBuffer())
        .then((b) => build(new Uint8Array(b)))
        .catch(() => {});
    }
    if (this._roadCv) ctx.drawImage(this._roadCv, mx, my);
  }

  /** 小地图点击: 窗口内任意点击均被消费; 地图区 → 大地图居中; 右名牌 → 选择势力 */
  _miniHit(px, py, { allowFactionPicker = true } = {}) {
    return clickMinimap(this.panelRect("mini"), px, py, allowFactionPicker, this.app.view, () => this._pickSelFaction());
  }

  /** 势力选择列表 (小地图右名牌): 原版权势一览双列窗，蓝字=当前查看势力 */
  _pickSelFaction() {
    const sc = this.app.scenario;
    if (!sc) return;
    if (this.listDialog) this.closeListDialog();
    const cand = sc.factions.filter((f) => f.n_cities > 0);
    const rowH = 18;
    const titleH = 20;
    const maxVisRows = 10;
    const rows = [];
    for (let i = 0; i < cand.length; i += 2) {
      const cell = (f) => {
        if (!f) return "";
        return {
          t: f.monarch.trim(),
          color: f.idx === this.selFaction ? "#3040D0" : "#000000",
        };
      };
      rows.push({
        cells: [cell(cand[i]), cell(cand[i + 1])],
        factionIdxs: [cand[i]?.idx, cand[i + 1]?.idx],
      });
    }
    this.layout();
    const mini = this.panelRect("mini");
    if (!mini) return;
    const w = 126; // 右列结束于 108，另留 18px 给滚动条。
    const h = titleH + Math.min(rows.length, maxVisRows) * (rowH + LIST_ROW_GAP);
    this.openListDialog({
      title: "勢力一覽",
      titleBar: true,
      header: [],
      cols: [
        { x: 8, w: 48, align: "left" },
        { x: 60, w: 48, align: "left" },
      ],
      rows,
      rowH,
      w,
      h,
      x: mini.mapBox.x + mini.mapBox.w - w,
      y: mini.frame.y + mini.frame.h + 8, // list frame attaches below map frame
      onPickCell: (ri, ci) => {
        const idx = rows[ri]?.factionIdxs?.[ci];
        if (idx == null) return;
        this.selFaction = idx;
        this.closeListDialog();
        this.app.view.draw();
      },
    });
  }

  /** 资源面板: 君主卡 + 信賴度 + 資金/預備兵 */
  async drawRes(ctx) {
    this._barImageResources?.assertCurrent();
    const p = this.panelRect("res");
    if (!p) return;
    const sc = this.app.scenario;
    const me = cmd.playerFaction(sc);
    if (!me) return;
    const { money, cav, arc, inf } = this.imgs;
    if (this._gf) {
      this._drawWindow(ctx, p.x - 8, p.y - 8, p.w / 16, 13, "cloud");
    } else {
      ctx.fillStyle = NAVY;
      ctx.fillRect(p.x, p.y, p.w, p.h);
      ctx.strokeStyle = GOLD;
      ctx.lineWidth = 2;
      ctx.strokeRect(p.x + 1, p.y + 1, p.w - 2, p.h - 2);
    }
    // 君主头像 64×64 (懒加载缓存)
    const mon = sc.monarchOf(me);
    const world = this.app.world;
    const key = portraitURL(mon, world);
    if (this.portraitKey !== key) {
      this.portraitKey = key;
      this.portraitImg = null;
      loadImage(key)
        .then((img) => {
          if (this.app.scenario !== sc || this.app.world !== world || this.portraitKey !== key) return;
          this.portraitImg = img;
          this.app.view.draw();
        })
        .catch(() => {});
    }
    if (this.portraitImg)
      ctx.drawImage(this.portraitImg, 0, 0, 128, 128, p.x + 8, p.y + 8, 64, 64);
    // 君主/首都/軍師 (頭像右側：標籤 x=76 按四字寬度預留, 豎白線 x=142.5, 數值 x=150)
    const cap = sc.city(me.capital);
    const advGen = adv.getAdvisor(sc, me);
    ctx.font = FONT;
    ctx.textBaseline = "top";
    const rows = [
      ["君主", me.monarch],
      ["首都", cap?.name?.trim() ?? "－"],
      ["軍師", advGen?.name.trim() ?? ""],
    ];
    rows.forEach(([k, v], i) => {
      const y = p.y + 16 + i * 16;
      ctx.fillStyle = CREAM;
      ctx.fillText(k, p.x + 76, y);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(v, p.x + 150, y);
    });

    // 豎白線 (按四字寬度預留，高度從 y+14 到 y+61)
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(p.x + 142.5, p.y + 14);
    ctx.lineTo(p.x + 142.5, p.y + 61);
    ctx.stroke();

    // 信賴度: 标签与进度条分两行; 黑底条, 中央细红条 (高度 2px)。原版按 255 为满格 (KI.EXE 0x5F27: w = floor((trust * 100 + 159) / 160))
    const ty = p.y + 78;
    ctx.fillStyle = CREAM;
    ctx.fillText("信賴度", p.x + 8, ty);
    const trust = sc.trust ?? 0;
    const bx = p.x + 8,
      by = ty + 20,
      bw = p.w - 32;
    ctx.fillStyle = "#050505";
    ctx.fillRect(bx, by, bw, 8);
    ctx.fillStyle = trust <= 32 ? "#ff3333" : "#dd0000";
    const barWidth = Math.round((bw * Math.min(255, trust)) / 255);
    ctx.fillRect(bx, by + 3, barWidth, 2);
    // 資金 / 預備兵 (原版规格: 黑底框 + 红底剪影图标 + 白色数值)
    ctx.fillStyle = "#000000";
    ctx.fillRect(p.x + 8, p.y + 112, p.w - 32, 72);

    ctx.font = FONT;
    ctx.fillStyle = CREAM;
    ctx.fillText("資金", p.x + 16, p.y + 118);
    ctx.fillText("預備兵", p.x + 16, p.y + 134);

    const resItems = [
      { img: money, val: me.gold ?? 0 },
      { img: cav, val: (me.reserve_cav ?? 0) * 10 },
      { img: arc, val: (me.reserve_arc ?? 0) * 10 },
      { img: inf, val: (me.reserve_inf ?? 0) * 10 },
    ];

    const rx = p.x + 95,
      rw = 22,
      rh = 14;

    resItems.forEach(({ img, val }, i) => {
      const iy = p.y + 118 + i * 16;
      const ry = iy + 1;

      // 红色背景图标
      ctx.fillStyle = "#d00000";
      ctx.fillRect(rx, ry, rw, rh);

      if (img) {
        ctx.drawImage(img, rx, ry, rw, rh);
      }

      // 数值 (Oswald / DIN)
      ctx.font = DIN;
      const s = `${val}`;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(s, p.x + p.w - 28 - ctx.measureText(s).width, iy);
      ctx.font = FONT;
    });
  }
}
