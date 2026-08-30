---
name: figma-mcp-auth
description: Fix "Dynamic Client Registration rejected (HTTP 403)" / "MCP authorization was not completed" when a non-catalog MCP client (ZCode, Windsurf, Trae, custom agents, anything not VS Code/Cursor/Claude Code/Codex/Xcode) tries to authenticate against Figma's remote MCP server (mcp.figma.com/mcp). Mints a token via the allow-listed Codex CLI and injects it as a Bearer header. Use whenever Figma MCP auth fails with 401/403 in a client that is not in Figma's catalog.
---

# Figma MCP auth for non-catalog clients

## The problem

Figma's remote MCP server (`https://mcp.figma.com/mcp`) is OAuth-only and rejects
RFC 7591 dynamic client registration from every client not on its catalog
(VS Code, Cursor, Claude Code, Codex, Xcode). Symptoms:

- Settings shows the server failed with `Dynamic Client Registration rejected (HTTP 403): Forbidden`
- or `MCP authorization was not completed or timed out. Authorize again.` in a loop
- clicking the client's Authorize/Login button always fails, deterministically
- PATs / `X-Figma-Token` headers do NOT work on the remote server (OAuth only)

This is not fixable by retrying, changing config fields, or payloads — the
allow-list is server-side.

## The fix (automated)

Mint a token through an allow-listed client that IS accepted (Codex CLI), then
inject it into the failing client's config as a Bearer header:

```bash
npx figma-mcp-auth all                # doctor + mint + inject (auto-detects config)
```

Or step by step:

```bash
npx figma-mcp-auth doctor             # diagnose: endpoint, stored token, agent configs
npx figma-mcp-auth mint               # runs codex mcp login in a throwaway home; user approves in browser
npx figma-mcp-auth inject --target zcode --config ~/.zcode/cli/config.json --name figma
npx figma-mcp-auth refresh            # later, when the 90-day token expires
```

- `mint` requires the Codex CLI on the machine (or `--client claude` after
  authenticating figma inside Claude Code via `/mcp`). The user's own Codex/Claude
  setup is never modified (Codex runs with an isolated `CODEX_HOME`).
- `inject` supports `{"mcp":{"servers":{...}}}` (ZCode) and `{"mcpServers":{...}}`
  (Claude Code, Cursor, .mcp.json) shapes. It backs up the file to
  `<path>.figma-mcp-auth.bak` before writing.
- Token store: `~/.figma-mcp-auth/token.json` (keeps `injected: [{path,name}]`).
- The access token lives ~90 days (`expires_in: 7776000`). `refresh` only works
  when a `client_secret` is present in the store — Figma's token endpoint
  requires it for refresh and the minting client doesn't retain it, so the
  practical renewal is `npx figma-mcp-auth mint` again (one browser click, ~once
  per 90 days).

## Manual fallback (no npx, do it by hand)

1. Verify the gate (optional): `POST https://api.figma.com/v1/oauth/mcp/register`
   with any RFC 7591 body → 403 Forbidden confirms the allow-list.
2. Create a temp dir with `config.toml`:
   ```toml
   [mcp_servers.figma]
   url = "https://mcp.figma.com/mcp"
   ```
3. `CODEX_HOME=<tempdir> codex mcp login figma` → approve in browser.
4. Read the token from the OS keyring — account `Codex MCP Credentials`,
   service `figma|<client_id>`. The blob is a JSON doc:
   `{ server_name, url, client_id, token_response: { access_token, refresh_token, expires_in }, expires_at }`
   - Windows: PowerShell `CredEnumerate 'figma|*'`; blob is **UTF-16LE** encoded.
   - macOS: `security find-generic-password -s 'figma|<id>' -a 'Codex MCP Credentials' -w`
   - Linux: `secret-tool search account 'Codex MCP Credentials'` (best effort)
5. Put `"headers": { "Authorization": "Bearer <access_token>" }` on the figma
   entry of the failing client's MCP config (HTTP transport). Restart the client.

## Notes and gotchas

- Sign in to Figma with the account that owns the files the agent should see.
- If the client has its own OAuth machinery (like ZCode's Settings → MCP
  "Authorize again"), leave it broken — a config `Authorization` header takes
  precedence because the server never returns a 401 challenge.
- Do NOT put the token in any file that gets committed; it is an account credential.
- If refresh ever fails (revoked), just re-run `mint` — it is a fresh 90-day token.
- Unofficial tool; not affiliated with Figma. Uses the user's own account with
  explicit browser approval.
