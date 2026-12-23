"use client";
import { useEffect, useRef } from "react";
import { useReactFlow, useStore } from "@xyflow/react";
import { isOffline } from "./model";
import type { NetworkNodeData } from "./network-layout";
/** Initialize at readable scale once per connection/site, never refit a data refresh. */
export function NetworkViewport({
  scope,
  focusId,
  focusVersion,
}: {
  scope: string;
  focusId?: string;
  focusVersion: number;
}) {
  const { setViewport, setCenter, getNode, viewportInitialized } =
  const { fitView, getNodes, setCenter, getNode, viewportInitialized } =
    useReactFlow();
  const initialized = useStore(
    (state) =>
      state.nodeLookup.size > 0 &&
      Array.from(state.nodeLookup.values()).every(
        (node) => !!node.measured.width && !!node.measured.height,
      ),
  );
  const nodeCount = useStore((state) => state.nodeLookup.size);
  const ready = useRef("");
  const focus = useRef("");
  useEffect(() => {
    if (!viewportInitialized || !initialized || ready.current === scope) return;
    ready.current = scope;
    const initialZoom = nodeCount > 16 ? 0.56 : nodeCount > 6 ? 0.75 : 0.95;
    void setViewport({ x: 28, y: 24, zoom: initialZoom }, { duration: 0 });
  }, [scope, initialized, viewportInitialized, setViewport, nodeCount]);
  const allNodes = getNodes();
  const activeNodes = allNodes.filter((n) => {
    const dev = (n.data as NetworkNodeData | undefined)?.device;
    return dev && !isOffline(dev.status);
  });
  const targetNodes = activeNodes.length > 0 ? activeNodes : allNodes;
  void fitView({
    nodes: targetNodes,
    padding: 0.08,
    maxZoom: 0.85,
    minZoom: 0.25,
    duration: 0,
  });
}, [scope, initialized, viewportInitialized, fitView, getNodes]);
useEffect(() => {
  if (
    !focusId ||
    !initialized ||
    !viewportInitialized ||
    focus.current === `${scope}:${focusId}:${focusVersion}`
  )
    return;
  const node = getNode(focusId);
  if (!node) return;
  focus.current = `${scope}:${focusId}:${focusVersion}`;
  void setCenter(node.position.x + 150, node.position.y + 87, {
    zoom: 1,
    duration: 250,
  });
}, [
  scope,
  focusId,
  focusVersion,
  initialized,
  viewportInitialized,
  getNode,
  setCenter,
]);
return null;
}
