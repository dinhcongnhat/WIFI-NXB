import dagre from "@dagrejs/dagre";
import { Position, type Node, type Edge } from "@xyflow/react";
import type { Topology } from "@/lib/network/topology";
import {
  isOffline,
  isOnline,
  type Device,
  type Link,
  type Traffic,
} from "./model";

export type NetworkNodeData = Record<string, unknown> & {
  device: Device;
  childCount: number;
  clientCount: number;
  expanded: boolean;
  traffic?: Traffic;
  clock?: number;
  onToggle?: (id: string) => void;
};
export type NetworkLayoutOptions = {
  expanded: Set<string>;
  collapsed?: Set<string>;
  focusApId?: string;
  hideClients?: boolean;
  layer?: string;
};

/** The API's interface contract stores TX in downloadBps and RX in uploadBps. */
export function trafficDirections(sample?: Partial<Traffic>) {
  const raw = sample?.perspective === "interface";
  return {
    receive: raw ? sample?.uploadBps : sample?.downloadBps,
    send: raw ? sample?.downloadBps : sample?.uploadBps,
    receiveLabel: raw ? "RX · Nhận" : "Tải xuống",
    sendLabel: raw ? "TX · Gửi" : "Tải lên",
    receiveBytes: raw ? sample?.uploadBytes : sample?.downloadBytes,
    sendBytes: raw ? sample?.downloadBytes : sample?.uploadBytes,
  };
}

export function revealAncestors(topology: Topology, id: string): Set<string> {
  const found = new Set<string>(),
    queue = [id],
    visited = new Set([id]);
  for (let i = 0; i < queue.length; i++)
    for (const link of topology.links) {
      if (link.target !== queue[i] || visited.has(link.source)) continue;
      visited.add(link.source);
      found.add(link.source);
      queue.push(link.source);
    }
  return found;
}

export function deviceFloor(
  node?: Device,
): { value: string; inferred: boolean } | null {
  if (!node) return null;
  const explicit =
    node.meta?.floor ?? node.meta?.floorName ?? node.meta?.location?.floor;
  if (explicit != null) return { value: String(explicit), inferred: false };
  const match = node.name.match(/(?:AP|Tầng\s*)(\d+)(?:\.|\b)/i);
  return match ? { value: match[1], inferred: true } : null;
}

/** Apply the same observation filters to diagram and inventory, keeping parents as context. */
export function filterNetworkTopology(
  topology: Topology,
  filters: { status: string; floor: string },
): Topology {
  if (filters.status === "all" && filters.floor === "all") return topology;
  const byId = new Map(topology.nodes.map((node) => [node.id, node]));
  const ids = new Set<string>();
  for (const node of topology.nodes) {
    const offline = isOffline(node.status);
    const online = isOnline(node.status);
    if (
      (filters.status === "online" && !online) ||
      (filters.status === "offline" && !offline)
    )
      continue;
    const ancestors = revealAncestors(topology, node.id);
    const floor = deviceFloor(node)?.value;
    const floorMatches =
      filters.floor === "all" ||
      floor === filters.floor ||
      (node.type === "client" &&
        Array.from(ancestors).some(
          (id) => deviceFloor(byId.get(id))?.value === filters.floor,
        ));
    if (!floorMatches) continue;
    ids.add(node.id);
    for (const id of Array.from(ancestors)) ids.add(id);
  }
  return {
    ...topology,
    nodes: topology.nodes.filter((node) => ids.has(node.id)),
    links: topology.links.filter(
      (link) => ids.has(link.source) && ids.has(link.target),
    ),
  };
}

export function buildNetworkLayout(
  topology: Topology,
  options: NetworkLayoutOptions,
): {
  nodes: Node<NetworkNodeData>[];
  edges: Edge<{ link: Link; traffic?: Traffic }>[];
  members: Map<string, Device[]>;
} {
  const byId = new Map(topology.nodes.map((node) => [node.id, node as Device]));
  let original = topology.links.filter(
    (link) =>
      byId.has(link.source) &&
      byId.has(link.target) &&
      (options.layer == null ||
        options.layer === "all" ||
        link.layer === options.layer),
  );
  let devices = Array.from(byId.values());
  const members = new Map<string, Device[]>();
  const parentClients = new Map<string, Device[]>();
  for (const node of devices.filter((node) => node.type === "client")) {
    for (const link of original.filter((link) => link.target === node.id))
      parentClients.set(link.source, [
        ...(parentClients.get(link.source) || []),
        node,
      ]);
  }
  if (options.focusApId) {
    const visible = new Set([options.focusApId]),
      queue = [options.focusApId];
    for (let i = 0; i < queue.length; i++)
      for (const link of original) {
        if (link.source === queue[i] && !visible.has(link.target)) {
          visible.add(link.target);
          queue.push(link.target);
        }
      }
    devices = devices.filter((node) => visible.has(node.id));
    original = original.filter(
      (link) => visible.has(link.source) && visible.has(link.target),
    );
  } else {
    devices = devices.filter(
      (node) =>
        node.type !== "client" ||
        (!options.hideClients &&
          original.some(
            (link) =>
              link.target === node.id &&
              (byId.get(link.source)?.type === "ap"
                ? options.expanded.has(link.source)
                : !options.collapsed?.has(link.source)),
          )),
    );
  }
  const hidden = new Set<string>();
  for (const id of Array.from(
    options.focusApId ? [] : options.collapsed || [],
  )) {
    const queue = [id],
      visited = new Set([id]);
    for (let i = 0; i < queue.length; i++)
      for (const link of original)
        if (link.source === queue[i] && !visited.has(link.target)) {
          visited.add(link.target);
          queue.push(link.target);
          // Keep cyclic infrastructure peers; they are still observed connections.
          if (!revealAncestors(topology, id).has(link.target))
            hidden.add(link.target);
        }
  }
  devices = devices.filter((node) => !hidden.has(node.id));
  const ids = new Set(devices.map((node) => node.id));
  let links: Link[] = original.filter(
    (link) => ids.has(link.source) && ids.has(link.target),
  );
  const groupLink = (source: string, target: string): Link => ({
    id: `organization:${source}:${target}`,
    source,
    target,
    type: "organization",
    layer: "logical",
    evidence: "layout.organization",
    observedAt: topology.observedAt,
  });
  if (!options.focusApId) {
    const unmapped = devices.filter(
      (node) =>
        node.type === "ap" &&
        !original.some(
          (link) =>
            link.target === node.id && byId.get(link.source)?.type !== "client",
        ),
    );
    if (unmapped.length) {
      const group: Device = {
        id: "layout:unmapped",
        type: "branch",
        name: "Chưa xác định uplink",
        meta: {
          layoutOnly: true,
          description:
            "Nhóm hiển thị · nguồn chưa cung cấp gateway / switch phía trên",
        },
      };
      members.set(group.id, unmapped);
      devices.push(group);
      if (options.collapsed?.has(group.id)) {
        const subtree = new Set(unmapped.map((node) => node.id));
        for (const node of topology.nodes)
          if (
            revealAncestors(topology, node.id).size &&
            Array.from(revealAncestors(topology, node.id)).some((id) =>
              subtree.has(id),
            )
          )
            subtree.add(node.id);
        devices = devices.filter((node) => !subtree.has(node.id));
        links = links.filter(
          (link) => !subtree.has(link.source) && !subtree.has(link.target),
        );
      } else
        links.push(...unmapped.map((node) => groupLink(group.id, node.id)));
    }
    const unknown = topology.nodes.filter(
      (node) =>
        node.type === "client" &&
        !original.some((link) => link.target === node.id),
    );
    if (unknown.length && !options.hideClients) {
      const group: Device = {
        id: "layout:unassociated",
        type: "branch",
        name: "Máy khách chưa rõ kết nối",
        meta: {
          layoutOnly: true,
          description: "Chưa có quan hệ kết nối được quan sát",
        },
      };
      members.set(group.id, unknown);
      devices.push(group);
      if (options.expanded.has(group.id)) {
        devices.push(...unknown);
        links.push(...unknown.map((node) => groupLink(group.id, node.id)));
      }
    }
  }
  // Condense strongly connected components so observed reciprocal links cannot inflate tree ranks.
  const graph = new dagre.graphlib.Graph();
  devices.forEach((node) => graph.setNode(node.id, {}));
  links.forEach((link) => graph.setEdge(link.source, link.target));
  const algorithms = dagre.graphlib.alg as typeof dagre.graphlib.alg & {
    tarjan: (g: typeof graph) => string[][];
  };
  const components = algorithms.tarjan(graph).map((group) => group.sort());
  const componentOf = new Map<string, string>();
  const dag = new dagre.graphlib.Graph();
  dag.setGraph({
    rankdir: "LR",
    ranksep: 110,
    nodesep: 36,
    edgesep: 24,
    marginx: 32,
    marginy: 32,
  });
  dag.setDefaultEdgeLabel(() => ({}));
  const size = { width: 300, height: 174 };
  components.forEach((group, index) => {
    const id = String(index);
    group.forEach((member) => componentOf.set(member, id));
    dag.setNode(id, {
      width: size.width,
      height: group.length * size.height + (group.length - 1) * 36,
    });
  });
  links.forEach((link) => {
    const source = componentOf.get(link.source)!,
      target = componentOf.get(link.target)!;
    if (source !== target) dag.setEdge(source, target);
  });
  const roots = dag.nodes().filter((id) => !dag.predecessors(id)?.length);
  if (roots.length > 1 && !options.focusApId) {
    const root: Device = {
      id: "layout:site",
      type: "site",
      name: "Toàn mạng",
      meta: {
        layoutOnly: true,
        description: "Nhóm hiển thị · không phải thiết bị vật lý",
      },
    };
    devices.push(root);
    const id = "root";
    componentOf.set(root.id, id);
    components.push([root.id]);
    dag.setNode(id, size);
    for (const child of roots) {
      dag.setEdge(id, child);
      links.push(groupLink(root.id, components[Number(child)][0]));
    }
  }
  if (devices.length) {
    dagre.layout(dag);
    // Anchor each parent to its first branch. Large AP inventories remain readable
    // from the top of the canvas instead of placing the root halfway off-screen.
    for (const id of dagre.graphlib.alg.topsort(dag).reverse()) {
      const children = dag.successors(id) || [];
      if (children.length) {
        const box = dag.node(id);
        box.y =
          Math.min(
            ...children.map((child) => {
              const b = dag.node(child);
              return b.y - b.height / 2;
            }),
          ) +
          box.height / 2;
      }
    }
  }
  // Parent anchoring can move a long branch onto a leaf sibling. Repack each
  // rank after anchoring, using measured component heights and a fixed gutter.
  const columns = new Map<number, string[]>();
  for (const id of dag.nodes()) { const x = dag.node(id).x; columns.set(x, [...(columns.get(x) || []), id]); }
  for (const ids of Array.from(columns.values())) {
    ids.sort((a, b) => dag.node(a).y - dag.node(b).y || a.localeCompare(b));
    let bottom = -Infinity;
    for (const id of ids) { const box = dag.node(id); const top = Math.max(box.y - box.height / 2, bottom + 36); box.y = top + box.height / 2; bottom = top + box.height; }
  }
  const positions = new Map<string, { x: number; y: number }>();
  const nodeSourcePos = new Map<string, Position>();
  const nodeTargetPos = new Map<string, Position>();
  for (const group of components) {
    const box = dag.node(componentOf.get(group[0])!);
    group.forEach((id, index) =>
      positions.set(id, {
        x: box.x - size.width / 2,
        y: box.y - box.height / 2 + index * (size.height + 36),
      }),
    );
  }
  const apNodesCount = devices.filter((d) => d.type === "ap").length;
  if (apNodesCount > 3 && !options.focusApId) {
    const deviceById = new Map(devices.map((d) => [d.id, d]));
    const incomingCount = new Map<string, number>();
    const outgoingMap = new Map<string, string[]>();
    for (const d of devices) {
      incomingCount.set(d.id, 0);
      outgoingMap.set(d.id, []);
    }
    for (const link of links) {
      if (link.source === link.target) continue;
      incomingCount.set(link.target, (incomingCount.get(link.target) || 0) + 1);
      outgoingMap.get(link.source)?.push(link.target);
    }
    const topRoots = devices.filter((d) => (incomingCount.get(d.id) || 0) === 0);
    if (topRoots.length === 1) {
      const rootNode = topRoots[0];
      const rootBranches = outgoingMap.get(rootNode.id) || [];
      if (rootBranches.length > 3) {
        const assigned = new Set<string>([rootNode.id]);
        const branchSubtrees: {
          branchId: string;
          memberIds: string[];
          localPos: Map<string, { x: number; y: number }>;
          width: number;
          height: number;
          priority: number;
          name: string;
        }[] = [];

        // Sort rootBranches by active status before building subtrees so shared nodes go to active branch first
        const branchPriority = (bId: string) => {
          const queue = [bId];
          const visited = new Set([bId]);
          let hasClient = false;
          let hasOnline = false;
          for (let i = 0; i < queue.length; i++) {
            const cur = deviceById.get(queue[i]);
            if (!cur) continue;
            if (cur.type === "client" || (parentClients.get(cur.id)?.length || 0) > 0) {
              hasClient = true;
            }
            if (isOnline(cur.status)) hasOnline = true;
            for (const nxt of outgoingMap.get(cur.id) || []) {
              if (!visited.has(nxt)) {
                visited.add(nxt);
                queue.push(nxt);
              }
            }
          }
          const bNode = deviceById.get(bId);
          if (bNode?.meta?.layoutOnly) return 3;
          if (hasOnline && hasClient) return 0;
          if (hasOnline) return 1;
          return 2;
          if (!bNode) return 5;
          if (bNode.meta?.layoutOnly) return 4;
          const visibleClients = (outgoingMap.get(bId) || []).filter(
            (cId) => deviceById.get(cId)?.type === "client",
          ).length;
          const totalClients = parentClients.get(bId)?.length || visibleClients;
          const online = isOnline(bNode.status);
          if (online && totalClients > 0) return 0;
          if (totalClients > 0) return 1;
          if (online) return 2;
          return 3;
        };

        const sortedBranches = [...rootBranches].sort((a, b) => {
          const pa = branchPriority(a);
          const pb = branchPriority(b);
          if (pa !== pb) return pa - pb;
          const ca = parentClients.get(a)?.length || 0;
          const cb = parentClients.get(b)?.length || 0;
          if (ca !== cb) return cb - ca;
          const na = deviceById.get(a)?.name || a;
          const nb = deviceById.get(b)?.name || b;
          return na.localeCompare(nb, "vi", { numeric: true });
        });

        const apRowY = 300;
        const clientStartY = apRowY + size.height + 76;
        const spineGap = 68;
        const clientRowGap = 24;
        let cursorX = 40;
        const assigned = new Set<string>([rootNode.id]);

        for (const bId of sortedBranches) {
          if (assigned.has(bId)) continue;
          const memberIds: string[] = [];
          const queue = [bId];
          assigned.add(bId);
          for (let i = 0; i < queue.length; i++) {
            const curr = queue[i];
            memberIds.push(curr);
            const children = (outgoingMap.get(curr) || []).sort((a, b) => {
              const childIds = (outgoingMap.get(bId) || [])
                .filter((cId) => !assigned.has(cId) && deviceById.has(cId))
                .sort((a, b) => {
                  const da = deviceById.get(a);
                  const db = deviceById.get(b);
                  const oa = isOnline(da?.status) ? 0 : 1;
                  const ob = isOnline(db?.status) ? 0 : 1;
                  if (oa !== ob) return oa - ob;
                  const ta =
                    (da?.traffic?.downloadBps || 0) + (da?.traffic?.uploadBps || 0);
                  const tb =
                    (db?.traffic?.downloadBps || 0) + (db?.traffic?.uploadBps || 0);
                  if (ta !== tb) return tb - ta;
                  return (da?.name || a).localeCompare(db?.name || b, "vi", {
                    numeric: true,
                  });
                });
              for (const nxt of children) {
                if (!assigned.has(nxt)) {
                  assigned.add(nxt);
                  queue.push(nxt);
                }
              }
            }
          for (const cId of childIds) assigned.add(cId);

            const subDag = new dagre.graphlib.Graph();
            subDag.setGraph({
              rankdir: "LR",
              ranksep: 76,
              nodesep: 24,
              edgesep: 16,
              marginx: 0,
              marginy: 0,
            });
            subDag.setDefaultEdgeLabel(() => ({}));
            const memberSet = new Set(memberIds);
            for (const mId of memberIds) {
              subDag.setNode(mId, { width: size.width, height: size.height });
            }
            for (const link of links) {
              if (memberSet.has(link.source) && memberSet.has(link.target) && link.source !== link.target) {
                subDag.setEdge(link.source, link.target);
              }
            }
            dagre.layout(subDag);
            nodeTargetPos.set(bId, Position.Top);
            nodeSourcePos.set(bId, Position.Bottom);

            let minX = Infinity,
              minY = Infinity,
              maxX = -Infinity,
              maxY = -Infinity;
            const rawPos = new Map<string, { x: number; y: number }>();
            for (const mId of memberIds) {
              const b = subDag.node(mId);
              const x = b.x - size.width / 2;
              const y = b.y - size.height / 2;
              rawPos.set(mId, { x, y });
              minX = Math.min(minX, x);
              minY = Math.min(minY, y);
              maxX = Math.max(maxX, x + size.width);
              maxY = Math.max(maxY, y + size.height);
              if (childIds.length === 0) {
                positions.set(bId, { x: cursorX, y: apRowY });
                cursorX += size.width + 44;
              } else if (childIds.length === 1) {
                positions.set(bId, { x: cursorX, y: apRowY });
                const c0 = childIds[0];
                positions.set(c0, { x: cursorX, y: clientStartY });
                nodeTargetPos.set(c0, Position.Top);
                nodeSourcePos.set(c0, Position.Bottom);
                cursorX += size.width + 56;
              } else {
                const slotWidth = size.width * 2 + spineGap;
                const spineX = cursorX + slotWidth / 2;
                positions.set(bId, {
                  x: spineX - size.width / 2,
                  y: apRowY,
                });
                childIds.forEach((cId, idx) => {
                  const row = Math.floor(idx / 2);
                  const col = idx % 2;
                  const y = clientStartY + row * (size.height + clientRowGap);
                  if (col === 0) {
                    positions.set(cId, {
                      x: spineX - spineGap / 2 - size.width,
                      y,
                    });
                    nodeTargetPos.set(cId, Position.Right);
                    nodeSourcePos.set(cId, Position.Left);
                  } else {
                    positions.set(cId, {
                      x: spineX + spineGap / 2,
                      y,
                    });
                    nodeTargetPos.set(cId, Position.Left);
                    nodeSourcePos.set(cId, Position.Right);
                  }
                });
                cursorX += slotWidth + 64;
              }
              const localPos = new Map<string, { x: number; y: number }>();
              for (const mId of memberIds) {
                const p = rawPos.get(mId)!;
                localPos.set(mId, { x: p.x - minX, y: p.y - minY });
              }
              branchSubtrees.push({
                branchId: bId,
                memberIds,
                localPos,
                width: Math.max(size.width, maxX - minX),
                height: Math.max(size.height, maxY - minY),
                priority: branchPriority(bId),
                name: deviceById.get(bId)?.name || bId,
              });
            }

            const COLUMNS = 4;
            const colGap = 76;
            const rowGap = 44;
            const startX = 430;
            const startY = 32;
            const numRows = Math.ceil(branchSubtrees.length / COLUMNS);
            const colWidths = Array.from({ length: COLUMNS }, (_, col) => {
              let w = size.width;
              for (let row = 0; row < numRows; row++) {
                const item = branchSubtrees[row * COLUMNS + col];
                if (item) w = Math.max(w, item.width);
              }
              return w;
              const activeBranches = sortedBranches.filter((id) => {
                const d = deviceById.get(id);
                return (
                  d &&
                  !d.meta?.layoutOnly &&
                  (isOnline(d.status) || (parentClients.get(id)?.length || 0) > 0)
                );
              });
              const colX: number[] = [];
              let accX = startX;
              for (let col = 0; col < COLUMNS; col++) {
                colX.push(accX);
                accX += colWidths[col] + colGap;
              }

              let currentY = startY;
              let firstRowHeight = size.height;
              for (let row = 0; row < numRows; row++) {
                let rowH = size.height;
                for (let col = 0; col < COLUMNS; col++) {
                  const item = branchSubtrees[row * COLUMNS + col];
                  if (item) rowH = Math.max(rowH, item.height);
                }
                if (row === 0) firstRowHeight = rowH;
                for (let col = 0; col < COLUMNS; col++) {
                  const item = branchSubtrees[row * COLUMNS + col];
                  if (!item) continue;
                  const baseX = colX[col];
                  const baseY = currentY;
                  for (const mId of item.memberIds) {
                    const lp = item.localPos.get(mId)!;
                    positions.set(mId, { x: baseX + lp.x, y: baseY + lp.y });
                  }
                }
                currentY += rowH + rowGap;
              }

              const anchorBranches =
                activeBranches.length > 0
                  ? activeBranches
                  : sortedBranches.slice(0, Math.min(6, sortedBranches.length));
              const minApX = Math.min(
                ...anchorBranches.map((id) => positions.get(id)?.x ?? 40),
              );
              const maxApRight = Math.max(
                ...anchorBranches.map(
                  (id) => (positions.get(id)?.x ?? 40) + size.width,
                ),
              );
              positions.set(rootNode.id, {
                x: 32,
                y: startY + Math.max(0, Math.min(firstRowHeight, 420) / 2 - size.height / 2),
                x: Math.max(40, (minApX + maxApRight) / 2 - size.width / 2),
                y: 32,
              });
              nodeTargetPos.set(rootNode.id, Position.Top);
              nodeSourcePos.set(rootNode.id, Position.Bottom);
            }
    }
        }
        const nodes: Node<NetworkNodeData>[] = devices.map((device) => {
          const children = original
            .filter((link) => link.source === device.id)
            .map((link) => byId.get(link.target))
            .filter(Boolean) as Device[];
          const clientCount = parentClients.get(device.id)?.length || 0;
          const childCount =
            members.get(device.id)?.length ||
            (device.type === "ap" && clientCount > 0 ? clientCount : children.length);
          return {
            id: device.id,
            type: "network-device",
            position: positions.get(device.id)!,
            sourcePosition: Position.Right,
            targetPosition: Position.Left,
            sourcePosition: nodeSourcePos.get(device.id) || Position.Right,
            targetPosition: nodeTargetPos.get(device.id) || Position.Left,
            style: size,
            initialWidth: size.width,
            initialHeight: size.height,
            draggable: false,
            data: {
              device,
              childCount,
              clientCount,
              expanded: options.focusApId
                ? true
                : device.id === "layout:unassociated"
                  ? options.expanded.has(device.id)
                  : device.type === "ap" && clientCount > 0
                    ? options.expanded.has(device.id)
                    : !options.collapsed?.has(device.id),
            },
          };
        });
        return {
          nodes,
          edges: links.map((link) => ({
            id: link.id,
            source: link.source,
            target: link.target,
            type: "network-traffic",
            data: { link },
          })),
          members,
        };
      }
