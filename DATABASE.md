# Database

PostgreSQL through Prisma 7. The schema is `packages/database/prisma/schema.prisma`; migrations sit beside it.

## Core relationships

```mermaid
erDiagram
  User ||--o{ Session : has
  User ||--o{ OAuthAccount : "signs in with"
  Session ||--o{ PushSubscription : "notifies"
  Workspace ||--o{ ProjectTemplate : saves
  Project ||--o{ CustomField : defines
  User ||--o{ Membership : has
  Workspace ||--o{ Membership : has
  Workspace ||--o{ Invitation : issues
  Workspace ||--o{ Project : owns
  Workspace ||--o{ Channel : owns
  Workspace ||--o{ Document : owns
  Workspace ||--o{ AutomationRule : owns
  Project ||--o{ ProjectMember : grants
  Project ||--o{ Status : has
  Project ||--o{ Sprint : plans
  Project ||--o{ Milestone : targets
  Project ||--o{ Task : contains
  Status ||--o{ Task : holds
  Sprint |o--o{ Task : schedules
  Task |o--o{ Task : subtasks
  Task ||--o{ TaskDependency : blocks
  Task ||--o{ TaskAssignee : assigned
  Task ||--o{ ChecklistItem : has
  Task ||--o{ Comment : discussed
  Task ||--o{ TaskVersion : history
  Task ||--o{ TimeEntry : logged
  Channel ||--o{ Message : carries
  Message ||--o{ MessageReaction : gets
  Document ||--o{ DocumentVersion : snapshots
  AutomationRule ||--o{ AutomationExecution : records
```

Supporting tables: `Notification`, `Attachment`, `ActivityEvent`, `AuditLog`, `OutboxEvent`, `Job`,
`IdempotencyRecord`, `Integration`, `TaskLink`, `WebhookDelivery`, `ShareLink`.

## Guarantees enforced by the database

- `Task(projectId, workspaceId)` and dependency ends reference composite keys, so cross-tenant links fail.
- Partial unique indexes: one owner per workspace, one running timer per person, one active sprint per project.
- Unique keys: project key per workspace, task number per project, `(userId, dedupeKey)` for notifications,
  `(ruleId, eventKey)` for automation runs, `(channelId, clientId)` for messages.
- Check constraints for ranges, and GIN full-text indexes for search.

Tasks and documents are soft-deleted. Restoring a task version writes a new version; history is not rewritten.

## Commands

| Command           | Effect                                          |
| ----------------- | ----------------------------------------------- |
| `pnpm db:migrate` | Apply pending migrations                        |
| `pnpm db:seed`    | Recreate the demo workspace only                |
| `pnpm db:reset`   | Wipe a **local** database (refuses other hosts) |
