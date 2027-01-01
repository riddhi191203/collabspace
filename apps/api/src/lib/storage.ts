import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { env, ROOT } from "./env";

export interface Storage {
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  remove(key: string): Promise<void>;
}

function local(): Storage {
  const base = path.resolve(ROOT, env.UPLOAD_DIR);
  // Keys are server-generated, but resolve defensively so nothing can escape the upload directory.
  const resolve = (key: string) => {
    const full = path.resolve(base, key);
    if (!full.startsWith(base + path.sep)) throw new Error("Invalid storage key");
    return full;
  };
  return {
    async put(key, data) {
      await mkdir(path.dirname(resolve(key)), { recursive: true });
      await writeFile(resolve(key), data, { flag: "wx" });
    },
    get: (key) => readFile(resolve(key)),
    remove: (key) => rm(resolve(key), { force: true }),
  };
}

/** Private Supabase bucket. Files are always streamed through the API after an authorization check. */
function supabase(): Storage {
  const base = `${env.SUPABASE_URL}/storage/v1/object/${env.SUPABASE_BUCKET}`;
  // New "sb_secret_" keys go in apikey only; the older JWT service_role key also needs the bearer header.
  const key = env.SUPABASE_SERVICE_ROLE_KEY!;
  const headers: Record<string, string> = { apikey: key };
  if (key.startsWith("eyJ")) headers.authorization = `Bearer ${key}`;
  const check = (res: Response) => {
    if (!res.ok) throw new Error(`Storage request failed (${res.status})`);
    return res;
  };
  return {
    async put(key, data, mime) {
      check(
        await fetch(`${base}/${key}`, {
          method: "POST",
          headers: { ...headers, "content-type": mime },
          body: new Uint8Array(data),
        }),
      );
    },
    get: async (key) => Buffer.from(await check(await fetch(`${base}/${key}`, { headers })).arrayBuffer()),
    async remove(key) {
      await fetch(`${base}/${key}`, { method: "DELETE", headers });
    },
  };
}

export const storage: Storage = env.STORAGE_DRIVER === "supabase" ? supabase() : local();
