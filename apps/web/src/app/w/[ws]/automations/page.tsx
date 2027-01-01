"use client";
import "@xyflow/react/dist/style.css";
import {
  automationSchema,
  PRIORITIES,
  TRIGGERS,
  type Action,
  type AutomationInput,
  type Condition,
} from "@collabspace/shared";
import { Background, Handle, Position, ReactFlow, type NodeProps } from "@xyflow/react";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button, ConfirmButton, cx, Empty, Field, Input, Page, Select, Skeleton } from "@/components/ui";
import { api, errorText } from "@/lib/api";
import { ago, PRIORITY_LABEL } from "@/lib/format";
import {
  useAction,
  useLabels,
  useMembers,
  useProject,
  useProjects,
  useWorkspace,
  useWsId,
  useWsQuery,
} from "@/lib/queries";

interface Rule extends AutomationInput {
  id: string;
  executions: { id: string; status: string; detail: string; createdAt: string; taskId: string }[];
}
const TRIGGER_LABEL: Record<string, string> = {
  "task.created": "A task is created",
  "task.status_changed": "A task changes status",
  "task.assigned": "A task is assigned",
  "task.completed": "A task is completed",
  "task.due_soon": "A due date is approaching",
  "task.overdue": "A task is overdue",
  "task.subtasks_completed": "All subtasks are completed",
};
const FIELDS = { priority: "Priority", project: "Project", label: "Label", assignee: "Assignee", status: "Status" };
const ACTIONS = {
  assign: "Assign a member",
  set_status: "Change status",
  add_label: "Add a label",
  set_priority: "Set priority",
  create_subtask: "Create a subtask",
  notify: "Send a notification",
  comment: "Post a comment",
  create_followup: "Create a follow-up task",
};
const blank: AutomationInput = {
  name: "",
  projectId: null,
  trigger: "task.created",
  conditions: [],
  actions: [],
  enabled: true,
};

function RuleNode({ data }: NodeProps) {
  const d = data as { kind: string; text: string; selected: boolean };
  return (
    <div
      className={cx(
        "w-64 rounded-lg border bg-surface px-3 py-2 text-left",
        d.selected ? "border-accent ring-2 ring-accent/30" : "border-line-strong",
      )}
    >
      <Handle type="target" position={Position.Top} className={cx(d.kind === "When" && "opacity-0!")} />
      <p
        className={cx(
          "text-[11px] font-semibold",
          d.kind === "When" ? "text-accent" : d.kind === "Only if" ? "text-warn" : "text-ok",
        )}
      >
        {d.kind}
      </p>
      <p className="text-[13px] font-medium break-words">{d.text}</p>
      <Handle type="source" position={Position.Bottom} />
    </div>
  );
}
const nodeTypes = { rule: RuleNode };

export default function AutomationsPage() {
  const role = useWorkspace().data?.role;
  const rules = useWsQuery<Rule[]>(["automations"], role === "OWNER" || role === "ADMIN" ? "/automations" : null);
  const [editing, setEditing] = useState<{ id: string | null; rule: AutomationInput } | null>(null);
  if (role && role !== "OWNER" && role !== "ADMIN")
    return (
      <Empty
        title="Admins only"
        body="Automations act on the whole workspace, so only owners and admins manage them."
      />
    );
  return (
    <Page
      title="Automations"
      sub="When something happens, check conditions, then act"
      actions={
        <Button variant="primary" onClick={() => setEditing({ id: null, rule: blank })}>
          <Plus size={14} /> New rule
        </Button>
      }
    >
      {editing ? (
        <Builder
          key={editing.id ?? "new"}
          id={editing.id}
          initial={editing.rule}
          executions={rules.data?.find((r) => r.id === editing.id)?.executions ?? []}
          onClose={() => setEditing(null)}
        />
      ) : rules.isPending ? (
        <Skeleton />
      ) : !rules.data?.length ? (
        <Empty
          title="No rules yet"
          body="For example: when a task is created with urgent priority, assign it to the on-call person and notify them."
          action={
            <Button variant="primary" onClick={() => setEditing({ id: null, rule: blank })}>
              Build a rule
            </Button>
          }
        />
      ) : (
        <ul className="max-w-3xl px-4 py-3 sm:px-6">
          {rules.data.map((r) => (
            <li key={r.id} className="row border-b border-line py-3">
              <button
                className="min-w-0 flex-1 text-left"
                onClick={() =>
                  setEditing({
                    id: r.id,
                    rule: {
                      name: r.name,
                      projectId: r.projectId,
                      trigger: r.trigger,
                      conditions: r.conditions,
                      actions: r.actions,
                      enabled: r.enabled,
                    },
                  })
                }
              >
                <p className="font-semibold">{r.name}</p>
                <p className="text-xs text-muted">
                  {TRIGGER_LABEL[r.trigger]}, then {r.actions.map((a) => ACTIONS[a.type].toLowerCase()).join(" and ")}
                </p>
              </button>
              {r.executions[0] && (
                <span className={cx("chip", r.executions[0].status === "FAILED" && "text-danger!")}>
                  last run {r.executions[0].status.toLowerCase()}
                </span>
              )}
              <span className="chip">{r.enabled ? "On" : "Off"}</span>
            </li>
          ))}
        </ul>
      )}
    </Page>
  );
}

function Builder({
  id,
  initial,
  executions,
  onClose,
}: {
  id: string | null;
  initial: AutomationInput;
  executions: Rule["executions"];
  onClose: () => void;
}) {
  const ws = useWsId();
  const [rule, setRule] = useState(initial);
  const [selected, setSelected] = useState("trigger");
  const [preview, setPreview] = useState<{
    checked: number;
    total: number;
    sample: { key: string; title: string }[];
  } | null>(null);
  const members = useMembers().data ?? [];
  const labels = useLabels().data ?? [];
  const projects = useProjects().data ?? [];
  const statuses = useProject(rule.projectId).data?.statuses ?? [];

  const nameOf = (list: { id: string; name: string }[], v: string) =>
    list.find((x) => x.id === v)?.name ?? "choose one";
  const people = members.map((m) => ({ id: m.userId, name: m.name }));
  const describeCondition = (c: Condition) =>
    `${FIELDS[c.field]} ${c.op === "is" ? "is" : "is not"} ${c.field === "priority" ? PRIORITY_LABEL[c.value] : nameOf(c.field === "project" ? projects : c.field === "label" ? labels : c.field === "status" ? statuses : people, c.value)}`;
  const describeAction = (a: Action) =>
    a.type === "assign"
      ? `Assign ${nameOf(people, a.userId)}`
      : a.type === "set_status"
        ? `Move to ${nameOf(statuses, a.statusId)}`
        : a.type === "add_label"
          ? `Add label ${nameOf(labels, a.labelId)}`
          : a.type === "set_priority"
            ? `Set priority to ${PRIORITY_LABEL[a.priority]}`
            : a.type === "notify"
              ? `Notify ${nameOf(people, a.userId)}`
              : a.type === "comment"
                ? `Comment “${a.body}”`
                : `${ACTIONS[a.type]} “${a.title}”`;

  const chain = [
    { id: "trigger", kind: "When", text: TRIGGER_LABEL[rule.trigger]! },
    ...rule.conditions.map((c, i) => ({ id: `c${i}`, kind: "Only if", text: describeCondition(c) })),
    ...rule.actions.map((a, i) => ({ id: `a${i}`, kind: "Then", text: describeAction(a) })),
  ];
  const nodes = chain.map((n, i) => ({
    id: n.id,
    type: "rule",
    position: { x: 0, y: i * 100 },
    data: { ...n, selected: n.id === selected },
  }));
  const edges = chain.slice(1).map((n, i) => ({ id: n.id, source: chain[i]!.id, target: n.id }));

  const save = useAction(
    (_: void, w) => api(`/w/${w}/automations${id ? `/${id}` : ""}`, { method: id ? "PUT" : "POST", body: rule }),
    { success: "Rule saved", onDone: onClose },
  );
  const remove = useAction((_: void, w) => api(`/w/${w}/automations/${id}`, { method: "DELETE" }), { onDone: onClose });
  const valid = automationSchema.safeParse(rule);
  const index = Number(selected.slice(1));
  const condition = selected.startsWith("c") ? rule.conditions[index] : undefined;
  const action = selected.startsWith("a") ? rule.actions[index] : undefined;
  const setCondition = (c: Condition) =>
    setRule({ ...rule, conditions: rule.conditions.map((x, i) => (i === index ? c : x)) });
  const setAction = (a: Action) => setRule({ ...rule, actions: rule.actions.map((x, i) => (i === index ? a : x)) });
  const first = (list: { id: string }[]) => list[0]?.id ?? "";

  const newAction = (type: Action["type"]): Action =>
    type === "assign"
      ? { type, userId: first(people) }
      : type === "set_status"
        ? { type, statusId: first(statuses) }
        : type === "add_label"
          ? { type, labelId: first(labels) }
          : type === "set_priority"
            ? { type, priority: "HIGH" }
            : type === "notify"
              ? { type, userId: first(people), message: "A rule needs your attention" }
              : type === "comment"
                ? { type, body: "Handled by automation" }
                : { type, title: "Follow up" };

  const options = (list: { id: string; name: string }[]) => (
    <>
      <option value="" disabled>
        Choose…
      </option>
      {list.map((x) => (
        <option key={x.id} value={x.id}>
          {x.name}
        </option>
      ))}
    </>
  );

  return (
    <div className="flex h-full min-h-0 flex-col lg:flex-row">
      <div className="h-[420px] shrink-0 border-b border-line lg:h-full lg:flex-1 lg:border-r lg:border-b-0">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          fitView
          fitViewOptions={{ maxZoom: 1 }}
          nodesDraggable={false}
          nodesConnectable={false}
          onNodeClick={(_, n) => setSelected(n.id)}
        >
          <Background />
        </ReactFlow>
      </div>
      <div className="scroll-thin w-full space-y-4 overflow-y-auto p-4 lg:w-96">
        <Field label="Rule name">
          <Input
            value={rule.name}
            onChange={(e) => setRule({ ...rule, name: e.target.value })}
            placeholder="Triage urgent work"
          />
        </Field>
        <Field label="Applies to">
          <Select
            value={rule.projectId ?? ""}
            onChange={(e) => setRule({ ...rule, projectId: e.target.value || null })}
          >
            <option value="">Every project</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <label className="row">
          <input
            type="checkbox"
            checked={rule.enabled}
            onChange={(e) => setRule({ ...rule, enabled: e.target.checked })}
          />{" "}
          Enabled
        </label>

        <div className="panel space-y-3 p-3">
          {selected === "trigger" && (
            <Field label="When this happens">
              <Select
                value={rule.trigger}
                onChange={(e) => setRule({ ...rule, trigger: e.target.value as AutomationInput["trigger"] })}
              >
                {TRIGGERS.map((t) => (
                  <option key={t} value={t}>
                    {TRIGGER_LABEL[t]}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          {condition && (
            <>
              <Field label="Check">
                <Select
                  value={condition.field}
                  onChange={(e) => {
                    const field = e.target.value as Condition["field"];
                    setCondition({
                      field,
                      op: condition.op,
                      value:
                        field === "priority"
                          ? "URGENT"
                          : first(
                              field === "project"
                                ? projects
                                : field === "label"
                                  ? labels
                                  : field === "status"
                                    ? statuses
                                    : people,
                            ),
                    } as Condition);
                  }}
                >
                  {Object.entries(FIELDS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Comparison">
                <Select
                  value={condition.op}
                  onChange={(e) => setCondition({ ...condition, op: e.target.value as "is" })}
                >
                  <option value="is">is</option>
                  <option value="is_not">is not</option>
                </Select>
              </Field>
              <Field
                label="Value"
                hint={
                  condition.field === "status" && !rule.projectId
                    ? "Choose a project above to pick a status"
                    : undefined
                }
              >
                <Select
                  value={condition.value}
                  onChange={(e) => setCondition({ ...condition, value: e.target.value } as Condition)}
                >
                  {condition.field === "priority"
                    ? PRIORITIES.map((p) => (
                        <option key={p} value={p}>
                          {PRIORITY_LABEL[p]}
                        </option>
                      ))
                    : options(
                        condition.field === "project"
                          ? projects
                          : condition.field === "label"
                            ? labels
                            : condition.field === "status"
                              ? statuses
                              : people,
                      )}
                </Select>
              </Field>
              <Button
                variant="danger"
                onClick={() => (
                  setRule({ ...rule, conditions: rule.conditions.filter((_, i) => i !== index) }),
                  setSelected("trigger")
                )}
              >
                <Trash2 size={13} /> Remove condition
              </Button>
            </>
          )}
          {action && (
            <>
              <Field label="Do this">
                <Select value={action.type} onChange={(e) => setAction(newAction(e.target.value as Action["type"]))}>
                  {Object.entries(ACTIONS).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
              {"userId" in action && (
                <Field label="Person">
                  <Select value={action.userId} onChange={(e) => setAction({ ...action, userId: e.target.value })}>
                    {options(people)}
                  </Select>
                </Field>
              )}
              {action.type === "set_status" && (
                <Field label="Status" hint={rule.projectId ? undefined : "Choose a project above first"}>
                  <Select value={action.statusId} onChange={(e) => setAction({ ...action, statusId: e.target.value })}>
                    {options(statuses)}
                  </Select>
                </Field>
              )}
              {action.type === "add_label" && (
                <Field label="Label" hint={labels.length ? undefined : "Create a label on any task first"}>
                  <Select value={action.labelId} onChange={(e) => setAction({ ...action, labelId: e.target.value })}>
                    {options(labels)}
                  </Select>
                </Field>
              )}
              {action.type === "set_priority" && (
                <Field label="Priority">
                  <Select
                    value={action.priority}
                    onChange={(e) => setAction({ ...action, priority: e.target.value as "LOW" })}
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {PRIORITY_LABEL[p]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
              {action.type === "notify" && (
                <Field label="Message">
                  <Input value={action.message} onChange={(e) => setAction({ ...action, message: e.target.value })} />
                </Field>
              )}
              {action.type === "comment" && (
                <Field label="Comment">
                  <Input value={action.body} onChange={(e) => setAction({ ...action, body: e.target.value })} />
                </Field>
              )}
              {"title" in action && (
                <Field label="Task title">
                  <Input value={action.title} onChange={(e) => setAction({ ...action, title: e.target.value })} />
                </Field>
              )}
              <Button
                variant="danger"
                onClick={() => (
                  setRule({ ...rule, actions: rule.actions.filter((_, i) => i !== index) }),
                  setSelected("trigger")
                )}
              >
                <Trash2 size={13} /> Remove action
              </Button>
            </>
          )}
        </div>

        <div className="row flex-wrap">
          <Button
            disabled={rule.conditions.length >= 8}
            onClick={() => (
              setRule({ ...rule, conditions: [...rule.conditions, { field: "priority", op: "is", value: "URGENT" }] }),
              setSelected(`c${rule.conditions.length}`)
            )}
          >
            <Plus size={13} /> Condition
          </Button>
          <Button
            disabled={rule.actions.length >= 8}
            onClick={() => (
              setRule({ ...rule, actions: [...rule.actions, newAction("set_priority")] }),
              setSelected(`a${rule.actions.length}`)
            )}
          >
            <Plus size={13} /> Action
          </Button>
        </div>
        <div className="row flex-wrap border-t border-line pt-3">
          <Button variant="primary" disabled={!valid.success} busy={save.isPending} onClick={() => save.mutate()}>
            Save rule
          </Button>
          <Button
            disabled={!valid.success}
            onClick={() =>
              void api<NonNullable<typeof preview>>(`/w/${ws}/automations-preview`, { method: "POST", body: rule })
                .then(setPreview)
                .catch((e) => toast.error(errorText(e)))
            }
          >
            Dry run
          </Button>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          {id && (
            <ConfirmButton label="Delete rule?" onConfirm={() => remove.mutate()}>
              Delete
            </ConfirmButton>
          )}
        </div>
        {!valid.success && (
          <p className="text-xs text-muted">
            To save:{" "}
            {valid.error.issues[0]?.path[0] === "name"
              ? "give the rule a name"
              : "add at least one action and fill in every value"}
            .
          </p>
        )}
        {preview && (
          <div className="rounded-md bg-sunken p-3 text-xs" role="status">
            <p className="font-semibold">
              {preview.total} of {preview.checked} existing tasks meet the conditions. Nothing was changed.
            </p>
            {preview.sample.map((s) => (
              <p key={s.key}>
                <span className="key">{s.key}</span> {s.title}
              </p>
            ))}
          </div>
        )}
        {id && (
          <div className="border-t border-line pt-3">
            <h3 className="mb-1 font-semibold">Run history</h3>
            {executions.length === 0 && <p className="text-muted">This rule has not run yet.</p>}
            {executions.map((x) => (
              <p key={x.id} className="border-b border-line py-1 text-xs">
                <b className={x.status === "FAILED" ? "text-danger" : "text-ok"}>{x.status.toLowerCase()}</b>{" "}
                {ago(x.createdAt)} · {x.detail}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
