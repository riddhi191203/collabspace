"use client";
import "@xyflow/react/dist/style.css";
import { Background, Controls, MarkerType, ReactFlow, type Edge, type Node } from "@xyflow/react";
import { topologicalOrder } from "@collabspace/shared";
import { useWsQuery } from "@/lib/queries";
import type { Task } from "@/lib/types";
import { useOpenTask } from "../task-drawer";
import { Empty } from "../ui";
import type { Schedule } from "./timeline";

export default function DependencyGraph({ projectId, tasks }: { projectId: string; tasks: Task[] }) {
  const open = useOpenTask();
  const schedule = useWsQuery<Schedule>(["schedule", projectId], `/projects/${projectId}/schedule`).data;
  const edges = schedule?.edges ?? [];
  const linked = new Set(edges.flatMap((e) => [e.from, e.to]));
  const nodesIn = tasks.filter((t) => linked.has(t.id));
  if (!nodesIn.length)
    return (
      <Empty
        title="No dependencies yet"
        body="Open a task and add what it blocks or is blocked by. The chain is drawn here."
      />
    );

  // Column = longest chain of blockers ahead of the task.
  const depth = new Map<string, number>();
  for (const id of topologicalOrder(
    nodesIn.map((t) => t.id),
    edges,
  ) ?? [])
    depth.set(id, Math.max(0, ...edges.filter((e) => e.to === id).map((e) => (depth.get(e.from) ?? 0) + 1)));
  const rows = new Map<number, number>();
  const critical = new Set(schedule!.critical);
  const nodes: Node[] = nodesIn.map((t) => {
    const col = depth.get(t.id) ?? 0;
    const row = rows.get(col) ?? 0;
    rows.set(col, row + 1);
    return {
      id: t.id,
      position: { x: col * 260, y: row * 90 },
      data: { label: `${t.key} · ${t.title}` },
      style: {
        width: 210,
        fontSize: 12,
        borderRadius: 8,
        border: `1.5px solid ${critical.has(t.id) ? "var(--danger)" : "var(--line-strong)"}`,
        opacity: t.category === "DONE" ? 0.6 : 1,
      },
      sourcePosition: "right" as Node["sourcePosition"],
      targetPosition: "left" as Node["targetPosition"],
    };
  });
  const flow: Edge[] = edges.map((e) => ({
    id: `${e.from}-${e.to}`,
    source: e.from,
    target: e.to,
    markerEnd: { type: MarkerType.ArrowClosed },
  }));
  return (
    <div className="h-full min-h-[480px]">
      <ReactFlow
        nodes={nodes}
        edges={flow}
        fitView
        nodesConnectable={false}
        onNodeClick={(_, n) => open(n.id)}
        proOptions={{ hideAttribution: false }}
      >
        <Background />
        <Controls showInteractive={false} />
      </ReactFlow>
    </div>
  );
}
