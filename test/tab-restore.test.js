import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test } from "vite-plus/test";
import { createTabRestore, snapshotTabs } from "../src/tab-restore.js";

const scope = (sessionId, tabs) => ({ directory: "/repo", sessionId, tabs });

test("saves each chat's web tabs, active first, and reopens them in order", async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "tab-restore-"));
  const state = {
    scopes: [
      scope("ses_a", [
        { url: "https://a.test/one", active: false },
        { url: "about:blank", active: false },
        { url: "https://a.test/two", active: true },
      ]),
      scope("ses_empty", [{ url: "about:blank", active: true }]),
    ],
  };
  assert.deepEqual(snapshotTabs(state), [
    { directory: "/repo", sessionId: "ses_a", tabs: ["https://a.test/two", "https://a.test/one"] },
  ]);
  const before = createTabRestore({ runtime: { state: () => state }, dataDir });
  before.stop();
  assert.equal(fs.statSync(path.join(dataDir, "open-tabs.json")).mode & 0o777, 0o600);

  const opened = [];
  const after = createTabRestore({
    runtime: {
      state: () => ({ scopes: [] }),
      perform: async (action, parameters, _signal, context) => {
        opened.push([action, parameters.url, context.sessionId]);
        if (parameters.url.endsWith("/one")) throw new Error("unreachable");
        return {};
      },
    },
    dataDir,
    log: () => {},
  });
  await after.restore();
  assert.deepEqual(opened, [
    ["browser.open", "https://a.test/two", "ses_a"],
    ["browser.open", "https://a.test/one", "ses_a"],
  ]);
});
