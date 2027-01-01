# API

Base path `/api/v1`. Success is `{ "data": ... }`; failure is
`{ "error": { "code", "message", "details", "requestId" } }`. Interactive documentation is served at
`/api/docs` on the API outside production.

- **Auth:** HttpOnly `cs_session` cookie. Every write needs `x-csrf-token` (from login or `/auth/me`).
- **Validation:** strict Zod schemas in `packages/shared/src/schemas.ts`; unknown fields are rejected.
- **Conflicts:** task writes send `version`; `409 VERSION_CONFLICT` returns `details.current`.
- **Not found vs forbidden:** resources you may not know about return 404.
- **Retries:** `Idempotency-Key` makes a repeated write safe.

Workspace routes are prefixed `/w/:workspaceId`.

| Method | Path                                                                |
| ------ | ------------------------------------------------------------------- |
| GET    | `/auth/providers`                                                   |
| GET    | `/auth/github`                                                      |
| GET    | `/auth/github/callback`                                             |
| GET    | `/auth/google`                                                      |
| GET    | `/auth/google/callback`                                             |
| GET    | `/auth/identities`                                                  |
| DELETE | `/auth/identities/:provider`                                        |
| GET    | `/auth/push`                                                        |
| POST   | `/auth/push`                                                        |
| DELETE | `/auth/push`                                                        |
| POST   | `/auth/register`                                                    |
| POST   | `/auth/verify-email`                                                |
| POST   | `/auth/resend-verification`                                         |
| POST   | `/auth/login`                                                       |
| POST   | `/auth/forgot-password`                                             |
| POST   | `/auth/reset-password`                                              |
| GET    | `/auth/me`                                                          |
| GET    | `/auth/ticket`                                                      |
| POST   | `/auth/logout`                                                      |
| POST   | `/auth/logout-all`                                                  |
| GET    | `/auth/sessions`                                                    |
| DELETE | `/auth/sessions/:id`                                                |
| PATCH  | `/auth/profile`                                                     |
| POST   | `/auth/password`                                                    |
| DELETE | `/auth/account`                                                     |
| POST   | `/workspaces`                                                       |
| POST   | `/invitations/preview`                                              |
| POST   | `/invitations/accept`                                               |
| GET    | `/w/:workspaceId`                                                   |
| PATCH  | `/w/:workspaceId/settings`                                          |
| POST   | `/w/:workspaceId/settings/archive`                                  |
| DELETE | `/w/:workspaceId/settings`                                          |
| GET    | `/w/:workspaceId/members`                                           |
| PATCH  | `/w/:workspaceId/members/:userId`                                   |
| DELETE | `/w/:workspaceId/members/:userId`                                   |
| POST   | `/w/:workspaceId/transfer`                                          |
| GET    | `/w/:workspaceId/invitations`                                       |
| POST   | `/w/:workspaceId/invitations`                                       |
| DELETE | `/w/:workspaceId/invitations/:id`                                   |
| GET    | `/w/:workspaceId/projects`                                          |
| POST   | `/w/:workspaceId/projects`                                          |
| GET    | `/w/:workspaceId/projects/:projectId`                               |
| PATCH  | `/w/:workspaceId/projects/:projectId`                               |
| POST   | `/w/:workspaceId/projects/:projectId/archive`                       |
| DELETE | `/w/:workspaceId/projects/:projectId`                               |
| POST   | `/w/:workspaceId/projects/:projectId/duplicate`                     |
| PUT    | `/w/:workspaceId/projects/:projectId/favorite`                      |
| PUT    | `/w/:workspaceId/projects/:projectId/members`                       |
| DELETE | `/w/:workspaceId/projects/:projectId/members/:userId`               |
| POST   | `/w/:workspaceId/projects/:projectId/statuses`                      |
| PATCH  | `/w/:workspaceId/projects/:projectId/statuses/:statusId`            |
| DELETE | `/w/:workspaceId/projects/:projectId/statuses/:statusId`            |
| POST   | `/w/:workspaceId/projects/:projectId/milestones`                    |
| PATCH  | `/w/:workspaceId/projects/:projectId/milestones/:milestoneId`       |
| DELETE | `/w/:workspaceId/projects/:projectId/milestones/:milestoneId`       |
| GET    | `/w/:workspaceId/labels`                                            |
| POST   | `/w/:workspaceId/projects/:projectId/fields`                        |
| DELETE | `/w/:workspaceId/projects/:projectId/fields/:fieldId`               |
| GET    | `/w/:workspaceId/projects/:projectId/files`                         |
| GET    | `/w/:workspaceId/templates`                                         |
| POST   | `/w/:workspaceId/projects/:projectId/template`                      |
| DELETE | `/w/:workspaceId/templates/:templateId`                             |
| POST   | `/w/:workspaceId/labels`                                            |
| GET    | `/w/:workspaceId/tasks`                                             |
| POST   | `/w/:workspaceId/projects/:projectId/tasks`                         |
| GET    | `/w/:workspaceId/tasks/:taskId`                                     |
| PATCH  | `/w/:workspaceId/tasks/:taskId`                                     |
| POST   | `/w/:workspaceId/tasks/:taskId/move`                                |
| POST   | `/w/:workspaceId/tasks-bulk`                                        |
| DELETE | `/w/:workspaceId/tasks/:taskId`                                     |
| POST   | `/w/:workspaceId/tasks/:taskId/restore`                             |
| POST   | `/w/:workspaceId/tasks/:taskId/duplicate`                           |
| POST   | `/w/:workspaceId/tasks/:taskId/transfer`                            |
| POST   | `/w/:workspaceId/tasks/:taskId/checklist`                           |
| PATCH  | `/w/:workspaceId/tasks/:taskId/checklist/:itemId`                   |
| DELETE | `/w/:workspaceId/tasks/:taskId/checklist/:itemId`                   |
| PUT    | `/w/:workspaceId/tasks/:taskId/follow`                              |
| POST   | `/w/:workspaceId/tasks/:taskId/comments`                            |
| DELETE | `/w/:workspaceId/tasks/:taskId/comments/:commentId`                 |
| POST   | `/w/:workspaceId/tasks/:taskId/dependencies`                        |
| DELETE | `/w/:workspaceId/tasks/:taskId/dependencies/:targetId`              |
| POST   | `/w/:workspaceId/tasks/:taskId/versions/:version/restore`           |
| POST   | `/w/:workspaceId/tasks/:taskId/time`                                |
| POST   | `/w/:workspaceId/tasks/:taskId/timer`                               |
| DELETE | `/w/:workspaceId/tasks/:taskId/time/:entryId`                       |
| GET    | `/w/:workspaceId/projects/:projectId/schedule`                      |
| POST   | `/w/:workspaceId/projects/:projectId/sprints`                       |
| POST   | `/w/:workspaceId/projects/:projectId/sprints/:sprintId/start`       |
| POST   | `/w/:workspaceId/projects/:projectId/sprints/:sprintId/complete`    |
| GET    | `/w/:workspaceId/projects/:projectId/sprints/:sprintId/report`      |
| GET    | `/w/:workspaceId/workload`                                          |
| PUT    | `/w/:workspaceId/workload/:userId/capacity`                         |
| GET    | `/w/:workspaceId/analytics`                                         |
| GET    | `/w/:workspaceId/documents`                                         |
| POST   | `/w/:workspaceId/documents`                                         |
| GET    | `/w/:workspaceId/documents/:documentId`                             |
| PATCH  | `/w/:workspaceId/documents/:documentId`                             |
| DELETE | `/w/:workspaceId/documents/:documentId`                             |
| PUT    | `/w/:workspaceId/documents/:documentId/favorite`                    |
| GET    | `/w/:workspaceId/documents/:documentId/versions/:versionId`         |
| POST   | `/w/:workspaceId/documents/:documentId/comments`                    |
| GET    | `/w/:workspaceId/channels`                                          |
| POST   | `/w/:workspaceId/channels`                                          |
| POST   | `/w/:workspaceId/dms`                                               |
| GET    | `/w/:workspaceId/channels/:channelId/messages`                      |
| POST   | `/w/:workspaceId/channels/:channelId/messages`                      |
| PATCH  | `/w/:workspaceId/channels/:channelId/messages/:messageId`           |
| DELETE | `/w/:workspaceId/channels/:channelId/messages/:messageId`           |
| PUT    | `/w/:workspaceId/channels/:channelId/messages/:messageId/pin`       |
| POST   | `/w/:workspaceId/channels/:channelId/messages/:messageId/reactions` |
| PUT    | `/w/:workspaceId/channels/:channelId/state`                         |
| GET    | `/w/:workspaceId/automations`                                       |
| POST   | `/w/:workspaceId/automations`                                       |
| PUT    | `/w/:workspaceId/automations/:ruleId`                               |
| DELETE | `/w/:workspaceId/automations/:ruleId`                               |
| POST   | `/w/:workspaceId/automations-preview`                               |
| POST   | `/w/:workspaceId/files`                                             |
| GET    | `/w/:workspaceId/files/:fileId`                                     |
| DELETE | `/w/:workspaceId/files/:fileId`                                     |
| POST   | `/auth/avatar`                                                      |
| GET    | `/avatars/:userId`                                                  |
| GET    | `/w/:workspaceId/notifications`                                     |
| POST   | `/w/:workspaceId/notifications/read-all`                            |
| PATCH  | `/w/:workspaceId/notifications/:id`                                 |
| GET    | `/w/:workspaceId/preferences`                                       |
| PUT    | `/w/:workspaceId/preferences`                                       |
| GET    | `/w/:workspaceId/activity`                                          |
| GET    | `/w/:workspaceId/audit`                                             |
| GET    | `/w/:workspaceId/search`                                            |
| GET    | `/w/:workspaceId/home`                                              |
| GET    | `/w/:workspaceId/integrations`                                      |
| POST   | `/w/:workspaceId/integrations`                                      |
| DELETE | `/w/:workspaceId/integrations/:id`                                  |
| GET    | `/w/:workspaceId/projects/:projectId/shares`                        |
| POST   | `/w/:workspaceId/projects/:projectId/shares`                        |
| DELETE | `/w/:workspaceId/projects/:projectId/shares/:shareId`               |
| GET    | `/public/roadmap/:token` (no sign-in)                               |
| POST   | `/webhooks/github/:id` (HMAC signature)                             |
