# Server Browser Agentic for OpenChamber

An independent fork of [Server Browser](https://github.com/JosueGalRe/openchamber-server-browser), based on upstream `v0.14.0`. OpenChamber shows this build as **Server Browser Agentic (Fork)**. See [PATCHES.md](PATCHES.md) for the fork-specific behavior and configuration.

## What this fork changes

Upstream is built for short, supervised sessions. This fork keeps browser sessions open and reachable for agents that work on long-lived pages, such as server management consoles.

| | Upstream | This fork |
|---|---|---|
| **Browser limit** | 4 chats | No limit (`maxScopes`) |
| **Idle browsers** | Closed after 5 minutes | Kept open, and never evicted to make room for another chat (`idleMinutes: 0`) |
| **Service** | Stopped after 10 unattended minutes | Kept running (`keepRunning`) |
| **Sign-ins** | Temporary per chat; project profiles opt-in | Kept per project across restarts (`projectProfiles`) |
| **Tabs after a restart** | Lost | Reopened for each chat (`restoreTabs`) |
| **LAN addresses** | Blocked until listed | `10.x`, `172.16–31.x` and `192.168.x` allowed on every port (`allowLanAddresses`) |
| **Allowlist edits** | Apply after an extension restart | Apply on the next page load |
| **Viewer** | OpenChamber's shared surface | The extension's own viewer, so OpenChamber never locks the agent out |
| **Agent control** | Waits for **Hand back to agent** | Same by default; with `"agentTakesControl": true` the agent acts while you hold the page |
| **Session picker** | Project and session ID | Chat title and project (needs the `sessions` approval) |
| **WebRTC consoles** | UDP through the proxy only, so JetKVM fails | Direct LAN UDP (`allowDirectWebRtcUdp`) |

Every default can be turned off in `config.json`. Allowing LAN addresses means any page open in the browser can reach your LAN, so set `"allowLanAddresses": false` where that matters.

A real Chrome that runs on your OpenChamber server, shared by you and your agents. The agent browses with OpenChamber's `openchamber_web` tool. You watch the same page in a panel, step in when it needs a person (a sign-in, a captcha, a tricky form), and hand it back. Cookies, sign-ins, and form values carry over. You can also open Chrome DevTools on the page.

![The Server Browser panel showing a page and Chrome DevTools side by side](docs/images/panel-devtools.png)

> **Experimental.** It works day to day but is still being checked across platforms. The [upstream releases](https://github.com/JosueGalRe/openchamber-server-browser/releases) document upstream changes and testing.

## What you can do

- **Watch the agent work**, live, in the Server Browser panel.
- **Let the agent work inside embedded pages**, such as a sign-in form from another site, with selectors that name the frame.
- **Take over at any moment** by clicking or typing in the page. The agent waits until you hand control back, and from OpenChamber 2.7.1 it can ask you for a sign-in and be woken when you hand the browser back.
- **Browse yourself** with tabs, an address bar, back, forward, reload, and phone, tablet, or desktop sizes.
- **Debug with Chrome DevTools**: Elements, Console, Network, and the rest, for the page you are looking at.
- **Keep chats apart**: every chat gets its own browser, with its own cookies and sign-ins. Or, with project profiles on, keep a project's sign-ins for its next chats.
- **Check on the browsers from Work Status**: what each one is doing, its errors, how much memory Chrome takes, and a button to close one. A chat's browser also closes when you archive or delete the chat.
- **Use it from your phone** in OpenChamber's mobile app or a phone's browser. This needs OpenChamber 2.7.1 or newer.
- **See which chats have a browser** from a mark on their row in the sidebar; clicking it opens that chat with its browser. This needs OpenChamber 2.7.1 or newer, on web and desktop.
- **Use it in English or Spanish**: it follows OpenChamber's language, and switches with it.

## Requirements

- OpenChamber 2.7.0 or newer.
- Google Chrome or Chromium installed on the machine where OpenChamber runs. That is the server, which is your own computer only if OpenChamber runs there.

## Install

1. In OpenChamber, open **Settings → Extensions → Add Extension** and enter `https://github.com/wzha0190/openchamber-server-browser-agentic.git`. The fork uses the same extension ID as upstream, so install it in place of the original rather than alongside it. Back up `config.json` before replacing an existing installation.
2. Approve its service. It is what starts Chrome on the server.
3. Under **Settings → General → OpenChamber Tools → Browser provider**, select **Server Browser Agentic (Fork)**.
4. In a chat, ask the agent to open a page. Then open **Server Browser Agentic (Fork)** from the panel rail.

To update a Git installation of this fork, use **Update** in Settings → Extensions when a new version is offered, and back up your `config.json` first if you made one. Installing upstream's URL over it replaces the fork and drops its patches.

## Using it

### Let the agent browse

Ask in a chat, for example "Open https://example.com and tell me what it says." The agent uses `openchamber_web`, and the page appears in the Server Browser panel. To start the browser yourself, open the panel and click **Open for this chat**.

### Take over and hand back

- **Taking over.** Click, type, scroll, or paste in the page and you have control; that first click also reaches the page.
- **While you hold control**, the agent's browser actions wait, unless `agentTakesControl` is on in `config.json`; then the agent keeps acting. Click **Hand back to agent**, under the toolbar, when you are done: it also wakes an agent that is waiting for you. If you close OpenChamber instead, control goes back on its own after 45 seconds.
- **Copy and paste.** Copy with Cmd/Ctrl+C or by right-clicking and choosing Copy. Double-click selects a word and triple-click a line. Paste works as usual.

### Inspect with Chrome DevTools

Click the `</>` button in the toolbar. You get the page on the left and DevTools on the right. Clicking and highlighting work on both sides. Click `</>` again to go back to the page. When the panel is narrow, maximize it, or hide the page pane from DevTools' own toolbar.

For a quick look instead, the error count inside the address bar lists the page's errors and warnings. **Browser inspector**, under **Extension pages** in the sidebar, shows the console and network requests.

### On your phone

Server Browser is a tab of the workspace panel, next to Work status, Git, and Files. **Settings → General → Workspace panel tabs** orders or hides it. Tap the page to take control. To type into the page, tap its field, then the keyboard button in the toolbar. **Browser inspector** is under **More** in the sessions list.

### Open a local development server

LAN addresses (`10.x`, `172.16–31.x`, `192.168.x`, any port) are allowed by default in this fork; set `"allowLanAddresses": false` to block them. Loopback addresses such as `localhost:3000` stay blocked until you allow them. To allow yours, create a `config.json` in the extension's installed folder; the blocked-address page shows its exact path:

```json
{
  "allowedOrigins": ["http://localhost:3000"]
}
```

Or add `"discoverDevServers": true` to allow any development server running on the server. Access changes apply to the next page load without restarting the extension. [Configuration](docs/configuration.md) covers the other options and what each one allows.

## Troubleshooting

| You see                                                                                       | What to do                                                                                                                                 |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| A page saying the address is blocked                                                          | Allow it in `config.json` as above, then restart the extension.                                                                            |
| The agent says the user controls the browser                                                  | You took control by clicking in the page. Click **Hand back to agent**, or set `"agentTakesControl": true`.                                                                    |
| The agent's `browser.tabs.open` or another `browser.*` tool fails with `browser.disconnected` | Those are OpenCode's own browser tools. Ask the agent to use `openchamber_web`.                                                            |
| The panel asks you to open the chat's browser, and the toolbar is greyed out                  | This chat has no browser yet. Click **Open for this chat** or ask the agent to open a page.                                                |
| "Chrome or Chromium was not found"                                                            | Add `"chromePath": "/path/to/chrome"` to `config.json`.                                                                                    |
| "Chrome could not start its sandbox"                                                          | In a container or as root, add `"noSandbox": true` to `config.json`. [Security](docs/security.md#chromes-sandbox) says what that gives up. |
| A dropdown (`<select>`) does not open                                                         | Chrome draws those menus outside the page. Turn on the last toolbar button, "Show native select menus".                                    |
| Copy shows a notification instead of copying                                                  | Click its **Copy** button. Your browser did not let OpenChamber write the clipboard directly.                                              |

## Good to know

- **Sign-ins persist by default.** [Project profiles](docs/configuration.md#keeping-sign-ins-per-project) retain cookie-based sign-ins across extension restarts and share them among chats in the same project. Each chat's open tabs are saved and reopened when the extension or OpenChamber restarts (`"restoreTabs": false` turns it off); live connections such as a KVM stream reconnect when the page reloads.
- **Idle browsers stay open by default.** Any number of chats can have a browser at once; set `maxScopes` in `config.json` to cap it. Set a positive `idleMinutes` to allow automatic cleanup again.
- **The browser runs on the server.** So `localhost` means the server, not your laptop.
- **Everyone with the panel sees the same browser.** It is not a privacy barrier between people sharing one OpenChamber.
- **Sites see regular Chrome.** That is what lets Google sign-in work, and it also means sites cannot tell that an agent may be driving.
- **Your clicks can stop blocking the agent.** By default the page is yours until you press **Hand back to agent**. Set `"agentTakesControl": true` in `config.json` and agent actions run while you hold it. This fork draws the page in its own panel instead of OpenChamber's shared surface, so OpenChamber itself never refuses the agent either.

## More

- [How it works](docs/how-it-works.md): agent actions, tabs, sizes, DevTools, and lifetimes in detail.
- [Configuration](docs/configuration.md): allowing local servers and networks, discovery, a custom Chrome, extensions, and kept sign-ins.
- [Security](docs/security.md): what the extension isolates and what it trusts.
- [Parity and roadmap](docs/parity.md): how this compares with the original Server Browser in [OpenChamber PR #3425](https://github.com/openchamber/openchamber/pull/3425), and what remains.
- [Development](docs/development.md): building, testing, releasing, and what has been validated.

## License

Adapted from OpenChamber under the MIT license. See [LICENSE](LICENSE), [NOTICE](NOTICE), and [THIRD_PARTY_LICENSES](THIRD_PARTY_LICENSES).
