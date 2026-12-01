import { roadNodeAt, roadNodeRawAddress } from "./roadgraph.js";
import { scenarioGridRoadContext, scenarioNativeRoadContext } from "./scenarioassembly.js";

/** 出征/编成节点解析：剧本 world 路图优先（见 commands.js dispatchSourceRoadNode）；
 * 试玩壳自建 world，从不加载默认门面实例，用门面恒得 null。 */
export function scenarioRoadNode(sc, x, y) {
  const grid = scenarioGridRoadContext(sc);
  if (grid) {
    const node = grid.graph.nodes.find(n=>n.x===x && n.y===y);
    return node ? { id:node.cityIndex } : null;
  }
  const context = scenarioNativeRoadContext(sc);
  return (context ? context.roads.roadNodeAt(x, y) : roadNodeAt(x, y));
}
export function scenarioRoadRawAddress(sc, nodeId) {
  const context = scenarioNativeRoadContext(sc);
  return (context ? context.roads.roadNodeRawAddress(nodeId) : roadNodeRawAddress(nodeId));
}
