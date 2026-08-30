#!/usr/bin/env node
"use strict";

const { runDoctor } = require("../lib/doctor");
const { runMint } = require("../lib/mint");
const { runInject } = require("../lib/inject");
const { runRefresh } = require("../lib/refresh");
const { STORE_PATH } = require("../lib/constants");

const HELP = `
figma-mcp-auth — connect non-catalog MCP clients to Figma's remote MCP server

Figma's remote MCP server (https://mcp.figma.com/mcp) only accepts OAuth client
registrations from its catalog apps (VS Code, Cursor, Claude Code, Codex, Xcode).
Any other agent gets "Dynamic Client Registration rejected (HTTP 403)" and can
never complete the login on its own.

This tool works around that by minting a Figma MCP token through an allow-listed
client already on your machine (Codex CLI, or Claude Code), then injecting it
into your agent's MCP config as an "Authorization: Bearer" header. No config of
the minting client is modified — Codex runs in a throwaway home directory.

Usage:
  figma-mcp-auth doctor                Diagnose endpoint, stored token, and configs
  figma-mcp-auth mint [--client codex|claude]
                                       Mint a token (opens your browser to approve)
  figma-mcp-auth inject [--target <t>] [--config <path>] [--name <n>] [--dry-run]
                                       Write the Bearer header into an agent config
  figma-mcp-auth refresh               Exchange the refresh token for a new access token
  figma-mcp-auth all [--target <t>]    doctor + mint (if needed) + inject

Targets: zcode | claude | cursor   (or any JSON config via --config; both the
nested {"mcp":{"servers":{...}}} shape and the flat {"mcpServers":{...}} shape
are supported)

Token store: ${STORE_PATH}
`;

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const key = a.slice(2);
    const eq = key.indexOf("=");
    if (eq > -1) {
      flags[key.slice(0, eq)] = key.slice(eq + 1);
    } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
      flags[key] = argv[++i];
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

async function runAll(flags) {
  const doctor = await runDoctor({ ...flags, quiet: true });
  const doc = require("../lib/store").load();
  if (!doctor.ok || !doc || require("../lib/store").isExpired(doc)) {
    await runMint(flags);
  }
  return runInject(flags);
}

async function main() {
  const argv = process.argv.slice(2);
  const cmd = argv.find((a) => !a.startsWith("--"));
  const flags = parseFlags(argv);
  switch (cmd) {
    case "doctor":
      return runDoctor(flags);
    case "mint":
      return runMint(flags);
    case "inject":
      return runInject(flags);
    case "refresh":
      return runRefresh(flags);
    case "all":
      return runAll(flags);
    case "-h":
    case "--help":
    case "help":
    case undefined:
      console.log(HELP);
      return;
    default:
      console.error(`Unknown command: ${cmd}`);
      console.log(HELP);
      process.exitCode = 1;
  }
}

main().catch((e) => {
  console.error(e && e.message ? e.message : e);
  process.exitCode = 1;
});
