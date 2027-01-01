// Bundles the API and the workspace packages; third-party dependencies stay external.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url)));
const dbPkg = JSON.parse(readFileSync(new URL("../../packages/database/package.json", import.meta.url)));
const external = Object.keys({ ...pkg.dependencies, ...dbPkg.dependencies }).filter(
  (d) => !d.startsWith("@collabspace/"),
);

await build({
  entryPoints: ["src/server.ts"],
  outfile: "dist/server.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  external: external.flatMap((d) => [d, `${d}/*`]),
  banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" },
});
