import { isLegionDelegated } from '../game/legionmode.js';

// KI.EXE 0x7344..0x736C：军团+4按十人计，<0x12C（显示<3000）红字；
// 军团+6士气<0x64（100）红字。0x90→0x9A把前景色切到GAMEPAL索引A。
const LEGION_WARNING_COLOR = "#dd0000";
function legionStrengthCells(legion) {
  const troopUnits = legion.troops ?? 0;
  const troops = `${troopUnits * 10}`;
  const moraleValue = legion.morale ?? 200;
  const morale = `${moraleValue}`;
  return [
    troopUnits < 0x012c ? { t: troops, color: LEGION_WARNING_COLOR } : troops,
    moraleValue < 0x64 ? { t: morale, color: LEGION_WARNING_COLOR } : morale,
  ];
}

// All three lists sort this same rows array; picks resolve the row's legion, not a slot index.
export function legionRoster(sc, legions, prompt) {
  const rows = legions.map((L) => {
    const curCity = sc.cities.find((c) => c.x === L.x && c.y === L.y) || null;
    const curName = curCity?.name?.trim() ?? `(${L.x},${L.y})`;
    const targetName = L.target
      ? (L.target.name ?? "－－－－").trim()
      : "－－－－";
    const mode = isLegionDelegated(L) ? "委任" : "戰鬥指揮";
    const [troops, morale] = legionStrengthCells(L);
    return {
      cells: [L.leader || "？", troops, morale, curName, targetName, mode],
      _legion: L,
      _curCity: curCity,
    };
  });

  while (rows.length < 10) {
    rows.push({
      cells: [
        "－－－－",
        "－－－－",
        "－－－",
        "－－－－",
        "－－－－",
        "－－－－",
      ],
    });
  }

  return {
    title: "",
    titleBar: false,
    header: [
      "武將名",
      "總兵數",
      "士氣值",
      "現在位置",
      "目標據點",
      "戰鬥模式",
    ],
    cols: [
      { x: 8, w: 72, align: "left" },
      { x: 82, w: 56, align: "right" },
      { x: 140, w: 48, align: "right" },
      { x: 192, w: 76, align: "left" },
      { x: 272, w: 76, align: "left" },
      { x: 352, w: 84, align: "left" },
    ],
    rows,
    rowH: 20, // user 2026-11-26：行高加高
    scrollbar: "right",
    w: 480,
    h: 220,
    footer: { text: prompt },
  };
}
