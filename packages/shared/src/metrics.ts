/** Pure calculations over recorded history. Dates are ISO `YYYY-MM-DD` strings in UTC. */
export const DAY_MS = 86_400_000;
export const toDay = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (day: string, n: number): string => toDay(new Date(Date.parse(day) + n * DAY_MS));
export const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS);

export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

export function addInterval(day: string, every: number, unit: "day" | "week" | "month"): string {
  if (unit !== "month") return addDays(day, every * (unit === "week" ? 7 : 1));
  const d = new Date(`${day}T00:00:00Z`);
  const target = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + every, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d.getUTCDate(), lastDay)); // 31 Jan + 1 month = end of Feb
  return toDay(target);
}

export interface SprintTaskHistory {
  points: number;
  /** Day the task entered the sprint. */
  addedOn: string;
  /** Day it was completed, if it is currently complete. */
  completedOn: string | null;
}

/** Burndown: remaining points at end of each day. Burnup: completed and total scope. */
export function sprintSeries(tasks: SprintTaskHistory[], start: string, end: string, today: string) {
  const days = dayRange(start, end);
  const committed = tasks.filter((t) => t.addedOn <= start).reduce((s, t) => s + t.points, 0);
  return days.map((day, i) => {
    const ideal = days.length > 1 ? committed * (1 - i / (days.length - 1)) : 0;
    if (day > today) return { day, ideal, remaining: null, completed: null, scope: null };
    const inScope = tasks.filter((t) => t.addedOn <= day);
    const scope = inScope.reduce((s, t) => s + t.points, 0);
    const completed = inScope.filter((t) => t.completedOn && t.completedOn <= day).reduce((s, t) => s + t.points, 0);
    return { day, ideal, remaining: scope - completed, completed, scope };
  });
}

export const median = (values: number[]): number | null => {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};
