import { bindLegionSlotCounter, resetLegionActionPhase } from './legionphase.js';
import { countLegionActivation } from './legioncounts.js';
import { publishLegacyLegionRecord } from './nativelegions.js';
import { scenarioNativeRoadContext } from './scenarioassembly.js';
import { scenarioRoadNode, scenarioRoadRawAddress } from './scenarioroadnode.js';
import { ensureLegionSlot, LEGION_UNIT_TYPE } from './legionunits.js';
import { factionLegionMoraleCap } from './economy.js';

// 编成窗口内部按钮顺序为骑→步→弓；写入二进制兵种码时必须映射为
// 1=骑、3=步、2=弓，不能直接用内部索引+1。
const FORMATION_TYPE_TO_LEGION_TYPE = Object.freeze([
  LEGION_UNIT_TYPE.CAVALRY,
  LEGION_UNIT_TYPE.INFANTRY,
  LEGION_UNIT_TYPE.ARCHER,
]);

// Existing player-menu commit, not dispatch() or the native auto-formation producer.
export function commitPlayerFormation(sc, fac, { gen, totalTroops, remRes, units }) {
  // No place to create the legion: reject this Web order before spending anything.
  const cap = (fac.capital == null ? null : sc.cities[fac.capital]) || sc.citiesOf(fac.idx)[0];
  if (!cap) return null;

  // 扣除势力预备兵
  fac.reserve_cav = Math.max(0, Math.floor(remRes[0] / 10));
  fac.reserve_inf = Math.max(0, Math.floor(remRes[1] / 10));
  fac.reserve_arc = Math.max(0, Math.floor(remRes[2] / 10));

  // 武将身份变为軍團長 (status = 1)
  gen.status = 1;

  // 创建新军团并驻守在首都（初始无目标据点 target: null，默认战斗指挥 delegated: false）
  sc.legions = sc.legions || [];
  const capitalNode = scenarioRoadNode(sc, cap.x, cap.y);
  const newLegion = {
    leader: gen.name,
    generalIdx: gen.idx,
    faction: fac.idx,
    x: cap.x,
    y: cap.y,
    prevX: cap.x,
    prevY: cap.y,
    troops: Math.floor(totalTroops / 10), // 内部标准以 10 兵为单位
    morale: factionLegionMoraleCap(fac),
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
    units: units.map((u) => ({
      type: FORMATION_TYPE_TO_LEGION_TYPE[u.type],
      troops: u.troops,
    })),
  };
  ensureLegionSlot(sc.legions, newLegion, gen.idx);
  bindLegionSlotCounter(sc, newLegion);
  resetLegionActionPhase(newLegion); // Final six types, 6CDA→6FD2.
  countLegionActivation(sc, newLegion);
  // v2 写穿原生固定槽（直接 push 会被下一次 rebind 丢掉，军团凭空消失）。
  // movement 占格 INC 与 6F86 对齐，否则首次行军步 fail-closed（L1a 缺失）。
  publishLegacyLegionRecord(
    sc,
    newLegion,
    "ui-formation-confirm",
    scenarioNativeRoadContext(sc)?.movement ?? null,
  );
  return cap;
}
