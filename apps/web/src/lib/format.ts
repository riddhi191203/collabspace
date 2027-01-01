import type { Priority } from "@collabspace/shared";
import type { Activity } from "./types";

export const PRIORITY_LABEL: Record<Priority, string> = {
  NONE: "No priority",
  LOW: "Low",
  MEDIUM: "Medium",
  HIGH: "High",
  URGENT: "Urgent",
};
export const PRIORITY_RANK: Record<Priority, number> = { URGENT: 0, HIGH: 1, MEDIUM: 2, LOW: 3, NONE: 4 };
export const today = () => new Date().toISOString().slice(0, 10);

export const shortDate = (day: string) =>
  new Date(day.length === 10 ? `${day}T00:00:00` : day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });

export function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  return shortDate(iso);
}
export const bytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;

const FIELD: Record<string, string> = {
  title: "title",
  description: "description",
  statusId: "status",
  priority: "priority",
  startDate: "start date",
  dueDate: "due date",
  estimateHours: "estimate",
  storyPoints: "points",
  sprintId: "sprint",
  milestoneId: "milestone",
  parentId: "parent",
  assigneeIds: "assignees",
  labelIds: "labels",
  fields: "custom fields",
};
export const fieldName = (f: string) => FIELD[f] ?? f;

export function describeActivity(a: Activity) {
  const subject = a.detail.title ?? a.detail.name ?? "";
  const q = subject ? `“${subject}”` : "";
  const changed = Object.keys(a.detail.changes ?? {})
    .map(fieldName)
    .join(", ");
  const map: Record<string, string> = {
    "task.created": `created ${q}`,
    "task.updated": `changed ${changed || "details"} on ${q}`,
    "task.completed": `completed ${q}`,
    "task.deleted": `deleted ${q}`,
    "task.restored": `restored ${q}`,
    "task.moved": `moved ${q} to another project`,
    "comment.added": `commented on ${q}`,
    "project.created": `created the project ${q}`,
    "project.updated": `changed ${changed || "settings"} on ${q}`,
    "workspace.created": "created the workspace",
    "member.joined": "joined the workspace",
  };
  return map[a.verb] ?? a.verb;
}

const PALETTE = ["#c2410c", "#0f766e", "#a8326e", "#1d4ed8", "#7c5e10", "#4d6b1f", "#9f1239", "#0e6a8a"];
/** A stable colour per person, used for avatars, cursors and presence. */
export const personColor = (id: string) =>
  PALETTE[[...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length]!;

export function downloadFile(name: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}
export function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return "";
  const cell = (v: unknown) => {
    let s = v === null || v === undefined ? "" : String(v);
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  const head = Object.keys(rows[0]!);
  return [head.map(cell).join(","), ...rows.map((r) => head.map((h) => cell(r[h])).join(","))].join("\r\n");
}
