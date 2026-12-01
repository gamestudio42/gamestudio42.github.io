import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const outDir = "dist-preview/assetlinks-check";
const output = join(root, outDir);

test("build publishes .well-known/assetlinks.json and it parses as JSON", () => {
  rmSync(output, { recursive: true, force: true });
  try {
    const result = spawnSync(process.execPath, ["scripts/build.mjs", "--offline", "--out-dir", outDir], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout);
    const path = join(output, ".well-known", "assetlinks.json");
    const parsed = JSON.parse(readFileSync(path, "utf8"));
    assert.ok(Array.isArray(parsed));
    assert.equal(parsed[0].target.package_name, "io.github.gamestudio42.kids");
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
});
