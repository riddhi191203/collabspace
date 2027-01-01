import { expect, test } from "@playwright/test";
import { addTask, column, PASSWORD, register } from "./helpers";

test("register, onboard, create a project and work on a task", async ({ browser }) => {
  const { page, email } = await register(browser, "Nadia");
  await expect(page).toHaveURL(/\/onboarding/);

  await page.getByLabel("Workspace name").fill("Nadia Studio");
  await page.getByRole("button", { name: "Create workspace" }).click();
  await page.getByRole("button", { name: "Skip", exact: true }).click();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await page.getByLabel("Name", { exact: true }).fill("First project");
  await page.getByRole("button", { name: "Create project" }).click();
  await page.getByRole("button", { name: "Open CollabSpace" }).click();
  await expect(page).toHaveURL(/\/p\//);

  await addTask(page, "To do", "Write the brief");
  await column(page, "To do").getByText("Write the brief").click();
  const comment = page.getByLabel("Write a comment. Use @ to mention someone.");
  await comment.fill("Draft is in the shared folder");
  await page.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(page.getByRole("paragraph").filter({ hasText: "Draft is in the shared folder" })).toBeVisible();

  // The session survives a reload, and signing in again works from a clean browser.
  await page.reload();
  await expect(page.getByLabel("Title")).toHaveValue("Write the brief");
  const other = await (await browser.newContext()).newPage();
  await other.goto("/login");
  await other.getByLabel("Email").fill(email);
  await other.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await other.getByRole("button", { name: "Sign in" }).click();
  await expect(other).toHaveURL(/\/w\//);
});

test("signed-out visitors are sent to sign in, and bad credentials are refused", async ({ page }) => {
  await page.goto("/w/does-not-exist");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Email").fill("nobody@example.test");
  await page.getByLabel("Password", { exact: true }).fill("wrong-password-1");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "incorrect" })).toBeVisible();
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test("navigation is reachable and pages do not scroll sideways", async ({ browser }) => {
    const { page } = await register(browser, "Mobi");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByLabel("Workspace name").fill("Pocket");
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page.getByRole("heading", { name: "Set the basics" })).toBeVisible();
    await page.goto("/app");
    await expect(page).toHaveURL(/\/w\//);
    await page.getByRole("button", { name: "Open navigation" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Projects" }).click();
    await expect(page).toHaveURL(/\/projects/);
    for (const path of ["/", "/login", new URL(page.url()).pathname]) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth),
        path,
      ).toBeLessThanOrEqual(1);
    }
  });
});
