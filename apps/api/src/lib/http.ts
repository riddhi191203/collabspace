import type { Request, Response } from "express";
import { z } from "zod";
import { badRequest } from "./errors";

export function parse<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) {
    const fields = result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message }));
    throw badRequest(fields[0]?.message ?? "Invalid request", fields);
  }
  return result.data;
}
export const body = <T extends z.ZodType>(req: Request, schema: T) => parse(schema, req.body ?? {});
export const ok = (res: Response, data: unknown, status = 200) => void res.status(status).json({ data });
export const param = (req: Request, name: string) => String(req.params[name] ?? "");
export const query = (req: Request, name: string): string | undefined => {
  const v = req.query[name];
  return typeof v === "string" && v ? v : undefined;
};
/** `YYYY-MM-DD` -> Date, preserving null/undefined for partial updates. */
export const asDate = (v: string | null | undefined) =>
  v === undefined ? undefined : v === null ? null : new Date(`${v}T00:00:00Z`);
