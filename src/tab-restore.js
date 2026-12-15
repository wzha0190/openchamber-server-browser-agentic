import fs from "node:fs";
import path from "node:path";

// Agentic fork: each chat's open tabs are written to the service's data folder
// and opened again when the service starts, so reloading the extension or
// restarting OpenChamber does not close everything. Sign-ins come back through
// project profiles; page state such as a live KVM stream starts over.
const FILE = "open-tabs.json";
const SAVE_EVERY_MS = 3_000;
const MAX_TABS = 12;

const restorable = (url) => {
  try {
    const { protocol } = new URL(url);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
};

export const snapshotTabs = (state) =>
  state.scopes
    .map((scope) => ({
      directory: scope.directory,
      sessionId: scope.sessionId,
      // The active tab first, so it is the one the chat shows again.
      tabs: [...(scope.tabs ?? [])]
        .sort((a, b) => Number(b.active) - Number(a.active))
        .map((tab) => tab.url)
        .filter(restorable)
        .slice(0, MAX_TABS),
    }))
    .filter((scope) => scope.tabs.length > 0);

export const createTabRestore = ({
  runtime,
  dataDir,
  log = console.error,
  setTimer = setInterval,
  clearTimer = clearInterval,
}) => {
  const file =
    typeof dataDir === "string" && path.isAbsolute(dataDir) ? path.join(dataDir, FILE) : null;
  let written = null;
  let timer = null;
  let stopped = false;

  const save = () => {
    if (!file || stopped) return;
    const text = JSON.stringify({ version: 1, scopes: snapshotTabs(runtime.state()) });
    if (text === written) return;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
      const temporary = `${file}.${process.pid}.tmp`;
      fs.writeFileSync(temporary, text, { mode: 0o600 });
      fs.renameSync(temporary, file);
      written = text;
    } catch (error) {
      log(`Could not save open tabs: ${error instanceof Error ? error.message : error}`);
    }
  };

  const read = () => {
    if (!file) return [];
    try {
      const value = JSON.parse(fs.readFileSync(file, "utf8"));
      return Array.isArray(value?.scopes) ? value.scopes : [];
    } catch {
      return [];
    }
  };

  return {
    // Opens the saved tabs one at a time, then starts saving. A tab that fails
    // to open is skipped. Saving starts only afterwards, so a restore cut short
    // does not overwrite the list with fewer tabs.
    async restore() {
      const saved = read();
      for (const scope of saved) {
        if (stopped) return;
        const context = { directory: scope.directory, sessionId: scope.sessionId };
        if (typeof context.directory !== "string" || typeof context.sessionId !== "string")
          continue;
        const urls = Array.isArray(scope.tabs)
          ? scope.tabs.filter(restorable).slice(0, MAX_TABS)
          : [];
        // The first lands in the new browser's blank tab, so the tab that was
        // active is the one shown again; the rest open behind it.
        for (const url of urls) {
          if (stopped) return;
          try {
            await runtime.perform("browser.open", { url }, AbortSignal.timeout(40_000), context);
          } catch (error) {
            log(`Could not reopen a saved tab: ${error instanceof Error ? error.message : error}`);
          }
        }
      }
    },
    start() {
      if (!file || timer) return;
      timer = setTimer(save, SAVE_EVERY_MS);
      timer?.unref?.();
    },
    // Called before the browsers close, so the list still holds them.
    stop() {
      save();
      stopped = true;
      if (timer) clearTimer(timer);
      timer = null;
    },
    save,
  };
};
