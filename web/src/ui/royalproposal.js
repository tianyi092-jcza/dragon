// 玩家遷都／君主出陣共用三段接見；此處只沿用既有 Web 評估與提交邊界。
import { portrait, hasPortraitOverride } from '../core/assets.js';
import { clickSfx, warnSfx } from '../core/speaker.js';
import { playerFaction } from '../game/commands.js';
import { getAdvisor } from '../game/advisor.js';
import { formatTalkTokens, personalityTalkIndex } from '../game/talk.js';
import { hasNativeDiplomacyMatrix } from '../game/nativediplomacy.js';
import { performScenarioRelocationCommit } from "../game/navigation/scenariocapitalrelocation.js";
import { performScenarioMonarchDeployCommit } from "../game/navigation/scenariomonarchdeploy.js";
import { scenarioRoadNode, scenarioRoadRawAddress } from '../game/scenarioroadnode.js';
import {
  bindLegionSlotCounter,
  resetLegionActionPhase,
} from "../game/legionphase.js";
import { countLegionActivation } from "../game/legioncounts.js";
import { publishLegacyLegionRecord } from "../game/nativelegions.js";
import { scenarioNativeRoadContext } from "../game/scenarioassembly.js";
import { DEFAULT_LEGION_UNIT_TYPES, ensureLegionSlot } from '../game/legionunits.js';
import { factionLegionMoraleCap } from '../game/economy.js';

export async function prepareRoyalProposal(app, type, targetCity) {
  const sc = app.scenario;
  const me = playerFaction(sc);
  if (!me || (type === 'relocate' && !targetCity)) return;
  const monarch = sc.monarchOf(me);
  if (type === 'monarch_deploy' && !monarch) return;
  const advGen = getAdvisor(sc, me);
  const monarchImg = monarch
    ? await portrait(monarch, app.world).catch(() => null)
    : null;
  // Q69-(iii)：8EA0 语境（君主+军师成对显示）军师 FF 跳过 kao 请求，名字照常；有事项④上传覆盖则保留。调用点对应为功能语境对应（推断），行为复刻 8EA0 实锤。
  const advImg = advGen && (advGen.portrait !== 255 || hasPortraitOverride(advGen, app.world))
    ? await portrait(advGen, app.world).catch(() => null)
    : null;
  const advName = advGen?.name.trim() ?? "";
  const monarchTalkIdx = (monarch?.talk_idx ?? monarch?.idx ?? 0) % 3;
  const p = { type, playerFaction: me, monarch, advGen, monarchImg, advImg, advName,
    monarchTalkIdx, advLines: null, step: 'greet', timer: null, timerAction: null };
  if (type === 'relocate') {
    const cityName = (targetCity.name ?? '').trim();
    const monarchLines = await formatTalkTokens(386 + monarchTalkIdx, '', advName, '', '', cityName);
    // 迁都评估 (KI.EXE 0x6951): 比较新城与旧城 tier (type) 与生产力
    const curCap =
      (me.capital == null ? null : sc.cities[me.capital]) || targetCity;
    const isBetter =
      (targetCity.type ?? 2) <= (curCap.type ?? 2) &&
      (targetCity.prod ?? 0) >= (curCap.prod ?? 0) * 0.7;
    return { ...p, targetCity, cityName, monarchLines, curCap, isBetter };
  }
  const monarchLines = await formatTalkTokens(396 + monarchTalkIdx, '', advName);
  // 出阵评估 (100% 逆向 KI.EXE 0x699E - 0x69EC)
  // 条件 1: 君主好战度 vs 国库资金 (0x69B6 - 0x69CE)
  const bellicosity = me.bellicosity ?? 10;
  const minGold = Math.max(0, (15 - bellicosity) * 400);
  const currentGold = me.gold ?? 0;
  const hasEnoughGold = currentGold >= 0 && currentGold >= minGold;

  // 条件 2: 势力总预备兵力是否 >= 600 (即 6000 人, 0x69D2 - 0x69EC)
  const totRes =
    ((me.reserve_cav ?? 0) + (me.reserve_inf ?? 0) + (me.reserve_arc ?? 0)) *
    10;
  const hasEnoughReserves = totRes >= 6000;

  const canDeploy = hasEnoughGold && hasEnoughReserves;
  return { ...p, monarchLines, canDeploy };
}

// schedule 使用共用接見計時器；同一動作也由左鍵快進，右鍵不推進。
export async function presentRoyalAdvice(app, p, schedule, finish) {
  p.step = 'advisor_propose';
  p.advLines = p.type === 'relocate'
    ? await formatTalkTokens(389, '', p.advName, '', '', p.cityName)
    : await formatTalkTokens(399, '', p.advName);
  app.view.draw();
  schedule(() => showRoyalReply(app, p, schedule, finish));
}

async function showRoyalReply(app, p, schedule, finish) {
  const sc = app.scenario;
  const me = p.playerFaction;
  if (p.type === "relocate") {
    if (p.isBetter) {
      clickSfx();
      p.step = "done";
      p.monarchLines = await formatTalkTokens(
        390 + p.monarchTalkIdx,
        "",
        p.advName,
        "",
        "",
        p.cityName,
      );
      app.view.draw();
      schedule(async () => {
        // 0x6909：0x3B08完整对白返回后才调用0x33FD提交迁都。
        if (hasNativeDiplomacyMatrix(sc)) {
          // 0x33FD 迁都执行体（P38 已接线）：显式新首都提交——3408 xchg
          // 写 F+3、340B 新旧相同即 ret、4502 军团前缘、341A 独立 CFD
          // 玩家比较→3421 君主宣言行（075B 选择器 0x1A4=TALK[518+talk_idx]，
          // \2=新城名、\4=君主名）+3445 5E60 显示门（规则 no-op）。
          const result = performScenarioRelocationCommit(
            sc,
            me.idx,
            p.targetCity.idx,
          );
          if (
            result.status !== "unchanged" &&
            result.status !== "player-message"
          )
            throw new RangeError(
              `Uncovered native 0x33FD relocation status ${result.status}`,
            );
          sc.trust = Math.min(255, (sc.trust ?? 255) + 10);
          sc.capital = p.targetCity.idx;
          app.hud.refreshTrust();
          app.hud.refreshInfo?.();
          app.hud.flashEvent(
            `「${p.playerFaction.monarch}」同意遷都至「${p.cityName}」！信賴度 +10`,
          );
          const finishRelocation = () => finish(p.targetCity, 0);
          if (result.status === "unchanged") {
            finishRelocation();
            return;
          }
          const talkIndex = personalityTalkIndex(result.reply.selector, {
            ...result.monarchRecord,
            talk_idx: result.reply.talkStyle,
          });
          if (!Number.isInteger(talkIndex))
            throw new RangeError("Uncovered native 0x33FD monarch selector");
          p.step = "declaration";
          p.monarchLines = await formatTalkTokens(
            talkIndex,
            "",
            result.reply.advisorName,
            "",
            "",
            result.reply.cityName,
          );
          app.view.draw();
          schedule(finishRelocation);
          return;
        }
        sc.trust = Math.min(255, (sc.trust ?? 255) + 10);
        me.capital = p.targetCity.idx;
        sc.capital = p.targetCity.idx;
        app.hud.refreshTrust();
        app.hud.refreshInfo?.();
        app.hud.flashEvent(
          `「${p.playerFaction.monarch}」同意遷都至「${p.cityName}」！信賴度 +10`,
        );
        finish(p.targetCity, 0);
      });
    } else {
      warnSfx();
      p.step = "done";
      p.monarchLines = await formatTalkTokens(
        393 + p.monarchTalkIdx,
        "",
        p.advName,
        "",
        "",
        p.cityName,
      );
      sc.trust = Math.max(0, (sc.trust ?? 255) - 20);
      app.hud.refreshTrust();
      app.hud.flashEvent(`遷都據點條件欠佳！進言被訓斥駁回，信賴度 -20`);
      app.view.draw();
      schedule(finish);
    }
    return;
  }

  if (p.type === "monarch_deploy") {
    if (p.canDeploy) {
      clickSfx();
      p.step = "done";
      p.monarchLines = await formatTalkTokens(
        400 + p.monarchTalkIdx,
        "",
        p.advName,
      );

      const cap =
        (me.capital == null ? null : sc.cities[me.capital]) ||
        sc.citiesOf(me.idx)[0];
      app.view.draw();
      schedule(() => {
        // 0x699E：0x3B08完整对白返回后才调用0x6E8F/0x5E80提交亲征。
        let refused = false;
        if (hasNativeDiplomacyMatrix(sc)) {
          // 0x6A03 出陣提交体（P43 实锤）：6E8F 君主编成（候选序扣池、F14、占格、
          // 士气封顶、L23=1、461D/6FD2、C4）；CF=1 则 6A06 jb 6A10 跳过清位与显示；
          // 成功 [DI]&=0xFB 清委任位（君主亲领，C4→C0）。AL=8→5E80 纯显示见下
          // refreshInfo（P32 全树零规则写入、零 RNG）。v1 分支行为不变。
          refused = performScenarioMonarchDeployCommit(sc, p.monarch.idx).cf;
          p.monarch.is_monarch = true;
        } else {
          me.reserve_cav = Math.max(0, (me.reserve_cav ?? 0) - 200);
          me.reserve_inf = Math.max(0, (me.reserve_inf ?? 0) - 200);
          me.reserve_arc = Math.max(0, (me.reserve_arc ?? 0) - 200);
          p.monarch.status = 1;
          p.monarch.is_monarch = true;
          if (!sc.legions) sc.legions = [];
          const capitalNode = scenarioRoadNode(sc, cap.x, cap.y);
          const newLegion = {
            leader: p.monarch.name,
            generalIdx: p.monarch.idx,
            is_monarch: true,
            faction: me.idx,
            x: cap.x,
            y: cap.y,
            prevX: cap.x,
            prevY: cap.y,
            troops: 600,
            morale: factionLegionMoraleCap(me),
            formation: 1,
            target: null,
            targetCity: cap.idx,
            targetNode: capitalNode?.id ?? null,
            _currentNode: capitalNode?.id ?? null,
            roadEdgeOrNode: scenarioRoadRawAddress(sc, capitalNode?.id),
            commandState: 0,
            status: 0x80,
            delegated: false,
            _active: true,
            units: DEFAULT_LEGION_UNIT_TYPES.map((type) => ({
              type,
              troops: 1000,
            })),
          };
          ensureLegionSlot(sc.legions, newLegion, p.monarch.idx);
          bindLegionSlotCounter(sc, newLegion);
          resetLegionActionPhase(newLegion); // 6A03→6E8F→6FD2.
          countLegionActivation(sc, newLegion);
          // v2 写穿原生固定槽（直接 push 会被下一次 rebind 丢掉）。
          publishLegacyLegionRecord(
            sc,
            newLegion,
            "ui-monarch-deploy-legacy",
            scenarioNativeRoadContext(sc)?.movement ?? null,
          );
        }
        if (refused) {
          // 6A06 jb 6A10：编成拒绝（某队三候选池均不足 50），无清位、无 5E80，
          // 直接共享尾声（关闭接见+时钟+重绘），无信赖变动。
          finish();
          return;
        }
        app.hud.refreshInfo?.();
        app.hud.flashEvent(
          `「${p.monarch.name}」親征軍團出陣！駐守於「${cap.name}」。`,
        );
        finish(cap);
      });
    } else {
      warnSfx();
      p.step = "done";
      p.monarchLines = await formatTalkTokens(
        403 + p.monarchTalkIdx,
        "",
        p.advName,
      );
      app.hud.flashEvent(`君主目前不便出陣。`);
      app.view.draw();
      schedule(finish);
    }
    return;
  }
}
