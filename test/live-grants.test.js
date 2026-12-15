import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "vite-plus/test";
import { loadConfig } from "../src/config.js";
import { createLiveGrants } from "../src/live-grants.js";
import { classifyProxyTarget } from "../src/policy-proxy.js";

const setup = (value) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "live-grants-"));
  const configPath = path.join(folder, "config.json");
  fs.writeFileSync(configPath, JSON.stringify(value));
  return { configPath, config: loadConfig({ configPath }) };
};
const allowed = async (live, url) =>
  (await classifyProxyTarget(url, { devServerGrants: () => live.grants() })).allowed;

test("allows every private LAN address and port by default, but not loopback or link-local", async () => {
  const { config } = setup({});
  const live = createLiveGrants({ config });
  for (const url of ["https://10.0.0.140/", "http://192.168.1.5:8080/", "http://172.20.0.1:5900/"])
    assert.equal(await allowed(live, url), true, url);
  for (const url of ["http://127.0.0.1:3000/", "http://169.254.169.254/"])
    assert.equal(await allowed(live, url), false, url);
});

test("applies config.json changes without a restart and keeps the last good grants", async () => {
  const { config, configPath } = setup({ allowLanAddresses: false });
  const live = createLiveGrants({ config, log: () => {} });
  assert.equal(await allowed(live, "https://10.0.0.140/"), false);
  fs.writeFileSync(
    configPath,
    JSON.stringify({ allowLanAddresses: false, allowedOrigins: ["https://10.0.0.140"] }),
  );
  fs.utimesSync(configPath, new Date(), new Date(Date.now() + 5_000));
  assert.equal(await allowed(live, "https://10.0.0.140/"), true);
  fs.writeFileSync(configPath, "{ broken");
  fs.utimesSync(configPath, new Date(), new Date(Date.now() + 10_000));
  assert.equal(await allowed(live, "https://10.0.0.140/"), true);
});
