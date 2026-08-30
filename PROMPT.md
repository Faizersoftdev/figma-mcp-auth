My agent can't authenticate to Figma's MCP server (https://mcp.figma.com/mcp).
It fails with "Dynamic Client Registration rejected (HTTP 403): Forbidden"
and/or "MCP authorization was not completed or timed out. Authorize again."

Fix it like this:
1. Clone the fix repo: git clone --depth 1 https://github.com/Faizersoftdev/figma-mcp-auth
2. Read README.md and SKILL.md in that folder fully before changing anything.
3. Follow the repo's "Step-by-step guide": run `npx figma-mcp-auth doctor`,
   then `npx figma-mcp-auth mint` (a browser will open — pause and ask me to
   sign in to Figma and click Allow), then `npx figma-mcp-auth inject` into MY
   agent's MCP config (detect which client I am; both {"mcp":{"servers":…}}
   and {"mcpServers":…} shapes are supported; use --config if unsure).
4. When done, restart me if I am the affected agent, then verify with
   `npx figma-mcp-auth doctor` and show me what changed (mask the token).

Rules: never print or store the full token outside my local config; don't
modify my Codex or Claude settings (the tool isolates them already); if any
step errors, read the error and follow the repo's Troubleshooting table
before improvising.
