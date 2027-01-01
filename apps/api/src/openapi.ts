import * as s from "@collabspace/shared";
import { z } from "zod";

// [method, path, summary, request schema]
type Route = [string, string, string, z.ZodType?];
const W = "/w/{workspaceId}";
const P = `${W}/projects/{projectId}`;
const T = `${W}/tasks/{taskId}`;

const routes: Route[] = [
  ["post", "/auth/register", "Create an account", s.registerSchema],
  ["post", "/auth/login", "Sign in and receive a session cookie", s.loginSchema],
  ["post", "/auth/verify-email", "Confirm an email address", s.tokenSchema],
  ["post", "/auth/forgot-password", "Request a reset link", s.emailOnlySchema],
  ["post", "/auth/reset-password", "Set a new password", s.resetPasswordSchema],
  ["get", "/auth/me", "Current user, CSRF token and workspaces"],
  ["post", "/auth/logout", "End this session"],
  ["post", "/auth/logout-all", "End every session"],
  ["get", "/auth/sessions", "List sessions"],
  ["get", "/auth/providers", "Which external sign-in methods are configured"],
  ["get", "/auth/github", "Start GitHub sign-in (redirect)"],
  ["get", "/auth/github/callback", "Finish GitHub sign-in and receive a session cookie"],
  ["get", "/auth/google", "Start Google sign-in (redirect)"],
  ["get", "/auth/google/callback", "Finish Google sign-in and receive a session cookie"],
  ["get", "/auth/identities", "Connected sign-in providers"],
  ["delete", "/auth/identities/{provider}", "Disconnect a provider"],
  ["get", "/auth/push", "Push public key and this session's subscriptions"],
  ["post", "/auth/push", "Subscribe this browser to push", s.pushSubscriptionSchema],
  ["delete", "/auth/push", "Unsubscribe", s.pushEndpointSchema],
  ["post", "/workspaces", "Create a workspace", s.createWorkspaceSchema],
  ["post", "/invitations/accept", "Accept an invitation", s.tokenSchema],
  ["get", `${W}/members`, "Member directory"],
  ["post", `${W}/invitations`, "Invite someone", s.inviteSchema],
  ["patch", `${W}/members/{userId}`, "Change a role", s.memberRoleSchema],
  ["post", `${W}/transfer`, "Transfer ownership", s.transferSchema],
  ["get", `${W}/projects`, "Projects visible to you"],
  ["post", `${W}/projects`, "Create a project", s.createProjectSchema],
  ["patch", P, "Update a project (version checked)", s.updateProjectSchema],
  ["get", `${P}/schedule`, "Dependency graph and critical path"],
  ["post", `${P}/fields`, "Add a custom task field", s.customFieldSchema],
  ["delete", `${P}/fields/{fieldId}`, "Remove a custom field and its values"],
  ["get", `${P}/files`, "Files attached to the project"],
  ["post", `${P}/template`, "Save the project as a template", s.saveTemplateSchema],
  ["get", `${W}/templates`, "Saved project templates"],
  ["delete", `${W}/templates/{templateId}`, "Delete a template"],
  ["post", `${P}/sprints`, "Plan a sprint", s.sprintSchema],
  ["get", `${W}/tasks`, "List tasks"],
  ["post", `${P}/tasks`, "Create a task (supports Idempotency-Key)", s.createTaskSchema],
  ["patch", T, "Update a task; 409 VERSION_CONFLICT when stale", s.taskPatchSchema],
  ["post", `${T}/move`, "Reorder or move between columns", s.moveTaskSchema],
  ["post", `${T}/comments`, "Comment", s.commentSchema],
  ["post", `${T}/dependencies`, "Link tasks; cycles are rejected", s.dependencySchema],
  ["post", `${T}/time`, "Log time", s.timeEntrySchema],
  ["post", `${W}/documents`, "Create a document", s.createDocumentSchema],
  ["post", `${W}/channels`, "Create a channel", s.channelSchema],
  ["post", `${W}/channels/{channelId}/messages`, "Send a message (idempotent on clientId)", s.messageSchema],
  ["post", `${W}/files`, "Upload a file (multipart)"],
  ["get", `${W}/search`, "Full-text search"],
  ["get", `${W}/analytics`, "Delivery metrics"],
  ["post", `${W}/automations`, "Create a rule", s.automationSchema],
  ["post", `${P}/shares`, "Create a public roadmap link", s.shareLinkSchema],
  ["post", `${W}/integrations`, "Link a GitHub repository", s.githubLinkSchema],
];

export function openApiDocument() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const [method, path, summary, schema] of routes) {
    (paths[path] ??= {})[method] = {
      summary,
      parameters: [...path.matchAll(/\{(\w+)\}/g)].map((m) => ({
        name: m[1],
        in: "path",
        required: true,
        schema: { type: "string" },
      })),
      requestBody: schema
        ? {
            required: true,
            content: {
              "application/json": { schema: z.toJSONSchema(schema, { io: "input", unrepresentable: "any" }) },
            },
          }
        : undefined,
      responses: {
        "200": { description: "`{ data }`" },
        default: { description: "`{ error: { code, message, details, requestId } }`" },
      },
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "CollabSpace API",
      version: "1.0.0",
      description: "Cookie session auth. State-changing requests need the x-csrf-token header.",
    },
    servers: [{ url: "/api/v1" }],
    paths,
  };
}
