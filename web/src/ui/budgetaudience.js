// 月度預算接見（type4 內政官／type5 外交官），不是財政政策面板。
import { portrait } from '../core/assets.js';
import { clickSfx } from '../core/speaker.js';
import { getAdvisor } from '../game/advisor.js';
import { playerFaction } from '../game/commands.js';
import { applyFactionFundsDelta } from '../game/economy.js';
import { formatTalkTokens } from '../game/talk.js';

export function isBudgetAudience(p) {
  return p?.type === 'domestic-budget' || p?.type === 'envoy-budget';
}

// No approved grant has been posted. Release the native continuation as a refusal.
export function abandonBudgetAudience(p) {
  if (isBudgetAudience(p) && !p.budgetCommitted) p.nativeBudget?.commit?.(0, 2);
}

export function commitBudgetAudience(p) {
  if (!p || p.budgetCommitted || p.budgetGrant == null) return;
  p.budgetCommitted = true;
  const grant = Math.max(0, p.budgetGrant | 0);
  // native 39E8 提交（3ADF..3AF0）：由 ai.js 闭包经严格桥写 +1A 并
  // 563B 扣款；建议额 0 / 拒绝（outcome 2）无写入。native 不重新门控
  // 内政官（SI 在 32A9 出队时已固定）。
  if (p.nativeBudget) {
    p.nativeBudget.commit?.(grant, p.budgetCategory ?? (grant > 0 ? 0 : 2));
    return;
  }
  const domestic = p.type === "domestic-budget";
  if (
    domestic &&
    (p.city?.governor == null || p.city.governor !== p.advGen?.idx)
  )
    return;
  const budgetPoints = Math.min(255, Math.floor(grant / 128));
  if (grant > 0) {
    applyFactionFundsDelta(p.playerFaction, -grant);
    if (p.advGen) p.advGen.assignment_budget = budgetPoints;
  }
  if (p.type === "envoy-budget") {
    p.envoy.budget = budgetPoints;
    p.envoy.requested = p.budgetRequested;
    p.envoy.granted = grant;
    p.envoy.reportPending = false;
  }
}

function workerTalk(base, gen) {
  const raw = Math.max(0, gen?.talk_idx ?? 0) & 0xff;
  return base + (raw >= 3 ? raw - 3 : raw);
}

export class BudgetAudience {
  constructor(app, { current, schedule, dismissReport, close }) {
    this.app = app;
    this.current = current;
    this.schedule = schedule;
    this.dismissReport = dismissReport;
    this.close = close;
  }

  async prepare(message) {
    const { scenario: sc, world } = this.app;
    const domestic = message.type === 'domestic-budget';
    const me = playerFaction(sc);
    let worker, subject;
    if (domestic) {
      const city = sc.cities?.[message.cityIdx];
      if (!city || (!message.nativeBudget && city.governor == null)) return null;
      // 32A9/32E9: both native events have already fixed SI at dequeue.
      worker = sc.generals?.[message.nativeBudget ? message.nativeGeneral : city.governor];
      subject = { city };
    } else {
      const targetFaction = sc.factions?.find(f => f?.idx === message.targetIdx);
      const envoy = message.nativeBudget ? null : sc.envoys?.[message.targetIdx];
      if (!targetFaction || (!message.nativeBudget && !envoy)) return null;
      worker = message.nativeBudget ? sc.generals?.[message.nativeGeneral]
        : (envoy.gen_idx != null && sc.generals?.[envoy.gen_idx]) ||
          sc.generals?.find(g => g?.name?.trim?.() === envoy.name?.trim?.());
      subject = { targetFaction, envoy };
    }
    const monarch = me ? sc.monarchOf(me) : null;
    const advisor = getAdvisor(sc, me);
    if (!worker || !monarch) return null;
    const [workerImg, advisorImg, monarchImg] = await Promise.all([
      portrait(worker, world).catch(() => null),
      advisor && portrait(advisor, world).catch(() => null),
      portrait(monarch, world).catch(() => null),
    ]);
    // 39F1..39FA: floor the suggested nonzero request only, not keyboard input.
    const raw = Math.max(0, message.requested | 0);
    const requested = raw > 0 ? Math.max(500, raw) : 0;
    const lines = domestic
      ? await formatTalkTokens(56, '', '', worker.name.trim(), '', subject.city.name?.trim?.() || '據點')
      : await formatTalkTokens(57, (subject.targetFaction.monarch ?? '該勢力').trim(), '', worker.name.trim());
    return {
      type: message.type, playerFaction: me, ...subject, monarch, advisorGen: advisor, advGen: worker,
      workerImg, advisorImg, monarchImg, advImg: null, nativeBudget: message.nativeBudget ?? null,
      monarchLines: lines, workerRequestLines: null, advisorResultLines: null, workerResultLines: null,
      step: 'budget_report', requestTalkBase: domestic ? 278 : 319,
      budgetRequested: requested, budgetAmount: requested, budgetGrant: null, budgetHover: -1,
      reasonsHover: -1, timer: null, timerAction: null,
    };
  }

  async advance() {
    const p = this.current();
    if (!isBudgetAudience(p)) return;
    if (p.step === "budget_report") this.dismissReport(p);
    const targetName = (p.targetFaction?.monarch ?? "").trim();
    const cityName = p.city?.name?.trim?.() || "據點";
    const generalName = p.advGen?.name?.trim?.() || "";
    let talkIndex;
    let nextStep;
    let nextAction;

    if (p.step === "budget_report") {
      if (p.budgetRequested === 0) {
        p.budgetGrant = 0;
        talkIndex = workerTalk(
          p.requestTalkBase + 30,
          p.advGen,
        );
        nextStep = "budget_zero_worker";
        nextAction = () => void this.advance();
      } else {
        talkIndex = workerTalk(p.requestTalkBase, p.advGen);
        nextStep = "budget_request";
        nextAction = () => void this.advance();
      }
    } else if (p.step === "budget_request") {
      p.step = "envoy_budget_choice";
      p.timerAction = null;
      this.app.view.draw();
      return;
    } else if (p.step === "budget_zero_worker") {
      talkIndex = p.requestTalkBase + 35;
      nextStep = "budget_zero_advisor";
      nextAction = () => void this.advance();
    } else if (p.step === "budget_zero_advisor") {
      talkIndex = workerTalk(p.requestTalkBase + 36, p.advGen);
      nextStep = "envoy_budget_result";
      nextAction = () => this.close();
    } else if (p.step === "budget_advisor_result") {
      p.monarchLines = p.workerResultLines;
      p.step = "envoy_budget_result";
      this.schedule(3000, () => this.close());
      this.app.view.draw();
      return;
    } else {
      return;
    }

    const lines = await formatTalkTokens(
      talkIndex,
      targetName,
      "",
      generalName,
      `${p.budgetRequested}`,
      cityName,
    );
    if (this.current() !== p) return;
    if (nextStep === "budget_request" || nextStep === "budget_zero_worker") {
      this.app.score?.beginAudience(p);
      p.workerRequestLines = lines;
    } else if (nextStep === "budget_zero_advisor") {
      p.advisorResultLines = lines;
    }
    p.monarchLines = lines;
    p.step = nextStep;
    this.schedule(3000, nextAction);
    this.app.view.draw();
  }

  async answer(amount, mode) {
    const p = this.current();
    if (!isBudgetAudience(p) || p.budgetCommitting) return;
    const domestic = p.type === "domestic-budget";
    if (
      !p.nativeBudget &&
      domestic &&
      (p.city?.governor == null || p.city.governor !== p.advGen?.idx)
    ) {
      this.close();
      return;
    }
    // 0x3A88：键盘返回的1..499保持原值；500下限只在0x39E8入口建议额生效。
    const entered = Math.max(0, Math.min(30000, amount | 0));
    const grant = mode === "refuse" ? 0 : entered;
    const requested = p.budgetRequested;
    let category = 3;
    if (grant === 0) category = 2;
    else if (grant === requested) category = 0;
    else if (grant < requested) category = 1;
    p.budgetCategory = category;
    p.budgetCommitting = true;
    p.step = "budget_committing";
    p.budgetGrant = grant;

    const targetName = (p.targetFaction?.monarch ?? "").trim();
    const cityName = p.city?.name?.trim?.() || "據點";
    const generalName = p.advGen?.name?.trim?.() || "";
    const advisorTalk = p.requestTalkBase + 6 + category;
    const workerResultTalk = workerTalk(
      p.requestTalkBase + 10 + category * 5,
      p.advGen,
    );
    const [advisorLines, workerLines] = await Promise.all([
      formatTalkTokens(
        advisorTalk,
        targetName,
        "",
        generalName,
        `${grant}`,
        cityName,
      ),
      formatTalkTokens(
        workerResultTalk,
        targetName,
        "",
        generalName,
        `${grant}`,
        cityName,
      ),
    ]);
    if (this.current() !== p) return;
    p.budgetCommitting = false;
    p.advisorResultLines = advisorLines;
    p.workerResultLines = workerLines;
    p.monarchLines = advisorLines;
    p.step = "budget_advisor_result";
    this.schedule(3000, () => void this.advance());
    this.app.view.draw();
  }

  click(p, btn, row, keypad, barX) {
    if (btn === 2) {
      if (p.type === 'envoy-budget' || p.step === 'envoy_budget_choice' || p.budgetCommitting) return true;
      if (p.timer) clickSfx();
    } else if (btn !== 0) return true;
    else if (p.step === 'envoy_budget_choice') {
      if (row < 0) return true;
      clickSfx();
      if (row === 0) void this.answer(p.budgetRequested, 'accept');
      else if (row === 1) {
        p.step = 'envoy_budget_keypad';
        const initial = p.nativeBudget ? (p.nativeBudget.keypadDefault ?? 0) : p.budgetRequested;
        keypad.open(p.type, initial, 30000, Math.round((innerWidth - 288) / 2) - 8,
          Math.round((innerHeight - 176) / 2) + 20 + 96, barX, amount => {
            keypad.close();
            void this.answer(amount, 'adjust');
          });
      } else void this.answer(0, 'refuse');
      return true;
    } else if (p.step === 'envoy_budget_result') {
      if (p.timer) {
        clearTimeout(p.timer);
        p.timer = null;
        this.close();
      }
      return true;
    }
    if (p.timer) {
      clearTimeout(p.timer);
      p.timer = null;
      const action = p.timerAction;
      p.timerAction = null;
      action?.();
    }
    return true;
  }
}
