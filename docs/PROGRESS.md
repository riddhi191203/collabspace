# Progress (1 January 2027)

Phases 0 to 7 are implemented. Phase 8 (release) is partial.

| Acceptance criterion                | State                                                       | Evidence                              |
| ----------------------------------- | ----------------------------------------------------------- | ------------------------------------- |
| Two users collaborate, live updates | Met                                                         | e2e `collaboration.spec.ts`           |
| Tenant isolation and roles          | Met                                                         | `security.test.ts`                    |
| Kanban drag and drop                | Met                                                         | e2e pointer drag                      |
| Conflict handling                   | Met                                                         | `work.test.ts`, e2e offline clash     |
| Dependency validation               | Met                                                         | `work.test.ts` (cycles, races)        |
| Simultaneous document editing       | Met                                                         | `realtime.test.ts`, e2e               |
| Messaging                           | Met; sending checked by hand, no automated browser test     | `realtime.test.ts`, manual send       |
| Durable notifications               | Met                                                         | `work.test.ts`, e2e assignment        |
| Automation                          | Met on the server; builder opens, saving not browser-tested | `work.test.ts`                        |
| Revision history                    | Met                                                         | `work.test.ts`                        |
| Offline sync                        | Met for tasks                                               | e2e                                   |
| Analytics from real events          | Met                                                         | `work.test.ts` (sprints), seeded view |
| Secure attachments                  | Met with local storage; Supabase untested                   | `work.test.ts`                        |
| Responsive                          | Checked at 1920, 1440, 1366, 1280, 1024, 768, 390           | screenshots                           |
| Tests pass, production builds       | Met locally                                                 | TESTING.md                            |
| Reproducible local setup            | Steps in README; not tried on a clean machine               |                                       |
| No mandatory paid service           | Met                                                         | FREE_TIER.md                          |

CI passed on GitHub Actions for commit `13a80aa`. Deployed as a demo (Vercel, Render, Neon); sign-in, navigation, documents and live updates checked there. Open: Docker images unbuilt. Gaps are listed in ROADMAP.md.
