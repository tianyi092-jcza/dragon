// 战略道路图实例；原搜索、顺序与地址换算保持不变。
// 不持有全局活动图，编辑预览/不同世界可以各自拥有独立实例。
import { STRATEGIC_LAYOUT } from "../../content/worlddefinition.js";
import { validateOriginalRoadContent } from "./originalroadcontent.js";
import {
  edgeBaseForVersion,
  maxNodesForVersion,
} from "./originalroadmemory.js";

function freezeContent(value) {
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) freezeContent(child);
    Object.freeze(value);
  }
  return value;
}

export function createRoadGraph(url, { fetcher, assertCurrent = () => {} } = {}) {
  if ((fetcher !== undefined && typeof fetcher !== "function") || typeof assertCurrent !== "function")
    throw new TypeError("Invalid road resource ports");
  let graph = null;
  let loadPromise = null;
  let nodeByCoord = new Map();
  let edgePointsByCoord = new Map();
  let edgePointBases = [];
  let adjacency = [];

  const ROAD_NODE_SIZE = STRATEGIC_LAYOUT.nodeSize;
  const ROAD_EDGE_SIZE = STRATEGIC_LAYOUT.edgeSize;
  const ROAD_POINT_BASE = STRATEGIC_LAYOUT.pointBase;
  const ROAD_POINT_SIZE = STRATEGIC_LAYOUT.pointSize;
  const coordKey = (x, y) => `${x},${y}`;

  function installGraph(raw) {
    if (raw?.version === 2 || raw?.version === 3) {
      // Validate a detached candidate completely before changing any installed index.
      raw = structuredClone(raw);
      validateOriginalRoadContent(raw);
      freezeContent(raw);
    }
    const maxNodes =
      raw.version === 1
        ? 0x800 / STRATEGIC_LAYOUT.nodeSize
        : maxNodesForVersion(raw?.version);
    if (
      !raw ||
      (raw.version !== 1 && raw.version !== 2 && raw.version !== 3) ||
      !Number.isInteger(raw.nodes?.length) ||
      raw.nodes.length < 1 ||
      // v1/v2 keep the DOS city-node address domain (slots 0..255);
      // v3 aligns the edge base past the live node table (slots 0..511).
      raw.nodes.length > maxNodes
    ) {
      throw new Error("invalid strategic road graph");
    }

    const nextNodeByCoord = new Map();
    const nextEdgePointsByCoord = new Map();
    const nextAdjacency = Array.from({ length: raw.nodes.length }, () => []);
    const nextEdgePointBases = [];
    let nextPointAddress = ROAD_POINT_BASE;
    for (const node of raw.nodes) {
      if (node.id < 0 || node.id >= raw.nodes.length) {
        throw new Error(`invalid road node id ${node.id}`);
      }
      nextNodeByCoord.set(coordKey(node.x, node.y), node.id);
    }
    if (nextNodeByCoord.size !== raw.nodes.length) {
      throw new Error("duplicate strategic road node coordinates");
    }

    for (const edge of raw.edges ?? []) {
      const { source, target, weight } = edge;
      if (
        source < 0 ||
        source >= raw.nodes.length ||
        target < 0 ||
        target >= raw.nodes.length ||
        (edge.travelKind !== undefined && edge.travelKind !== "land" && edge.travelKind !== "water") ||
        !Number.isFinite(weight) ||
        (raw.version === 1 && weight <= 0) ||
        ((raw.version === 2 || raw.version === 3) && weight < 0)
      ) {
        throw new Error(`invalid strategic road edge ${edge.id}`);
      }
      if (edge.id !== nextEdgePointBases.length) {
        throw new Error(`non-sequential strategic road edge ${edge.id}`);
      }
      nextEdgePointBases.push(nextPointAddress);
      nextPointAddress += edge.points.length * ROAD_POINT_SIZE;
      nextAdjacency[source].push({ edge, node: target });
      nextAdjacency[target].push({ edge, node: source });
      for (const [pointIndex, point] of edge.points.entries()) {
        const key = coordKey(point.x, point.y);
        const locations = nextEdgePointsByCoord.get(key) ?? [];
        locations.push({ edge, pointIndex });
        nextEdgePointsByCoord.set(key, locations);
      }
    }

    graph = raw;
    nodeByCoord = nextNodeByCoord;
    edgePointsByCoord = nextEdgePointsByCoord;
    edgePointBases = nextEdgePointBases;
    adjacency = nextAdjacency;
    return graph;
  }

  async function loadRoadGraph() {
    assertCurrent();
    if (graph) return graph;
    if (!loadPromise) {
      loadPromise = (fetcher ?? globalThis.fetch)(url)
        .then((response) => {
          assertCurrent();
          if (!response.ok) throw new Error(`${url} HTTP ${response.status}`);
          return response.json();
        })
        .then(raw => { assertCurrent(); return installGraph(raw); })
        .catch((error) => {
          loadPromise = null;
          throw error;
        });
    }
    const loaded = await loadPromise;
    assertCurrent();
    return loaded;
  }

  function roadGraphReady() {
    return graph != null;
  }

  function loadedRoadVersion() {
    return graph?.version ?? null;
  }

  /** Immutable staged asset only. RAM belongs to an explicit Scenario owner. */
  function originalRoadGraph() {
    if (graph?.version !== 2 && graph?.version !== 3)
      throw new Error("Expected a loaded v2/v3 road graph");
    return graph;
  }

  function roadNodeAt(x, y) {
    if (!graph) return null;
    const id = nodeByCoord.get(coordKey(x, y));
    return id == null ? null : graph.nodes[id];
  }

  function roadNodeById(id) {
    return graph?.nodes?.[id] ?? null;
  }

  function roadNodeCount() {
    return graph?.nodes.length ?? 0;
  }

  function roadEdgeById(id) {
    return graph?.edges?.[id] ?? null;
  }

  /** E717：节点表从0起每项8B；边表从版本相关基址起每项0x10B。 */
  function versionEdgeBase() {
    return edgeBaseForVersion(graph?.version, graph?.nodes.length ?? 0);
  }
  function roadNodeRawAddress(nodeId) {
    return Number.isInteger(nodeId) &&
      nodeId >= 0 &&
      nodeId < (graph?.nodes.length ?? 0)
      ? nodeId * ROAD_NODE_SIZE
      : null;
  }

  function roadNodeIdFromRaw(rawAddress) {
    const edgeBase = versionEdgeBase();
    return Number.isInteger(rawAddress) &&
      rawAddress >= 0 &&
      edgeBase > 0 &&
      rawAddress < edgeBase &&
      rawAddress % ROAD_NODE_SIZE === 0 &&
      rawAddress / ROAD_NODE_SIZE < (graph?.nodes.length ?? 0)
      ? rawAddress / ROAD_NODE_SIZE
      : null;
  }

  function roadEdgeRawAddress(edgeId) {
    const edgeBase = versionEdgeBase();
    return Number.isInteger(edgeId) &&
      edgeBase > 0 &&
      edgeId >= 0 &&
      edgeId < (graph?.edges.length ?? 0)
      ? edgeBase + edgeId * ROAD_EDGE_SIZE
      : null;
  }

  function roadEdgeIdFromRaw(rawAddress) {
    const edgeBase = versionEdgeBase();
    if (
      !Number.isInteger(rawAddress) ||
      edgeBase <= 0 ||
      rawAddress < edgeBase ||
      (rawAddress - edgeBase) % ROAD_EDGE_SIZE !== 0
    )
      return null;
    const edgeId = (rawAddress - edgeBase) / ROAD_EDGE_SIZE;
    return edgeId < (graph?.edges.length ?? 0) ? edgeId : null;
  }

  function roadPointRawAddress(edgeId, pointIndex) {
    const edge = graph?.edges?.[edgeId];
    if (
      !edge ||
      !Number.isInteger(pointIndex) ||
      pointIndex < 0 ||
      pointIndex >= edge.points.length
    )
      return null;
    return edgePointBases[edgeId] + pointIndex * ROAD_POINT_SIZE;
  }

  function rawPointIndex(edgeId, rawAddress) {
    const edge = graph?.edges?.[edgeId];
    const base = edgePointBases[edgeId];
    if (!edge || !Number.isInteger(rawAddress) || rawAddress < base)
      return null;
    const delta = rawAddress - base;
    if (delta % ROAD_POINT_SIZE !== 0) return null;
    const index = delta / ROAD_POINT_SIZE;
    return index < edge.points.length ? index : null;
  }

  function marchPoints(edge, stride) {
    const fromNode = stride === 4 ? edge.source : edge.target;
    const toNode = stride === 4 ? edge.target : edge.source;
    return {
      fromNode,
      toNode,
      points: orientedEdgePoints(edge, fromNode, toNode),
    };
  }

  /**
   * 0x8CFF会保存+0x0A/+0x0C/+0x0E。将DOS原始地址恢复成Web边点列；
   * 地址不满足E717生成布局时返回null，调用方才可退回目标重寻路。
   */
  function restoreRoadMarchContext({
    x,
    y,
    targetX,
    targetY,
    targetNode,
    stride,
    pointAddress,
    edgeOrNode,
  }) {
    if (!graph || (stride !== 4 && stride !== -4)) return null;
    const edgeId = roadEdgeIdFromRaw(edgeOrNode);
    const rawIndex = rawPointIndex(edgeId, pointAddress);
    const edge = graph.edges[edgeId];
    if (!edge || rawIndex == null) return null;
    const oriented = marchPoints(edge, stride);
    let pointIndex = -1;
    const currentIndex = edge.points.findIndex(
      (point) => point.x === x && point.y === y,
    );
    if (currentIndex >= 0) {
      const expectedRaw = roadPointRawAddress(edgeId, currentIndex);
      if (expectedRaw !== pointAddress) return null;
      pointIndex =
        stride === 4 ? currentIndex + 1 : edge.points.length - currentIndex;
    } else {
      const from = graph.nodes[oriented.fromNode];
      const expectedInitial = stride === 4 ? 0 : edge.points.length - 1;
      if (!from || from.x !== x || from.y !== y || rawIndex !== expectedInitial)
        return null;
      pointIndex = 0;
    }
    // pointIndex==points.length是合法的“边内点已耗尽，等待下一槽切端点”状态。
    if (pointIndex < 0 || pointIndex > oriented.points.length) return null;
    return {
      targetX,
      targetY,
      targetNode,
      currentNode: oriented.fromNode,
      edgeId,
      stride,
      fromNode: oriented.fromNode,
      toNode: oriented.toNode,
      points: oriented.points,
      pointIndex,
    };
  }

  /** Web运行态反算E717地址布局，供SAVE/snapshot原样写回。 */
  function serializeRoadMarchContext(march) {
    const edge = graph?.edges?.[march?.edgeId];
    if (!edge || (march.stride !== 4 && march.stride !== -4)) return null;
    let sourceIndex;
    if ((march.pointIndex ?? 0) <= 0) {
      sourceIndex = march.stride === 4 ? 0 : edge.points.length - 1;
    } else {
      sourceIndex =
        march.stride === 4
          ? march.pointIndex - 1
          : edge.points.length - march.pointIndex;
    }
    const pointAddress = roadPointRawAddress(edge.id, sourceIndex);
    const edgeOrNode = roadEdgeRawAddress(edge.id);
    if (pointAddress == null || edgeOrNode == null) return null;
    return { stride: march.stride, pointAddress, edgeOrNode };
  }

  /** 0x42AB阻断时在当前边转向另一端，不重新跑Dijkstra。 */
  function reverseRoadMarchContext(march, x, y) {
    const edge = graph?.edges?.[march?.edgeId];
    if (!edge) return null;
    const stride = march.stride === 4 ? -4 : 4;
    const oriented = marchPoints(edge, stride);
    const currentIndex = edge.points.findIndex(
      (point) => point.x === x && point.y === y,
    );
    let pointIndex;
    if (currentIndex >= 0)
      pointIndex =
        stride === 4 ? currentIndex + 1 : edge.points.length - currentIndex;
    else {
      const from = graph.nodes[oriented.fromNode];
      const to = graph.nodes[oriented.toNode];
      if (to?.x === x && to?.y === y) pointIndex = oriented.points.length;
      else if (from?.x === x && from?.y === y) pointIndex = 0;
      else return null;
    }
    return {
      ...march,
      targetX: graph.nodes[oriented.toNode].x,
      targetY: graph.nodes[oriented.toNode].y,
      targetNode: oriented.toNode,
      currentNode: oriented.fromNode,
      stride,
      fromNode: oriented.fromNode,
      toNode: oriented.toNode,
      points: oriented.points,
      pointIndex,
    };
  }

  /** 当前道路格到相邻端点的有向点列；据点节点返回自身和空点列。 */
  function roadApproachesAt(x, y) {
    if (!graph) return [];
    const nodeId = nodeByCoord.get(coordKey(x, y));
    if (nodeId != null) {
      return [{ node: graph.nodes[nodeId], points: [], distance: 0 }];
    }
    const locations = edgePointsByCoord.get(coordKey(x, y));
    if (!locations) return [];
    return locations.flatMap(({ edge, pointIndex }) => {
      const source = graph.nodes[edge.source];
      const target = graph.nodes[edge.target];
      const sourcePoints = edge.points.slice(0, pointIndex).toReversed();
      const targetPoints = edge.points.slice(pointIndex + 1);
      // This helper enumerates target/source (+8/+6); its array order is
      // NOT proof of 487B tie-breaking, which uses the two-stop 491B search.
      return [
        {
          edgeId: edge.id,
          node: target,
          points: [...targetPoints, { x: target.x, y: target.y }],
          distance: targetPoints.length + 1,
        },
        {
          edgeId: edge.id,
          node: source,
          points: [...sourcePoints, { x: source.x, y: source.y }],
          distance: sourcePoints.length + 1,
        },
      ];
    });
  }

  /** 当前道路格可直接撤回的相邻端点；据点节点返回自身。 */
  function roadEndpointsAt(x, y) {
    return roadApproachesAt(x, y).map((approach) => approach.node);
  }

  function orientedEdgePoints(edge, fromNode, _toNode) {
    // E717/E961：边内点列只保存道路点，两端据点节点由edge +6/+8独立保存；
    // 节点中心绝不能追加到points，否则0x2831会把驻城守军误判为道路野战。
    return edge.source === fromNode ? edge.points : edge.points.toReversed();
  }

  return {
    loadRoadGraph,
    roadGraphReady,
    loadedRoadVersion,
    originalRoadGraph,
    roadNodeAt,
    roadNodeById,
    roadNodeCount,
    roadEdgeById,
    roadNodeRawAddress,
    roadNodeIdFromRaw,
    roadEdgeRawAddress,
    roadEdgeIdFromRaw,
    roadPointRawAddress,
    restoreRoadMarchContext,
    serializeRoadMarchContext,
    reverseRoadMarchContext,
    roadApproachesAt,
    roadEndpointsAt,
  };
}
