// 引擎主入口 — 装配数据/视图/输入/HUD
import { loadJSON } from "./core/assets.js";
import { createSiegeMapCatalog } from "./content/battlemapcatalog.js";
import {
  MapView,
  preloadDisasterObjectImages,
  preloadEngageMarkerImages,
  preloadMarchMarkerImages,
} from "./render/mapview.js";
import { attachInput } from "./core/input.js";
import { HUD } from "./ui/hud.js";
import { GameBar } from "./ui/gamebar.js";
import { createNewGameScenario, seasonOf, SEASONS } from "./game/world.js";
import { Clock } from "./game/clock.js";
import { captureLegionContinuation } from "./game/legioncontinuation.js";
import { holdFailedStrategicUpdate } from "./game/strategicfailure.js";
import {
  prepareScenario,
  assertPlayableScenario,
  scenarioNativeRoadContext,
} from "./game/scenarioassembly.js";
import {
  aiTick,
  buildArmies,
  cancelLegionSlotBatch,
  clearNativeUiContinuations,
  clearNativeSuspendContinuations,
  finishDeferredLegionDaily,
  initializeStrategicDiplomacy,
  monthlyAI,
  monthlyDiplomacyAI,
  completePlayerWarDeclaration,
  enqueueDeficitTrustEvent,
  enqueueMonthlyDisasterEvents,
  processMonthlyBudgetProducers,
  processMonthlyFiscalSettlement,
  processMonthlyGeneralFates,
  processMonthlyGeneralRatings,
  processMonthlyPolicyActivation,
  tickFactionStrategicState,
  tickStrategicWarEvents,
} from "./game/ai.js";
import * as cmd from "./game/commands.js";
import { monthlyAppear } from "./game/recruits.js";
import { hasNativeLegionSlots } from "./game/nativelegions.js";
import {
  bindNativePlayerFactionPointer,
  initializeFreshPlayerAdvisor,
} from "./game/nativefactions.js";
import { performScenarioGeneralRatingRefresh } from "./game/navigation/scenariogeneralrating.js";
import { BattleView } from "./render/battleview.js";
import { EndView } from "./render/endview.js";
import { StartMenu } from "./ui/startmenu.js";
import * as speaker from "./core/speaker.js";
import { MusicPlayer } from "./core/music.js";
import { ScoreDirector } from "./core/score.js";
import { EngagementPresentation } from "./render/engagementpresentation.js";
import { WeatherPresentation } from "./render/weatherpresentation.js";
import { createStrategicBattleMethods } from "./app/battleflow.js";
import {
  createOriginalBattleRng,
  originalBiosClockFromDate,
} from "./game/battle/originalrng.js";
import {
  admitSavedScenario,
  canSnapshotState,
  snapshotState,
} from "./game/savegame.js";
import { createSaveRepository } from "./core/saverepository.js";
import { createIndexedDbSaveBackend } from "./core/indexeddbsavebackend.js";
import { disableTrialPersistence, playSaveDatabaseName } from "./editor/trialpolicy.js";
import { TrialStrategicClock } from "./editor/trialruleboundaries.js";
import {
  normalizeDisasterMapObjectState,
  normalizeWeatherCloudState,
  prepareOriginalStrategicMapObjects,
} from "./game/weather.js";

const app = {
  data: null,
  content: null,
  saveRepository: null,
  world: null,
  scenario: null,
  scenarioIdx: 0,
  loadedSaveSlot: null,
  seasonIdx: 1,
  view: null,
  hud: null,
  battleMaps: null, // BATTLE.MAP 城池→战场布局索引
  battleNavigation: null, // CAEB/BB3C/BBA6 原版tile属性与导航源
  tacticalSpeed: 2,
  tacticalSpeedFactor: 1.0, // 旧调试兼容字段；正式战术帧使用IRQ门控
  music: new MusicPlayer({
    context: speaker.getAudioContext,
    onDriverStart: speaker.musicDriverStarted,
  }),
  // KI.EXE initializes 0xEC82 once at process start from BIOS local RTC;
  // title/new-game/load paths continue that stream unless a Web sidecar restores it.
  originalRng: createOriginalBattleRng(originalBiosClockFromDate()),
  activeBattleRng: null,
  engageTransition: null,
  engagementFx: new EngagementPresentation({
    playSound: speaker.engageSfx,
    stopSound: speaker.stopEngageSfx,
  }),
  weatherFx: new WeatherPresentation(),
  // 用户批准的地图指针计时hold；与GameBar模态hold取并集。
  mapPointerHold: false,
  runtimeEnabled: true,
  gameStarted: false,
  exitConfirmed: false,
  _gameAssetsPromise: null,
  _saveQueue: Promise.resolve(),
  _formalEntry: null,

  // Formal ownership is independent of private Trial authentication. Terminal
  // cleanup never settles a battle or deletes local records; the host owns the
  // confirmation/initial-page UI and pack/session disposal through onExit.
  checkFormalCurrent() {
    const entry = this._formalEntry;
    if (!entry) return true;
    if (entry.ended) return false;
    try { entry.assertCurrent(); return true; }
    catch (error) {
      entry.failure = error;
      void this.returnToTitle().catch(failure => {
        globalThis.__dragonDebug?.reportError?.("formal exit failed", failure);
      });
      return false;
    }
  },

  assertFormalCurrent() {
    if (!this.checkFormalCurrent())
      throw this._formalEntry.failure ?? new DOMException("Formal session ended", "AbortError");
  },

  async refreshFormalStatus() {
    const entry = this._formalEntry;
    if (!entry?.checkStatus || !this.checkFormalCurrent()) return;
    try {
      await entry.checkStatus();
    } catch {
      // Status availability is not a save/clock gate. Only the captured
      // environment's terminal ownership can retire this already admitted game.
    }
    if (this._formalEntry === entry) this.checkFormalCurrent();
  },

  // Completed slot batches may repeat within one RAF. Keep the message/hold
  // boundary synchronous; only the redundant DOM/Canvas work is coalesced.
  refreshStrategicView() {
    if (this._advancingStrategicFrame) {
      this._strategicViewDirty = true;
      this.gamebar?._drainStrategicMessages?.();
      return;
    }
    this.hud?.buildLegend?.();
    this.view?.draw?.();
  },

  // 2533 is an explicit state-preparation boundary, never a Canvas side effect.
  prepareMapObjects(c = this.clock) {
    if (!c || c !== this.clock || c.hold || c.speed <= 0 || !this.scenario ||
        c._pendingStrategicAdvance || c._pendingDayAdvance || c._pendingMonthAdvance) return;
    try {
      const frames = prepareOriginalStrategicMapObjects(this.scenario);
      this.weatherFx.capture(this.scenario, c, frames);
    } catch (error) {
      holdFailedStrategicUpdate(this, error);
    }
  },

  /** 用户手势内解锁AudioContext并开始解码委任接战样本。 */
  prepareEngageAudio() {
    speaker.unlockSfx();
    return speaker.prepareEngageSfx();
  },

  /** 标题选单只加载背景和菜单数据；确认新局/存档后才载入地图与战斗资源。 */
  async ensureGameAssets() {
    if (!this._gameAssetsPromise) {
      this._gameAssetsPromise = Promise.all([
        loadJSON("battle_maps.json"),
        loadJSON("battle_navigation.json"),
        loadJSON("battle_rules.json"),
        loadJSON("battle_scripts.json"),
        loadJSON("talk.json"),
        speaker.preloadEngageSfx(),
        preloadEngageMarkerImages(() => this.view?.draw?.()),
        preloadMarchMarkerImages(),
        this.weatherFx.preload(),
        preloadDisasterObjectImages(() => this.view?.draw?.()),
      ]).then(
        ([
          battleMaps,
          battleNavigation,
          battleRules,
          battleScripts,
          talkTable,
        ]) => {
          this.assertFormalCurrent();
          // Capture once at the resource boundary, not in each battle projection.
          battleMaps.siegeCatalog = createSiegeMapCatalog(battleMaps);
          battleMaps.navigation = battleNavigation;
          battleMaps.formationVectors = battleRules.formationVectors;
          this.battleMaps = battleMaps;
          this.battleNavigation = battleNavigation;
          this.battleScripts = battleScripts;
          this.talkTable = talkTable;
        },
      );
    }
    return this._gameAssetsPromise;
  },

  ensureGameShell() {
    this.battleView ??= new BattleView(document.querySelector("#bcv"), this);
    this.endView ??= new EndView(document.querySelector("#endv"), this);
    if (!this.gamebar) {
      this.gamebar = new GameBar(this);
      this.view.overlay = (ctx) => this.gamebar.draw(ctx);
    }
  },

  async enterGame(load) {
    this.assertFormalCurrent();
    const previousScene = this.gameStarted && this.scenario;
    const entry = {};
    this._gameEntryRequest = entry;
    const assertCurrentEntry = () => {
      this.assertFormalCurrent();
      if (this._gameEntryRequest !== entry)
        throw new DOMException("Game entry superseded", "AbortError");
    };
    this.setRuntimeEnabled(false);
    try {
      await this.ensureGameAssets();
      assertCurrentEntry();
      this.ensureGameShell();
      await load();
      assertCurrentEntry();
      this.gameStarted = true;
      this.exitConfirmed = false;
      this.hud ??= new HUD(this);
      this.hud.buildLegend();
      this.hud.refreshInfo();
      await this.gamebar._assets;
      assertCurrentEntry();
      // 每次正式进入新局/读档默认展开三块常驻UI，不选择军师子菜单。
      this.gamebar.submenuOpen = true;
      this.gamebar.miniOpen = true;
      this.gamebar.resOpen = true;
      document.body.classList.add("game-active");
      this.view.draw();
      this.opening?.hide();
    } catch (error) {
      if (this._gameEntryRequest === entry && !(previousScene && this.scenario === previousScene)) {
        this.score.title();
        this.gameStarted = false;
        document.body.classList.remove("game-active");
      }
      throw error;
    } finally {
      if (this._gameEntryRequest === entry) this.setRuntimeEnabled(true);
    }
  },

  async beginNewGame(i, playerFaction, advisor) {
    if (this.trialEnded) throw new Error("試運行已結束，請開啟新視窗");
    // The map and minimap loaders capture their world when the shell is created.
    if (this._formalEntry?.catalog) {
      // i selects a catalog row. The admitted environment and its save store
      // both own exactly one chapter at runtime index 0.
      await this._installFormalChapter(i, playerFaction);
      return this.enterGame(() => this.setScenario(0, playerFaction, advisor));
    }
    return this.enterGame(() => this.setScenario(i, playerFaction, advisor));
  },

  promptExit(action = "reload") {
    if (!this.gameStarted || !this.scenario) return false;
    this.ensureGameShell();
    this.gamebar?.openExitConfirmDialog?.(action);
    return true;
  },

  async beginSavedGame(slotIdx) {
    this.assertFormalCurrent();
    if (this.canPersist === false) return false;
    // Recheck the current slot before enterGame changes runtime/UI; never trust rows.
    const saved = this.saves?.slots.find((slot) => slot.slot === slotIdx);
    const reference = saved?.webMeta?.scenarioAssembly?.content;
    const crossChapter = this._openSavedChapter && reference && !this.content.resolveReference(reference);
    if (!crossChapter) admitSavedScenario(saved, this);
    await this.enterGame(async () => {
      const target = crossChapter ? await this._openSavedChapter(reference, saved.state.player_faction) : null;
      if (!(await this.loadSave(slotIdx, target))) throw new Error("無法讀取指定存檔");
    });
    this.hud?.flashEvent?.(`讀檔：${this._lastLoadedSaveLabel}`);
  },

  async loadFormalRecord(row) {
    const entry = this._formalEntry;
    this.setRuntimeEnabled(false);
    let bound;
    try {
      bound = await entry.records.select(row);
      if (!bound || this._formalEntry !== entry || !this.checkFormalCurrent()) return;
      const saves = await bound.saveRepository.load();
      const saved = saves.slots.find(row => row.slot === bound.savedSlot);
      const { world, content } = bound.environment;
      const admitted = admitSavedScenario(saved, { world, content, data: content.data });
      if (this._formalEntry !== entry || !this.checkFormalCurrent()) return;
      const { raw, idx, ...assembly } = admitted;
      await this.enterGame(() => this.loadState(raw, idx, {
        ...assembly, mode: 'restore', savedSlot: saved.slot, savedLabel: saved.label,
        rngSnapshot: saved.webMeta.originalRng, target: { ...bound.environment, bound, saves },
      }));
      this.hud?.flashEvent?.(`讀檔：${this._lastLoadedSaveLabel}`);
    } catch (error) {
      console.error('[wolong] formal record restore failed', error);
      this.hud?.flashEvent?.('讀檔失敗，請重試。');
    } finally {
      if (bound && this._formalBound !== bound) bound.close();
      if (this._formalEntry === entry && this.checkFormalCurrent()) this.setRuntimeEnabled(true);
    }
  },

  setRuntimeEnabled(enabled) {
    this.runtimeEnabled = Boolean(enabled) && !this._formalEntry?.ended;
    this.music.setEnabled(this.runtimeEnabled);
    if (!this.runtimeEnabled) {
      clearMapPointerClockHold();
      this.engagementFx.reset();
    }
    this.battleView?.setRuntimeEnabled?.(this.runtimeEnabled);
    this.engageTransition?.setRuntimeEnabled?.(this.runtimeEnabled);
    if (this.clock) {
      if (this.gamebar) this.gamebar.syncClock();
      else
        this.clock.hold =
          !this.runtimeEnabled || Boolean(this._scenarioAssemblyPending);
    }
  },

  /**
   * 委任速算仍在倒数为1且道路轮询到期时结算。独立音画到此一起停止；
   * 这里只留一个RAF的gate，不等待或追加动画/声音。
   */
  playDelegatedEngage(legion, onFinish) {
    if (this.engageTransition?.active || typeof onFinish !== "function")
      return false;
    this.engagementFx.reset();
    const continuation = captureLegionContinuation(this);
    let done = false;
    let rafId = null;
    const transition = {
      active: true,
      legion,
      cancel: () => complete(() => cancelLegionSlotBatch(this)),
      setRuntimeEnabled() {},
    };
    const complete = (operation) => {
      if (done) return;
      done = true;
      transition.active = false;
      if (rafId != null) cancelAnimationFrame(rafId);
      if (this.engageTransition === transition) this.engageTransition = null;
      try {
        if (!this.checkFormalCurrent() || !continuation.claim()) return;
        operation();
      } finally {
        this.gamebar?.syncClock?.();
        this.view?.draw?.();
      }
    };
    this.engageTransition = transition;
    this.gamebar?.syncClock?.();
    rafId = requestAnimationFrame(() =>
      complete(() => {
        // A post-battle TALK owns the remaining slot until its final close.
        if (onFinish() === true) return;
        finishDeferredLegionDaily(
          this,
          continuation.batch,
          continuation.ticket,
        );
      }),
    );
    return true;
  },

  /** 游戏结束：清理运行态并返回首页开局选单 (YES/NO) */
  async returnToTitle(initialAction, { endScreen = false } = {}) {
    // /play owns a separate selector. Its panel was removed at startup;
    // opening the in-game load dialog cannot recreate it.
    if (endScreen && location.pathname === '/play') {
      this.exitConfirmed = true;
      location.replace('/play');
      return;
    }
    const formal = this._formalEntry;
    if (formal?.exit) return formal.exit;
    this._gameEntryRequest = null;
    if (formal) {
      formal.ended = true;
      this.setRuntimeEnabled(false);
      this._nativeTacticalQueue = [];
      this.battleView?.discardFormal();
    }
    if (this.canPersist === false) {
      // Terminate before callbacks/UI cleanup: no late tactical open may revive it.
      this.trialEnded = true;
      this.setRuntimeEnabled(false);
      this._nativeTacticalQueue = [];
      this.battleView?.discardTrial();
    }
    if (!this.startMenu && !formal) {
      // Trial/持久试玩无标题菜单：先确认本局有档，无档则不动（留在当前局内提示），
      // 避免拆完旧局后无处可退黑屏。存档按游戏隔离，读到的只装本局。
      let played = false;
      try {
        const saves = await this.saveRepository?.load?.();
        if (saves) this.saves = saves;
        played = (saves?.slots ?? []).some((s) => s?.played);
      } catch {
        played = false;
      }
      if (!played) {
        this.hud?.flashEvent?.("尚無可用存檔。");
        return;
      }
    }
    this.leaveScenarioForTitle();
    if (formal) {
      this.originalRng = null;
      this.activeBattleRng = null;
      formal.exit = Promise.resolve().then(() => {
        let reason = "title";
        if (formal.failure?.code === "GAME_DELETED") reason = "deleted";
        else if (formal.failure) reason = "unavailable";
        return formal.onExit(Object.freeze({ reason, initialAction }));
      });
      return formal.exit;
    }
    if (this.canPersist === false) {
      this.originalRng = null;
      this.activeBattleRng = null;
      window.dispatchEvent(new Event("dragon-trial-ended"));
      return;
    }
    this.setRuntimeEnabled(true);
    if (this.startMenu) {
      try {
        await this.startMenu.show(initialAction);
      } finally {
        if (this.gamebar) this.gamebar._clockHoldRequested = false;
        this.gamebar?.syncClock();
      }
      return;
    }
    await this.gamebar?.openSystemLoadDialog?.();
  },

  leaveScenarioForTitle() {
    this._scenarioAssemblyPending = null;
    this._scenarioAssemblyIncomplete = null;
    cancelLegionSlotBatch(this);
    this._strategicBattleFailure = null;
    this._strategicCityRequest = null;
    this.engagementFx.reset();
    // P91：回标题同时废除旧 UI continuation（与 reset 队列同理）。
    clearNativeUiContinuations(this);
    // 挂起中的规则消息模态属于旧剧本：resume带旧scenario/ticket，
    // 留之则load后触发抛mismatch冻新局；剧本整体替换，丢尾合法。
    clearNativeSuspendContinuations(this);
    this.score.title();
    this.opening?.showFinished();
    clearMapPointerClockHold();
    this.engageTransition?.cancel?.();
    this.engageTransition = null;
    if (this.gamebar) {
      // GameBar会跨剧本复用；先取消旧剧本的自动关闭计时器和战略消息FIFO，
      // 避免下一局触发旧宣战/谈判闭包或显示过期对白。
      this.gamebar.resetScenarioUi?.();
      this.gamebar._clockHoldRequested = true;
      this.gamebar.submenuOpen = false;
      this.gamebar.miniOpen = false;
      this.gamebar.resOpen = false;
      this.gamebar.selFaction = null;
      this.gamebar.resetSystemDialogs();
      this.gamebar.selectedSubmenu = null;
      this.gamebar.selectedCity = null;
      this.gamebar.listDialog = null;
      this.gamebar.cityInspection.reset();
      this.gamebar.formation.reset();
      this.gamebar.resetFinanceDialogs();
      this.gamebar.baseMenu = null;
      this.gamebar.personnelMenu = null;
      this.gamebar.adviceMenu = null;
      this.gamebar.closeProposalAudience?.();
      this.gamebar.legionMenu = null;
      this.gamebar.march.reset();
      this.gamebar.hoverAct = null;
      this.gamebar.syncClock();
    } else if (this.clock) {
      this.clock.hold = true;
    }
    this.dispatching = null;
    this.exitConfirmed = false;
    this.hud?.closeAll?.();
    if (this.view) {
      this.view.selectedCity = null;
      this.view.hoverTarget = null;
      this.view.draw();
    }
    this.gameStarted = false;
    document.body.classList.remove("game-active");
    this.view.seasonImg = null;
    this.scenario = null;
    this.clock = null;
  },

  // Tactical entry/exit ownership and startup errors share one adapter.
  ...createStrategicBattleMethods(),

  checkTrustGameOver() {
    return cmd.checkTrustGameOver(this);
  },

  completePlayerWarDeclaration(targetFaction) {
    return completePlayerWarDeclaration(this, targetFaction);
  },

  setScenario(i, playerFaction = null, advisor) {
    const raw = createNewGameScenario(
      this.content ? this.content.chapter(i)?.template : this.data.scenarios[i],
      playerFaction,
      advisor,
    );
    return this.loadState(raw, i, {
      initializeDiplomacy: playerFaction != null,
      mode: "fresh",
    });
  },

  /** 公共装配路径: 剧本与读档共用 (raw=parse_sinario/parse_save 输出的 state) */
  async loadState(
    raw,
    idx,
    {
      rngSnapshot = null,
      initializeDiplomacy = false,
      mode = "restore",
      metadata = null,
      roadMemory = null,
      movementMemory = null,
      terrainMemory = null,
      cityCache = null,
      savedSlot = null,
      savedLabel = null,
      target = null,
    } = {},
  ) {
    this.assertFormalCurrent();
    const priorWorld = this.world, priorContent = this.content;
    const loadedWorld = target?.world ?? priorWorld,
      loadedContent = target?.content ?? priorContent;
    const entry = this._gameEntryRequest,
      previousClock = this.clock;
    const prior = this._scenarioAssemblyPending;
    const previousHold =
      prior && prior.preflightClock === previousClock
        ? prior.previousHold
        : previousClock?.hold;
    const assembly = { preflightClock: previousClock, previousHold };
    rngSnapshot = structuredClone(rngSnapshot);
    this._scenarioAssemblyPending = assembly;
    if (this.gamebar) this.gamebar.syncClock();
    else if (previousClock) previousClock.hold = true;
    const assertCurrentPreflight = () => {
      this.assertFormalCurrent();
      if (
        this._scenarioAssemblyPending !== assembly ||
        this.world !== priorWorld ||
        this.content !== priorContent ||
        this._gameEntryRequest !== entry ||
        this.clock !== previousClock
      )
        throw new DOMException("Scenario assembly superseded", "AbortError");
    };
    let prepared;
    try {
      prepared = await prepareScenario({
        raw,
        idx,
        content: loadedContent,
        world: loadedWorld,
        mapExtent: true, // Only the admitted world-grid road asset activates expanded assembly.
        mode,
        metadata,
        roadMemory,
        movementMemory,
        terrainMemory,
        cityCache,
      });
      assertCurrentPreflight();
      // v2 never reaches initPlayer/buildArmies/diplomacy or the default v1 facades.
      assertPlayableScenario(prepared);
      target?.bound?.formal.assertCurrent();
    } catch (error) {
      if (this._scenarioAssemblyPending === assembly) {
        this._scenarioAssemblyPending = null;
        if (this.gamebar) this.gamebar.syncClock();
        else if (this.clock === previousClock && previousClock)
          previousClock.hold =
            Boolean(this._scenarioAssemblyIncomplete) || previousHold;
        this.hud?.flashEvent?.("道路資料載入失敗，無法裝配此局。");
        globalThis.__dragonDebug?.reportError?.(
          "strategic map navigation assets failed to load",
          error,
        );
      }
      throw error;
    }
    // Protect installed/partially written state independently of the replaceable
    // preflight ticket. A rejected replacement must not release or revive it.
    if (savedSlot !== null && this.gameStarted && (target?.bound || (!this.startMenu && !this._formalEntry))) {
      // Titleless /play: leave the old scene only after the chosen snapshot is prepared.
      this.leaveScenarioForTitle();
      this._scenarioAssemblyPending = assembly;
      this.gamebar._clockHoldRequested = false;
      if (target?.bound) {
        this._formalEntry.close?.();
        this._formalBound = target.bound;
        this._formalEntry = { ...target.bound.formal };
        this.saveRepository = target.bound.saveRepository;
        this.saves = target.saves;
      }
    }
    if (target) {
      this.world = loadedWorld;
      this.content = loadedContent;
      this.data = loadedContent.data;
    }
    this._scenarioAssemblyIncomplete = assembly;
    // Commit boundary. Later failures retain existing partial assembly semantics.
    cancelLegionSlotBatch(this);
    this._strategicBattleFailure = null;
    this.engagementFx.reset();
    // P91：剧本提交同时废除旧 UI continuation（与 reset 队列同理）。
    clearNativeUiContinuations(this);
    clearNativeSuspendContinuations(this);
    clearMapPointerClockHold();
    this.engageTransition?.cancel?.();
    this.engageTransition = null;
    this._legionDailySettlementDeferred = false;
    this._legionDailySettlementSlots = null;
    this._strategicWeatherTickDeferred = false;
    this._strategicCityRequest = null;
    this._strategicEventPostMessageRngPending = false;
    this._factionTickDeferred = false;
    this.dispatching = null;
    this.scenarioIdx = idx;
    this.scenario = prepared.scenario;
    if (mode === "fresh") this.loadedSaveSlot = null;
    if (this.clock) this.clock.hold = true;
    normalizeDisasterMapObjectState(this.scenario);
    normalizeWeatherCloudState(
      this.scenario,
      this.data.scenarios[idx]?.weatherClouds ?? [],
      this.data.scenarios[idx]?.weatherCloudBounds ?? null,
    );
    // KI.EXE 仅在0x0077启动路径调用一次0xEC82；切换标题、新局或读档
    // 不会重新播种。Web首次装配已按本地BIOS式时钟建流，sidecar读档才恢复
    // 保存时的精确状态；无sidecar DOS档继续当前进程流。
    this.originalRng ??= createOriginalBattleRng(originalBiosClockFromDate());
    if (rngSnapshot) this.originalRng.restore(rngSnapshot);
    this.activeBattleRng = this.originalRng;
    const loadedScenario = this.scenario;
    let ownedClock = this.clock;
    const assertCurrentAssembly = () => {
      this.assertFormalCurrent();
      if (
        this._scenarioAssemblyPending !== assembly ||
        this._scenarioAssemblyIncomplete !== assembly ||
        this._gameEntryRequest !== entry ||
        this.content !== loadedContent ||
        this.scenario !== loadedScenario ||
        this.world !== loadedWorld ||
        this.clock !== ownedClock
      )
        throw new DOMException("Scenario assembly superseded", "AbortError");
    };
    assertCurrentAssembly();
    cmd.initPlayer(this.scenario); // ★原版剧本头FF=未指定→默认势力0/信赖100
    // 1B05 F18 DEC / 1B12 G00 clear: only this new game's selected NPC.
    // Snapshot restore must retain saved attr/count, never replay selection.
    if (mode === "fresh") initializeFreshPlayerAdvisor(this.scenario);
    // P87 (KI 1B17-equivalent): CFD bound once CFF is resolved; one point
    // covers fresh assembly and snapshot restore alike. Absent = unselected.
    bindNativePlayerFactionPointer(this.scenario, "loadState/initPlayer");
    if (initializeDiplomacy) initializeStrategicDiplomacy(this);
    // 單機版產品決定（非原版機制，僅桌面殼）：裝配完成後先套用玩家本地武將覆蓋層，再重算評價。
    // generalId 本身含遊戲前綴（<gameId>#general-…），因此一份扁平表即可跨遊戲查表。
    // 覆蓋只改「這局剛裝配出來的名將檔案」，既有存檔已自帶快照，不受影響。
    const shellAssembly = globalThis.wolongShell?.assembly;
    if (shellAssembly?.overrides) {
      for (const record of this.scenario.generals ?? []) {
        const value = record?.generalId ? shellAssembly.overrides[record.generalId] : undefined;
        if (!value) continue;
        if (value.ability && record.ability) Object.assign(record.ability, value.ability);
        if (typeof value.zi === 'string') record.zi = value.zi;
        if (typeof value.hao === 'string') record.hao = value.hao;
        // 頭像：portraitKey 是資源鍵，255 以內同時寫回原生 byte 欄位。
        if (typeof value.portrait === 'string') {
          record.portraitKey = value.portrait;
          if (/^\d+$/.test(value.portrait) && Number(value.portrait) <= 255) record.portrait = Number(value.portrait);
        }
        // 原版 attr bit4 = 勢力被滅被俘時自盡。
        if (typeof value.suicide === 'boolean') {
          const attr = record.attr ?? 0;
          record.attr = value.suicide ? (attr | 0x10) : (attr & ~0x10);
        }
      }
    }
    // 1B12 advisor removal / 1B29 diplomacy precede 1BE9→533D→55A6.
    // Web IndexedDB restores an exact mid-game snapshot, not the DOS entry;
    // preserve its stored G1F (including inactive/127), never refresh on restore.
    // 單機版產品決定：殼內讀檔也重算（時機改變，55A6 葉的 slot 0..126 與 attr>=0x80 條件不變）。
    if (mode === "fresh" || shellAssembly !== undefined) performScenarioGeneralRatingRefresh(this.scenario);
    this.gamebar?.setDefaultSelFaction(); // 小地图默认查看第一个非玩家势力
    buildArmies(this.scenario); // 新游戏保持空军团表；存档军团归一化坐标、槽位和主将名
    const loadedDate = this.scenario.save_date;
    const startMonth =
      loadedDate && 1 <= loadedDate.month && loadedDate.month <= 12
        ? loadedDate.month
        : this.scenario.start.month;
    const requestedDay = loadedDate?.day ?? this.scenario.start.day;
    const startYear = loadedDate?.year ?? this.scenario.start.year;
    const seasonReady = this.setSeason(
      seasonOf(startMonth),
      () =>
        this._scenarioAssemblyPending === assembly &&
        this.scenario === loadedScenario,
      startMonth % 3 === 0 ? Math.min(16, Math.max(1, requestedDay | 0)) : 16,
    );
    // 新游戏使用章节起始日；存档使用 parse_save/snapshotState 的 save_date。
    const clockOptions = {
      startYear,
      // Restored calendar owns its era; never reapply the chapter's opening era.
      startEra: loadedDate ? loadedDate.era ?? null : this.scenario.start.era ?? null,
      startMonth,
      startDay: Math.max(1, requestedDay | 0),
      onStrategicTick: (c) => {
        const batchStart = this.scenario._legionBatchCursor ?? 0;
        const cityCursor = this.scenario._cityTickCursor ?? 0;
        // 表现层只用它判断某次道路单步的插值是否仍属于当前战略更新。
        // 不进入规则、RNG 或存档。
        this.scenario._strategicTickSerial = c.strategicTickSerial;
        aiTick(this, {
          legionBatchStart: batchStart,
          cityIndex: cityCursor,
          hour: c.hour,
          runFactionTick: false,
        });
        // Both native and grid city/legion pumps own the 3F6F / 25FF
        // cursor commits, including asynchronous TALK returns.
      },
      onStrategicUpdateComplete: (c) => this.prepareMapObjects(c),
      onSyncHold: () => this.gamebar?.syncClock?.(),
      onHour: (c) => {
        // KI:9377: one date step, at hour 1 on the first 16 days of a season.
        if (c.hour === 1 && c.month % 3 === 0 && c.day <= 16)
          void this.setSeason(seasonOf(c.month), () => this.clock === c, c.day);
        this.score.calendar(c); // KI:1DE9 before 3E11; no audio await/clock mutation
        // 0x1D8E 仅在CF2达到8时调用一次0x3E11：先泵一个全局事件槽，
        // 再对当前势力做财政危机、预备兵维护累计和外交官维护。
        tickStrategicWarEvents(this);
        tickFactionStrategicState(this);
      },
      onMonthEnd: (c) => {
        // ★对应 KI.EXE call 0x5358
        const rep = processMonthlyFiscalSettlement(this, c);
        this.hud.showSettlement(rep);
        // 5921/5999玩家消息挂起时，剩余月结步延后为deferredTail（原版
        // CDE+8810阻塞语义）；无挂起则按5358序立即顺序执行。
        const nativeBlocked = !!(
          scenarioNativeRoadContext(this.scenario) ||
          hasNativeLegionSlots(this.scenario)
        );
        const runRemainingMonthEndSteps = () => {
          processMonthlyGeneralRatings(this); // ★0x5391→0x55A6 固定0..126派生评分
          monthlyDiplomacyAI(this); // ★0x5394→0x2BD9 关系变化/type-1宣战事件
          processMonthlyBudgetProducers(this); // ★0x5397/539A→5715/578F type4/5预算
          enqueueMonthlyDisasterEvents(this); // ★0x539D/0x53A0→type11/12
          enqueueDeficitTrustEvent(this); // ★0x53A3→0x57FE type-13负资金信赖处罚
          processMonthlyPolicyActivation(this); // ★0x53A6：严格8B政策镜像与5E80表现返回
          monthlyAI(this); // ★只清理退场军团；通关后不再触发D7END过场
          cmd.monthEnd(this); // ★征兵到达；天灾/暴动已排入type11/12
          // native场景登场由585F逐月倒数驱动；v1静态阈值法会腐蚀G18。
          if (!nativeBlocked) monthlyAppear(this);
        };
        // ★0x538E→0x585F/0x5940 type-9武将回归事件
        if (
          processMonthlyGeneralFates(this, runRemainingMonthEndSteps) !==
          "suspended"
        )
          runRemainingMonthEndSteps();
      },
      onDay: null,
    };
    this.clock = this.trialGate ? new TrialStrategicClock({ gate: this.trialGate, ...clockOptions }) : new Clock(clockOptions);
    ownedClock = this.clock;
    this.clock.hold = true; // this load owns the hold until its final ready barrier
    this.clock.day = Math.min(this.clock.day, this.clock.daysInMonth);
    this.clock.sub = Math.max(
      0,
      Math.min(8, Number(this.scenario.save_sub) || 0),
    );
    this.clock.hour = Math.max(
      0,
      Math.min(23, Number(this.scenario.save_hour) || 0),
    );
    this.score.strategy(); // loaded month, not the graphics season callback
    if (this.hud) {
      this.hud.buildLegend();
      this.hud.refreshInfo();
    }
    this.view.fit();
    // 开局定位: 地图中心 = 玩家势力首都
    const meF = this.scenario.factions.find(
      (f) => f.idx === this.scenario.player_faction,
    );
    if (meF && meF.capital != null) {
      const cap = this.scenario.city(meF.capital);
      if (cap) {
        const [wxp, wyp] = this.view.cityPixel(cap);
        this.view.cam.x = innerWidth / 2 - wxp;
        this.view.cam.y = innerHeight / 2 - wyp;
        this.view.clampCam();
      }
    }
    this.view.draw();
    this.checkTrustGameOver(); // 读入 trust=0 的坏档也立即进入结束画面
    const ready = await seasonReady;
    assertCurrentAssembly();
    this._scenarioAssemblyPending = null;
    this._scenarioAssemblyIncomplete = null;
    if (savedSlot !== null) {
      this.loadedSaveSlot = savedSlot;
      this._lastLoadedSaveLabel = savedLabel;
    }
    if (this.gamebar) this.gamebar.syncClock();
    else this.clock.hold = !this.runtimeEnabled;
    return ready;
  },

  /** 按调用顺序写入玩家浏览器的 IndexedDB；服务端不接收任何存档。 */
  async saveGame(slotIdx, label) {
    if (!this.checkFormalCurrent()) return { saved: "blocked", reason: "superseded" };
    if (this.canPersist === false) return { saved: "blocked", reason: "trial" };
    if (!this.runtimeEnabled) {
      this.hud?.flashEvent?.("遊戲目前已暫停，無法存檔。");
      return { saved: "blocked" };
    }
    // A queued save belongs to its calling session, not the next scene that
    // happens to occupy this shared App when the queue or IDB completes.
    const owner = [
      "scenario", "scenarioIdx", "world", "content", "clock", "saveRepository",
      "_gameEntryRequest", "_scenarioAssemblyPending", "_scenarioAssemblyIncomplete",
    ].map((key) => [key, this[key]]);
    const isCurrent = () => this.checkFormalCurrent() && this.canPersist !== false &&
      owner.every(([key, value]) => this[key] === value);
    const repository = this.saveRepository;
    const operation = async () => {
      if (!isCurrent()) return { saved: "blocked", reason: "superseded" };
      if (!this.runtimeEnabled) return { saved: "blocked" };
      if (!canSnapshotState(this)) {
        this.hud?.flashEvent?.("戰鬥處理中，現在無法存檔。");
        return { saved: "blocked" };
      }
      try {
        if (this._formalEntry?.checkStatus) {
          await this.refreshFormalStatus();
          if (!isCurrent()) return { saved: "blocked", reason: "superseded" };
          if (!this.runtimeEnabled || !canSnapshotState(this))
            return { saved: "blocked" };
        }
        const append = slotIdx === null && (this._formalEntry || this.playRelease !== undefined);
        let sv = snapshotState(this, append ? 0 : slotIdx, label);
        if (this.playRelease !== undefined) sv.webMeta.playRelease = this.playRelease;
        // Stored snapshots are immutable to gameplay; copy the index, not every
        // other archive's full rule RAM, when replacing one record.
        const previous = this.saves;
        const next = { schema: 1, slots: previous.slots.slice() };
        const index = next.slots.findIndex((saved) => saved.slot === slotIdx);
        if (index >= 0) {
          sv = await repository.put(sv);
          next.slots[index] = sv;
        } else {
          sv = await repository.add(sv);
          next.slots.push(sv);
        }
        // The transaction has committed; retirement cannot turn that into an
        // abort. Acknowledge it without installing old UI/slot state.
        if (!isCurrent() || this.saves !== previous)
          return { saved: "superseded", committed: true, slot: sv.slot };
        slotIdx = sv.slot;
        this.saves = next;
      } catch (error) {
        console.error("[wolong] local save failed", error);
        if (isCurrent()) this.hud?.flashEvent?.("本機存檔失敗，原存檔未變更。");
        return { saved: "failed", error };
      }
      this.loadedSaveSlot = slotIdx;
      this.hud?.flashEvent?.(this._formalEntry || this.playRelease !== undefined ? '存檔成功。' : `存檔：槽${slotIdx + 1} ${label}`);
      return { saved: "local" };
    };
    const queued = this._saveQueue.then(operation, operation);
    this._saveQueue = queued.catch(() => null);
    return queued;
  },

  /** 读档: 用浏览器本地槽位状态覆盖当前场景 */
  async loadSave(slotIdx, target = null) {
    if (this.canPersist === false) return false;
    const sv = this.saves?.slots.find((s) => s.slot === slotIdx);
    if (!sv?.played || !sv.state) return false;
    // Reject old/invalid phases before changing the scene, RNG or slot.
    // Restoration deep-clones; playing never mutates the stored snapshot.
    const admitted = admitSavedScenario(sv, target ? { content: target.content, data: target.content.data, world: target.world } : this);
    await this.loadState(admitted.raw, admitted.idx, {
      target,
      mode: "restore",
      metadata: admitted.metadata,
      roadMemory: admitted.roadMemory,
      movementMemory: admitted.movementMemory,
      terrainMemory: admitted.terrainMemory,
      cityCache: admitted.cityCache,
      rngSnapshot: sv.webMeta?.originalRng ?? null,
      savedSlot: slotIdx,
      savedLabel: sv.label,
    });
    return true;
  },

  setSeason(i, isCurrent = () => true, day = 16) {
    this.assertFormalCurrent();
    this.seasonIdx = i;
    const world = this.world, scenario = this.scenario;
    const request = this._seasonRequest = { world, i, day };
    return world.loadSeason(SEASONS[i], day).then((img) => {
      if (!this.checkFormalCurrent() || !isCurrent() || this.world !== world ||
          this.scenario !== scenario || this._seasonRequest !== request) return;
      this.view.seasonImg = img;
      if (this.gameStarted) this.view.draw();
    }).catch(error => {
      if (this._formalEntry && !this.checkFormalCurrent()) return;
      throw error;
    });
  },
};
app.score = new ScoreDirector(app.music, () => app.clock);
// Observe retirement before a DOM command, including HUD and tactical buttons.
// After disposal the host owns its own confirmation/navigation controls.
for (const type of ["pointerdown", "mousedown", "mouseup", "click", "contextmenu", "keydown", "keyup", "wheel"]) {
  window.addEventListener(type, event => {
    if (app._formalEntry && !app._formalEntry.ended && !app.checkFormalCurrent()) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true, passive: false });
}

const canvas = document.querySelector("#cv");
window.__app = app; // 调试句柄(控制台可用 __app.clock 等)
window.app = app;
app.view = new MapView(canvas, () => app.scenario, () => app.world?.definition);
app.view.app = app;
// M2：大地图只读投影取装配体地形（scenarioNativeRoadContext），只读，不推进规则。
app.view.getTerrain = () => {
  try {
    return scenarioNativeRoadContext(app.scenario)?.terrain ?? null;
  } catch {
    return null;
  }
};
attachInput(app.view, {
  beginPanelDrag: (x, y) => app.gameStarted && app.gamebar?.beginPanelDrag(x, y),
  uiHit: (x, y) => app.gamebar?.hitTest(x, y) ?? false,
  onHover: (target, e) => {
    if (!app.gameStarted || !app.hud) return;
    // UI (工具栏/面板/弹窗) 区域内不触发地图拾取
    if (app.gamebar?.hitTest(e.clientX, e.clientY)) {
      const changed = app.gamebar.hover(e.clientX, e.clientY);
      app.hud.showTooltip(null);
      if (changed || app.view.hoverTarget) {
        app.view.hoverTarget = null;
        app.view.draw();
      }
      return;
    }
    // 据点/军团交互：仅显示光标，不弹出悬停提示
    const moved = app.view.hoverTarget !== target;
    app.view.hoverTarget = target;
    app.hud.showTooltip(null);
    if (moved && !mouseDown) app.view.draw();
  },
  onSelect: (target, e) => {
    // 标题选单有独立输入绑定；战略层全局右键监听不得穿透到持久GameBar。
    if (!app.gameStarted || !app.scenario) return;
    // UI 点击优先消费 (工具栏图标/子菜单/小地图城点/设置菜单/弹窗)
    if (app.gamebar?.click(e.clientX, e.clientY, e.button, target)) {
      app.view.draw();
      return;
    }
    const sc = app.scenario;
    // 出征目标选择模式
    if (
      app.dispatching &&
      target?.type === "city" &&
      target.city !== app.dispatching
    ) {
      const r = cmd.dispatch(sc, app.dispatching, target.city);
      app.hud.flashEvent(r.ok ?? r.err);
      app.dispatching = null;
      app.view.hoverTarget = null;
      app.view.draw();
      return;
    }
    app.dispatching = null;
    app.view.hoverTarget = null;

    if (target?.type === "legion") {
      app.gamebar.showLegionCard(target.legion);
      app.gamebar.syncClock();
      app.view.draw();
      return;
    }

    if (target?.type === "city") {
      app.gamebar.cityInspection.inspect(target.city);
      return;
    }

    // 4、除点击据点中心或行走军团外，在地图其它地方左键点击没有任何功能
  },
  onWheel: (e) => {
    if (!app.gameStarted || !app.scenario) return;
    if (app.gamebar?.wheel(e.clientX, e.clientY, e.deltaY)) return;
  },
});
let mouseDown = false;
// 高频pointer事件只保存最新位置；战略RAF在下一可见帧统一执行hit-test和重绘，
// 避免一次鼠标移动触发多次完整Canvas重画。
let queuedMapPointer;
let mapRedrawRequested = false;
function queueMapPointer(x, y) {
  queuedMapPointer = { x, y };
}
function clearQueuedMapPointer() {
  queuedMapPointer = null;
}
function requestMapRedraw() {
  mapRedrawRequested = true;
}
canvas.addEventListener("mousedown", (e) => {
  if (e.button === 0) mouseDown = true;
});
addEventListener("mouseup", (e) => {
  if (e.button === 0) mouseDown = false;
});

// 用户批准的Web交互：地图移动先暂停战略，静止满1秒才自动恢复。它是
// 指针可点击性的产品决定，不参与原版规则、RNG或路线；GameBar同步其它
// 模态hold时必须保留这个独立holder。
const MAP_POINTER_IDLE_HOLD_MS = 1000;
let mapPointerHoldTimer = null;
function holdMapPointerClock() {
  if (app.mapPointerHold) return;
  app.mapPointerHold = true;
  app.gamebar?.syncClock?.();
}
function releaseMapPointerClock() {
  if (!app.mapPointerHold) return;
  app.mapPointerHold = false;
  app.gamebar?.syncClock?.();
}
function deferMapPointerClockResume() {
  holdMapPointerClock();
  if (mapPointerHoldTimer != null) clearTimeout(mapPointerHoldTimer);
  mapPointerHoldTimer = setTimeout(() => {
    mapPointerHoldTimer = null;
    releaseMapPointerClock();
  }, MAP_POINTER_IDLE_HOLD_MS);
}
function clearMapPointerClockHold() {
  if (mapPointerHoldTimer != null) clearTimeout(mapPointerHoldTimer);
  mapPointerHoldTimer = null;
  releaseMapPointerClock();
}
canvas.addEventListener("mousemove", (event) => {
  queueMapPointer(event.clientX, event.clientY);
  if (
    app.gameStarted &&
    app.scenario &&
    app.runtimeEnabled &&
    !app.gamebar?.hitMapChrome?.(event.clientX, event.clientY)
  )
    deferMapPointerClockResume();
});
canvas.addEventListener("mouseleave", () => {
  clearQueuedMapPointer();
});
addEventListener("resize", requestMapRedraw);

// 全局刷新或关闭防丢失保护 (首选游戏内弹窗，回车/右键默认返回游戏)
window.addEventListener(
  "keydown",
  (e) => {
    if (app.gamebar?.exitConfirmDialog) {
      if (e.key === "Enter" || e.code === "NumpadEnter") {
        e.preventDefault();
        e.stopPropagation();
        app.gamebar.closeExitConfirmDialog();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        app.gamebar.closeExitConfirmDialog();
        return;
      }
    }

    const isRefreshKey =
      e.key === "F5" ||
      ((e.ctrlKey || e.metaKey) &&
        (e.key === "r" || e.key === "R" || e.code === "KeyR"));
    const isCloseKey =
      (e.ctrlKey || e.metaKey) &&
      (e.key === "w" || e.key === "W" || e.code === "KeyW");

    if (isRefreshKey || isCloseKey) {
      if (app.gameStarted && app.scenario) {
        e.preventDefault();
        e.stopPropagation();
        app.gamebar?.openExitConfirmDialog?.(isRefreshKey ? "reload" : "close");
      }
    }
  },
  { capture: true },
);

window.addEventListener(
  "contextmenu",
  (e) => {
    if (app.gamebar?.exitConfirmDialog) {
      e.preventDefault();
      e.stopPropagation();
      app.gamebar.closeExitConfirmDialog();
    }
  },
  { capture: true },
);

window.addEventListener("beforeunload", (e) => {
  if (app.exitConfirmed || !app.gameStarted || !app.scenario) return;
  e.preventDefault();
  const msg = "刷新或关闭会丢失当前进度，请检查是否已存档。";
  e.returnValue = msg;
  return msg;
});

// 章節窗模式（2026-11-08 用戶決定：同頁異步刷新）。啟動時與運行中切換遊戲走同一個入口，
// 只重建章節目錄與正式會話綁定，不重啟 App、不重播開場音樂。
function applyFormalCatalog(app, formalEntry) {
  // 選章之前只要目錄：章節窗顯示名稱與日期，勢力與世界等選完章再載入。
  const scenarios = formalEntry.catalog.map(row => ({ name: row.name, start: { ...row.start }, factions: [],
    // 勢力窗用發佈時寫進索引的清單（選章前就能秒開，不必先讀該章 JSON）。形狀同 _factionRows。
    factionRows: (row.factions ?? []).map(faction => ({ cols: [faction.monarch, faction.advisor,
      `${faction.nGenerals}`, `${faction.nCities}`, faction.capital] })) }));
  app.content = Object.freeze({ data: Object.freeze({ scenarios: Object.freeze(scenarios) }),
    chapters: Object.freeze(formalEntry.catalog.map((row, index) => Object.freeze({
      id: row.chapterId, name: row.name, official: row.official, legacyScenarioIndex: index }))),
    chapter: () => null });
  app.data = app.content.data;
  app._formalEntry = formalEntry;
  app.saves = { slots: [] };
  app.saveRepository = null;
  // ①選完章：只拉這一章的位元組（城市／武將／勢力），把模板放回目錄的同一格；
  // ②選完勢力：才建立環境（世界資源、存檔庫）。到哪一步調哪一步的資料。
  app._formalPrepareChapter = async index => {
    if (formalEntry.pendingIndex === index && formalEntry.pendingPack) {
      formalEntry.pendingPack.assertCurrent();
      return formalEntry.pendingPack.chapter;
    }
    const pack = await formalEntry.openChapter(index);
    formalEntry.assertCurrent();
    const chapter = pack?.chapter;
    if (!chapter || pack.identity.chapterId !== formalEntry.catalog[index].chapterId) throw new Error("formal chapter identity mismatch");
    app.data = { scenarios: formalEntry.catalog.map((row, at) => (at === index
      ? chapter : scenarios[at])) };
    app.content = Object.freeze({ ...app.content, data: Object.freeze({ scenarios: Object.freeze(app.data.scenarios) }) });
    formalEntry.pendingPack = pack;
    formalEntry.pendingIndex = index;
    return chapter;
  };
  app._installFormalChapter = async (index, playerFaction) => {
    const pack = formalEntry.pendingPack;
    if (!pack || formalEntry.pendingIndex !== index) throw new Error("selected formal chapter must be loaded first");
    const loaded = await formalEntry.openEnvironment(pack, playerFaction);
    formalEntry.assertCurrent();
    app.content = loaded.environment.content;
    const chapter = app.content.chapter(0);
    app.data = app.content.data;
    app.world = loaded.environment.world;
    app.saveRepository = loaded.saveRepository;
    app.saves = await loaded.saveRepository.load();
    formalEntry.chapter = chapter;
    formalEntry.pendingPack = null;
    return chapter;
  };
}

// 标题阶段只读取章节目录和本机存档；地图/道路/战斗数据在确认进入游戏后加载。
export async function startApp(opening, { trial = null, formal = null, formalBinder = null, advisor = null } = {}) {
  let formalEntry = null;
  if (formal !== null) {
    const environment = formal.environment, repository = formal.saveRepository, catalog = formal.catalog ?? null;
    if (trial !== null || typeof formal.onExit !== "function" ||
        !(formal.checkStatus == null || typeof formal.checkStatus === "function") ||
        !(formal.savedSlot == null || Number.isSafeInteger(formal.savedSlot) && formal.savedSlot >= 0))
      throw new TypeError("Explicit formal session and exit owner required");
    if (catalog === null) {
      if (!environment?.content || !environment.world || !Number.isInteger(environment.player) ||
          typeof environment.assertCurrent !== "function" ||
          !["load", "list", "get", "put", "add"].every(key => typeof repository?.[key] === "function"))
        throw new TypeError("Explicit formal environment, repository and exit owner required");
      environment.assertCurrent();
      formalEntry = { assertCurrent: environment.assertCurrent.bind(environment), onExit: formal.onExit,
        checkStatus: formal.checkStatus ?? null,
        content: environment.content, world: environment.world, player: environment.player,
        repository, savedSlot: formal.savedSlot ?? null, ended: false, exit: null, failure: null,
        catalog: null, openChapter: null, chapter: null };
    } else {
      // 章節窗模式（2026-11-08）：正式會話只先拿到「章節目錄」（名稱／日期），
      // 章節窗與勢力窗由程式自己的 StartMenu 畫（與內置同一套渲染與逐級右鍵返回），
      // 選完章才載入該章位元組——到哪一步調哪一步的資料。
      if (!Array.isArray(catalog) || !catalog.length || typeof formal.openChapter !== "function" ||
          typeof formal.assertCurrent !== "function")
        throw new TypeError("Formal catalog, chapter loader and current guard required");
      formal.assertCurrent();
      formalEntry = { assertCurrent: formal.assertCurrent.bind(formal), onExit: formal.onExit,
        checkStatus: formal.checkStatus ?? null,
        content: null, world: null, player: null, repository: null,
        savedSlot: null, ended: false, exit: null, failure: null,
        catalog, openChapter: formal.openChapter, openEnvironment: formal.openEnvironment, chapter: null };
    }
  }
  if (formalEntry) Object.assign(formalEntry, { records: formal.records, close: formal.close });
  if (app._bootStarted) throw new Error("App already started; open a new trial window");
  app._bootStarted = true;
  try {
  app.opening = opening;
  app.runtimeEnabled = false;
  if (formalEntry?.catalog) {
    applyFormalCatalog(app, formalEntry);
  } else if (formalEntry) {
    app._formalEntry = formalEntry;
    app.content = formalEntry.content;
    app.world = formalEntry.world;
    app.saveRepository = formalEntry.repository;
    app.saves = await app.saveRepository.load();
    app.assertFormalCurrent();
  } else if (trial) {
    if (trial.persistent === true) {
      app.playRelease = trial.identity.draftRevision;
      app._openSavedChapter = trial.openSavedChapter;
      // b2 发布玩：持久存档，按游戏隔离库；canPersist 保持非 false 即允许存读。
      app.saveRepository = createSaveRepository(createIndexedDbSaveBackend({ databaseName: playSaveDatabaseName(trial.identity.gameId) }));
      app.saves = await app.saveRepository.load();
    } else disableTrialPersistence(app, trial.identity);
    app.trialGate = trial.gate ?? null;
    app.content = trial.content;
    app.world = trial.world;
  } else {
    if (typeof formalBinder !== 'function') throw new TypeError('正式遊戲目錄不可用');
    app.saves = { slots: [] };
  }
  app.data = app.content?.data ?? null;

  app.speaker = speaker; // 0xCDE/0xCE7 PC喇叭音效复刻
  if (!trial && (!formalEntry || formalEntry.catalog !== null)) app.startMenu = new StartMenu(app);
  // 標題本身沒有世界、章節或存檔庫；選擇上架遊戲後才裝配。
  if (typeof formalBinder === "function") {
    app.resetTitleBinding = () => {
      if (!app._formalBound) return;
      app._formalBound.close();
      Object.assign(app, { content: null, data: null, world: null, saves: { slots: [] }, saveRepository: null, _formalBound: null, _formalEntry: null, _formalPrepareChapter: null, _installFormalChapter: null });
    };
    app.rebindFormalGame = async (gameId, mode = 'new', restoreFinished) => {
      const bound = await formalBinder({ gameId, mode, restoreFinished });
      if (!bound) return -1;
      app._formalBound = bound;
      if (mode === 'load') {
        const { environment, saveRepository, savedSlot } = bound;
        app._formalEntry = { ...bound.formal };
        Object.assign(app, { content: environment.content, data: environment.content.data, world: environment.world, saveRepository, saves: await saveRepository.load() });
        return savedSlot;
      }
      applyFormalCatalog(app, { ...bound.formal });
    };
  }
  app.score.title();
  document.addEventListener(
    "pointerdown",
    () => {
      speaker.unlockSfx();
      app.music.unlock();
    },
    { capture: true },
  );
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      app.engagementFx.pause();
      app.weatherFx.pause();
    }
  });
  // boot.js 取得单实例锁后挂载独立开场；这里不装配默认地图。
  globalThis.__dragonApp = app;
  if (formalEntry && formalEntry.catalog === null) {
    if (formalEntry.savedSlot === null) {
      const menu = new StartMenu(app, {advisorOnly:true});
      const choice = await menu.chooseDirectAdvisor(formalEntry.player);
      if (choice === undefined) return app.returnToTitle();
      await menu.withLoading('正在準備地圖與遊戲資源…', () => app.beginNewGame(0, formalEntry.player, choice));
    } else await app.beginSavedGame(formalEntry.savedSlot);
  } else if (trial) await app.beginNewGame(0, trial.player, advisor);
  else {
    await Promise.all([opening?.menuReady, app.startMenu._loadAssets()]);
    // runStartFlow 只認 0＝新遊戲；傳字串會落到 chooseSave（彈「讀取存檔」）。
    await app.startMenu.show(formalEntry ? 0 : undefined);
  } // 15秒或提前跳过后显示；弹窗流程独立于开场控制
  window.__aiTick = () => aiTick(app); // 调试句柄
  window.__monthlyAI = () => monthlyAI(app); // 调试句柄
  window.__monthlyAppear = () => monthlyAppear(app); // 调试句柄
  window.__monthlySettlement = () =>
    processMonthlyFiscalSettlement(app, app.clock); // 调试句柄：换月财务与据点结算

  // ── 主循环: 实时驱动游戏时钟 (对应 KI.EXE 0x1D8E) ──
  let last = performance.now(),
    uiAcc = 0,
    lastDateKey = "";
  function frame(now) {
    // 调度先行：任何逃逸异常都不能杀死主循环（P88：此前尾部调度，
    // onHour类异常曾永久冻结计时与光标；调度与工作解耦，异常仍上浮上报）。
    requestAnimationFrame(frame);
    const dt = now - last;
    last = now;
    if (!app.checkFormalCurrent() || !app.runtimeEnabled) {
      app.weatherFx.pause();
      return;
    }
    const pointerUpdate = queuedMapPointer;
    queuedMapPointer = undefined;
    let pointerChanged = false;
    if (pointerUpdate === null)
      pointerChanged = app.view.setPointer(null, null);
    else if (pointerUpdate !== undefined)
      pointerChanged = app.view.setPointer(pointerUpdate.x, pointerUpdate.y);

    app.gamebar?.syncClock?.(); // 模态弹窗开→计时冻结 (原版 [0xD2A]=1)
    app._advancingStrategicFrame = true;
    try {
      app.clock?.advanceFrame(dt);
    } finally {
      app._advancingStrategicFrame = false;
      if (app._strategicViewDirty) {
        app._strategicViewDirty = false;
        mapRedrawRequested = true;
        app.hud?.buildLegend?.();
      }
    }

    const c = app.clock;
    const effectsChanged = app.engagementFx.update(app.scenario, now, {
      enabled:
        app.gameStarted &&
        app.score.scene === "strategy" &&
        !app.engageTransition?.active,
      paused: document.hidden || !c || c.hold || c.speed <= 0,
    });
    // Each completed update prepared its own 2533 snapshot. A no-update outer
    // frame can expose the stored successor, but never advances the timer/RNG.
    const weatherEnabled = !document.hidden && app.gameStarted && !!c &&
      c.speed > 0 && !c.hold &&
      app.score.scene === "strategy" && !app.engageTransition?.active;
    if (weatherEnabled && !app.weatherFx.prepared) app.prepareMapObjects(c);
    const weatherChanged = app.weatherFx.update(app.scenario, now, {
      enabled: weatherEnabled && !c.hold, clock: c,
    });
    const isRunning =
      c &&
      c.speed > 0 &&
      !c.hold &&
      // HUD刚装配且没有模态时dialogCount允许缺省；undefined不能被误判为暂停。
      (app.hud?.dialogCount ?? 0) === 0 &&
      (!app.gamebar ||
        (!app.gamebar.listDialog &&
          app.gamebar.selectedSubmenu == null &&
          !app.gamebar.settingsOpen &&
          !app.gamebar.systemSaveDialog &&
          !app.gamebar.systemLoadConfirmDialog &&
          !app.gamebar.exitConfirmDialog));

    let mapDrawn = false;
    if (isRunning) {
      // 时钟流逝期间：逐帧重绘，驱动军团行走平滑插值 (60fps lerp)
      app.view.draw();
      mapDrawn = true;
    } else if (c) {
      // 暂停/冻结期间：仅在日期变化时重绘
      const key = `${c.year}/${c.month}/${c.day}/${c.hold ? 1 : 0}`;
      if (key !== lastDateKey) {
        lastDateKey = key;
        app.view.draw();
        mapDrawn = true;
      }
    }
    if (!mapDrawn && (pointerChanged || mapRedrawRequested || effectsChanged || weatherChanged)) {
      app.view.draw();
      mapDrawn = true;
    }
    mapRedrawRequested = false;

    uiAcc += dt;
    if (uiAcc >= 100) {
      // 10Hz 刷新日期显示
      uiAcc = 0;
      app.hud.refreshClock();
    }
    // 下一帧已在入口调度，此处不再调度（见P88注释）。
  }
  requestAnimationFrame(frame);
  } catch (error) {
    // A failed formal boot cannot leave a live partial assembly without its
    // host. Retire synchronously; do not await a user-confirmation/navigation
    // promise or misreport the original startup failure as a successful boot.
    if (formalEntry && app._formalEntry === formalEntry && !formalEntry.ended) {
      // A resource/repository error code is not evidence of game deletion.
      // Only the fixed environment's ownership guard can supply that fact.
      formalEntry.failure = new Error("Formal startup failed", { cause: error });
      try { formalEntry.assertCurrent(); }
      catch (ownerError) { if (ownerError instanceof Error) formalEntry.failure = ownerError; }
      void app.returnToTitle().catch((exitError) => {
        globalThis.__dragonDebug?.reportError?.("formal startup exit failed", exitError);
      });
    }
    throw error;
  }
}
