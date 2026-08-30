"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");
const { MCP_URL } = require("./constants");
const store = require("./store");
const keyring = require("./keyring");

function findCodex() {
  const candidates =
    process.platform === "win32"
      ? [path.join(process.env.LOCALAPPDATA || "", "OpenAI", "Codex", "bin", "codex.exe")]
      : ["/usr/local/bin/codex", "/opt/homebrew/bin/codex", path.join(os.homedir(), ".local", "bin", "codex")];
  for (const c of candidates) {
    try {
      fs.accessSync(c);
      return c;
    } catch {
      // keep looking
    }
  }
  try {
    const out = spawnSync(process.platform === "win32" ? "where" : "which", ["codex"], { encoding: "utf8" });
    const first = (out.stdout || "").split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
    if (first && fs.existsSync(first)) return first;
  } catch {
    // fall through
  }
  return null;
}

/**
 * Mint a Figma MCP token by driving the allow-listed Codex CLI:
 *   1. create a throwaway CODEX_HOME so the user's Codex setup is untouched
 *   2. register figma as a streamable-HTTP server in that home's config.toml
 *   3. `codex mcp login figma` — opens the browser, user approves
 *   4. pull the token document out of the OS keyring and store it
 */
function mintViaCodex() {
  const codex = findCodex();
  if (!codex) {
    console.error("Codex CLI not found.");
    console.error("Install Codex (https://developers.openai.com/codex) or use: figma-mcp-auth mint --client claude");
    process.exitCode = 1;
    return null;
  }
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "figma-mcp-auth-"));
  fs.writeFileSync(path.join(home, "config.toml"), `[mcp_servers.figma]\nurl = "${MCP_URL}"\n`);

  console.log("Running `codex mcp login figma` with an isolated CODEX_HOME (your Codex setup is not touched).");
  console.log("A browser window should open — sign in to Figma and click Allow.");
  console.log("If no browser opens, copy the URL codex prints into your browser.\n");
  const res = spawnSync(codex, ["mcp", "login", "figma"], {
    env: { ...process.env, CODEX_HOME: home },
    stdio: "inherit",
  });
  try {
    fs.rmSync(home, { recursive: true, force: true });
  } catch {
    // temp dir cleanup is best-effort
  }
  if (res.status !== 0) {
    console.error(`\ncodex mcp login exited with code ${res.status} — authorization did not complete.`);
    process.exitCode = 1;
    return null;
  }

  const docs = keyring.extractFigmaTokens();
  if (!docs.length) {
    console.error("\nLogin succeeded but no Figma token was found in the OS keyring.");
    console.error("Re-run mint, and when the keychain/credential prompt appears, click Allow.");
    process.exitCode = 1;
    return null;
  }
  const prev = store.load();
  const doc = { ...docs[0], injected: (prev && prev.injected) || [] };
  store.save(doc);
  console.log(`\nToken minted and saved to ${store.STORE_PATH}`);
  console.log(`Access token expires: ${new Date(doc.expires_at).toISOString()} (typically 90 days)`);
  return doc;
}

/**
 * Claude Code is also allow-listed. Its OAuth tokens live in a plain JSON file,
 * so the flow is: add the server, authenticate inside Claude Code (/mcp), then
 * the token can be adopted from ~/.claude/.credentials.json.
 */
function claudeCredentialsPath() {
  return path.join(os.homedir(), ".claude", ".credentials.json");
}

function adoptClaudeToken() {
  try {
    const c = JSON.parse(fs.readFileSync(claudeCredentialsPath(), "utf8"));
    const entry = c.mcpOAuth && c.mcpOAuth[MCP_URL];
    if (!entry) return null;
    const access = entry.accessToken || entry.access_token;
    if (!access) return null;
    return {
      server_name: "figma",
      url: MCP_URL,
      client_id: entry.clientId || entry.client_id || null,
      token_response: {
        access_token: access,
        token_type: "bearer",
        refresh_token: entry.refreshToken || entry.refresh_token || null,
      },
      expires_at: entry.expiresAt || entry.expires_at || 0,
    };
  } catch {
    return null;
  }
}

function printClaudeInstructions() {
  console.log("Minting via Claude Code:");
  console.log(`  1. claude mcp add --transport http figma ${MCP_URL} --scope user`);
  console.log("  2. start `claude`, run /mcp, select figma -> Authenticate -> Allow access");
  console.log("  3. back here, run: figma-mcp-auth inject --client claude");
}

async function runMint(flags) {
  const client = flags.client || "codex";
  if (client === "codex") {
    const doc = mintViaCodex();
    if (doc) console.log("Next: figma-mcp-auth inject --target <zcode|claude|cursor> [--config <path>]");
    return doc;
  }
  if (client === "claude") {
    printClaudeInstructions();
    return null;
  }
  console.error(`Unknown client: ${client} (expected codex or claude)`);
  process.exitCode = 1;
  return null;
}

module.exports = { runMint, findCodex, adoptClaudeToken, claudeCredentialsPath };
