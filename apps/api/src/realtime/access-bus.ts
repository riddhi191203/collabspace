/** Tells real-time servers to re-check who may hear what. */
type Listener = (workspaceId: string) => void;
const listeners = new Set<Listener>();
export const onAccessChanged = (fn: Listener) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};
export const accessChanged = (workspaceId: string) => {
  for (const fn of listeners) fn(workspaceId);
};
