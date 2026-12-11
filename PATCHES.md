# Local patches

An independent fork of [JosueGalRe/openchamber-server-browser](https://github.com/JosueGalRe/openchamber-server-browser), now based on upstream `v0.14.0`. The fork uses its own version with an `-agentic.N` suffix on the next patch version (`0.14.1-agentic.1`), so it sorts above the upstream release it is based on and OpenChamber can tell the two apart.

The patches are small and sit on top of upstream's files; everything else is upstream.

## agentTakesControl

```json
{ "agentTakesControl": true }
```

By default a viewer who clicks the picture holds it, and every agent action is refused with "The user controls the browser. Wait for them to hand control back." until they press **Hand back to agent**. With `agentTakesControl` true, agent actions run anyway, so a click stops blocking the agent and simply acts on the page.

This removes the extension's own guard only. OpenChamber hosts that check the shared-surface lease themselves before calling the provider still refuse while the user holds control.

Changed in `src/config.js`, `src/main.js`, `src/browser-manager.js`, `src/browser-runtime.js`, with tests in `test/config.test.js` and `test/browser-manager.test.js`.

## idleMinutes 0 and keepRunning

```json
{ "idleMinutes": 0 }
```

Upstream (since `v0.12`) takes `idleMinutes` from 1 to 1440. The fork also accepts `0`, which never expires a chat's browser, so a sign-in survives as long as the service process lives. The manifest declares `service.keepRunning`, so OpenChamber does not stop the unattended provider after ten minutes, which would close every browser. Upstream's `projectProfiles` is the other way to keep sign-ins, across restarts too.

Changed in `src/config.js`, `src/main.js`, `src/browser-manager.js` and `package.json`, with tests.

## allowDirectWebRtcUdp

```json
{ "allowDirectWebRtcUdp": true }
```

Starts Chrome with `--webrtc-ip-handling-policy=default_public_interface_only` instead of `disable_non_proxied_udp`, so WebRTC consoles (JetKVM) can use UDP directly. That traffic bypasses the egress policy.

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
