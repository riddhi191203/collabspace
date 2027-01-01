# Roadmap

## Done

Auth and sessions; workspaces, invitations and roles; projects with board, list, calendar, timeline, dependency
graph and overview; tasks with history, dependencies, checklists, subtasks, recurrence and time logging; live
updates and presence; collaborative documents; channels and direct messages; notifications; automations with
preview; sprints and analytics; files; offline queue; GitHub webhooks; search and command palette; public
roadmaps; demo data.

## Not built

- OAuth sign-in (GitHub, Google)
- Custom task fields
- User-saved project templates (three built-in ones exist)
- Grouped notifications beyond by day, and web push while the app is closed
- Virtualised long lists (the list pages with "show more"; the API caps at 1,000)
- Files attached to a project as a whole; attaching happens per task, document or sent message

## Next

1. Run CI on GitHub and build the Docker images.
2. Accessibility audit and cross-browser pass.
3. Measure and record performance.
4. Nonce-based CSP.
5. OAuth, then custom fields.
