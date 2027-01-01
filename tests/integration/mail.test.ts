import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
});

it("sends through Brevo's HTTP API with the sender split into name and address", async () => {
  vi.resetModules();
  vi.stubEnv("MAIL_DRIVER", "brevo");
  vi.stubEnv("BREVO_API_KEY", "test-key");
  vi.stubEnv("MAIL_FROM", "CollabSpace <owner@example.test>");
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal("fetch", fetch);
  const { sendMail } = await import("../../apps/api/src/lib/mailer");

  await sendMail({ to: "new@example.test", subject: "Confirm", text: "link" });
  const [url, init] = fetch.mock.calls[0]!;
  expect(url).toBe("https://api.brevo.com/v3/smtp/email");
  expect(init.headers["api-key"]).toBe("test-key");
  expect(JSON.parse(init.body)).toEqual({
    sender: { name: "CollabSpace", email: "owner@example.test" },
    to: [{ email: "new@example.test" }],
    subject: "Confirm",
    textContent: "link",
  });

  await sendMail({ to: "priya@demo.collabspace.local", subject: "x", text: "y" });
  expect(fetch).toHaveBeenCalledTimes(1);
  fetch.mockResolvedValue(new Response(null, { status: 401 }));
  await expect(sendMail({ to: "new@example.test", subject: "x", text: "y" })).rejects.toThrow("401");
});
