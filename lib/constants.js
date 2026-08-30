"use strict";

const os = require("os");
const path = require("path");

const MCP_URL = "https://mcp.figma.com/mcp";
const AUTHORIZE_URL = "https://www.figma.com/oauth/mcp";
const TOKEN_URL = "https://api.figma.com/v1/oauth/token";
const REGISTER_URL = "https://api.figma.com/v1/oauth/mcp/register";
const PROTECTED_RESOURCE_URL = "https://mcp.figma.com/.well-known/oauth-protected-resource";
const SCOPE = "mcp:connect";

// Keyring blob layout written by the Codex CLI's MCP OAuth store:
// { server_name, url, client_id, token_response: { access_token, token_type, expires_in, refresh_token }, expires_at }
const KEYRING_ACCOUNT = "Codex MCP Credentials";
const KEYRING_SERVICE_PREFIX = "figma|";

const STORE_DIR = path.join(os.homedir(), ".figma-mcp-auth");
const STORE_PATH = path.join(STORE_DIR, "token.json");

module.exports = {
  MCP_URL,
  AUTHORIZE_URL,
  TOKEN_URL,
  REGISTER_URL,
  PROTECTED_RESOURCE_URL,
  SCOPE,
  KEYRING_ACCOUNT,
  KEYRING_SERVICE_PREFIX,
  STORE_DIR,
  STORE_PATH,
};
