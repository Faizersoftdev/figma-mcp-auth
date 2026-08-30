"use strict";

const { TOKEN_URL } = require("./constants");
const store = require("./store");
const { runInject } = require("./inject");

/**
 * Exchange the stored refresh token for a new access token.
 *
 * NOTE: Figma's token endpoint requires the DCR client secret for refresh
 * ("Client ID and client secret are required"). The Codex CLI does not retain
 * that secret in its keyring blob, so in practice refresh only works if the
 * store happens to contain a `client_secret` (e.g. adopted from a client that
 * keeps one). Otherwise the correct move is `figma-mcp-auth mint` again —
 * access tokens last ~90 days, so this is rare.
 */
async function refreshToken(doc) {
  const tr = doc.token_response || {};
  if (!tr.refresh_token) throw new Error("Stored token has no refresh_token — run: figma-mcp-auth mint");
  if (!doc.client_id) throw new Error("Stored token has no client_id — run: figma-mcp-auth mint");

  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: tr.refresh_token,
    client_id: doc.client_id,
  });
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  if (doc.client_secret) {
    body.set("client_secret", doc.client_secret);
  }
  const res = await fetch(TOKEN_URL, { method: "POST", headers, body });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.access_token) {
    if (res.status === 400 && /secret/i.test(`${json.error || ""} ${json.error_description || ""}`)) {
      throw new Error(
        "Figma's token endpoint requires the OAuth client secret to refresh, and it is not retained by the minting client. Re-run: figma-mcp-auth mint (a fresh browser approval; tokens last ~90 days)"
      );
    }
    throw new Error(`Refresh failed (HTTP ${res.status}): ${JSON.stringify(json).slice(0, 200)}`);
  }
  doc.token_response = { ...tr, ...json };
  doc.expires_at = Date.now() + (json.expires_in || 0) * 1000;
  store.save(doc);
  return doc;
}

async function runRefresh(flags) {
  const doc = store.load();
  if (!doc) {
    console.error(`No stored token (${store.STORE_PATH}). Run: figma-mcp-auth mint`);
    process.exitCode = 1;
    return { ok: false };
  }
  try {
    const updated = await refreshToken(doc);
    console.log(`Token refreshed. New expiry: ${new Date(updated.expires_at).toISOString()}`);
    const injected = updated.injected || [];
    for (const inj of injected) {
      await runInject({ config: inj.path, name: inj.name, quiet: true });
    }
    if (injected.length) console.log(`Re-injected into ${injected.length} config file(s).`);
    return { ok: true };
  } catch (e) {
    console.error(e.message);
    if (!/figma-mcp-auth mint/.test(e.message)) {
      console.error("If refresh keeps failing (revoked token), just re-run: figma-mcp-auth mint");
    }
    process.exitCode = 1;
    return { ok: false };
  }
}

module.exports = { runRefresh, refreshToken };
