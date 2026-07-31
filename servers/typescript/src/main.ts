#!/usr/bin/env node
import { StarfishServer } from "./starfish_server.js";
import { defaultConfig } from "./config.js";

const config = defaultConfig();

const portIdx = process.argv.indexOf("--port");
if (portIdx !== -1 && process.argv[portIdx + 1]) {
  config.port = parseInt(process.argv[portIdx + 1], 10);
}

// A management key enables the control plane (§26). Supply it via --mgmt-key or
// the STARFISH_MGMT_KEY env var; without one, only the data plane is exposed.
const mgmtKeyIdx = process.argv.indexOf("--mgmt-key");
if (mgmtKeyIdx !== -1 && process.argv[mgmtKeyIdx + 1]) {
  config.managementKey = process.argv[mgmtKeyIdx + 1];
} else if (process.env.STARFISH_MGMT_KEY) {
  config.managementKey = process.env.STARFISH_MGMT_KEY;
}

const server = new StarfishServer(config);
server.start();
