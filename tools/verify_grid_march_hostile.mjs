// 扩展带宣战直达敌城：入口不再拒收，行军至到场接敌（E8），和平端点按 42AB 折返。
// 用法：node --test tools/verify_grid_march_hostile.mjs（cwd=web-port）
import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceGridMarch } from '../web/src/game/navigation/worldgridroads.js';

const PF = 3, FOE = 7;
function world() {
  const tiles = new Map([['0,0', 1]]);
  const key = (x, y) => `${x},${y}`;
  return {
    sc: { diplomacy: { [PF]: { [FOE]: 0x7f } }, cities: [{ idx: 0, faction: PF, x: 0, y: 0 }, { idx: 1, faction: FOE, x: 4, y: 0 }] },
    graph: {
      nodes: [
        { cityIndex: 0, ports: [{ roadIndex: 0, end: 'from' }, null, null, null] },
        { cityIndex: 1, ports: [{ roadIndex: 0, end: 'to' }, null, null, null] },
      ],
      edges: [{ fromCityIndex: 0, toCityIndex: 1, cost: 4, points: [{ x: 1, y: 0, flags: 0 }, { x: 4, y: 0, flags: 2 }] }],
    },
    movement: {
      readTile: (x, y) => tiles.get(key(x, y)) ?? 0,
      writeTile: (x, y, count) => { tiles.set(key(x, y), count); },
    },
  };
}
function army(targetNode) {
  return { targetNode, faction: PF, status: 0, x: 0, y: 0, roadPosition: { kind: 'city', cityIndex: 0 } };
}

test('宣战敌城：入口放行，到场抛带 endpoint 的接触（E8 管线接手）', () => {
  const { sc, graph, movement } = world();
  const A = army(1);
  let outcome;
  try {
    for (let step = 0; step < 6; step++) {
      outcome = advanceGridMarch(sc, A, { graph, movement });
      if (outcome !== 'moved') break;
    }
    assert.fail('expected siege contact, got ' + outcome);
  } catch (error) {
    assert.equal(error.message, 'Grid march contact unresolved');
    assert.equal(error.endpoint, 1);
  }
});

test('途中停战：本动作折返旧端点，不攻城、不丢占格', () => {
  const { sc, graph, movement } = world();
  Object.assign(graph.nodes[0], {x:0,y:0});
  graph.edges[0].points[0].flags = 0x44;
  const A = army(1);
  advanceGridMarch(sc, A, { graph, movement });
  assert.equal(A.x, 1);
  sc.diplomacy[PF][FOE] = 0x80;
  assert.equal(advanceGridMarch(sc, A, { graph, movement }), 'moved');
  assert.deepEqual([A.targetCity,A.targetNode,A.target,A.x,A.y], [0,0,sc.cities[0],0,0]);
  assert.deepEqual([movement.readTile(0,0),movement.readTile(1,0)], [1,0]);
});

test('水路接敌携带道路类别；通过港口仍用水路节拍并清除余量', () => {
  for (const travelKind of ['land', 'water']) {
    const { sc, graph, movement } = world();
    sc.cities[1].faction = PF;
    sc.generals = [{ ability: { naval: 10 } }];
    Object.assign(graph.nodes[1], { x: 4, y: 0 });
    Object.assign(graph.edges[0], { travelKind, points: [
      { x: 1, y: 0, flags: 0x44 }, { x: 2, y: 0, flags: 0 }, { x: 3, y: 0, flags: 4 },
    ] });
    const A = Object.assign(army(1), { generalIdx: 0, movePeriod: 2, moveDelay: 2 });
    movement.writeTile(1, 0, 1);
    assert.throws(() => advanceGridMarch(sc, A, { graph, movement }), e => e.waterBattle === (travelKind === 'water'));
    assert.deepEqual([A.x, A.moveDelay], [0, 2]);
    movement.writeTile(1, 0, 0);
    for (const [i, x] of [1, 2, 4].entries()) {
      assert.equal(advanceGridMarch(sc, A, { graph, movement }), 'moved');
      assert.deepEqual([A.x, A.moveDelay, A.movePeriod], [x, travelKind === 'water' && i === 0 ? 3 : 2, 2]);
    }
    assert.equal(A.waterMarchRemainder, undefined);
  }
});

test('非法节点仍沿用旧拒收', () => {
  const { sc, graph, movement } = world();
  assert.throws(() => advanceGridMarch(sc, army(9), { graph, movement }), /target node outside graph/);
});
