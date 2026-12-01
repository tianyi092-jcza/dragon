// 玩家主動敵對提案：只處理接見，不直接寫外交矩陣或派發戰略事件。
import { portrait, hasPortraitOverride } from '../core/assets.js';
import { clickSfx, warnSfx } from '../core/speaker.js';
import { playerFaction } from '../game/commands.js';
import { getAdvisor } from '../game/advisor.js';
import { formatTalkTokens } from '../game/talk.js';
import { hasPendingStrategicEvent } from '../game/ai.js';
import { originalHostileProposalVerdict6475, originalProposalRequiredReasons3C1E } from '../game/navigation/originalwarproposal.js';

export async function prepareHostileProposal(app, targetFaction, readRelation) {
  const sc = app.scenario;
  const me = playerFaction(sc);
  if (!me || !targetFaction) return;
  // v1对照（dist/src/ui/hud.js showHostileProposalFactions onPick）：敌对提案
  // 入口无使者门，直接进audience；停战/协助才在列表层查对侧使者（分支A）。
  // 故此处不调_proposalEntryGate（65EF门只留给停战/协助两处调用点）。

  const monarch = sc.monarchOf(me);
  const advGen = getAdvisor(sc, me);
  const monarchImg = monarch
    ? await portrait(monarch, app.world).catch(() => null)
    : null;
  // Q69-(iii)：8EA0 语境（君主+军师成对显示）军师 FF 跳过 kao 请求，名字照常；有事项④上传覆盖则保留。调用点对应为功能语境对应（推断），行为复刻 8EA0 实锤。
  const advImg = advGen && (advGen.portrait !== 255 || hasPortraitOverride(advGen, app.world))
    ? await portrait(advGen, app.world).catch(() => null)
    : null;

  const targetName = (targetFaction.monarch ?? "").trim();
  const advName = advGen?.name.trim() ?? "";
  const monarchTalkIdx = (monarch?.talk_idx ?? monarch?.idx ?? 0) % 3;

  // 初始君主提问对白 (Talk 86..88)
  const monarchGreeting = await formatTalkTokens(
    86 + monarchTalkIdx,
    targetName,
    advName,
  );

  // 0x6475 敌对提案判定与理由位图（P35 权威模块，0 RNG）。
  const bellicosity = me.bellicosity ?? 10;
  const hostileVerdict = originalHostileProposalVerdict6475({
    relationByte: readRelation(
      sc,
      me.idx,
      targetFaction.idx,
      "6475",
    ),
    bellicosity,
    pendingType1OnTarget: hasPendingStrategicEvent(sc, 1, {
      // 用户m3270“按原版来，不用比原版严”：6475现刷304E只约束type==1
      // 且arg0==玩家，arg1不参与；Web旧查含arg1==目标，属偏严，已去。
      arg0: me.idx,
    }),
    targetAttackingFaction: targetFaction.target_faction ?? 0xff,
    playerIndex: me.idx,
    targetMoneyWord: targetFaction.money ?? 0,
    weStronger:
      (me.n_cities ?? 1) * (bellicosity + 20) >
      (targetFaction.n_cities ?? 1) * 25,
  });

  // 信赖度决定说服所需理由数 (KI.EXE 0x3C1E)
  const requiredReasons = originalProposalRequiredReasons3C1E(
    sc.trust ?? 255,
  );

  return {
    type: "hostile",
    playerFaction: me,
    targetFaction,
    monarch,
    advGen,
    monarchImg,
    advImg,
    targetName,
    advName,
    monarchTalkIdx,
    monarchLines: monarchGreeting,
    advLines: null,
    step: "greet",
    timer: null,
    timerAction: null,
    reasonsHover: -1,
    validReasons: hostileVerdict.reasons.map(Boolean),
    verdictAl: hostileVerdict.al,
    usedReasons: new Set(),
    requiredReasons,
    reasonsItems: [
      "外交關係惡劣",
      "我國較有利",
      "敵正侵攻他國",
      "敵勢力疲乏",
      "撤回進言",
    ],
  };
}

// TALK 89 是首次進言；103..107 是所選理由（含撤回）。
export function hostileAdvisorLines(p, reason) {
  return formatTalkTokens(reason === undefined ? 89 : 103 + reason, p.targetName, p.advName);
}

export async function reactToHostileProposal(app, p, { schedule, finish }) {
  const sc = app.scenario;
  // 0x6475 敌对提案判定（P35 权威模块，verdict 入口已算）。
  const al = p.verdictAl ?? 2;

  if (al === 1) {
    // 对方已在进攻我方，直接同意开战 (Talk 93..95)
    clickSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      93 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.min(255, (sc.trust ?? 255) + 20);
    app.completePlayerWarDeclaration?.(p.targetFaction);
    app.hud.refreshTrust();
    app.hud.flashEvent(`「${p.playerFaction.monarch}」同意開戰！信賴度 +20`);
    app.view.draw();
    schedule(3000, finish);
  } else if (al === 3) {
    // 已经在交战状态中了 (Talk 99..101)
    warnSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      99 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`已處於交戰狀態！進言被駁回，信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
  } else if (al === 0) {
    // 关系良好，无理由开战，直接驳回 (Talk 90..92)
    warnSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      90 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`關係良好，進言被駁回！信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
  } else {
    // 需要开战理由 (Talk 96..98)
    p.step = "choose_reason";
    p.monarchLines = await formatTalkTokens(
      96 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    app.view.draw();
  }
}

export async function evaluateHostileReason(app, p, ri, { schedule, finish }) {
  const sc = app.scenario;
  if (ri === 4) {
    // 撤回进言 (Talk 144..146) -> 不扣信赖度，结束
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      144 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    app.view.draw();
    schedule(3000, finish);
    return;
  }

  if (p.usedReasons.has(ri)) {
    // 重复理由 (Talk 147..149) -> 不扣信赖度，重新选理由
    p.step = "repeating_reason";
    p.monarchLines = await formatTalkTokens(
      147 + p.monarchTalkIdx,
      p.targetName,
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
    // 假理由 / 谎言 (Talk 108..110 / 117..119 / 126..128 / 135..137) -> 信赖度 -20，驳回结束
    warnSfx();
    p.step = "done";
    const talkIdx = 108 + ri * 9 + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(talkIdx, p.targetName, p.advName);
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
    // 仍需补充理由 (Talk 114..116 / 123..125 / 132..134 / 141..143)
    clickSfx();
    p.step = "need_more_reason";
    const talkIdx = 114 + ri * 9 + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(talkIdx, p.targetName, p.advName);
    app.view.draw();
    schedule(2500, () => {
      p.step = "choose_reason";
      app.view.draw();
    });
  } else {
    // 理由充分，说服成功，君主采纳并同意开战! (Talk 111..113 / 120..122 / 129..131 / 138..140)
    clickSfx();
    p.step = "done";
    const talkIdx = 111 + ri * 9 + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(talkIdx, p.targetName, p.advName);
    sc.trust = Math.min(255, (sc.trust ?? 255) + 10);
    app.completePlayerWarDeclaration?.(p.targetFaction);
    app.hud.refreshTrust();
    app.hud.flashEvent(
      `「${p.playerFaction.monarch}」准許對「${p.targetName}」開戰！信賴度 +10`,
    );
    app.view.draw();
    schedule(3000, finish);
  }
}
