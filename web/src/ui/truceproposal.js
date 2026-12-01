// 主動停戰進言 64F1：只排使者，不在接見或派遣通知中寫入和平結果。
import { portrait, hasPortraitOverride } from '../core/assets.js';
import { clickSfx, warnSfx } from '../core/speaker.js';
import { getAdvisor } from '../game/advisor.js';
import { formatTalkTokens } from '../game/talk.js';
import { enqueueDelayedStrategicEvent } from '../game/ai.js';
import { originalProposalRequiredReasons3C1E, originalStrengthCompare6A28, originalTruceProposalVerdict6577 } from '../game/navigation/originalwarproposal.js';

export async function prepareTruceProposal(sc, me, targetFaction, app, readRelation) {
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

  // 初始君主提问对白 (Talk 150..152: "\4，有什麼事嗎？")
  const monarchGreeting = await formatTalkTokens(
    150 + monarchTalkIdx,
    targetName,
    advName,
  );

  // 0x6577 停战判定与理由位图（P35 权威模块，0 RNG）。
  const bellicosity = me.bellicosity ?? 10;
  const truceVerdict = originalTruceProposalVerdict6577({
    relationByte: readRelation(
      sc,
      me.idx,
      targetFaction.idx,
      "6577",
    ),
    bellicosity,
    weWeaker:
      originalStrengthCompare6A28(
        { cities: me.n_cities ?? 1, bellicosity },
        { cities: targetFaction.n_cities ?? 1 },
      ).mine <
      (targetFaction.n_cities ?? 1) * 25,
    anotherFactionTargetsMe: sc.factions.some(
      (f) =>
        f &&
        (f.attr ?? 0) >= 0x80 &&
        f.idx !== me.idx &&
        f.target_faction === me.idx,
    ),
    targetAttackingFaction: targetFaction.target_faction ?? 0xff,
    playerIndex: me.idx,
    playerMoneyWord: me.money ?? 0,
  });

  // 信赖度决定说服所需理由数 (KI.EXE 0x3C1E)
  const requiredReasons = originalProposalRequiredReasons3C1E(
    sc.trust ?? 255,
  );

  return {
    type: "truce",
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
    validReasons: truceVerdict.reasons.map(Boolean),
    verdictAl: truceVerdict.al,
    usedReasons: new Set(),
    requiredReasons,
    reasonsItems: [
      "對我國較不利",
      "我正在防禦戰",
      "敵正侵攻他國",
      "我國力疲乏",
      "撤回進言",
    ],
  };
}

export function truceAdvisorLines(p, reason) {
  return formatTalkTokens(reason === undefined ? 153 : 167 + reason, p.targetName, p.advName);
}

export async function reactToTruceProposal(app, p, {schedule, finish}) {
  const sc = app.scenario;
  // 0x6577 停战判定（P35 权威模块，verdict 入口已算）。
  const al = p.verdictAl ?? 2;
  if (al === 3) {
    // 未在交战状态，君主训斥驳回 (Talk 163..165: "原本就沒有和\3交戰啊！混帳東西！！")
    warnSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      163 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`未處於交戰狀態！進言被訓斥駁回，信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
    return;
  }

  // 友好度极低/君主好战驳回 (Talk 154..156)
  if (al === 0) {
    warnSfx();
    p.step = "done";
    p.monarchLines = await formatTalkTokens(
      154 + p.monarchTalkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
    app.hud.refreshTrust();
    app.hud.flashEvent(`進言被駁回！信賴度 -20`);
    app.view.draw();
    schedule(3000, finish);
    return;
  }

  // 询问停战理由 (Talk 160..162: "事到如今，為何還要停戰？")
  p.step = "choose_reason";
  p.monarchLines = await formatTalkTokens(
    160 + p.monarchTalkIdx,
    p.targetName,
    p.advName,
  );
  app.view.draw();
  return;
}

export async function evaluateTruceReason(app, p, ri, {schedule, finish, finishWithNotice}) {
  const sc = app.scenario;
  // 停战理由评估 (KI.EXE 0x3B5A & 0x3BA9)
  if (ri === 4) {
    // 撤回进言 (Talk 171: 既然不和主公之意，也就沒辦法了。) -> 不扣信赖度，结束
    p.step = "done";
    app.view.draw();
    schedule(2000, finish);
    return;
  }

  if (p.usedReasons.has(ri)) {
    // 重复理由 (Talk 211..213) -> 不扣信赖度，重新选理由
    p.step = "repeating_reason";
    p.monarchLines = await formatTalkTokens(
      211 + p.monarchTalkIdx,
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
    // 假理由 / 谎言 (Talk 172..174 / 181..183 / 190..191 / 199..201) -> 信赖度 -20，驳回结束
    warnSfx();
    p.step = "done";
    const talkIdx = 172 + ri * 9 + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(
      talkIdx,
      p.targetName,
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
    // 仍需补充理由 (Talk 178..180 / 187..189 / 196..198 / 205..207)
    clickSfx();
    p.step = "need_more_reason";
    const talkIdx = 178 + ri * 9 + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(
      talkIdx,
      p.targetName,
      p.advName,
    );
    app.view.draw();
    schedule(2500, () => {
      p.step = "choose_reason";
      app.view.draw();
    });
  } else {
    // 理由充分，说服成功，君主采纳并同意派使者停战! (Talk 175..177 / 184..186 / 193..195 / 202..204)
    clickSfx();
    p.step = "done";
    const talkIdx = 175 + ri * 9 + p.monarchTalkIdx;
    p.monarchLines = await formatTalkTokens(
      talkIdx,
      p.targetName,
      p.advName,
    );
    sc.trust = Math.min(255, (sc.trust ?? 255) + 10);
    app.hud.refreshTrust();
    app.hud.flashEvent(
      `「${p.playerFaction.monarch}」同意派出停戰使者！信賴度 +10`,
    );

    const envoyObj = sc.envoys?.[p.targetFaction.idx];
    const envoyName = envoyObj?.name ?? "外交官";
    enqueueDelayedStrategicEvent(
      app,
      { type: 6, arg0: p.targetFaction.idx, arg1: 0 },
      0x14,
    );

    app.view.draw();
    // 6548: TALK59 follows the queued envoy. Its return does not settle peace.
    schedule(3000, () => finishWithNotice(() => formatTalkTokens(59, p.targetName, p.advName, envoyName)));
  }
}
