// The dock's entry: it connects to the host, wears its theme and speaks its language, and draws the dock.
// Agentic fork: the panel is the whole rail panel, with the dock on top and the
// page's picture, drawn here, under it.
import { connectHost, type HostClient } from "@openchamber/sdk";
import { applyHostReady } from "@openchamber/sdk/ui";
import { render } from "@solidjs/web";

import { Dock } from "./dock.tsx";
import { followHostLocale } from "./locale.ts";
import { Viewer } from "./viewer.tsx";

const root = document.querySelector<HTMLElement>("#root");
const viewerRoot = document.querySelector<HTMLElement>("#viewer");
if (!root || !viewerRoot) throw new Error("Missing panel root");
const host = connectHost();
followHostLocale(host);
host.onReady((context) => applyHostReady(context, document.documentElement));

// The dock sizes itself with setHeight, which the host honours only for a page
// docked to its own surface; here that height is the dock's share of the panel.
const dockHost = new Proxy(host, {
  get(target, key) {
    if (key === "setHeight") {
      return async (height: number): Promise<void> => {
        root.style.setProperty("--dock-height", `${Math.max(24, Math.round(height))}px`);
      };
    }
    const value: unknown = Reflect.get(target, key, target);
    return typeof value === "function" ? value.bind(target) : value;
  },
}) as HostClient;

render(() => <Dock host={dockHost} root={root} />, root);
render(() => <Viewer host={host} />, viewerRoot);
