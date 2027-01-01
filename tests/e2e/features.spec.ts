import { expect, test } from "@playwright/test";
import { apiAs, register } from "./helpers";

test("custom fields, templates, project files and the long task list", async ({ browser }) => {
  const { page } = await register(browser, "Felix");
  const ws = (await apiAs<{ id: string }>(page, "POST", "/workspaces", { name: "Features" })).id;
  const project = (await apiAs<{ id: string }>(page, "POST", `/w/${ws}/projects`, { name: "Stock", key: "STK" })).id;
  const base = `/w/${ws}/p/${project}`;

  await page.goto(`${base}?view=settings`);
  await page.getByLabel("Field name").fill("Supplier");
  await page.getByRole("button", { name: "Add field" }).click();
  await expect(page.getByRole("button", { name: "Remove Supplier" })).toBeVisible();

  for (let i = 1; i <= 80; i++) await apiAs(page, "POST", `/w/${ws}/projects/${project}/tasks`, { title: `Item ${i}` });
  await page.goto(`${base}?view=list`);
  await expect(page.getByRole("button", { name: "Item 1", exact: true })).toBeVisible();
  // Rows far down are not drawn until scrolled to.
  await expect(page.getByRole("button", { name: "Item 80" })).toHaveCount(0);
  await page.getByRole("table").evaluate((t) => t.parentElement!.scrollTo(0, 100_000));
  await expect(page.getByRole("button", { name: "Item 80" })).toBeVisible();

  await page.getByRole("button", { name: "Item 80" }).click();
  await page.getByRole("dialog").getByLabel("Supplier").fill("Northwind");
  await page.getByRole("dialog").getByLabel("Supplier").press("Enter");
  await expect(page.getByRole("dialog").getByLabel("Supplier")).toHaveValue("Northwind");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("cell", { name: "Northwind" })).toBeVisible();

  await page.goto(`${base}?view=files`);
  await page.locator('input[type="file"]').setInputFiles({
    name: "brief.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("the brief"),
  });
  await expect(page.getByRole("link", { name: "brief.txt" })).toBeVisible();

  await page.goto(`${base}?view=settings`);
  await page.getByLabel("Template name").fill("Stock keeping");
  await page.getByRole("button", { name: "Save template" }).click();
  await expect(page.getByText("Template saved")).toBeVisible();
  await page.goto(`/w/${ws}/projects`);
  await page
    .getByRole("button", { name: /new project/i })
    .first()
    .click();
  await expect(page.getByRole("option", { name: /Stock keeping/ })).toBeAttached();
});
