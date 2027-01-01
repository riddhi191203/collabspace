/** Edge `from -> to` means "from blocks to". */
export interface Edge {
  from: string;
  to: string;
}

function adjacency(edges: Edge[]): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const { from, to } of edges) {
    const list = map.get(from);
    if (list) list.push(to);
    else map.set(from, [to]);
  }
  return map;
}

/** True if adding `from -> to` would close a cycle, i.e. `from` is already reachable from `to`. O(V+E). */
export function wouldCreateCycle(edges: Edge[], from: string, to: string): boolean {
  if (from === to) return true;
  const adj = adjacency(edges);
  const seen = new Set<string>();
  const stack = [to];
  while (stack.length) {
    const node = stack.pop()!;
    if (node === from) return true;
    if (seen.has(node)) continue;
    seen.add(node);
    stack.push(...(adj.get(node) ?? []));
  }
  return false;
}

/** Kahn's algorithm. Returns null when the graph has a cycle. Edges to unknown nodes are ignored. O(V+E). */
export function topologicalOrder(nodes: string[], edges: Edge[]): string[] | null {
  const known = new Set(nodes);
  const usable = edges.filter((e) => known.has(e.from) && known.has(e.to));
  const indegree = new Map(nodes.map((n) => [n, 0]));
  for (const e of usable) indegree.set(e.to, indegree.get(e.to)! + 1);
  const adj = adjacency(usable);
  const queue = nodes.filter((n) => indegree.get(n) === 0);
  for (let i = 0; i < queue.length; i++) {
    for (const next of adj.get(queue[i]!) ?? []) {
      const d = indegree.get(next)! - 1;
      indegree.set(next, d);
      if (d === 0) queue.push(next);
    }
  }
  return queue.length === indegree.size ? queue : null;
}

export interface ScheduleNode {
  id: string;
  /** Duration in days, at least 0. */
  duration: number;
}
export interface Scheduled {
  id: string;
  earliestStart: number;
  earliestFinish: number;
  latestStart: number;
  slack: number;
  critical: boolean;
}

/**
 * Critical path method over finish-to-start dependencies. Offsets are day counts from project start.
 * The result is an estimate from the given durations, not a promised deadline. O(V+E).
 */
export function criticalPath(
  nodes: ScheduleNode[],
  edges: Edge[],
): { length: number; tasks: Map<string, Scheduled> } | null {
  const order = topologicalOrder(
    nodes.map((n) => n.id),
    edges,
  );
  if (!order) return null;
  const duration = new Map(nodes.map((n) => [n.id, Math.max(0, n.duration)]));
  const usable = edges.filter((e) => duration.has(e.from) && duration.has(e.to));
  const next = adjacency(usable);
  const es = new Map(order.map((n) => [n, 0]));
  for (const n of order) {
    const finish = es.get(n)! + duration.get(n)!;
    for (const m of next.get(n) ?? []) es.set(m, Math.max(es.get(m)!, finish));
  }
  const length = Math.max(0, ...order.map((n) => es.get(n)! + duration.get(n)!));
  const lf = new Map<string, number>();
  for (const n of [...order].reverse()) {
    const successors = next.get(n) ?? [];
    lf.set(n, successors.length ? Math.min(...successors.map((m) => lf.get(m)! - duration.get(m)!)) : length);
  }
  const tasks = new Map<string, Scheduled>();
  for (const n of order) {
    const d = duration.get(n)!;
    const latestStart = lf.get(n)! - d;
    const slack = latestStart - es.get(n)!;
    tasks.set(n, {
      id: n,
      earliestStart: es.get(n)!,
      earliestFinish: es.get(n)! + d,
      latestStart,
      slack,
      critical: slack === 0,
    });
  }
  return { length, tasks };
}
