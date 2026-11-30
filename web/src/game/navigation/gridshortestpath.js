// Web grid policy: prefer a friendly corridor, then minimum additive cost.
// Reverse search returns the first hop from the stop toward the target. A
// foreign transit is a separate state, never a bit in the distance word.
export function shortestGridRoad(graph, start, stops, owner, readOwner) {
  const count = graph.nodes.length;
  const distance = new Float64Array(count * 2).fill(Infinity);
  let serial = 0;
  const heap = [];
  const before = (a,b) => a.foreign !== b.foreign ? !a.foreign : a.cost !== b.cost ? a.cost < b.cost : a.order < b.order;
  function push(entry) {
    let i = heap.length;
    heap.push(entry);
    while (i) {
      const parent = (i-1) >>> 1;
      if (!before(entry,heap[parent])) break;
      heap[i] = heap[parent]; i = parent;
    }
    heap[i] = entry;
  }
  distance[start] = 0;
  push({cityIndex:start,cost:0,foreign:false,order:serial++});
  while (heap.length) {
    const entry = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0;
      while (2*i+1 < heap.length) {
        let child = 2*i+1;
        if (child+1 < heap.length && before(heap[child+1],heap[child])) child++;
        if (!before(heap[child],last)) break;
        heap[i] = heap[child]; i = child;
      }
      heap[i] = last;
    }
    const {cityIndex,cost,foreign} = entry;
    if (distance[cityIndex + (foreign ? count : 0)] !== cost) continue;
    if (stops.includes(cityIndex)) return {status:'found',cityIndex,cost,foreign,roadIndex:entry.roadIndex,direction:entry.direction};
    const faction = readOwner(cityIndex);
    if (!Number.isInteger(faction) || faction < 0 || faction > 255) throw new RangeError('unknown city owner byte');
    const nextForeign = foreign || faction !== owner;
    for (const port of graph.nodes[cityIndex].ports) {
      if (!port) continue;
      const edge = graph.edges[port.roadIndex], forward = port.end === 'from';
      const next = forward ? edge.toCityIndex : edge.fromCityIndex;
      const nextCost = cost + 4 + (faction !== owner ? 166 : 0) + edge.cost;
      const key = next + (nextForeign ? count : 0);
      if (nextCost >= distance[key]) continue;
      distance[key] = nextCost;
      push({cityIndex:next,cost:nextCost,foreign:nextForeign,roadIndex:port.roadIndex,direction:forward ? -1 : 1,order:serial++});
    }
  }
  return {status:'unreachable'};
}
