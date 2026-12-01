// 主動請求協助：R 是使者駐在方，A 是攻擊目標。派遣不是談判結算。
import { portrait, hasPortraitOverride } from '../core/assets.js';
import { clickSfx, warnSfx } from '../core/speaker.js';
import { getAdvisor } from '../game/advisor.js';
import { formatTalkTokens } from '../game/talk.js';
import { enqueueDelayedStrategicEvent } from '../game/ai.js';
import { originalAssistanceProposalVerdict66D9, originalProposalRequiredReasons3C1E } from '../game/navigation/originalwarproposal.js';

export async function prepareAssistanceProposal(sc, me, allyFaction, targetFaction, app, readRelation) {
  const monarch = sc.monarchOf(me);
  const advGen = getAdvisor(sc, me);
  const monarchImg = monarch
    ? await portrait(monarch, app.world).catch(() => null)
    : null;
  // Q69-(iii)：8EA0 语境（君主+军师成对显示）军师 FF 跳过 kao 请求，名字照常；有事项④上传覆盖则保留。调用点对应为功能语境对应（推断），行为复刻 8EA0 实锤。
  const advImg = advGen && (advGen.portrait !== 255 || hasPortraitOverride(advGen, app.world))
    ? await portrait(advGen, app.world).catch(() => null)
    : null;

  const allyName = (allyFaction.monarch ?? "").trim();
  const targetName = (targetFaction.monarch ?? "").trim();
  const advName = advGen?.name.trim() ?? "";
  const monarchTalkIdx = (monarch?.talk_idx ?? monarch?.idx ?? 0) % 3;

  // 初始君主提问对白 (Talk 214..216: "\4啊，突然來找我是為了什麼事啊？")
  const monarchGreeting = await formatTalkTokens(
    214 + monarchTalkIdx,
    allyName,
    advName,
  );

  // 0x66D9 請求協助判定与理由位图（P35 权威模块，0 RNG）。
  const bellicosity = me.bellicosity ?? 10;
  const myPower = (me.n_cities ?? 1) * (bellicosity + 20);
  const allyPower = (allyFaction.n_cities ?? 1) * 25;
  const targetPower = (targetFaction.n_cities ?? 1) * 25;
  const assistanceVerdict = originalAssistanceProposalVerdict66D9({
    allyIndex: allyFaction.idx,
    targetIndex: targetFaction.idx,
    bellicosity,
    relationToAllyByte: readRelation(
      sc,
      me.idx,
      allyFaction.idx,
      "66D9",
    ),
    relationToTargetByte: readRelation(
      sc,
      me.idx,
      targetFaction.idx,
      "66D9",
    ),
    targetAttackingMe: targetFaction.target_faction === me.idx,
    myForce: myPower,
    targetForce: targetPower,
    allyStrongerThanMe: allyPower > myPower,
    targetStrongerThanMe: targetPower > myPower,
  });

  // 信赖度决定说服所需理由数 (KI.EXE 0x3C1E)
  const requiredReasons = originalProposalRequiredReasons3C1E(
    sc.trust ?? 255,
  );

  return {
    type: "assistance",
    playerFaction: me,
    allyFaction,
    targetFaction,
    monarch,
    advGen,
    monarchImg,
    advImg,
    allyName,
    targetName,
    advName,
    monarchTalkIdx,
    monarchLines: monarchGreeting,
    advLines: null,
    step: "greet",
    timer: null,
    timerAction: null,
    reasonsHover: -1,
    validReasons: assistanceVerdict.reasons.map(Boolean),
    verdictAl: assistanceVerdict.al,
    usedReasons: new Set(),
    requiredReasons,
    reasonsItems: [
      "外交關係良好",
      "協力國強大",
      "侵攻對象強大",
      "我正在防禦戰",
      "撤回進言",
    ],
  };
}

export function assistanceAdvisorLines(p, reason) {
  if (reason === undefined) return formatTalkTokens(217, [p.allyName, p.targetName], p.advName);
  return formatTalkTokens(231 + reason, reason <= 1 ? p.allyName : p.targetName, p.advName);
}

function dispatchAssistanceEnvoy(app, p, {schedule, finishWithNotice}) {
  const envoyName = app.scenario.envoys?.[p.allyFaction.idx]?.name ?? "外交官";
  enqueueDelayedStrategicEvent(app, { type: 7, arg0: p.allyFaction.idx, arg1: p.targetFaction.idx }, 0x14);
  app.view.draw();
  schedule(3000, () => finishWithNotice(() => formatTalkTokens(60, p.allyName, p.advName, envoyName)));
}

export async function reactToAssistanceProposal(app, p, timing) {
  const {schedule, finish} = timing;
  const sc = app.scenario;
  // 0x66D9 请求协助判定（P35 权威模块，verdict 在入口与理由位图一并算出）。
  const al = p.verdictAl ?? 2;
  if (al === 4)
    throw new RangeError("Uncovered 0x66D9 verdict 4 (ally==target)");

  if (al === 0) {
    // 与协助国交情不够，君主严词驳回 (Talk 218..220)
    warnSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      218 + p.monarchTalkIdx,
      p.allyName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`與協助國交情不足！進言被訓斥駁回，信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
    return;
  }

  if (al === 3) {
    // 未与目标国交战，君主训斥驳回 (Talk 227..229: "\6沒必要和目前並未敵對的\3為敵。")
    warnSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      227 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`未與目標國交戰！進言被訓斥駁回，信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
    return;
  }

  // 目标国正在攻击我方且实力占优 -> 直接同意 (Talk 221..223)
  if (al === 1) {
    clickSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      221 + p.monarchTalkIdx,
      p.allyName,
      p.advName,
    );
    sc.trust = Math.min(255, (sc.trust ?? 255) + 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(
      `「${p.playerFaction.monarch}」同意請求協助！信賴度 +20`,
    );

    dispatchAssistanceEnvoy(app, p, timing);
    return;
  }

  // 询问理由 (Talk 224..226)
  p.step = "choose_reason";
  p.monarchLines = await formatTalkTokens(
    224 + p.monarchTalkIdx,
    p.allyName,
    p.advName,
  );
  app.view.draw();
  return;
}

export async function evaluateAssistanceReason(app, p, ri, timing) {
  const {schedule, finish} = timing;
  const sc = app.scenario;
  // 协助理由评估 (KI.EXE 0x66D9)
  if (ri === 4) {
    // 撤回进言 (Talk 235: 那也不再勉強，一切就任憑主公的旨意。) -> 不扣信赖度，结束
    p.step = "done";
    app.view.draw();
    schedule(2000, finish);
    return;
  }

  if (p.usedReasons.has(ri)) {
    // 重复理由 (Talk 275..277) -> 不扣信赖度，重新选理由
    p.step = "repeating_reason";
    p.monarchLines = await formatTalkTokens(
      275 + p.monarchTalkIdx,
      p.allyName,
      p.advName,
    );
    app.view.draw();
    schedule(2500, () => {
      p.step = "choose_reason";
      app.view.draw();
    });
    return;
  }

  const isValid = p.validReasons[ri];
  if (!isValid) {
    // 假理由 / 谎言 (Talk 236 / 245 / 254 / 263) -> 信赖度 -20，驳回结束
    warnSfx();
    p.step = "done";
    const baseTalks = [236, 245, 254, 263];
    const talkIdx = baseTalks[ri] + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(
      talkIdx,
      ri <= 1 ? p.allyName : p.targetName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`理由不實！進言被訓斥駁回，信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
    return;
  }

  // 理由成立 (真理由!)
  p.usedReasons.add(ri);
  p.requiredReasons--;

  if (p.requiredReasons > 0) {
    // 仍需补充理由 (Talk 242 / 251 / 260 / 269)
    clickSfx();
    p.step = "need_more_reason";
    const baseTalks = [242, 251, 260, 269];
    const talkIdx = baseTalks[ri] + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(
      talkIdx,
      ri <= 1 ? p.allyName : p.targetName,
      p.advName,
    );
    app.view.draw();
    schedule(2500, () => {
      p.step = "choose_reason";
      app.view.draw();
    });
  } else {
    // 理由充分，说服成功，君主采纳并同意派使者请求协助! (Talk 239 / 248 / 257 / 266)
    clickSfx();
    p.step = "done";
    const baseTalks = [239, 248, 257, 266];
    const talkIdx = baseTalks[ri] + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(
      talkIdx,
      ri <= 1 ? p.allyName : p.targetName,
      p.advName,
    );
    sc.trust = Math.min(255, (sc.trust ?? 255) + 10);
    app.hud.refreshTrust();
    app.hud.flashEvent(
      `「${p.playerFaction.monarch}」同意向「${p.allyName}」請求協助！信賴度 +10`,
    );

    dispatchAssistanceEnvoy(app, p, timing);
  }
  return;
}
