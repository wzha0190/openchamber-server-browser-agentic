// Agentic fork: the panel draws the picture itself through the service's
// /viewer/* routes, so OpenChamber never holds the page and never refuses the agent.
import assert from "node:assert/strict";
import { test } from "vite-plus/test";
import { createBrowserManager } from "../src/browser-manager.js";
import { createService, VIEWER_LEASE_MS } from "../src/service.js";

const TOKEN = "test-service-token";
const VIEWER = "viewer-0123456789abcdef";
const OTHER = "viewer-fedcba9876543210";
const chat = { directory: "/repo", sessionId: "ses_one" };

const createRuntime = () => {
  const calls = [];
  const runtime = {
    calls,
    controller: "none",
    agentActive: false,
    title: "Example",
    url: "about:blank",
    nativeSelectCompatibility: false,
    nativeSelectCompatibilityError: "",
    async perform(action, parameters) {
      calls.push(["perform", action]);
      if (action === "browser.open") runtime.url = parameters.url;
      return { action, url: runtime.url };
    },
    async surfaceFrame() {
      return {
        sequence: 1,
        bytes: Buffer.from("jpeg-bytes"),
        mime: "image/jpeg",
        width: 800,
        height: 600,
        title: runtime.title,
      };
    },
    async surfaceInput(events) {
      calls.push(["input", events.length]);
    },
    surfaceControl(controller) {
      runtime.controller = controller;
      calls.push(["control", controller]);
    },
    async surfaceResize(size) {
      calls.push(["resize", size]);
      return size;
    },
    async surfaceClipboard() {
      return "copied text";
    },
    async close() {},
    onDead: () => () => {},
    tabs: [],
    onTabsChanged: () => () => {},
  };
  return runtime;
};

const start = async ({ agentTakesControl = true } = {}) => {
  const runtimes = [];
  const manager = createBrowserManager({
    createRuntime: () => {
      const runtime = createRuntime();
      runtimes.push(runtime);
      return runtime;
    },
    agentTakesControl,
  });
  let clock = 1_000;
  let sweep = null;
  const service = createService({
    runtime: manager,
    token: TOKEN,
    port: 0,
    now: () => clock,
    setTimer: (callback) => {
      sweep = callback;
      return { unref() {} };
    },
    clearTimer: () => {},
  });
  const address = await service.listen();
  const origin = `http://${address.host}:${address.port}`;
  const call = (path, init = {}) =>
    fetch(`${origin}${path}`, {
      ...init,
      headers: { authorization: `Bearer ${TOKEN}`, ...init.headers },
    });
  const post = (path, body) =>
    call(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  return {
    manager,
    runtimes,
    service,
    call,
    post,
    advance: async (ms) => {
      clock += ms;
      sweep?.();
      await new Promise((resolve) => setTimeout(resolve, 20));
    },
  };
};

const click = { type: "pointer", action: "down", x: 10, y: 10, button: 0, buttons: 1 };
const modifiers = { alt: false, ctrl: false, meta: false, shift: false };
const clickEvents = [
  { ...click, modifiers },
  { ...click, action: "up", buttons: 0, modifiers },
];

const handbacks = (manager) => manager.state().scopes[0]?.handbacks ?? 0;

test("packs a frame with what the host's headers said, for the panel to draw", async (context) => {
  const fixture = await start();
  context.onTestFinished(() => fixture.service.close());
  await fixture.manager.perform("browser.open", { url: "https://one.test" }, undefined, chat);

  const response = await fixture.call(`/viewer/frame?after=0&wait=0&viewer=${VIEWER}`);
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  const length = bytes.readUInt32BE(0);
  const meta = JSON.parse(bytes.subarray(4, 4 + length).toString("utf8"));
  assert.deepEqual(
    { seq: meta.seq, width: meta.width, height: meta.height, mime: meta.mime },
    { seq: 1, width: 800, height: 600, mime: "image/jpeg" },
  );
  assert.equal(bytes.subarray(4 + length).toString(), "jpeg-bytes");
});

test("a person's input takes the page, the agent keeps acting, and hand-back wakes a wait", async (context) => {
  const fixture = await start();
  context.onTestFinished(() => fixture.service.close());
  await fixture.manager.perform("browser.open", { url: "https://one.test" }, undefined, chat);

  // When the panel's viewer clicks the picture, then it holds control.
  const input = await fixture.post("/viewer/input", {
    viewer: VIEWER,
    frameSeq: 0,
    events: clickEvents,
  });
  assert.equal(input.status, 204);
  assert.equal(fixture.manager.state({ viewer: VIEWER }).viewerInControl, true);

  // When the agent acts meanwhile, then nothing refuses it.
  await fixture.manager.perform("browser.open", { url: "https://two.test" }, undefined, chat);
  assert.equal(fixture.runtimes[0].url, "https://two.test");

  // When another viewer asks to hand back, then nothing changes.
  await fixture.post("/viewer/release", { viewer: OTHER });
  assert.equal(handbacks(fixture.manager), 0);

  // When the viewer in control hands back, then control returns and a waiting agent wakes.
  const released = await fixture.post("/viewer/release", { viewer: VIEWER });
  assert.equal(released.status, 200);
  assert.equal(fixture.manager.state().controller, "none");
  assert.equal(handbacks(fixture.manager), 1);
});

test("without agentTakesControl, a person's input still makes the agent wait", async (context) => {
  const fixture = await start({ agentTakesControl: false });
  context.onTestFinished(() => fixture.service.close());
  await fixture.manager.perform("browser.open", { url: "https://one.test" }, undefined, chat);
  await fixture.post("/viewer/input", { viewer: VIEWER, frameSeq: 0, events: clickEvents });
  await assert.rejects(
    fixture.manager.perform("browser.snapshot", {}, undefined, chat),
    /hand control back/i,
  );
});

test("a panel that stops asking for frames gives control back, as a closed viewer did", async (context) => {
  const fixture = await start();
  context.onTestFinished(() => fixture.service.close());
  await fixture.manager.perform("browser.open", { url: "https://one.test" }, undefined, chat);
  await fixture.post("/viewer/input", { viewer: VIEWER, frameSeq: 0, events: clickEvents });

  await fixture.advance(VIEWER_LEASE_MS - 1_000);
  assert.equal(fixture.manager.state({ viewer: VIEWER }).viewerInControl, true);

  await fixture.advance(2_000);
  assert.equal(fixture.manager.state().controller, "none");
  assert.equal(handbacks(fixture.manager), 1);
});

test("the dock acts for the panel's own viewer named in the query", async (context) => {
  const fixture = await start();
  context.onTestFinished(() => fixture.service.close());
  await fixture.manager.perform("browser.open", { url: "https://one.test" }, undefined, chat);
  await fixture.post("/viewer/input", { viewer: VIEWER, frameSeq: 0, events: clickEvents });

  const mine = await (await fixture.call(`/browser/state?viewer=${VIEWER}`)).json();
  const theirs = await (await fixture.call(`/browser/state?viewer=${OTHER}`)).json();
  assert.equal(mine.viewerInControl, true);
  assert.equal(theirs.viewerInControl, false);
});

test("refuses viewer input without a valid viewer or batch", async (context) => {
  const fixture = await start();
  context.onTestFinished(() => fixture.service.close());
  for (const body of [
    { viewer: "nope", events: clickEvents },
    { viewer: VIEWER, events: [{ type: "pointer" }] },
    { viewer: VIEWER },
  ]) {
    assert.equal((await fixture.post("/viewer/input", body)).status, 400);
  }
  assert.equal((await fixture.post("/viewer/resize", { width: 0, height: 10 })).status, 400);
});
