import { describe, expect, it } from "vitest";
import { automationSchema, evaluateConditions } from "./automation";
import { criticalPath, topologicalOrder, wouldCreateCycle } from "./graph";
import { addInterval, median, sprintSeries } from "./metrics";
import { can, canManageMember, canProject, effectiveProjectRole } from "./permissions";
import { createTaskSchema, passwordSchema } from "./schemas";

const edge = (from: string, to: string) => ({ from, to });

describe("policy", () => {
  it("scopes project access by role and visibility", () => {
    const role = (
      workspaceRole: "OWNER" | "MEMBER" | "GUEST",
      isPrivate: boolean,
      membershipRole: "LEAD" | "VIEWER" | null,
    ) => effectiveProjectRole({ workspaceRole, isPrivate, membershipRole });
    expect(role("OWNER", true, null)).toBe("LEAD");
    expect(role("MEMBER", false, null)).toBe("EDITOR");
    expect(role("MEMBER", true, null)).toBeNull();
    expect(role("MEMBER", true, "VIEWER")).toBe("VIEWER");
    expect(role("GUEST", false, null)).toBeNull();
    expect(role("GUEST", false, "LEAD")).toBe("EDITOR");
    expect(canProject("VIEWER", "task:update")).toBe(false);
    expect(canProject(null, "project:view")).toBe(false);
  });
  it("matches the workspace matrix", () => {
    expect(can("ADMIN", "members:invite")).toBe(true);
    expect(can("ADMIN", "workspace:delete")).toBe(false);
    expect(can("GUEST", "project:create")).toBe(false);
    expect(canManageMember("ADMIN", "ADMIN")).toBe(false);
    expect(canManageMember("OWNER", "MEMBER", "OWNER")).toBe(false);
  });
});

describe("graph", () => {
  const edges = [edge("a", "b"), edge("b", "c"), edge("x", "y")];
  it("detects direct, indirect and self cycles across disconnected parts", () => {
    expect(wouldCreateCycle(edges, "c", "a")).toBe(true);
    expect(wouldCreateCycle(edges, "a", "a")).toBe(true);
    expect(wouldCreateCycle(edges, "c", "x")).toBe(false);
  });
  it("orders acyclic graphs and rejects cyclic ones", () => {
    expect(topologicalOrder(["c", "b", "a"], edges)).toEqual(["a", "b", "c"]);
    expect(topologicalOrder(["a", "b"], [edge("a", "b"), edge("b", "a")])).toBeNull();
  });
  it("computes the critical path and slack", () => {
    const path = criticalPath(
      [
        { id: "a", duration: 2 },
        { id: "b", duration: 5 },
        { id: "c", duration: 1 },
        { id: "d", duration: 1 },
      ],
      [edge("a", "b"), edge("a", "c"), edge("b", "d"), edge("c", "d")],
    )!;
    expect(path.length).toBe(8);
    expect(path.tasks.get("c")!.slack).toBe(4);
    expect(
      [...path.tasks.values()]
        .filter((t) => t.critical)
        .map((t) => t.id)
        .sort(),
    ).toEqual(["a", "b", "d"]);
  });
});

describe("rules and dates", () => {
  const facts = { priority: "URGENT", projectId: "p", statusId: "s", labelIds: ["l1"], assigneeIds: [] };
  it("requires every condition", () => {
    expect(
      evaluateConditions(
        [
          { field: "priority", op: "is", value: "URGENT" },
          { field: "label", op: "is", value: "l1" },
        ],
        facts,
      ),
    ).toBe(true);
    expect(evaluateConditions([{ field: "assignee", op: "is", value: "u" }], facts)).toBe(false);
    expect(evaluateConditions([], facts)).toBe(true);
  });
  it("rejects anything that is not a known action", () => {
    expect(
      automationSchema.safeParse({ name: "x", trigger: "task.created", actions: [{ type: "eval", code: "1" }] })
        .success,
    ).toBe(false);
  });
  it("clamps month arithmetic", () => {
    expect(addInterval("2027-01-31", 1, "month")).toBe("2027-02-28");
    expect(addInterval("2027-12-30", 1, "week")).toBe("2028-01-06");
  });
  it("builds burndown from history without inventing the future", () => {
    const series = sprintSeries(
      [
        { points: 5, addedOn: "2027-01-01", completedOn: "2027-01-02" },
        { points: 3, addedOn: "2027-01-02", completedOn: null },
      ],
      "2027-01-01",
      "2027-01-03",
      "2027-01-02",
    );
    expect(series.map((d) => d.remaining)).toEqual([5, 3, null]);
    expect(series[1]!.scope).toBe(8);
    expect(median([3, 1, 2, 10])).toBe(2.5);
    expect(median([])).toBeNull();
  });
  it("validates input", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(createTaskSchema.safeParse({ title: "  " }).success).toBe(false);
  });
});
