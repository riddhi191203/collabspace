"use client";
import { api, errorText } from "@/lib/api";
import { fieldName } from "@/lib/format";
import { useConflict, useWsId } from "@/lib/queries";
import { discardQueued } from "@/lib/offline";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Button, Dialog } from "./ui";

const show = (v: unknown) =>
  v === null || v === "" || v === undefined
    ? "(empty)"
    : Array.isArray(v)
      ? `${v.length} selected`
      : typeof v === "object"
        ? Object.values(v).join(", ") || "(empty)"
        : String(v).slice(0, 300);

/** Side-by-side review when someone else saved first. Nothing is overwritten without a choice. */
export function TaskConflict() {
  const { conflict, set } = useConflict();
  const ws = useWsId();
  const client = useQueryClient();
  const [skip, setSkip] = useState<string[]>([]);
  if (!conflict) return null;
  const fields = Object.keys(conflict.mine).filter((k) => !["position", "reason", "version"].includes(k));
  // Resolving (either way) removes the offline edit; dismissing the dialog keeps it for later.
  const resolve = () => {
    if (conflict.queueId) void discardQueued(conflict.queueId);
    close();
  };
  const close = () => {
    setSkip([]);
    set(null);
    void client.invalidateQueries({ queryKey: ["w", ws] });
  };
  const apply = async () => {
    const chosen = Object.fromEntries(fields.filter((f) => !skip.includes(f)).map((f) => [f, conflict.mine[f]]));
    try {
      await api(`/w/${ws}/tasks/${conflict.taskId}`, {
        method: "PATCH",
        body: { ...chosen, version: conflict.current.version },
      });
      toast.success("Your changes were applied");
      resolve();
    } catch (e) {
      toast.error(errorText(e));
    }
  };
  return (
    <Dialog open onClose={close} title={`${conflict.current.key} changed while you were editing`} wide>
      <p className="mb-3 text-muted">
        Someone saved this task first. Choose which of your changes to apply on top of theirs.
      </p>
      <table className="w-full text-left text-[13px]">
        <thead>
          <tr className="text-xs text-muted">
            <th className="py-1 pr-2">Apply</th>
            <th className="pr-2">Field</th>
            <th className="pr-2">Saved now</th>
            <th>Your change</th>
          </tr>
        </thead>
        <tbody>
          {fields.map((f) => (
            <tr key={f} className="border-t border-line align-top">
              <td className="py-2">
                <input
                  type="checkbox"
                  aria-label={`Apply my ${fieldName(f)}`}
                  checked={!skip.includes(f)}
                  onChange={() => setSkip((s) => (s.includes(f) ? s.filter((x) => x !== f) : [...s, f]))}
                />
              </td>
              <td className="py-2 pr-2 font-medium">{fieldName(f)}</td>
              <td className="py-2 pr-2 break-words">
                {show(
                  f === "fields"
                    ? // Only the custom fields you edited are in question.
                      Object.fromEntries(
                        Object.keys(conflict.mine.fields as object).map((id) => [id, conflict.current.fields[id]]),
                      )
                    : (conflict.current as unknown as Record<string, unknown>)[f],
                )}
              </td>
              <td className="py-2 break-words text-accent">{show(conflict.mine[f])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={resolve}>Discard my changes</Button>
        <Button variant="primary" onClick={() => void apply()} disabled={fields.length === skip.length}>
          Apply selected
        </Button>
      </div>
    </Dialog>
  );
}
