"use strict";

const fs = require("fs");
const store = require("./store");
const { probeInitialize, probeRegister } = require("./probe");
const { TARGETS, openConfig, locateServers } = require("./inject");
const { findCodex } = require("./mint");

function checkConfig(name, p, serverName, failuresRef) {
  if (!fs.existsSync(p)) {
    console.log(`info - ${name}: no config at ${p}`);
    return;
  }
  let json;
  try {
    json = openConfig(p);
  } catch (e) {
    console.log(`FAIL - ${name}: ${e.message}`);
    failuresRef.n++;
    return;
  }
  const servers = locateServers(json);
  const entry = servers && servers[serverName];
  if (!entry) {
    console.log(`info - ${name}: config exists at ${p} but has no "${serverName}" server entry`);
    return;
  }
  const header = entry.headers && entry.headers.Authorization;
  if (!header) {
    console.log(`warn - ${name}: "${serverName}" entry at ${p} has no Authorization header (this is why auth fails)`);
    return;
  }
  console.log(`ok   - ${name}: "${serverName}" configured at ${p} (Authorization ${header.slice(0, 14)}...${header.slice(-4)})`);
  return header;
}

async function runDoctor(flags) {
  const failures = { n: 0 };
  let ok = true;

  // 1. Is the remote server reachable, and does it behave as expected?
  let probe;
  try {
    probe = await probeInitialize(null);
  } catch (e) {
    console.log(`warn - could not reach mcp.figma.com (${e.message}). Check your network/proxy; skipping endpoint checks.`);
    probe = null;
  }
  if (probe && probe.status === 401) {
    console.log("ok   - mcp.figma.com is reachable and rejects unauthenticated clients (expected)");
  } else if (probe) {
    console.log(`warn - mcp.figma.com probe returned HTTP ${probe.status} (expected 401)`);
  }

  // 2. Stored token state.
  const doc = store.load();
  const token = store.accessToken(doc);
  if (!doc) {
    console.log(`info - no token stored yet (${store.STORE_PATH})`);
  } else if (store.isExpired(doc)) {
    console.log(`warn - stored token EXPIRED (was valid until ${new Date(store.expiresAt(doc)).toISOString()}). Run: figma-mcp-auth refresh`);
  } else {
    console.log(`ok   - stored token valid until ${new Date(store.expiresAt(doc)).toISOString()}`);
    try {
      const live = await probeInitialize(token);
      if (live.ok) {
        console.log("ok   - initialize handshake with stored token: HTTP 200 (tools available)");
      } else {
        console.log(`FAIL - initialize with stored token: HTTP ${live.status}. Try: figma-mcp-auth refresh`);
        failures.n++;
      }
    } catch (e) {
      console.log(`warn - live handshake with stored token failed (${e.message}) — network issue, token state unknown`);
    }
  }

  // 3. Demonstrate the allow-list gate (why plain OAuth can never work here).
  try {
    const reg = await probeRegister();
    if (reg.status === 403) {
      console.log("info - direct OAuth registration is rejected (HTTP 403): Figma only accepts catalog clients (VS Code, Cursor, Claude Code, Codex, Xcode). That is the failure this tool works around.");
    } else {
      console.log(`info - registration probe returned HTTP ${reg.status} (unexpected; Figma may have changed its policy)`);
    }
  } catch (e) {
    console.log(`warn - registration probe failed (${e.message}) — skipping allow-list check`);
  }

  // 4. Agent configs.
  const serverName = flags.name || "figma";
  for (const [name, fn] of Object.entries(TARGETS)) {
    let header;
    try {
      header = checkConfig(name, fn(), serverName, failures);
    } catch (e) {
      console.log(`warn - ${name}: config check failed (${e.message})`);
      continue;
    }
    const m = header && header.match(/^Bearer (.+)$/);
    if (m) {
      try {
        const live = await probeInitialize(m[1]);
        if (live.ok) {
          console.log(`ok   - ${name}: configured token works (HTTP 200)`);
        } else {
          console.log(`FAIL - ${name}: configured token rejected (HTTP ${live.status}). Run: figma-mcp-auth refresh`);
          failures.n++;
        }
      } catch (e) {
        console.log(`warn - ${name}: live check failed (${e.message}) — network issue, config state unknown`);
      }
    }
  }

  // 5. Can we mint at all?
  const codex = findCodex();
  console.log(codex ? `ok   - Codex CLI found (${codex}) — minting available` : "info - Codex CLI not found on this machine (mint --client claude is the alternative)");

  ok = failures.n === 0;
  if (!flags.quiet) {
    console.log(ok ? "\nAll checks passed." : `\n${failures.n} check(s) failed.`);
  }
  return { ok };
}

module.exports = { runDoctor };
