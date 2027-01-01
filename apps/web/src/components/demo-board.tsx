"use client";
import { useEffect, useRef, useState } from "react";

const COLUMNS = ["To do", "In progress", "Done"];
const START = [
  { id: 1, key: "WEB-21", title: "Redesign the pricing page", col: 0, who: "#a8326e" },
  { id: 2, key: "WEB-22", title: "Fix checkout on small screens", col: 0, who: "#1d4ed8" },
  { id: 3, key: "WEB-18", title: "Draft launch announcement", col: 1, who: "#c2410c" },
  { id: 4, key: "WEB-19", title: "Instrument sign-up funnel", col: 1, who: "#0f766e" },
  { id: 5, key: "WEB-16", title: "Agree on the release date", col: 2, who: "#a8326e" },
];
// Scripted teammates: [card id, destination column, actor]
const SCRIPT: [number, number, 0 | 1][] = [
  [2, 1, 0],
  [3, 2, 1],
  [1, 1, 1],
  [4, 2, 0],
  [3, 1, 1],
  [2, 0, 0],
  [1, 0, 1],
  [4, 1, 0],
];
const ACTORS = [
  { name: "Priya", color: "#c2410c" },
  { name: "Jonas", color: "#0f766e" },
];

/** A working sample board. Nothing here is saved or sent anywhere. */
export function DemoBoard() {
  const [cards, setCards] = useState(START);
  const [cursors, setCursors] = useState([
    { x: 30, y: 70 },
    { x: 70, y: 45 },
  ]);
  const [log, setLog] = useState("Drag a card. Your sample teammates are working too.");
  const touched = useRef(0);
  const dragged = useRef<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let step = 0;
    const timers: ReturnType<typeof setTimeout>[] = [];
    const move = (actor: number, el: Element | null) => {
      const box = root.current?.getBoundingClientRect();
      const target = el?.getBoundingClientRect();
      if (!box || !target) return;
      setCursors((c) =>
        c.map((p, i) =>
          i === actor
            ? {
                x: ((target.left + target.width * 0.6 - box.left) / box.width) * 100,
                y: ((target.top + 14 - box.top) / box.height) * 100,
              }
            : p,
        ),
      );
    };
    const tick = setInterval(() => {
      if (document.hidden || Date.now() - touched.current < 6000) return;
      const [card, col, actor] = SCRIPT[step++ % SCRIPT.length]!;
      move(actor, root.current!.querySelector(`[data-card="${card}"]`));
      timers.push(
        setTimeout(() => {
          move(actor, root.current!.querySelector(`[data-col="${col}"]`));
          setCards((all) => all.map((c) => (c.id === card ? { ...c, col } : c)));
          setLog(`${ACTORS[actor]!.name} moved ${START.find((c) => c.id === card)!.key} to ${COLUMNS[col]}`);
        }, 900),
      );
    }, 2600);
    return () => {
      clearInterval(tick);
      timers.forEach(clearTimeout);
    };
  }, []);

  const move = (id: number, col: number) => {
    touched.current = Date.now();
    setCards((all) => all.map((c) => (c.id === id ? { ...c, col } : c)));
    setLog(`You moved ${START.find((c) => c.id === id)!.key} to ${COLUMNS[col]}`);
  };

  return (
    <figure className="m-0">
      <div ref={root} className="panel relative overflow-hidden p-2" style={{ boxShadow: "var(--shadow)" }}>
        <div className="row border-b border-line px-1 pb-2">
          <span className="size-3 rounded-sm bg-accent" />
          <span className="text-[13px] font-semibold">Website relaunch</span>
          <span className="chip">Sample data</span>
          <span className="flex-1" />
          <span className="flex -space-x-1" aria-hidden>
            {ACTORS.map((a) => (
              <span
                key={a.name}
                className="flex size-5 items-center justify-center rounded-full text-[10px] font-bold text-white ring-2 ring-surface"
                style={{ background: a.color }}
              >
                {a.name[0]}
              </span>
            ))}
          </span>
        </div>
        <div className="mt-2 grid grid-cols-3 gap-2">
          {COLUMNS.map((name, col) => (
            <div
              key={name}
              data-col={col}
              className="min-h-64 rounded-lg bg-sunken p-1.5"
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dragged.current !== null && move(dragged.current, col)}
            >
              <p className="mb-1.5 px-1 text-xs font-semibold">
                {name} <span className="key">{cards.filter((c) => c.col === col).length}</span>
              </p>
              {cards
                .filter((c) => c.col === col)
                .map((c) => (
                  <button
                    key={c.id}
                    data-card={c.id}
                    draggable
                    onDragStart={() => (dragged.current = c.id)}
                    onClick={() => move(c.id, (c.col + 1) % 3)}
                    className="anim-pop mb-1.5 block w-full cursor-grab rounded-md border border-line bg-surface p-2 text-left active:cursor-grabbing"
                  >
                    <span className="row justify-between">
                      <span className="key">{c.key}</span>
                      <span className="size-3.5 rounded-full" style={{ background: c.who }} />
                    </span>
                    <span className="mt-0.5 block text-xs leading-snug font-medium">{c.title}</span>
                    <span className="sr-only">
                      In {name}. Press to move to {COLUMNS[(c.col + 1) % 3]}
                    </span>
                  </button>
                ))}
            </div>
          ))}
        </div>
        {ACTORS.map((a, i) => (
          <span
            key={a.name}
            aria-hidden
            className="pointer-events-none absolute transition-all duration-700 ease-out motion-reduce:hidden"
            style={{ left: `${cursors[i]!.x}%`, top: `${cursors[i]!.y}%` }}
          >
            <svg width="16" height="16" viewBox="0 0 18 18">
              <path d="M1 1l15 5.5-6.5 2.5L7 15z" fill={a.color} stroke="#fff" />
            </svg>
            <span
              className="ml-2.5 rounded px-1.5 py-px text-[11px] font-semibold text-white"
              style={{ background: a.color }}
            >
              {a.name}
            </span>
          </span>
        ))}
      </div>
      <figcaption className="mt-2 text-xs text-muted">
        <span role="status">{log}</span>
      </figcaption>
    </figure>
  );
}
