import { expect, test } from "@playwright/test";
import { addTask, apiAs, column, team, userId } from "./helpers";

test("two people see each other's board changes without reloading", async ({ browser }) => {
  const { owner, member, board } = await team(browser);
  await owner.page.goto(board);
  await member.page.goto(board);

  await addTask(owner.page, "To do", "Shared card");
  await expect(column(member.page, "To do").getByText("Shared card")).toBeVisible();

  // Drag it across on the member's screen with a real pointer.
  const card = column(member.page, "To do").getByText("Shared card");
  const from = (await card.boundingBox())!;
  const to = (await column(member.page, "In progress").boundingBox())!;
  await member.page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await member.page.mouse.down();
  await member.page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 20 });
  await member.page.mouse.up();

  await expect(column(owner.page, "In progress").getByText("Shared card")).toBeVisible();
});

test("assignment raises a notification, and removal cuts access at once", async ({ browser }) => {
  const { owner, member, ws, project, board } = await team(browser);
  await member.page.goto(board);
  await apiAs(owner.page, "POST", `/w/${ws}/projects/${project}/tasks`, {
    title: "Review the contract",
    assigneeIds: [await userId(member.page)],
  });

  await expect(member.page.getByText("Review the contract")).toBeVisible();
  await member.page.goto(`/w/${ws}/inbox`);
  await expect(member.page.getByText(/Review the contract/)).toBeVisible();

  await member.page.goto(board);
  await expect(member.page.getByText("Review the contract")).toBeVisible();
  await apiAs(owner.page, "DELETE", `/w/${ws}/members/${await userId(member.page)}`);
  await expect(member.page.getByText("Review the contract")).toBeHidden();
  expect((await member.page.request.get(`/api/v1/w/${ws}/projects`)).status()).toBe(404);
});

test("two people edit one document at the same time", async ({ browser }) => {
  const { owner, member, ws } = await team(browser);
  const doc = await apiAs<{ id: string }>(owner.page, "POST", `/w/${ws}/documents`, { title: "Notes" });
  const url = `/w/${ws}/documents/${doc.id}`;
  for (const person of [owner, member]) {
    await person.page.goto(url);
    await expect(person.page.getByText("Synced")).toBeVisible();
  }
  await owner.page.locator(".ProseMirror").first().click();
  await owner.page.keyboard.type("From Olivia. ");
  await expect(member.page.locator(".ProseMirror").first()).toContainText("From Olivia.");
  await member.page.locator(".ProseMirror").first().click();
  await member.page.keyboard.press("End");
  await member.page.keyboard.type("From Marcus.");
  await expect(owner.page.locator(".ProseMirror").first()).toContainText("From Marcus.");

  await owner.page.reload();
  await expect(owner.page.locator(".ProseMirror").first()).toContainText("From Olivia. From Marcus.");
});

test("offline edits sync on reconnect, and a clash is reviewed rather than overwritten", async ({ browser }) => {
  const { owner, member, ws, project, board } = await team(browser);
  const task = await apiAs<{ id: string }>(owner.page, "POST", `/w/${ws}/projects/${project}/tasks`, {
    title: "Original title",
  });
  await member.page.goto(`${board}?task=${task.id}`);
  const title = member.page.getByLabel("Title");
  await expect(title).toHaveValue("Original title");

  await member.page.context().setOffline(true);
  await title.fill("Marcus wrote this offline");
  await title.blur();
  await expect(member.page.getByText("1 not yet saved to the server")).toBeVisible();

  const current = await apiAs<{ version: number }>(owner.page, "GET", `/w/${ws}/tasks/${task.id}`);
  await apiAs(owner.page, "PATCH", `/w/${ws}/tasks/${task.id}`, {
    title: "Olivia got there first",
    version: current.version,
  });

  await member.page.context().setOffline(false);
  // The drawer is modal, so close it to reach the sync status.
  await member.page.keyboard.press("Escape");
  await member.page.getByRole("button", { name: /needs attention/ }).click();
  await member.page.getByRole("button", { name: "Review" }).click();
  const dialog = member.page.getByRole("dialog");
  await expect(dialog).toContainText("Olivia got there first");
  await expect(dialog).toContainText("Marcus wrote this offline");
  await dialog.getByRole("button", { name: "Apply selected" }).click();

  await owner.page.goto(board);
  await expect(owner.page.getByText("Marcus wrote this offline")).toBeVisible();
});
