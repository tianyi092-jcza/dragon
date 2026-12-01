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
    strings[37] = ["被敵軍所擒的\\1大人回來了。"];
    strings[57] = ["外交官前來報告。"];
    strings[63] = ["向\\2宣戰。"];
    strings[70] = ["\\2發生了暴風雨。"];
    strings[380] = ["交涉成功。"];
    strings[442] = ["個性第二段。"];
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
const { DEFAULT_WORLD } = await import("../web/src/content/worlddefinition.js");

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

function dueTimer(ms = 3000) {
  return [...scheduled.entries()].find(([, timer]) => timer.ms === ms);
}

function fireTimer(id) {
  const timer = scheduled.get(id);
  assert.ok(timer, `missing timer ${id}`);
  scheduled.delete(id);
  timer.callback();
}

function cardText(card) {
  return card.lines
    .flat()
    .map((part) => (typeof part === "string" ? part : (part?.text ?? "")))
    .join("");
}

function fixture() {
  const holdStates = [];
  const clock = {
    hold: false,
    setHold(value) {
      this.hold = Boolean(value);
      holdStates.push(this.hold);
    },
  };
  const app = {
    world: { definition: DEFAULT_WORLD },
    scenario: {
      player_faction: 0,
      factions: [
        { idx: 0, monarch_idx: 0, monarch: "曹操", gold: 10000 },
        { idx: 1, monarch_idx: 1, monarch: "劉備", gold: 10000 },
      ],
      generals: [
        { idx: 0, name: "曹操", portrait: 0, ability: { politics: 12 } },
        { idx: 1, name: "劉備", portrait: 1, ability: { politics: 10 } },
      ],
      cities: [],
      legions: [],
      diplomacy: [
        [0xff, 0xd0],
        [0xd0, 0xff],
      ],
      monarchOf(faction) {
        return this.generals[faction?.monarch_idx] ?? null;
      },
    },
    clock,
    view: { draw() {} },
    hud: {
      refreshInfo() {},
      buildLegend() {},
      refreshTrust() {},
      flashEvent() {},
    },
    battleView: { active: false },
    engageTransition: { active: false },
  };
  const bar = new GameBar(app);
  app.gamebar = bar;
  bar.imgs = { messageNpc: {} };
  return { app, bar, clock, holdStates };
}

// 普通战略消息必须严格FIFO；右键与旧自动关闭timer竞争时回调只执行一次。
{
  scheduled.clear();
  const { bar, clock } = fixture();
  const closes = [];
  bar.enqueueStrategicMessage({ text: "A", onClose: () => closes.push("A") });
  bar.enqueueStrategicMessage({
    gen: { idx: 3, portrait: 3 },
    text: "B",
    onClose: () => closes.push("B"),
  });
  bar.enqueueStrategicMessage({ text: "C", onClose: () => closes.push("C") });
  await flush();
  assert.equal(bar.generalCard.lines[0], "A");
  assert.equal(bar._strategicMessageQueue.length, 2);
  assert.equal(clock.hold, true);
  const [aTimerId, aTimer] = dueTimer();
  assert.equal(aTimer.ms, 3000);
  const staleA = aTimer.callback;
  fireTimer(aTimerId);
  await flush();
  assert.deepEqual(closes, ["A"]);
  assert.equal(bar.generalCard.lines[0], "B");
  assert.equal(clock.hold, true);
  const [bTimerId, bTimer] = dueTimer();
  const staleB = bTimer.callback;
  bar.closeGeneralCard();
  await flush();
  assert.deepEqual(closes, ["A", "B"]);
  assert.equal(bar.generalCard.lines[0], "C");
  staleB();
  staleA();
  await flush();
  assert.deepEqual(closes, ["A", "B"]);
  assert.equal(bar.generalCard.lines[0], "C");
  const [cTimerId] = dueTimer();
  fireTimer(cTimerId);
  await flush();
  assert.deepEqual(closes, ["A", "B", "C"]);
  assert.equal(bar.generalCard, null);
  assert.equal(bar._strategicMessageActive, false);
  assert.equal(clock.hold, false);
  assert.equal(scheduled.has(bTimerId), false);
}

// Reentrant enqueue from a rule continuation appends after existing waiters.
// Until the callback has returned, even an explicit drain may not dispatch them.
{
  scheduled.clear();
  const { bar, clock, holdStates } = fixture();
  bar.enqueueStrategicMessage({ text: 'A', onClose() {
    bar.enqueueStrategicMessage({ text: 'C' });
    bar._drainStrategicMessages();
    assert.equal(bar.generalCard, null);
    assert.equal(clock.hold, true);
  } });
  bar.enqueueStrategicMessage({ text: 'B' });
  bar.closeGeneralCard();
  assert.equal(bar.generalCard.lines[0], 'B');
  bar.closeGeneralCard();
  assert.equal(bar.generalCard.lines[0], 'C');
  assert.ok(holdStates.every(Boolean), 'no transient release between messages');
  bar.closeGeneralCard();
  assert.equal(clock.hold, false);
}

// List detail has no automatic close. Replacing a timed notice must not run its
// continuation; the successor opened from an explicit close owns its own timer.
{
  scheduled.clear();
  const { bar, app } = fixture();
  const gen = app.scenario.generals[0];
  bar.listDialog = { px: 40, py: 50, w: 400, h: 220, selectedRow: 2 };
  const closed = [];
  await bar.showNpcMessageDialog({ lines: ['old'], onClose: () => closed.push('old') });
  const stale = dueTimer()[1].callback;
  await bar.showGeneralCard(gen);
  stale();
  assert.strictEqual(bar.generalCard.gen, gen);
  assert.deepEqual([bar.generalCard.px, bar.generalCard.py], [160, 154]);
  await bar.showGeneralMessageDialog(gen, 'new', () => {
    closed.push('new');
    void bar.showNpcMessageDialog({ lines: ['next'], autoClose: 0 });
  });
  assert.deepEqual([bar.generalCard.px, bar.generalCard.py], [128, 126]);
  const staleNew = dueTimer()[1].callback;
  bar.closeGeneralCard();
  staleNew();
  assert.equal(bar.listDialog.selectedRow, -1);
  assert.deepEqual(closed, ['new']);
  assert.deepEqual(bar.generalCard.lines, ['next']);
  assert.equal(scheduled.size, 0);
  assert.equal(await bar.showNpcMessageDialog({ lines: [[{ text: '  ' }]], onClose: () => closed.push('empty') }), false);
  assert.deepEqual(closed, ['new', 'empty']);
  assert.deepEqual(bar.generalCard.lines, ['next']);
}

// 已确认TALK索引的规则消息使用同一FIFO并按占位符格式化。
{
  scheduled.clear();
  const { bar } = fixture();
  bar.enqueueTalkMessage({
    talkIndex: 70,
    cityName: "許昌",
    kind: "disaster-area",
  });
  await flush();
  assert.equal(
    bar.generalCard.lines
      .flat()
      .map((part) => part.text)
      .join(""),
    "許昌發生了暴風雨。",
  );
}

// 0x075B个性选择器展开为紧邻的第二条FIFO消息；第一段关闭前不得显示。
{
  scheduled.clear();
  const { bar, clock } = fixture();
  const gen = { idx: 3, name: "荀彧", portrait: 3, talk_idx: 4 };
  bar.enqueueTalkMessage({
    gen,
    talkIndex: 37,
    generalName: "荀彧",
    personalitySelector: 0x19a,
    kind: "general-returned",
  });
  await flush();
  assert.equal(cardText(bar.generalCard), "被敵軍所擒的荀彧大人回來了。");
  assert.equal(bar._strategicMessageQueue.length, 1);
  assert.equal(bar._strategicMessageQueue[0].talkIndex, 442);
  assert.equal(clock.hold, true);
  const [firstTimerId] = dueTimer();
  fireTimer(firstTimerId);
  await flush();
  assert.equal(cardText(bar.generalCard), "個性第二段。");
  assert.equal(clock.hold, true);
}

// 返回标题/reset后，等待头像的旧剧本消息不得复活或执行旧回调。
{
  scheduled.clear();
  const { bar } = fixture();
  let resolvePortrait;
  globalThis.Image = class {
    set src(_value) {
      resolvePortrait = () => this.onload?.();
    }
  };
  let closes = 0;
  bar.enqueueStrategicMessage({
    gen: { idx: 9, portrait: 99 },
    text: "stale",
    onClose: () => closes++,
  });
  await flush();
  assert.equal(bar._strategicMessageActive, true);
  bar.resetScenarioUi();
  resolvePortrait();
  await flush();
  assert.equal(bar.generalCard, null);
  assert.equal(bar._strategicMessageQueue.length, 0);
  assert.equal(closes, 0);
  globalThis.Image = class {
    set src(_value) {
      queueMicrotask(() => this.onload?.());
    }
  };
}

// 高优先级模态存在时不得出队；解除后继续drain。
{
  scheduled.clear();
  globalThis.performance = { now: () => 2000 };
  const { bar } = fixture();
  bar.settingsOpen = true;
  bar.enqueueStrategicMessage({ text: "blocked" });
  await flush();
  assert.equal(bar.generalCard, null);
  assert.equal(bar._strategicMessageQueue.length, 1);
  bar.settingsOpen = false;
  bar.onModalClosed();
  await flush();
  assert.equal(bar.generalCard.lines[0], "blocked");
}

// 战术层活跃时被动消息不得出队；战术关闭后由统一模态钩子恢复FIFO。
{
  scheduled.clear();
  const { app, bar } = fixture();
  app.battleView.active = true;
  bar.enqueueTalkMessage({ talkIndex: 63, targetName: "呂布" });
  await flush();
  assert.equal(bar.generalCard, null);
  assert.equal(bar._strategicMessageQueue.length, 1);
  app.battleView.active = false;
  bar.onModalClosed();
  await flush();
  assert.notEqual(bar.generalCard, null);
  assert.equal(bar._strategicMessageQueue.length, 0);
}

// 入站外交结果只在最终结果框关闭时提交，且右键关闭只提交一次。
{
  scheduled.clear();
  const { app, bar, clock } = fixture();
  let commits = 0;
  bar.enqueueIncomingDiplomacyRequest({
    type: "incoming-assistance",
    requesterFaction: app.scenario.factions[1],
    targetFaction: app.scenario.factions[1],
    result: { outcome: 0, goldRequired: 0 },
    onResolve() {
      commits++;
    },
  });
  await flush();
  assert.equal(bar._strategicMessageActive, true);
  assert.equal(bar.proposalAudience.step, "incoming_diplomacy_choice");
  await bar._finishIncomingDiplomacy("accept");
  assert.equal(bar.proposalAudience.step, "incoming_diplomacy_result");
  assert.equal(commits, 0);
  assert.equal(clock.hold, true);
  const [, resultTimer] = dueTimer();
  assert.equal(resultTimer.ms, 3000);
  const stale = resultTimer.callback;
  bar._clickProposalAudience(0, 0, 2);
  assert.equal(commits, 1);
  assert.equal(bar.proposalAudience, null);
  assert.equal(clock.hold, false);
  stale();
  assert.equal(commits, 1);
}

// 有交互顺序对话框（m2985/m2990）：入站外交选择阶段右键一律无效，
// 不再视为拒绝，对话保持、计时保持。
{
  scheduled.clear();
  const { app, bar, clock } = fixture();
  let commits = 0;
  bar.enqueueIncomingDiplomacyRequest({
    type: "incoming-truce",
    requesterFaction: app.scenario.factions[1],
    targetFaction: app.scenario.factions[1],
    result: { outcome: 0, goldRequired: 0 },
    onResolve() {
      commits++;
    },
  });
  await flush();
  assert.equal(bar._strategicMessageActive, true);
  assert.equal(bar.proposalAudience.step, "incoming_diplomacy_choice");
  bar.click(0, 0, 2);
  await flush();
  assert.equal(bar.proposalAudience?.step, "incoming_diplomacy_choice");
  assert.equal(commits, 0);
  assert.equal(clock.hold, true);
}

// Public routing: the decision returns dialogue now, onResolve only on result close.
// Native decision is a probe (the native rule itself has its own byte tests).
for (const [type, choice, native, expectedFee] of [
  ['incoming-truce', 'accept', false, 0],
  ['incoming-assistance', 'refuse', false, 0],
  ['incoming-truce', 'pay', false, 750],
  ['incoming-assistance', 'pay', true, 0],
  ['incoming-truce', 'pay', true, 30000],
]) {
  scheduled.clear();
  const {app, bar, clock} = fixture();
  const decisions = [], commits = [];
  app.originalRng = {nextByte() { decisions.push('rng'); return 0; }};
  const outcome = choice === 'refuse' ? 2 : expectedFee ? 1 : 0;
  bar.enqueueIncomingDiplomacyRequest({type, requesterFaction:app.scenario.factions[1],
    targetFaction:type === 'incoming-assistance' ? {idx:2, monarch:'孫權'} : null,
    result:{outcome:2, goldRequired:750}, onResolve:(...args) => commits.push(args),
    nativeDecision:native ? {personality:4, resolveChoice(c, fee) {
      decisions.push([c,fee]); return {outcome,fee,responseTalk:380};
    }} : null,
  });
  bar.enqueueStrategicMessage({text:'NEXT'});
  await flush();
  const p = bar.proposalAudience;
  p.reasonsRect = {x:80,y:100,w:120,h:90,items:['答應','提示金額','拒絕']};
  const y = choice === 'accept' ? 115 : choice === 'pay' ? 145 : 175;
  bar.click(90,y,2);
  assert.equal(p.step,'incoming_diplomacy_choice');
  assert.deepEqual(decisions,[]);
  bar.click(90,y,0);
  if (choice === 'pay') {
    const k = bar.keypadDialog;
    assert.equal(k.val,native ? 0 : 750);
    if (expectedFee === 30000) bar.click(k.ox+120,k.oy+65,0);
    bar.click(k.ox+120,k.oy+88,2);
    assert.equal(bar.keypadDialog,k);
    assert.deepEqual(decisions,[]);
    bar.click(k.ox+120,k.oy+88,0);
    assert.equal(bar.keypadDialog,null);
  }
  await flush();
  assert.equal(p.step,'incoming_diplomacy_result');
  assert.deepEqual(decisions,native ? [[choice,expectedFee]] : ['rng']);
  bar.click(90,y,2);
  assert.equal(bar.proposalAudience,p);
  assert.deepEqual(commits,[]);
  assert.equal(clock.hold,true);
  const [id] = dueTimer(3000);
  if (choice === 'refuse' || expectedFee === 30000) fireTimer(id);
  else bar.click(90,y,0);
  await flush();
  assert.deepEqual(commits,[[outcome,expectedFee]]);
  assert.equal(bar.generalCard.lines[0],'NEXT');
  assert.equal(clock.hold,true);
  bar.closeGeneralCard();
  assert.equal(clock.hold,false);
}

process.stdout.write(
  "strategic message FIFO OK: order, 3s timer, right-click once, hold/modal gate, incoming commit boundary\n",
);
