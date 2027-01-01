# Real time

Two channels share the API's port. Both authenticate with a 60-second HMAC ticket from `GET /api/v1/auth/ticket`,
because the browser connects to the API origin directly.

## Socket.IO (`/socket.io`)

| Direction | Event                                           | Payload                                                                      |
| --------- | ----------------------------------------------- | ---------------------------------------------------------------------------- |
| to server | `subscribe`                                     | `{ workspaceId, since }` → ack `{ ok, cursor, resync }`                      |
| to server | `focus`                                         | `{ projectId }`                                                              |
| to server | `typing`                                        | `{ projectId? , channelId? }`                                                |
| to client | `event`                                         | `{ seq, v, type, workspaceId, projectId, channelId, entityId, actorId, at }` |
| to client | `presence`, `typing`, `notification`, `revoked` |                                                                              |

- Rooms are derived from database permissions, never from client input, and recomputed when access changes.
- Events carry no content. The client refetches over REST, which rechecks permission.
- `seq` is the outbox sequence. Duplicates are ignored; on reconnect, a stale `since` returns `resync: true`.
  The first join also refetches, covering changes made while the page was loading.
- Types are in `packages/shared/src/realtime.ts`.

## Collaborative documents (`/collab`)

Hocuspocus with Yjs. Permission is checked on connect and connections are closed when access is removed.
State is stored on the document row (limit 2 MB), with plain text for search and up to 30 version snapshots.

## Offline

The web app caches recently read data in IndexedDB and queues task creation and edits to title, description,
status, priority and dates. On reconnect the queue replays in order with idempotency keys. A rejected item stays
for review; a version clash opens a side-by-side dialog. Sign-out clears the local database. Documents, comments,
files and messages need a connection.
