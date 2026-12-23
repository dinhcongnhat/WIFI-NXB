"use client";
import { memo, useEffect, useState } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  getBezierPath,
  getSmoothStepPath,
  type EdgeProps,
} from "@xyflow/react";
import { useParticleRegistry } from "./TrafficParticles";
import { rate, type Link, type Traffic, TRAFFIC_THRESHOLD_BPS } from "./model";
import { trafficDirections } from "./network-layout";

export const NetworkTrafficEdge = memo(function NetworkTrafficEdge(
  props: EdgeProps,
) {
  const data = props.data as {
    link: Link;
    traffic?: Traffic;
    clock: number;
    animate?: boolean;
    offline?: boolean;
    highlighted?: boolean;
  };
  const [hovered, setHovered] = useState(false);
  const registry = useParticleRegistry();
  const { link, traffic } = data;
  const organization = link.type === "organization";
  const logical = organization || link.layer === "logical";
  const [path, x, y] = getBezierPath({
    ...props,
    curvature: 0.34,
  });
  const [downPath] = getBezierPath({
    ...props,
    sourceY: props.sourceY - 4,
    targetY: props.targetY - 4,
    curvature: 0.34,
  });
  const [upPath] = getBezierPath({
    ...props,
    sourceY: props.sourceY + 4,
    targetY: props.targetY + 4,
    curvature: 0.34,
  });
  const isSpineBranch =
    props.sourcePosition === Position.Bottom &&
    (props.targetPosition === Position.Left ||
      props.targetPosition === Position.Right);
  const isVertical =
    props.sourcePosition === Position.Bottom ||
    props.sourcePosition === Position.Top;
  const [path, x, y] = isSpineBranch
    ? getSmoothStepPath({
      ...props,
      borderRadius: 16,
      offset: 18,
    })
    : getBezierPath({
      ...props,
      curvature: 0.34,
    });
  const [downPath] = isSpineBranch
    ? getSmoothStepPath({
      ...props,
      sourceX: props.sourceX - 3,
      targetY: props.targetY - 3,
      borderRadius: 16,
      offset: 18,
    })
    : getBezierPath({
      ...props,
      sourceX: isVertical ? props.sourceX - 3.5 : props.sourceX,
      targetX: isVertical ? props.targetX - 3.5 : props.targetX,
      sourceY: isVertical ? props.sourceY : props.sourceY - 3.5,
      targetY: isVertical ? props.targetY : props.targetY - 3.5,
      curvature: 0.34,
    });
  const [upPath] = isSpineBranch
    ? getSmoothStepPath({
      ...props,
      sourceX: props.sourceX + 3,
      targetY: props.targetY + 3,
      borderRadius: 16,
      offset: 18,
    })
    : getBezierPath({
      ...props,
      sourceX: isVertical ? props.sourceX + 3.5 : props.sourceX,
      targetX: isVertical ? props.targetX + 3.5 : props.targetX,
      sourceY: isVertical ? props.sourceY : props.sourceY + 3.5,
      targetY: isVertical ? props.targetY : props.targetY + 3.5,
      curvature: 0.34,
    });
  const direction = trafficDirections(traffic);
  const old =
    !traffic?.sampledAt ||
    !Number.isFinite(Date.parse(traffic.sampledAt)) ||
    data.clock - Date.parse(traffic.sampledAt) > 30000;
  const active =
    !!data.animate &&
    !organization &&
    !data.offline &&
    !old &&
    traffic?.perspective !== "interface" &&
    ((traffic?.downloadBps || 0) >= TRAFFIC_THRESHOLD_BPS ||
      (traffic?.uploadBps || 0) >= TRAFFIC_THRESHOLD_BPS);
  useEffect(() => {
    if (!registry || !active) return;
    return registry.register({
      id: props.id,
      path,
      downloadPath: downPath,
      uploadPath: upPath,
      downloadBps: traffic?.downloadBps,
      uploadBps: traffic?.uploadBps,
    });
  }, [
    registry,
    active,
    props.id,
    path,
    downPath,
    upPath,
    traffic?.downloadBps,
    traffic?.uploadBps,
  ]);
  const highlighted = props.selected || data.highlighted || hovered;
  const title = organization
    ? "Nhóm hiển thị · không phải cáp vật lý"
    : `${direction.receiveLabel}: ${rate(direction.receive)}; ${direction.sendLabel}: ${rate(direction.send)}${old ? " · Chưa có mẫu mới" : ""}`;
  const measured =
    !organization &&
    !data.offline &&
    !old &&
    (direction.receive != null || direction.send != null);
  return (
    <g
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <title>{title}</title>
      <BaseEdge
        id={props.id}
        path={path}
        interactionWidth={24}
        style={{ stroke: "transparent", strokeWidth: 20 }}
      />
      {measured ? (
        <>
          <path
            d={path}
            fill="none"
            stroke={highlighted ? "#bfdbfe" : "#e2e8f0"}
            strokeWidth={highlighted ? 6 : 4}
            opacity={0.45}
          />
          <path
            d={downPath}
            className="network-edge-line"
            fill="none"
            stroke="#2563eb"
            strokeWidth={highlighted ? 2.4 : 1.75}
            opacity={highlighted ? 1 : 0.72}
            strokeDasharray={logical ? "5 5" : undefined}
          />
          <path
            d={upPath}
            className="network-edge-line"
            fill="none"
            stroke="#10b981"
            strokeWidth={highlighted ? 2.4 : 1.75}
            opacity={highlighted ? 1 : 0.72}
            strokeDasharray={logical ? "5 5" : undefined}
          />
          <circle
            cx={props.sourceX}
            cy={props.sourceY}
            r={3.2}
            fill="#2563eb"
          />
          <circle
            cx={props.targetX}
            cy={props.targetY}
            r={3.2}
            fill="#10b981"
          />
        </>
      ) : (
        <path
          d={path}
          className="network-edge-line"
          fill="none"
          stroke={highlighted ? "#2563eb" : data.offline ? "#cbd5e1" : "#94a3b8"}
          strokeWidth={highlighted ? 2.2 : 1.5}
          opacity={data.offline ? 0.55 : 0.75}
          strokeDasharray={logical || data.offline ? "5 5" : undefined}
        />
      )}
      {highlighted && (
        <EdgeLabelRenderer>
          <div
            className="network-edge-label"
            style={{
              transform: `translate(-50%,-50%) translate(${x}px,${y}px)`,
            }}
          >
            {organization ? (
              <span>Gom nhóm hiển thị</span>
            ) : (
              <>
                {(link.sourcePort || link.targetPort) && (
                  <span className="network-port-label">
                    {link.sourcePort || "Cổng chưa rõ"} →{" "}
                    {link.targetPort || "Thiết bị"}
                  </span>
                )}
                {highlighted && (
                  <>
                    <span className="network-receive">
                      ↓ {direction.receiveLabel} {rate(direction.receive)}
                    </span>
                    <span className="network-send">
                      ↑ {direction.sendLabel} {rate(direction.send)}
                    </span>
                  </>
                )}
                {link.speedMbps != null && highlighted && (
                  <span>{link.speedMbps} Mbps · tốc độ liên kết</span>
                )}
                {old && highlighted && (
                  <span className="text-amber-700">
                    {traffic ? "Dữ liệu cũ" : "Chưa có mẫu"}
                  </span>
                )}
              </>
            )}
          </div>
        </EdgeLabelRenderer>
      )}
    </g>
  );
});
