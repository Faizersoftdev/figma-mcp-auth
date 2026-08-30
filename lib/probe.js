"use strict";

const { MCP_URL, REGISTER_URL } = require("./constants");

/**
 * POST an MCP `initialize` request to Figma's remote MCP server.
 * Without a token the server answers 401 (live, unauthenticated).
 * With a valid bearer token it answers 200 and starts a session.
 */
async function probeInitialize(token) {
  const res = await fetch(MCP_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "figma-mcp-auth", version: "1.0.0" },
      },
    }),
  });
  const body = (await res.text()).slice(0, 300);
  return { status: res.status, ok: res.ok, body };
}

/**
 * Attempt an RFC 7591 dynamic client registration, the way any non-catalog
 * MCP client does on first connect. Figma answers 403 Forbidden for every
 * client that is not on its catalog allow-list — that 403 is the exact
 * failure this tool works around.
 */
async function probeRegister() {
  const res = await fetch(REGISTER_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      client_name: "figma-mcp-auth diagnostic",
      redirect_uris: ["http://127.0.0.1:0/callback"],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: "mcp:connect",
    }),
  });
  const body = (await res.text()).slice(0, 200);
  return { status: res.status, ok: res.ok, body };
}

module.exports = { probeInitialize, probeRegister };
