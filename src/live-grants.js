import fs from "node:fs";
import net from "node:net";
import { domainGrants, networkGrants, originGrants, parseConfig } from "./config.js";

// Agentic fork: the private IPv4 LAN ranges, every port. Loopback stays with
// allowedOrigins, and link-local, metadata, and CGNAT stay denied.
const LAN_BLOCK = new net.BlockList();
for (const [network, prefix] of [
  ["10.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
])
  LAN_BLOCK.addSubnet(network, prefix, "ipv4");
export const LAN_GRANT = Object.freeze({ block: LAN_BLOCK, ports: Object.freeze([[1, 65_535]]) });

const grantsOf = (config) => [
  ...(config.allowLanAddresses ? [LAN_GRANT] : []),
  ...originGrants(config.allowedOrigins),
  ...networkGrants(config.allowedNetworks),
  ...domainGrants(config.allowedDomains),
];

// Re-reads config.json when it changes, so new grants apply to the next
// request without reloading the extension and closing every browser. A file
// that does not parse keeps the last good grants.
export const createLiveGrants = ({ config, scanner = null, log = console.error }) => {
  let stamp = null;
  let current = grantsOf(config);
  const refresh = () => {
    if (!config.configPath) return;
    let next;
    try {
      const stat = fs.statSync(config.configPath);
      next = `${stat.mtimeMs}:${stat.size}`;
    } catch {
      next = "missing";
    }
    if (next === stamp) return;
    stamp = next;
    try {
      const raw = next === "missing" ? "{}" : fs.readFileSync(config.configPath, "utf8");
      current = grantsOf(parseConfig(JSON.parse(raw)));
    } catch (error) {
      log(`Kept the previous access grants: ${error instanceof Error ? error.message : error}`);
    }
  };
  return {
    discovering: Boolean(scanner),
    async grants() {
      refresh();
      return scanner ? [...current, ...(await scanner.grants())] : current;
    },
  };
};
