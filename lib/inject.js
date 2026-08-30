"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { MCP_URL } = require("./constants");
const store = require("./store");
const { adoptClaudeToken } = require("./mint");

const TARGETS = {
  zcode: () => path.join(os.homedir(), ".zcode", "cli", "config.json"),
  claude: () => path.join(os.homedir(), ".claude.json"),
  cursor: () => path.join(os.homedir(), ".cursor", "mcp.json"),
};

function openConfig(p) {
  if (!fs.existsSync(p)) return null;
  try {
    return JSON.parse(fs.readFileSync(p, "utf8"));
  } catch (e) {
    throw new Error(`${p} is not valid JSON: ${e.message}`);
  }
}

/** Find the mcpServers map in either the ZCode nested shape or the flat standard shape. */
function locateServers(doc) {
  if (doc.mcp && doc.mcp.servers && typeof doc.mcp.servers === "object") return doc.mcp.servers;
  if (doc.mcpServers && typeof doc.mcpServers === "object") return doc.mcpServers;
  return null;
}

function ensureServersContainer(doc) {
  if (locateServers(doc)) return locateServers(doc);
  if (doc.mcp && typeof doc.mcp === "object") {
    doc.mcp.servers = doc.mcp.servers || {};
    return doc.mcp.servers;
  }
  doc.mcpServers = {};
  return doc.mcpServers;
}

function describeEntry(entry) {
  const header = entry && entry.headers && entry.headers.Authorization;
  return {
    exists: !!entry,
    hasToken: !!header,
    masked: header ? `${header.slice(0, 14)}...${header.slice(-4)}` : null,
  };
}

async function runInject(flags) {
  // Resolve the token: store first, then adopt from Claude's credentials file.
  let doc = store.load();
  let token = store.accessToken(doc);
  if (!token && (flags.client === "claude" || !flags.client)) {
    const adopted = adoptClaudeToken();
    if (adopted) {
      console.log("Adopting token found in Claude Code credentials (~/.claude/.credentials.json).");
      doc = { ...adopted, injected: (doc && doc.injected) || [] };
      store.save(doc);
      token = store.accessToken(doc);
    }
  }
  if (!token) {
    console.error("No Figma MCP token available. Run first: figma-mcp-auth mint");
    process.exitCode = 1;
    return { ok: false };
  }

  // Resolve the target config path.
  let cfgPath;
  if (flags.config) {
    cfgPath = path.resolve(flags.config);
  } else if (flags.target && TARGETS[flags.target]) {
    cfgPath = TARGETS[flags.target]();
  } else if (flags.target) {
    console.error(`Unknown target '${flags.target}'. Targets: ${Object.keys(TARGETS).join(", ")} or pass --config <path>.`);
    process.exitCode = 1;
    return { ok: false };
  } else {
    for (const fn of Object.values(TARGETS)) {
      const p = fn();
      if (fs.existsSync(p)) {
        cfgPath = p;
        break;
      }
    }
    if (!cfgPath) {
      console.error(`No known agent config found. Pass one explicitly: --config <path> or --target <${Object.keys(TARGETS).join("|")}>`);
      process.exitCode = 1;
      return { ok: false };
    }
  }

  const json = openConfig(cfgPath) || {};
  const servers = ensureServersContainer(json);
  const name = flags.name || "figma";
  const before = describeEntry(servers[name]);

  servers[name] = {
    ...(servers[name] || {}),
    type: (servers[name] && servers[name].type) || "http",
    url: (servers[name] && servers[name].url) || MCP_URL,
    headers: {
      ...((servers[name] && servers[name].headers) || {}),
      Authorization: `Bearer ${token}`,
    },
  };

  const dryRun = !!(flags.dryRun || flags["dry-run"]);
  if (!dryRun) {
    if (!fs.existsSync(cfgPath)) console.log(`(creating ${cfgPath})`);
    else fs.copyFileSync(cfgPath, cfgPath + ".figma-mcp-auth.bak");
    fs.writeFileSync(cfgPath, JSON.stringify(json, null, 2) + "\n");
    store.rememberInjected(doc, cfgPath, name);
  }

  const after = describeEntry(servers[name]);
  if (before.hasToken && before.masked === after.masked) {
    console.log(`${cfgPath}: "${name}" already up to date (Authorization ${after.masked}).`);
  } else {
    console.log(`${cfgPath}: ${dryRun ? "[dry-run] would update" : "updated"} "${name}" -> ${after.hasToken ? `Authorization ${after.masked}` : "(no header)"}`);
  }
  if (!dryRun) {
    console.log("Restart your agent / start a new session so the MCP server reconnects with the new header.");
  }
  return { ok: true, configPath: cfgPath, name };
}

module.exports = { runInject, TARGETS, openConfig, locateServers };
