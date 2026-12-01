import assert from "node:assert/strict";
import fs from "node:fs/promises";

globalThis.window = {};
globalThis.innerWidth = 1024;
globalThis.innerHeight = 768;
globalThis.performance = { now: () => 0 };
globalThis.Image = class {};
globalThis.document = {
  querySelector: () => null,
  querySelectorAll: () => [],
};
globalThis.fetch = async (url) => {
  const data = await fs.readFile(new URL(`../web/${url}`, import.meta.url));
  return {
    ok: true,
    status: 200,
    arrayBuffer: async () =>
      data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength),
    json: async () => {
      try {
        return JSON.parse(data.toString("utf8"));
      } catch (error) {
        throw new Error(`invalid JSON fixture ${url}`, { cause: error });
      }
    },
  };
};

const { GameBar } = await import("../web/src/ui/gamebar.js");
const { minimapBattleMarkers } = await import(
  "../web/src/render/minimapmarkers.js"
);
const {
  DEFAULT_LEGION_UNIT_TYPES,
  LEGION_RESERVE_FIELD_BY_TYPE,
  LEGION_UNIT_TYPE,
} = await import("../web/src/game/legionunits.js");
const { TACTICAL_UNIT_TYPES } = await import(
  "../web/src/game/battle/battleprojection.js"
);
assert.deepEqual(LEGION_UNIT_TYPE, {
  CAVALRY: 1,
  ARCHER: 2,
  INFANTRY: 3,
  EMPTY: 4,
});
assert.deepEqual(LEGION_RESERVE_FIELD_BY_TYPE, {
  1: "reserve_cav",
  2: "reserve_arc",
  3: "reserve_inf",
});
assert.deepEqual(DEFAULT_LEGION_UNIT_TYPES, [1, 1, 3, 3, 2, 2]);
assert.deepEqual(
  [1, 2, 3].map((type) => TACTICAL_UNIT_TYPES[type].label),
  ["騎", "弓", "步"],
);
const { loadRoadGraph, roadNodeAt } = await import(
  "../web/src/game/roadgraph.js"
);
await loadRoadGraph();
let now = 0;
globalThis.performance = { now: () => now };
const clock = { hold: false };
const view = {
  selectedCity: null,
  cam: { x: 0, y: 0, scale: 1 },
  draw() {},
  clampCam() {},
  cityPixel: (city) => [city.x * 16, city.y * 16],
  sx: (x) => x,
  sy: (y) => y,
};
const notices = [];
const app = {
  clock,
  view,
  mapPointerHold: false,
  hud: {
    dialogCount: 0,
    flashEvent(message) {
      notices.push(message);
    },
    resolveAdvice() {},
  },
  scenario: {
    player_faction: 0,
    factions: [{ idx: 0 }],
    cities: [],
    legions: [],
  },
};
const bar = new GameBar(app);
bar._assets.catch(() => {});
bar.layout = () => {
  bar.bx = 0;
  bar.panels = [];
};
bar.bx = 0;

// 羽扇在行军指示子层仍是最高优先级唯一开关。
bar.submenuOpen = true;
bar.selectedSubmenu = 4;
bar.march.order = { legion: {}, step: "pick_target", targetCity: null };
bar.march.menu = { items: [], ox: 0, oy: 0, wTiles: 1, hTiles: 1 };
view.selectedCity = { idx: 1 };
bar.syncClock();
assert.equal(clock.hold, true);
assert.equal(bar.click(340, 10, 0), true);
assert.equal(bar.submenuOpen, false);
assert.equal(bar.selectedSubmenu, null);
assert.equal(bar.marchingOrder, null);
assert.equal(bar.orderChoiceMenu, null);
assert.equal(view.selectedCity, null);
assert.equal(clock.hold, false);

// Web产品决定：地图鼠标暂停由main的1秒idle门控持有，不替代菜单hold。
app.mapPointerHold = true;
bar.syncClock();
assert.equal(clock.hold, true);
bar.selectedSubmenu = 4;
app.mapPointerHold = false;
now = 3000;
bar.syncClock();
assert.equal(clock.hold, true);
bar.selectedSubmenu = null;

// 右键从目标选择直接回菜单条展开/八项未选中，不重开军团列表。
bar.submenuOpen = true;
bar.selectedSubmenu = 4;
bar.march.order = { legion: {}, step: "pick_target", targetCity: null };
bar.listDialog = null;
bar.syncClock();
assert.equal(bar.click(700, 400, 2), true);
assert.equal(bar.submenuOpen, true);
assert.equal(bar.selectedSubmenu, null);
assert.equal(bar.marchingOrder, null);
assert.equal(bar.listDialog, null);
assert.equal(clock.hold, false);

// 行军目标选择阶段是军团工作流的拖拽例外：地图空白区可继续平移/拾取，
// 但右侧军团面板、底部提示等 UI 区仍消费输入；命令菜单展开后再次锁住地图。
bar.submenuOpen = true;
bar.selectedSubmenu = 4;
bar.march.order = { legion: {}, step: "pick_target", targetCity: null };
assert.equal(bar.hitTest(700, 400), false);
assert.equal(bar.hitTest(900, 100), true);
assert.equal(bar.hitTest(512, 700), true);

// 小地图本身是实体UI，但在目标据点指示阶段点击地图区仍应导航大地图；
// 仅关闭势力名牌弹窗入口，避免行军工作流中穿插打开小地图势力列表。
bar.miniOpen = true;
bar.resOpen = true;
bar.layout = GameBar.prototype.layout.bind(bar);
view.cam.x = 0;
view.cam.y = 0;
bar.layout();
const {x, y, w, h} = bar.panelRect('mini').mapBox;
assert.equal(bar.hitTest(x + w / 2, y + h / 2), true);
assert.equal(bar.click(x + w / 2, y + h / 2, 0), true);
assert.notEqual(view.cam.x, 0);
assert.notEqual(view.cam.y, 0);
assert.equal(bar.listDialog, null);
bar.miniOpen = false;
bar.resOpen = false;
bar.layout = () => {
  bar.bx = 0;
  bar.panels = [];
};

bar.march.menu = {
  items: ["戰鬥指揮"],
  ox: 100,
  oy: 100,
  wTiles: 7,
  hTiles: 3,
};
bar.miniOpen = true;
bar.resOpen = true;
bar.layout = GameBar.prototype.layout.bind(bar);
view.cam.x = 123;
view.cam.y = 456;
assert.equal(bar.click(850, 80, 0), true);
assert.equal(view.cam.x, 123);
assert.equal(view.cam.y, 456);
bar.miniOpen = false;
bar.resOpen = false;
bar.layout = () => {
  bar.bx = 0;
  bar.panels = [];
};
assert.equal(bar.hitTest(700, 400), true);
bar.march.menu = null;
bar.march.order = null;
bar.selectedSubmenu = null;
bar.submenuOpen = false;

// 一级菜单只消费自身640×48矩形；同高度但在菜单左右的据点点击必须穿透给地图。
bar.submenuOpen = true;
assert.equal(bar.hitTest(320, 50), true);
assert.equal(bar.hitTest(700, 50), false);
assert.equal(bar.click(700, 50, 0, { type: "city", city: { idx: 99 } }), false);
assert.equal(bar.submenuOpen, true);
bar.submenuOpen = false;

// 空据点点击后的命令菜单必须在hover路径优先命中，三项/空白/外部均可更新。
bar.march.menu = {
  items: ["戰鬥指揮", "委　　任", "解　　體"],
  ox: 100,
  oy: 100,
  wTiles: 7,
  hTiles: 5,
  hover: -1,
};
assert.equal(bar.hover(120, 112), true);
assert.equal(bar.orderChoiceMenu.hover, 0);
assert.equal(bar.hover(120, 136), true);
assert.equal(bar.orderChoiceMenu.hover, 1);
assert.equal(bar.hover(120, 164), true);
assert.equal(bar.orderChoiceMenu.hover, 2);
assert.equal(bar.hover(102, 102), true);
assert.equal(bar.orderChoiceMenu.hover, -1);
assert.equal(bar.hover(20, 20), false);
bar.march.menu = null;

// 普通行军不闪动；共享独立表现相位，暂停不自行超时。
const { EngagementPresentation } = await import(
  "../web/src/render/engagementpresentation.js"
);
app.engagementFx = new EngagementPresentation();
const markers = () => minimapBattleMarkers(app.scenario, app.engagementFx);
now = 0;
app.scenario.legions = [{ target: { idx: 9 }, x: 1, y: 2 }];
app.engagementFx.update(app.scenario, now);
assert.equal(markers().size, 0);
app.scenario.legions[0]._engagement = {
  kind: "field",
  countdown: 11,
  target: { x: 12, y: 34 },
};
app.engagementFx.update(app.scenario, now);
assert.deepEqual([...markers().keys()], ["field:12:34"]);
now = 1501;
app.engagementFx.update(app.scenario, now, { paused: true });
assert.equal(markers().size, 1);
app.scenario.legions[0]._engagement = null;
assert.equal(markers().size, 0);

// 生产下令必须写准确道路节点/目标城和常规命令态，再由SAVE序列化使用。
// 战后状态8若不重置，低兵军团返都后会先等待士气而跳过0x4370补员门。
const city = { idx: 9, x: 257, y: 9, name: "目標" };
const legion = { status: 0x80, commandState: 8, _aiOrdered: true };
bar.assignMarchOrder(legion, city, true);
assert.equal(legion.target, city);
assert.equal(legion.targetCity, city.idx);
assert.equal(legion.targetNode, roadNodeAt(city.x, city.y).id);
assert.equal(legion.commandState, 0);
assert.equal(legion.status & 0x02, 0x02);
assert.equal(legion.status & 0x04, 0x04);
assert.equal(legion._aiOrdered, undefined);

// Retreat and strategic contact both allow a replacement march order.
const retreating = {
  leader: "退軍",
  status: 0x80,
  target: { idx: 1 },
  targetNode: 123,
  _retreat: { cityIdx: 1 },
};
assert.deepEqual(retreating._retreat, { cityIdx: 1 });
assert.equal(bar.assignMarchOrder(retreating, city, false), true);
assert.equal(retreating.target, city);
assert.equal(retreating.targetNode, roadNodeAt(city.x, city.y).id);
assert.equal(retreating._retreat, null);
const engaged = {
  leader: "戰軍",
  status: 0xa0,
  _engagement: { kind: "field" },
};
engaged.engagementCountdown = 5;
assert.equal(bar.assignMarchOrder(engaged, city, true), true);
assert.equal(engaged.target, city);
assert.equal(engaged.engagementCountdown, 5);
// 交战中的己方军团仍可从列表进入目标指示。
const rowSource = {
  idx: 0,
  faction: 0,
  name: "本城",
  x: 0,
  y: 0,
  type: 1,
  prod: 1,
};
app.scenario.cities = [rowSource];
app.scenario.legions = [{ ...engaged, faction: 0, x: 0, y: 0, units: [] }];
bar.showLegionCard(rowSource);
bar.listDialog.onPick(0);
assert.equal(bar.marchingOrder.legion, app.scenario.legions[0]);
bar.closeMarchingOrder();
bar.closeListDialog(true);

// 据点/军团二选一弹窗与行军目标的战斗指挥/委任弹窗统一为24px行高。
const choiceCity = { idx: 8, x: 10, y: 10, faction: 0 };
app.view.cityPixel = () => [160, 160];
app.view.sx = (value) => value;
app.view.sy = (value) => value;
bar.cityInspection.showGarrisonChoice(choiceCity, retreating);
assert.equal(bar.choiceDialog.h, 48);
assert.equal(bar.choiceDialog.hTiles, 4);
assert.equal(
  bar.cityInspection.hitChoice(bar.choiceDialog.px + 4, bar.choiceDialog.py + 23),
  0,
);
assert.equal(
  bar.cityInspection.hitChoice(bar.choiceDialog.px + 4, bar.choiceDialog.py + 25),
  1,
);
bar.closeChoiceDialog();

// City entry differs from the advisor entry: cancel one level at a time,
// and a confirmed command reopens the source city's list, not the advisor list.
for (const confirm of [false, true]) {
  bar.showLegionCard(rowSource);
  bar.listDialog.onPick(0);
  assert.equal(bar.marchingOrder.sourceCity, rowSource);
  bar.click(400, 300, 0, { type: 'city', city: rowSource });
  const menu = bar.orderChoiceMenu;
  assert.equal(bar.marchingOrder.step, 'choose_order');
  if (confirm) {
    bar.click(menu.ox + 12, menu.oy + 12, 0);
    assert.equal(app.scenario.legions[0].target, rowSource);
  } else {
    const previous = app.scenario.legions[0].target;
    bar.click(400, 300, 2);
    assert.equal(bar.orderChoiceMenu, null);
    assert.equal(bar.marchingOrder.step, 'pick_target');
    assert.equal(bar.marchingOrder.targetCity, null);
    bar.click(400, 300, 2);
    assert.equal(app.scenario.legions[0].target, previous);
  }
  assert.equal(bar.marchingOrder, null);
  assert.equal(bar.listDialog.rows[0]._legion, app.scenario.legions[0]);
  assert.equal(bar._legionListSourceCity, rowSource);
  bar.closeListDialog(true);
}

// 位置确认选择道路中的军团时必须调用dayProgress()取得数值，不能把函数
// 对象传给插值后将相机坐标污染为NaN。
const marching = {
  leader: "行軍",
  faction: 0,
  x: 2,
  y: 2,
  prevX: 1,
  prevY: 2,
  troops: 100,
  morale: 100,
  target: city,
};
app.scenario.legions = [marching];
app.scenario.cities = [city];
clock.dayProgress = () => 0.5;
view.getLegionRenderPos = (_legion, t) => {
  assert.equal(t, 0.5);
  return { wxp: 24, wyp: 32 };
};
view.cam = { x: 0, y: 0 };
view.clampCam = () => {
  assert.equal(Number.isFinite(view.cam.x), true);
  assert.equal(Number.isFinite(view.cam.y), true);
};
bar.showLegionLocate();
bar.listDialog.onPick(0);
assert.equal(Number.isFinite(view.cam.x), true);
assert.equal(Number.isFinite(view.cam.y), true);

// KI.EXE 0x7344..0x736C：内部总兵<300（显示<3000）或士气<100时，
// 军团列表对应数值用GAMEPAL索引A红字；边界3000/100保持普通黑字。
const warningCity = {
  idx: 10,
  faction: 0,
  name: "警戒城",
  x: 20,
  y: 20,
  type: 1,
  prod: 1,
};
const lowStrength = {
  leader: "低軍",
  faction: 0,
  x: 20,
  y: 20,
  troops: 299,
  morale: 99,
  units: [],
};
const thresholdStrength = {
  leader: "界軍",
  faction: 0,
  x: 20,
  y: 20,
  troops: 300,
  morale: 100,
  units: [],
};
app.scenario.cities = [warningCity];
app.scenario.legions = [lowStrength, thresholdStrength];
const assertStrengthColors = (rows, label) => {
  assert.deepEqual(
    rows[0].cells.slice(1, 3),
    [
      { t: "2990", color: "#dd0000" },
      { t: "99", color: "#dd0000" },
    ],
    `${label}: low troop/morale cells are red`,
  );
  assert.deepEqual(
    rows[1].cells.slice(1, 3),
    ["3000", "100"],
    `${label}: exact thresholds remain black`,
  );
};
bar.showLegionCard(warningCity);
assertStrengthColors(bar.listDialog.rows, "city legion list");
bar.closeListDialog(true);
bar.showLegionLocate();
assertStrengthColors(bar.listDialog.rows, "legion locate list");
bar.closeListDialog(true);
bar.showLegionMarchOrders();
assertStrengthColors(bar.listDialog.rows, "legion march list");
bar._sortListDialog(1); // 降序：3000 人的军团排第一，占位行不参与命令。
bar.listDialog.onPick(9);
assert.equal(bar.marchingOrder, null);
bar.listDialog.onPick(0);
assert.equal(bar.marchingOrder.legion, thresholdStrength);
bar.click(400, 300, 0, { type: 'city', city: warningCity });
assert.equal(bar.orderChoiceMenu.items.length, 2);
assert.equal(thresholdStrength.target, undefined, '选中目的地不等于确认命令');
bar.click(400, 300, 2);
assert.equal(bar.listDialog, null);
assert.equal(bar.marchingOrder, null);
assert.equal(thresholdStrength.target, undefined);

// 所有有表头的Canvas列表默认支持双向排序：数字按数值、文字按繁中排序，
// 占位虚线始终留在末尾；第二次点击同一表头反向，选择保持绑定原row。
const sortRows = [
  { cells: ["乙", "10"], id: "b" },
  { cells: ["甲", "2"], id: "a" },
  { cells: ["－－", "－－"], id: "placeholder" },
];
bar.openListDialog({
  header: ["武將名", "總兵數"],
  cols: [
    { x: 0, w: 80 },
    { x: 80, w: 80, align: "right" },
  ],
  rows: sortRows,
  w: 160,
  h: 96,
  scrollbar: "right",
});
const d = bar.listDialog;
d.px = 100;
d.py = 100;
d.titleH = 0;
assert.equal(d.headerH, 30, "Canvas列表表头为30px");
d.top = d.headerH;
d.cap = 4;
d.selectedRow = 0;
assert.equal(bar.click(190, 108, 0), true);
assert.deepEqual(
  d.rows.map((row) => row.id),
  ["b", "a", "placeholder"],
);
assert.equal(d.rows[d.selectedRow].id, "b");
assert.equal(d.sortColumn, 1);
assert.equal(d.sortDirection, -1);
assert.equal(bar.click(190, 108, 0), true);
assert.deepEqual(
  d.rows.map((row) => row.id),
  ["a", "b", "placeholder"],
);
assert.equal(d.sortDirection, 1);
assert.equal(bar.click(110, 108, 0), true);
assert.equal(d.sortColumn, 0);
assert.equal(d.sortDirection, -1);
assert.equal(bar.hover(110, 108), true);
assert.equal(d.headerHover, 0);
const picked = [];
d.onPickCell = (ri, ci) => picked.push([d.rows[ri], ci]);
const firstY = d.py + d.top;
for (let gap = 0; gap < 4; gap++) {
  bar.hover(190, firstY + d.rowH + gap);
  assert.equal(d.hover, -1);
  assert.equal(bar.click(190, firstY + d.rowH + gap, 0), true);
}
assert.deepEqual(picked, [], '行间隙消费点击，但不选中');
bar.hover(190, firstY + d.rowH + 4);
assert.equal(d.hover, 1);
assert.equal(d.hoverCol, 1);
bar.click(190, firstY + d.rowH + 4, 0);
assert.deepEqual(picked, [[d.rows[1], 1]], '双列命中取排序后的行');
bar.closeListDialog(true);

// 四相过渡与onDay待补日历期间，系统保存入口不可打开。
app.engageTransition = { active: true };
bar.settingsOpen = true;
assert.equal(bar.openSystemSaveDialog(), false);
assert.equal(bar.systemSaveDialog, null);
assert.equal(bar.settingsOpen, true);
assert.match(notices.at(-1), /無法存檔/);
app.engageTransition = null;
clock._pendingDayAdvance = true;
assert.equal(bar.openSystemSaveDialog(), false);
clock._pendingDayAdvance = false;
assert.equal(bar.openSystemSaveDialog(), true);
assert.ok(bar.systemSaveDialog);

// P42：KI.EXE 7FA5..7FBA/7FDB..8045 字节钉——立即命令入口合同：
// 7FA5 CFF==[SI+1]所有者门；7FB1 CALL 7FDB（命令选择体）→7FB4 CALL 4325
// （不经槽门立即解算目标）→7FB7 OR [SI],2（status bit1）。7FDB 尾：
// AL=0 戰鬥指揮 AND [SI],0xFB（清委任bit2）；AL=1 委任 OR [SI],4；
// AL=2（仅首都菜单）解體 [SI+0x23]=0x0B；然后 [SI+0x0B]=1、
// [SI+0x20]=目标idx。证据单一维护源 re-notes-march-pathfinding §3.15.8。
{
  const { createHash } = await import("node:crypto");
  const ki = await fs.readFile(new URL("../../Dragon/KI.EXE", import.meta.url));
  assert.equal(
    createHash("sha256").update(ki).digest("hex").slice(0, 8),
    "fffeba98",
  );
  const raw = (va, len) =>
    Buffer.from(ki.buffer, ki.byteOffset + va + 0x200, len).toString("hex");
  assert.equal(raw(0x7fa5, 0x17), "2ea0ff0c3a4401750ee82a82e82700e86ec3800c02eb0c");
  assert.equal(raw(0x7fdb, 0x12), "5583ec028bece8f2a0b90300e86908e84ff0");
  assert.equal(raw(0x8022, 0x24), "3c017407770a8024fbeb0b800c04eb06c644230beb04c6442300c6440b018a4600884420");
  assert.equal(raw(0x804e, 0x10), "50b4182ae02e8b1e98983adc76028adc");
}

// 7FDB/7FB4/7FB7 写集等价：戰鬥指揮清委任bit2、委任置bit2、
// 两者均 commandState(L+23)=0、moveDelay(L+0B)=1、目标X/Y与bit1置位；
// 解體 commandState=0x0B。
{
  const target = { idx: 12, x: 100, y: 60, name: "目標城" };
  const fight = { status: 0x86, commandState: 8, moveDelay: 9, _aiOrdered: true };
  bar.assignMarchOrder(fight, target, false);
  assert.equal(fight.status & 0x04, 0x00); // AND [SI],0xFB
  assert.equal(fight.status & 0x02, 0x02); // 7FB7 OR [SI],2
  assert.equal(fight.commandState, 0); // [SI+0x23]=0
  assert.equal(fight.moveDelay, 1); // [SI+0x0B]=1
  assert.equal(fight.targetX, 100); // 4548 解算输入
  assert.equal(fight.targetY, 60);
  const delegated = { status: 0x80, commandState: 3 };
  bar.assignMarchOrder(delegated, target, true);
  assert.equal(delegated.status & 0x04, 0x04); // OR [SI],4
  assert.equal(delegated.commandState, 0);
  assert.equal(delegated.moveDelay, 1);
  const disbanding = { status: 0x80, commandState: 0 };
  assert.equal(bar._orderDisbandAtCapital(disbanding, target), true);
  assert.equal(disbanding.commandState, 11); // [SI+0x23]=0x0B
  assert.equal(disbanding.status & 0x04, 0x00); // 解體径先经 AL=0 分支清委任
}

process.stdout.write(
  "advisor delegation UI OK: fan/right-click/map lock + sortable list headers + order/save guards\n",
);
