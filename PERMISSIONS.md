# Permissions

Source of truth: `packages/shared/src/permissions.ts`, enforced on the server.

## Workspace roles

| Action                                          | Owner | Admin | Member |        Guest         |
| ----------------------------------------------- | :---: | :---: | :----: | :------------------: |
| View workspace                                  |   ✓   |   ✓   |   ✓    |          ✓           |
| View members                                    |   ✓   |   ✓   |   ✓    | shared projects only |
| Create projects, documents, channels            |   ✓   |   ✓   |   ✓    |                      |
| Use and save project templates                  |   ✓   |   ✓   |   ✓    |                      |
| View activity                                   |   ✓   |   ✓   |   ✓    |                      |
| Update settings, invite and manage members      |   ✓   |   ✓   |        |                      |
| Analytics, automations, integrations, audit log |   ✓   |   ✓   |        |                      |
| Archive, delete, transfer ownership             |   ✓   |       |        |                      |

Admins cannot manage other admins or the owner. Ownership moves only through transfer, which needs the password.

## Project roles

| Action                                    | Lead | Editor | Commenter | Viewer |
| ----------------------------------------- | :--: | :----: | :-------: | :----: |
| View                                      |  ✓   |   ✓    |     ✓     |   ✓    |
| Comment                                   |  ✓   |   ✓    |     ✓     |        |
| Create, edit, delete tasks; upload files  |  ✓   |   ✓    |           |        |
| Settings, members, delete, public sharing |  ✓   |        |           |        |

**Effective role:** owners and admins are Lead everywhere. Members are Editor on workspace-visible projects and
hold only their assigned role on private ones. Guests see only projects shared with them and are never Lead.

The demo workspace additionally blocks archive, delete, transfer, member changes, invitations, uploads and
credential changes for demo accounts.
