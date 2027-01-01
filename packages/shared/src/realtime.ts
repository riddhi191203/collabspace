/** WebSocket contract. Events are hints to refetch; the REST API stays the source of truth. */
export const EVENT_VERSION = 1;

export interface DomainEvent {
  /** Monotonic outbox sequence; used for duplicate protection and missed-event recovery. */
  seq: number;
  v: typeof EVENT_VERSION;
  type: string;
  workspaceId: string;
  projectId: string | null;
  channelId: string | null;
  entityId: string;
  actorId: string | null;
  at: string;
}

export interface PresenceUser {
  id: string;
  name: string;
  projectId: string | null;
}

export interface ServerToClient {
  event: (e: DomainEvent) => void;
  presence: (users: PresenceUser[]) => void;
  typing: (p: { room: string; userId: string; name: string }) => void;
  notification: () => void;
  revoked: (p: { workspaceId: string }) => void;
}
export interface ClientToServer {
  subscribe: (
    p: { workspaceId: string; since: number | null },
    ack: (r: { ok: boolean; cursor: number; resync: boolean }) => void,
  ) => void;
  focus: (p: { projectId: string | null }) => void;
  typing: (p: { projectId?: string; channelId?: string }) => void;
}
