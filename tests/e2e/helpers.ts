import { expect, type Browser, type Page } from "@playwright/test";

export const PASSWORD = "Correct-horse-9";
export const unique = (name: string) =>
  `${name.toLowerCase()}-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e4)}@example.test`;

export interface Account {
  page: Page;
  email: string;
  name: string;
}

export async function register(browser: Browser, name: string, path = "/register"): Promise<Account> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const email = unique(name);
  await page.goto(path);
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Work email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).not.toHaveURL(/\/register/);
  return { page, email, name };
}

/** Calls the API as the signed-in user, for setting up state a test is not about. */
export async function apiAs<T>(
  page: Page,
  method: "POST" | "PATCH" | "PUT" | "DELETE" | "GET",
  path: string,
  data?: object,
): Promise<T> {
  const me = await (await page.request.get("/api/v1/auth/me")).json();
  const res = await page.request.fetch(`/api/v1${path}`, {
    method,
    data,
    headers: { "x-csrf-token": me.data.csrfToken, origin: new URL(page.url()).origin },
  });
  expect(res.ok(), `${method} ${path} -> ${res.status()} ${await res.text()}`).toBe(true);
  return (await res.json()).data as T;
}

/** An owner with a workspace and project, plus a member who joined through a real invitation. */
export async function team(browser: Browser) {
  const owner = await register(browser, "Olivia");
  const ws = (await apiAs<{ id: string }>(owner.page, "POST", "/workspaces", { name: "E2E team" })).id;
  const project = (await apiAs<{ id: string }>(owner.page, "POST", `/w/${ws}/projects`, { name: "Launch", key: "LCH" }))
    .id;
  const member = await register(browser, "Marcus");
  const invite = await apiAs<{ url: string }>(owner.page, "POST", `/w/${ws}/invitations`, {
    email: member.email,
    role: "MEMBER",
  });
  const url = new URL(invite.url);
  await member.page.goto(url.pathname + url.search);
  await member.page.getByRole("button", { name: /accept|join/i }).click();
  await expect(member.page).toHaveURL(new RegExp(`/w/${ws}`));
  return { owner, member, ws, project, board: `/w/${ws}/p/${project}` };
}

export async function userId(page: Page): Promise<string> {
  return (await (await page.request.get("/api/v1/auth/me")).json()).data.user.id;
}

export const column = (page: Page, name: string) => page.getByRole("region", { name, exact: true });

export async function addTask(page: Page, status: string, title: string) {
  await page.getByRole("button", { name: `Add task to ${status}` }).click();
  await page.getByLabel("New task title").fill(title);
  await page.getByLabel("New task title").press("Enter");
  await expect(column(page, status).getByText(title)).toBeVisible();
}
