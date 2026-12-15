# Local patches

An independent fork of [JosueGalRe/openchamber-server-browser](https://github.com/JosueGalRe/openchamber-server-browser), now based on upstream `v0.14.0`. The fork uses its own version with an `-agentic.N` suffix on the next patch version (`0.14.1-agentic.N`), so it sorts above the upstream release it is based on and OpenChamber can tell the two apart.

The patches are small and sit on top of upstream's files; everything else is upstream.

## agentTakesControl

```json
{ "agentTakesControl": true }
```

By default a viewer who clicks the picture holds it, and every agent action is refused with "The user controls the browser. Wait for them to hand control back." until they press **Hand back to agent**. With `agentTakesControl` true, agent actions run anyway, so a click stops blocking the agent and simply acts on the page.

On its own this removes only the extension's guard: with `service.surface`, OpenChamber holds the picture for the person and refuses the agent's actions before they reach the extension. The own viewer below removes that too.

Changed in `src/config.js`, `src/main.js`, `src/browser-manager.js`, `src/browser-runtime.js`, with tests in `test/config.test.js` and `test/browser-manager.test.js`.

## Own viewer

The manifest drops `service.surface` (and `panel.dock` and `panel.size`, which only go with it). The panel draws the page itself: `src/frames/viewer.tsx` puts a canvas under the dock and talks to the service through the host's `serviceRequest`:

| Route                                 | What it does                                                                                                                                   |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /viewer/frame?after&wait&viewer` | Long poll (up to 10 s) for the next frame, as JSON: `seq`, `width`, `height`, `mime`, `title`, `agentActive`, and the JPEG in base64 as `data` |
| `POST /viewer/input`                  | `{ viewer, frameSeq, events }`, the host's `SurfaceInputEvent`s; the first click, key, wheel or paste takes control for that viewer            |
| `POST /viewer/release`                | `{ viewer }`: **Hand back to agent**, which counts a handback and wakes a `server-browser/handback` wait                                       |
| `POST /viewer/resize`                 | `{ width, height }` in device pixels                                                                                                           |
| `GET /viewer/clipboard`               | What Cmd/Ctrl+C copied, which the panel writes with `host.writeClipboard`                                                                      |

Every dock request carries `viewer` and `frameSeq` in its query, standing in for the headers the host set for its own viewer. A panel that stops polling for 45 s (`VIEWER_LEASE_MS`) gives control back, as a closed host viewer did.

OpenChamber keeps no surface session for the extension, so its guard (`userControls` in the host's browser-control provider) is always false and never refuses the agent. With `agentTakesControl`, the agent acts while a person holds the page; without it the extension's own guard makes the agent wait until **Hand back to agent**, as upstream does. Frames travel as text because OpenChamber 2.8 has no byte-level `serviceRequest` yet (`features.serviceBytes` arrives later). Touch: a tap clicks and a drag scrolls; typing on a phone goes through the dock's keyboard button as before.

Changed in `package.json`, `panel/index.html`, `src/service.js`, `src/frames/dock-main.tsx`, `src/frames/dock.tsx`, `src/frames/service.ts`, the new `src/frames/viewer.tsx` and `src/frames/viewer-bridge.ts`, and the messages, with tests in `test/viewer.test.js` and `src/frames/frames.test.tsx`.

## Persistent browsing defaults

```json
{ "idleMinutes": 0, "projectProfiles": true }
```

These are the fork defaults. A browser stays open while idle and cannot be evicted to make room for another chat; the scope limit still applies. `service.keepRunning` keeps the unattended provider up. The upstream `projectProfiles` feature retains sign-ins across restarts, shared by the project's chats, without restoring tabs. Set `projectProfiles: false` for temporary per-chat profiles, or a positive `idleMinutes` for automatic cleanup.

Changed in `src/config.js`, `src/main.js`, `src/browser-manager.js` and `package.json`, with tests.

## LAN access, live grants and tab restore

`allowLanAddresses` (default true) allows every private IPv4 LAN range on every port. Access grants are reread from `config.json` on each request (`src/live-grants.js`), so adding an address needs no reload. `restoreTabs` (default true) saves each chat's open tabs and reopens them when the service starts (`src/tab-restore.js`). Tests in `test/live-grants.test.js` and `test/tab-restore.test.js`.

## Chat titles in the session picker

The dock names each browser by its chat's title and project (`Deploy console · server-rack`) instead of the session ID. It reads titles through the `sessions` approval (`onProjects` and `onSessions`), so updating to `0.15.0-agentic.2` asks to approve it. Without the approval, or for a chat the host has not loaded, the picker falls back to the project and session ID. Changed in `src/frames/dock.tsx` and `package.json`, with a test in `src/frames/frames.test.tsx`.

## allowDirectWebRtcUdp

```json
{ "allowDirectWebRtcUdp": true }
```

On by default. Starts Chrome with `--webrtc-ip-handling-policy=default_public_and_private_interfaces` instead of `disable_non_proxied_udp`, so LAN WebRTC consoles (JetKVM) get a host candidate and can use UDP directly. (`default_public_interface_only` gathered no candidates on a LAN-only server.) That traffic bypasses the egress policy; set `false` to turn it off.

Changed in `src/config.js`, `src/browser-runtime.js`, `src/chrome-process.js` and `src/project-profiles.js`.

## Updating from upstream

The installed copy is `/srv/openchamber/data/extensions/server-browser`. Its `origin` is this repository, so OpenChamber's **Update** follows the fork; upstream is the remote `upstream`. Installing upstream's URL in Settings replaces the fork and loses its patches, as happened on 2026-12-05.

```bash
git fetch upstream --tags
git merge upstream/main          # resolve: take upstream, re-apply the patches above
corepack pnpm install --frozen-lockfile
corepack pnpm ready              # check, build (service/main.js and panel/*.js are build artifacts), test
git push origin main
```

Bump the version to the next `X.Y.(Z+1)-agentic.1`, then **Update** the extension in OpenChamber's Settings (or `git pull` in the installed copy and restart it).
