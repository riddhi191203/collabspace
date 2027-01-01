import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { env } from "../../apps/api/src/lib/env";
import { app, db, PASSWORD, resetDatabase, signUp } from "./helpers";

beforeAll(() => {
  env.GITHUB_CLIENT_ID = "test-client";
  env.GITHUB_CLIENT_SECRET = "test-secret";
});
afterAll(() => {
  env.GITHUB_CLIENT_ID = env.GITHUB_CLIENT_SECRET = undefined;
});
beforeEach(resetDatabase);
afterEach(() => vi.unstubAllGlobals());

/** Stands in for github.com and api.github.com. */
function fakeGithub(email: string, { id = 101, verified = true } = {}) {
  vi.stubGlobal("fetch", async (url: string) => {
    const path = new URL(url).pathname;
    if (path === "/login/oauth/access_token") return Response.json({ access_token: "gh-token" });
    if (path === "/user") return Response.json({ id, login: "octocat", name: "Octo Cat" });
    return Response.json([{ email, primary: true, verified }]);
  });
}

async function signIn(next?: string, agent = request.agent(app)) {
  const start = await agent
    .get("/api/v1/auth/github")
    .query(next ? { next } : {})
    .expect(302);
  const authorize = new URL(start.headers.location!);
  const res = await agent
    .get("/api/v1/auth/github/callback")
    .query({ code: "abc", state: authorize.searchParams.get("state") })
    .expect(302);
  return { agent, authorize, location: res.headers.location! };
}
const me = async (agent: ReturnType<typeof request.agent>) =>
  (await agent.get("/api/v1/auth/me").expect(200)).body.data.user;

describe("GitHub sign-in", () => {
  it("creates a verified account once and signs the same identity in again", async () => {
    fakeGithub("octo@example.test");
    const first = await signIn("/invite?token=abc");
    expect(first.authorize.origin).toBe("https://github.com");
    expect(first.authorize.searchParams.get("redirect_uri")).toBe(`${env.APP_URL}/api/v1/auth/github/callback`);
    expect(first.authorize.searchParams.get("code_challenge_method")).toBe("S256");
    expect(first.location).toBe(`${env.APP_URL}/invite?token=abc`);
    const user = await me(first.agent);
    expect(user).toMatchObject({ name: "Octo Cat", email: "octo@example.test" });

    fakeGithub("renamed@example.test"); // the link follows the GitHub id, not the address
    const second = await signIn();
    expect(second.location).toBe(`${env.APP_URL}/app`);
    expect((await me(second.agent)).id).toBe(user.id);
    expect(await db.user.count()).toBe(1);
  });

  it("links to a confirmed account and leaves its password working", async () => {
    const ada = await signUp("Ada");
    fakeGithub(ada.email);
    const { agent } = await signIn();
    expect((await me(agent)).id).toBe(ada.id);
    await request(app).post("/api/v1/auth/login").send({ email: ada.email, password: PASSWORD }).expect(200);
  });

  it("discards the password of an unconfirmed account registered with the same address", async () => {
    const email = "victim@example.test";
    await request(app).post("/api/v1/auth/register").send({ name: "Mallory", email, password: PASSWORD }).expect(201);
    fakeGithub(email);
    const { agent } = await signIn();
    expect((await me(agent)).name).toBe("Octo Cat");
    await request(app).post("/api/v1/auth/login").send({ email, password: PASSWORD }).expect(401);
  });

  it("refuses an unverified GitHub email", async () => {
    fakeGithub("octo@example.test", { verified: false });
    const { location } = await signIn();
    expect(location).toBe(`${env.APP_URL}/login?error=github_email`);
    expect(await db.user.count()).toBe(0);
  });

  it("refuses demo accounts", async () => {
    const ada = await signUp("Ada");
    await db.user.update({ where: { id: ada.id }, data: { isDemo: true } });
    fakeGithub(ada.email);
    expect((await signIn()).location).toBe(`${env.APP_URL}/login?error=github_demo`);
  });

  it("rejects a callback whose state does not belong to this browser", async () => {
    fakeGithub("octo@example.test");
    const agent = request.agent(app);
    await agent.get("/api/v1/auth/github").expect(302);
    const forged = await agent.get("/api/v1/auth/github/callback").query({ code: "abc", state: "forged" });
    const noFlow = await request(app).get("/api/v1/auth/github/callback").query({ code: "abc", state: "x" });
    for (const res of [forged, noFlow]) expect(res.headers.location).toBe(`${env.APP_URL}/login?error=github_expired`);
    expect(await db.user.count()).toBe(0);
  });

  it("never redirects off the site", async () => {
    fakeGithub("octo@example.test");
    for (const next of ["//evil.test", "/\\evil.test", "/\t/evil.test", "https://evil.test/x"]) {
      expect(new URL((await signIn(next)).location).origin).toBe(new URL(env.APP_URL).origin);
    }
  });

  it("is hidden when no keys are configured", async () => {
    expect((await request(app).get("/api/v1/auth/providers")).body.data).toMatchObject({ github: true });
    env.GITHUB_CLIENT_SECRET = undefined;
    expect((await request(app).get("/api/v1/auth/providers")).body.data).toMatchObject({ github: false });
    await request(app).get("/api/v1/auth/github").expect(404);
    env.GITHUB_CLIENT_SECRET = "test-secret";
  });
});
