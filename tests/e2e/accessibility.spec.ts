import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { apiAs, register } from "./helpers";

const problems: string[] = [];

/** WCAG 2.1 A and AA, as far as an automated scan can judge them. */
async function scan(page: Page, label: string) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".skeleton")).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    // The calendar library names each day cell by its date; the events inside are separate links.
    .exclude("td.fc-daygrid-day")
    .analyze();
  for (const v of violations)
    problems.push(
      `${label}: ${v.id} (${v.nodes.length}) ${v.nodes
        .slice(0, 3)
        .map((n) => `${n.target.join(" ")} [${n.any[0]?.message ?? n.failureSummary}]`)
        .join(" | ")}`,
    );
}

for (const scheme of ["light", "dark"] as const) {
  test(`no WCAG A or AA violations, ${scheme}`, async ({ browser }) => {
    test.setTimeout(240_000);
    problems.length = 0;
    const { page } = await register(browser, "Axel");
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
    const ws = (await apiAs<{ id: string }>(page, "POST", "/workspaces", { name: "Audit" })).id;
    const project = (await apiAs<{ id: string }>(page, "POST", `/w/${ws}/projects`, { name: "Audit", key: "AUD" })).id;
    const task = await apiAs<{ id: string }>(page, "POST", `/w/${ws}/projects/${project}/tasks`, {
      title: "Check contrast",
      dueDate: "2027-01-15",
      startDate: "2027-01-05",
    });
    await apiAs(page, "POST", `/w/${ws}/documents`, { title: "Notes", template: "meeting" });
    const p = `/w/${ws}/p/${project}`;

    const anonymous = await (await browser.newContext({ colorScheme: scheme })).newPage();
    for (const path of ["/", "/login", "/register", "/forgot-password", "/documentation", "/privacy"]) {
      await anonymous.goto(path);
      await scan(anonymous, path);
    }
    const views = ["board", "list", "calendar", "timeline", "graph", "sprints", "files", "overview", "settings"];
    for (const view of views) {
      await page.goto(`${p}?view=${view}`);
      await scan(page, `project ${view}`);
    }
    await page.goto(`${p}?task=${task.id}`);
    await expect(page.getByLabel("Title")).toBeVisible();
    await scan(page, "task drawer");
    for (const section of [
      "",
      "projects",
      "my-tasks",
      "inbox",
      "documents",
      "messages",
      "team",
      "calendar",
      "sprints",
      "analytics",
      "automations",
      "activity",
      "settings",
      "settings?tab=account",
    ]) {
      await page.goto(`/w/${ws}/${section}`);
      await scan(page, section || "home");
    }
    await page.goto("/onboarding");
    await scan(page, "onboarding");
    expect(problems.join("\n")).toBe("");
  });
}
