// 玩家接見外來的停戰／協助使者；不是主動提案或我方外交官返國報告。
import { portrait } from '../core/assets.js';
import { clickSfx } from '../core/speaker.js';
import { playerFaction } from '../game/commands.js';
import { formatTalkTokens } from '../game/talk.js';
import { resolveIncomingDiplomacyChoice } from '../game/ai.js';

export function isIncomingAudience(p) {
  return p?.type === 'incoming-truce' || p?.type === 'incoming-assistance';
}

export async function prepareIncomingAudience(app, {
  type, requesterFaction, targetFaction = null, result, onResolve, nativeDecision = null,
}) {
  const sc = app.scenario;
  const me = playerFaction(sc);
  const monarch = me ? sc.monarchOf(me) : null;
  if (!me || !monarch || !requesterFaction || !result) return false;
  const requesterName = (requesterFaction.monarch ?? "").trim();
  const targetName = (targetFaction?.monarch ?? "").trim();
  const monarchImg = await portrait(monarch, app.world).catch(() => null);
  // 38C7/38E6：提问行 = TALK 基 + 君主个性变体（3C99：v>=3 减 3）；
  // 原版选项前无军师行，native 分支不显示 v1 的第二行。
  const base = type === "incoming-truce" ? 360 : 373;
  let questionTalk = base;
  if (nativeDecision) {
    const v = nativeDecision.personality;
    questionTalk = base + (v >= 3 ? v - 3 : v);
  }
  const reportLines = await formatTalkTokens(questionTalk, requesterName);
  const requestLines = nativeDecision
    ? null
    : await formatTalkTokens(base + 2, [requesterName, targetName]);
  return {
    type,
    playerFaction: me,
    requesterFaction,
    targetFaction,
    monarch,
    monarchImg,
    monarchLines: reportLines,
    advLines: requestLines,
    step: "incoming_diplomacy_choice",
    reasonsHover: -1,
    incomingResult: result,
    incomingResolve: onResolve,
    nativeDecision,
    timer: null,
    timerAction: null,
  };
}

export async function answerIncomingAudience(app, p, choice, amount, showResult) {
  // 3902（native）：pay 输入 0 落回无条件同意，UI 不吞掉；v1 保持原门。
  if (!p.nativeDecision && choice === "pay" && amount <= 0) return;
  const requesterName = (p.requesterFaction?.monarch ?? "").trim();
  const targetName = (p.targetFaction?.monarch ?? "").trim();
  let outcome;
  let goldRequired;
  let monarchTalk;
  let advisorTalk = null;
  let extraTalks = [];
  let praiseTalk = null;
  if (p.nativeDecision) {
    const resolved = p.nativeDecision.resolveChoice?.(choice, amount);
    if (!resolved) return;
    outcome = resolved.outcome;
    goldRequired = resolved.fee;
    monarchTalk = resolved.responseTalk;
    advisorTalk = resolved.advisorTalk;
    extraTalks = [resolved.notifyTalk].filter((talk) => talk != null);
    // 3DC9 借位台词（075B 展开 470+个性 解任行）：\4=玩家君主名字节。
    praiseTalk = resolved.praiseTalk ?? null;
  } else {
    const resolved = resolveIncomingDiplomacyChoice(
      app,
      p.incomingResult,
      choice,
      amount,
    );
    if (!resolved) return;
    ({ outcome, goldRequired } = resolved);
    monarchTalk = p.type === "incoming-truce" ? 367 + outcome : 380 + outcome;
  }
  let committed = false;
  p.incomingCommit = () => {
    if (committed) return;
    committed = true;
    p.incomingResolve?.(outcome, goldRequired);
  };
  p.monarchLines = [
    ...(await formatTalkTokens(
      monarchTalk,
      [requesterName, targetName],
      "",
      "",
      `${goldRequired}`,
    )),
  ];
  for (const talk of extraTalks) {
    p.monarchLines.push(
      ...(await formatTalkTokens(
        talk,
        [requesterName, targetName],
        "",
        "",
        `${goldRequired}`,
      )),
    );
  }
  if (praiseTalk != null) {
    p.monarchLines.push(
      ...(await formatTalkTokens(
        praiseTalk,
        "",
        (p.monarch?.name ?? "").trim(),
      )),
    );
  }
  p.advLines =
    advisorTalk == null
      ? null
      : await formatTalkTokens(
          advisorTalk,
          [requesterName, targetName],
          "",
          "",
          `${goldRequired}`,
        );
  p.step = "incoming_diplomacy_result";
  showResult();
}

// GameBar handles the global right-click lock before calling this local handler.
export function clickIncomingAudience(p, btn, row, {keypad, barX, answer, close}) {
  if (btn === 2) {
    clickSfx();
    if (keypad.dialog) keypad.close();
    if (p.step === 'incoming_diplomacy_result') {
      if (p.timer) clearTimeout(p.timer);
      p.timer = null;
      close();
    }
    return true;
  }
  if (btn !== 0) return true;
  if (p.step === 'incoming_diplomacy_choice' && row >= 0) {
    clickSfx();
    if (row === 1) {
      const winX = Math.round((innerWidth - 288) / 2);
      const winY = Math.round((innerHeight - 176) / 2) + 20;
      p.step = 'incoming_diplomacy_keypad';
      // 7C6E: native default 0; compatibility mode defaults to the proposed fee.
      keypad.open(p.type, p.nativeDecision ? (p.nativeDecision.keypadDefault ?? 0)
        : (p.incomingResult?.goldRequired ?? 0), 30000, winX - 8, winY + 96, barX, amount => {
        keypad.close();
        void answer('pay', amount);
      });
    } else {
      void answer(row === 0 ? 'accept' : 'refuse');
    }
  } else if (p.step === 'incoming_diplomacy_result' && p.timer) {
    clearTimeout(p.timer);
    p.timer = null;
    close();
  }
  return true;
}
