import assert from "node:assert/strict";

const scheduled = new Map();
let nextTimerId = 1;
globalThis.innerWidth = 640;
globalThis.innerHeight = 400;
globalThis.setTimeout = (callback, ms) => {
  const id = nextTimerId++;
  scheduled.set(id, { callback, ms });
  return id;
};
globalThis.clearTimeout = (id) => scheduled.delete(id);
globalThis.fetch = async (url) => {
  if (String(url).endsWith("talk.json")) {
    const strings = Array.from({ length: 1023 }, () => []);
    for (const index of [43, 44, 45, 47, 48, 49, 57])
      strings[index] = [String.raw`TALK${index}:\3/\1/\7`];
    return { ok: true, json: async () => ({ strings }) };
  }
  return { ok: true, json: async () => ({}) };
};
globalThis.Image = class {
  set src(_value) {
    queueMicrotask(() => this.onload?.());
  }
};

const { GameBar } = await import("../web/src/ui/gamebar.js");

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function fireOnlyTimer(expectedMs = 3000) {
  assert.equal(scheduled.size, 1);
  const [id, timer] = [...scheduled.entries()][0];
  assert.equal(timer.ms, expectedMs);
  scheduled.delete(id);
  timer.callback();
}

function fixture() {
  const me = {
    idx: 0,
    active: true,
    monarch_idx: 0,
    monarch: "曹操",
    gold: 10000,
    money: 10000,
    bellicosity: 8,
  };
  const other = {
    idx: 1,
    active: true,
    monarch_idx: 1,
    monarch: "劉備",
    gold: 10000,
    money: 10000,
    bellicosity: 0,
    target_faction: null,
  };
  const target = {
    idx: 2,
    active: true,
    monarch_idx: 2,
    monarch: "呂布",
    gold: 10000,
    money: 10000,
    bellicosity: 8,
  };
  const scenario = {
    player_faction: 0,
    trust: 255,
    factions: [me, other, target],
    generals: [
      {
        idx: 0,
        name: "曹操",
        portrait: 0,
        faction: 0,
        status: 0,
        ability: { politics: 15 },
      },
      {
        idx: 1,
        name: "劉備",
        portrait: 1,
        faction: 1,
        status: 0,
        ability: { politics: 15 },
      },
      {
        idx: 2,
        name: "呂布",
        portrait: 2,
        faction: 2,
        status: 0,
        ability: { politics: 1 },
      },
      {
        idx: 3,
        name: "荀彧",
        portrait: 3,
        faction: 0,
        status: 0,
        ability: { politics: 15 },
      },
    ],
    cities: [],
    legions: [],
    envoys: { 1: { gen_idx: 3, name: "荀彧" } },
    diplomacy: [
      [0xff, 0xf0, 0x20],
      [0xf0, 0xff, 0x20],
      [0x20, 0x20, 0xff],
    ],
    monarchOf(faction) {
      return this.generals[faction.monarch_idx];
    },
  };
  const app = {
    scenario,
    // This message-only fixture uses the Image stub above, not runtime assets.
    world: { definition: { assets: { minimap: { base: 'owned-test-minimap-base.png', large: 'owned-test-minimap-large.png' } } } },
    originalRng: { nextByte: () => 0 },
    clock: { setHold() {} },
    view: { draw() {} },
    hud: {
      buildLegend() {},
      refreshInfo() {},
      flashEvent() {},
    },
    battleView: { active: false },
    engageTransition: { active: false },
  };
  const bar = new GameBar(app);
  app.gamebar = bar;
  bar.imgs = { messageNpc: {} };
  return { app, bar, scenario, me, other, target };
}

// 玩家停战使者：第二段结果框关闭前，外交和资金均不得提交。
{
  scheduled.clear();
  const { bar, scenario, me, other } = fixture();
  scenario.diplomacy[0][1] = 0x20;
  scenario.diplomacy[1][0] = 0x20;
  const pending = bar.showTruceNegotiationResult({
    targetFaction: other,
    envoyName: "荀彧",
  });
  await flush();
  fireOnlyTimer();
  await pending;
  await flush();
  assert.equal(scenario.diplomacy[0][1] < 0x80, true);
  assert.equal(me.gold, 10000);
  assert.equal(scheduled.size, 1);
  const [, resultTimer] = [...scheduled.entries()][0];
  assert.equal(resultTimer.ms, 3000);
  fireOnlyTimer();
  assert.equal(scenario.diplomacy[0][1] >= 0x80, true);
  assert.equal(scenario.diplomacy[1][0] >= 0x80, true);
}

// 玩家请援使者：协助方仅在最终结果框关闭后才对目标宣战。
{
  scheduled.clear();
  const { bar, scenario, other, target } = fixture();
  scenario.diplomacy[1][0] = 0xff;
  scenario.diplomacy[1][2] = 0x80;
  const pending = bar.showAssistanceNegotiationResult({
    allyFaction: other,
    targetFaction: target,
    envoyName: "荀彧",
  });
  await flush();
  fireOnlyTimer();
  await pending;
  await flush();
  assert.equal(scenario.diplomacy[1][2] >= 0x80, true);
  const [, resultTimer] = [...scheduled.entries()][0];
  assert.equal(resultTimer.ms, 3000);
  fireOnlyTimer();
  assert.equal(scenario.diplomacy[1][2] < 0x80, true);
  assert.equal(scenario.diplomacy[2][1] < 0x80, true);
}

// Compatibility report path only. Drive both return boundaries with the real
// card close handler and controlled timers. Native event consumers are separate.
for (const assistance of [false, true]) {
  for (const outcome of ['free', 'paid', 'refused', 'no-representative']) {
    const { app, bar, scenario: sc, me, other, target } = fixture();
    let rolls = 0;
    app.originalRng.nextByte = () => { rolls++; return 0; };
    const politics = outcome === 'paid' ? 1 : 0;
    sc.generals[1].ability.politics = sc.generals[3].ability.politics = politics;
    sc.diplomacy[1][0] = assistance ? 255 : 24;
    sc.diplomacy[0][1] = assistance ? 255 : 24;
    sc.diplomacy[1][2] = sc.diplomacy[2][1] = 128;
    if (outcome === 'free' && !assistance) sc.diplomacy[1][0] = 100;
    const lines = () => bar.generalCard.lines.flat().map(token => token.text).join('');
    const relationBefore = structuredClone(sc.diplomacy);
    const envoyName = '荀彧';
    if (assistance) await bar.showAssistanceNegotiationResult({ allyFaction: other, targetFaction: target, envoyName });
    else await bar.showTruceNegotiationResult({ targetFaction: other, envoyName });
    assert.equal(lines(), 'TALK57:劉備/荀彧/');
    assert.equal(rolls, 0);
    // Change inputs while TALK57 is showing: the decision must not be cached.
    if (outcome === 'no-representative') sc.generals[1].active = false;
    if (outcome === 'refused') {
      if (assistance) sc.diplomacy[1][0] = relationBefore[1][0] = 128;
      else other.target_faction = me.idx;
    }
    fireOnlyTimer();
    await flush();
    assert.equal(rolls, outcome === 'no-representative' ? 0 : 1);
    assert.deepEqual(sc.diplomacy, relationBefore);
    assert.deepEqual([me.gold, other.gold, target.gold], [10000, 10000, 10000]);
    if (outcome === 'no-representative') {
      assert.equal(bar.generalCard, null); assert.equal(scheduled.size, 0); continue;
    }
    const paid = outcome === 'paid', accepted = outcome !== 'refused';
    const amount = paid ? (assistance ? 2000 : 5000) : 0;
    const talk = (assistance ? 47 : 43) + (!accepted ? 2 : paid ? 1 : 0);
    assert.equal(lines(), `TALK${talk}:劉備//${paid ? `支付${amount}金` : ''}`);
    // RMB closes the card and cancels the timer; settlement happens only once.
    assert.equal(bar.click(100, 200, 2), true);
    assert.equal(scheduled.size, 0);
    assert.equal(rolls, 1);
    assert.deepEqual([me.gold, other.gold, target.gold], [10000-amount, 10000+amount, 10000]);
    if (!accepted) assert.deepEqual(sc.diplomacy, relationBefore);
    else if (assistance) {
      assert.equal(other.target_faction, target.idx);
      assert.ok(sc.diplomacy[1][2] < 128 && sc.diplomacy[2][1] < 128);
      assert.equal(sc.diplomacy[1][0], relationBefore[1][0]);
    } else assert.ok(sc.diplomacy[0][1] >= 128 && sc.diplomacy[1][0] >= 128);
  }
}
console.log('returning envoy reports: first close resolves, final close settles; both roles, all outcomes, no representative');
