# figma-mcp-auth

**Connect any MCP client to Figma's remote MCP server — even clients Figma doesn't officially support.**

```
npx figma-mcp-auth all
```

## The problem

Figma's remote MCP server (`https://mcp.figma.com/mcp`) is OAuth-only, and its
OAuth server rejects [RFC 7591 dynamic client registration](https://datatracker.ietf.org/doc/html/rfc7591)
from every client that isn't on Figma's catalog:

> *Only clients listed in the Figma MCP Catalog like VS Code, Cursor, or Claude Code can connect.*
> — [Figma docs](https://developers.figma.com/docs/figma-mcp-server/remote-server-installation/)

If your agent isn't in that list (ZCode, Windsurf, Trae, Cline, a home-grown
agent, anything new), its login fails deterministically:

```
Dynamic Client Registration rejected (HTTP 403): Forbidden
MCP authorization was not completed or timed out. Authorize again.
```

Personal access tokens don't help either — Figma's remote server accepts
**OAuth only** (no `X-Figma-Token` header, no PATs).

## The fix

This tool mints a Figma MCP token **through a client Figma does accept** (the
Codex CLI, or Claude Code), then injects it into your agent's MCP config as a
static `Authorization: Bearer` header. Figma's server is perfectly happy serving
tools to any client that presents a valid token — it just won't *register*
unknown clients.

```
┌─────────────┐  codex mcp login (allow-listed)   ┌────────────┐
│ codex CLI   │ ──── browser → you click Allow ──▶│   Figma    │
│ (isolated   │ ◀── token stored in OS keyring ───│  OAuth     │
│  home)      │                                   └────────────┘
└──────┬──────┘
       │ figma-mcp-auth reads the keyring
       ▼
┌─────────────┐  Authorization: Bearer figu_…     ┌────────────┐
│ your agent  │ ◀── HTTP 200, tools available ───▶│   Figma    │
└─────────────┘                                   │ MCP server │
                                                  └────────────┘
```

What it does **not** do: touch your existing Codex or Claude setup (Codex runs
in a throwaway `CODEX_HOME`), send your token anywhere except api.figma.com /
mcp.figma.com, or store it anywhere but `~/.figma-mcp-auth/token.json` and the
agent configs you explicitly inject into.

---

## Step-by-step guide (manual)

Do these in order. Total time: about 3 minutes.

### 0. Prerequisites

| Need | Check | Get it |
|---|---|---|
| Node ≥ 18 | `node --version` | [nodejs.org](https://nodejs.org) |
| Codex CLI (for the mint step) | `codex --version` | [Developers → Codex](https://developers.openai.com/codex) — or skip via Claude Code, see step 3c |
| A Figma account with your design files | — | [figma.com](https://figma.com) |

> No Codex and no Claude Code? Any machine with neither can't mint — the token
> has to come through an allow-listed client. Install one of them once.

### 1. Diagnose (optional but recommended)

```bash
npx figma-mcp-auth doctor
```

You should see the 401 endpoint check, the 403 registration explanation, and
the state of every known agent config. This confirms you have the problem this
tool fixes (if registration shows some other status, this tool is not the fix).

### 2. Mint the token (one browser click)

```bash
npx figma-mcp-auth mint
```

What happens:

1. The tool runs `codex mcp login figma` inside a **throwaway** CODEX home —
   your existing Codex install and settings are not touched.
2. A browser window opens at a `figma.com/oauth/mcp` page.
   **Sign in to Figma with the account that owns the files you want the agent
   to see**, then click **Allow**.
3. The tool catches the callback, reads the token from your OS keyring, and
   saves it to `~/.figma-mcp-auth/token.json`.

Success looks like: `Token minted and saved … Access token expires: <date ~90 days out>`.

<details>
<summary>No Codex CLI? Use Claude Code instead (step 2 alternative)</summary>

```bash
claude mcp add --transport http figma https://mcp.figma.com/mcp --scope user
```
Start `claude`, run `/mcp`, select **figma → Authenticate → Allow access**,
quit Claude, then run `npx figma-mcp-auth inject --client claude` — the tool
adopts the token straight from Claude's credentials file.

</details>

### 3. Inject into your agent's config

```bash
npx figma-mcp-auth inject --target zcode    # ~/.zcode/cli/config.json
npx figma-mcp-auth inject --target claude   # ~/.claude.json
npx figma-mcp-auth inject --target cursor   # ~/.cursor/mcp.json
npx figma-mcp-auth inject --config path/to/any-mcp-config.json
```

- Omitting `--target`/`--config` auto-detects the first known config on disk.
- Both config shapes are handled: nested `{"mcp":{"servers":{…}}}` (ZCode) and
  flat `{"mcpServers":{…}}` (Claude Code, Cursor, `.mcp.json`).
- The tool backs your file up to `<path>.figma-mcp-auth.bak` before writing.
- Add `--dry-run` to preview, `--name figma` to use a different server key.

### 4. Restart and verify

Restart your agent completely (MCP servers connect at session start), then:

```bash
npx figma-mcp-auth doctor
```

Expected: `ok - <your-agent>: "figma" configured … (HTTP 200)` — and the Figma
tools (get code, get screenshot, get metadata, …) available inside the agent.

### 5. Renewal (about every 90 days)

Figma's MCP access tokens expire after ~90 days. When tools start failing:

```bash
npx figma-mcp-auth mint      # one browser click again
npx figma-mcp-auth inject --target <your-target>
```

(`refresh` only works if a `client_secret` is present in the store — Figma
requires it for refresh and the minting client doesn't retain it, so re-minting
is the reliable path. The tool tells you this itself when you try.)

### Troubleshooting

| Symptom | Fix |
|---|---|
| `mint` says Codex CLI not found | Install Codex, or use the Claude Code alternative above |
| Browser didn't open | Copy the URL `codex mcp login` prints into your browser manually |
| Keyring read fails on macOS | Re-run mint; click **Always Allow** on the keychain prompt |
| Still 401 after inject | You restarted the agent? MCP servers only connect at session start |
| Figma tools missing after restart | Check the agent's MCP settings page shows the `figma` server enabled/connected |

---

## Copy-paste prompt for any agent

Give this to any coding agent (it works even if that agent is the one with the
broken Figma connection). Also available as [`PROMPT.md`](./PROMPT.md):

```text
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
```

---

## Usage reference

| Command | What it does |
|---|---|
| `figma-mcp-auth doctor` | Checks the endpoint, the stored token (live handshake), the DCR allow-list gate, and every known agent config |
| `figma-mcp-auth mint` | Runs `codex mcp login figma` in an isolated home; you approve in the browser; token lands in `~/.figma-mcp-auth/token.json` |
| `figma-mcp-auth inject` | Writes the `Authorization` header into an agent config (`--target`, `--config`, `--name`, `--dry-run`) |
| `figma-mcp-auth refresh` | Attempts a refresh-token exchange (needs a `client_secret` in the store; otherwise tells you to re-mint) |
| `figma-mcp-auth all` | doctor → mint (only if needed) → inject |

Token store: `~/.figma-mcp-auth/token.json` — it also remembers every config
`inject` touched (`injected: [{path,name}]`).

## Requirements

- Node ≥ 18
- For `mint`: the [Codex CLI](https://developers.openai.com/codex) (Windows,
  macOS, Linux) — or Claude Code as the alternative minter
- A Figma account, and one click of **Allow** in the browser

## Known limits

- `mint` reads the token from the OS keyring where Codex stores it:
  Windows Credential Manager (works headlessly), macOS Keychain (`security`
  may show one permission prompt), Linux via `secret-tool` (best effort).
- Keyring layouts are reverse-engineered from the Codex CLI's behavior as of
  its 0.13x releases; if a future Codex version changes storage, `mint` will
  tell you and the manual steps in [SKILL.md](./SKILL.md) still apply.
- Figma could change its allow-list policy at any time; `doctor` will show it.

## For agent authors: the SKILL.md

This package ships [`SKILL.md`](./SKILL.md) — a drop-in skill file (frontmatter +
procedure) that teaches any agent how to diagnose and fix this exact failure,
including the fully manual fallback. Copy it into your agent's skills directory
(e.g. `~/.agents/skills/figma-mcp-auth/SKILL.md`, `~/.claude/skills/`, …) or
just let the agent run `npx figma-mcp-auth doctor` and read its output.

## Development

```bash
git clone https://github.com/Faizersoftdev/figma-mcp-auth
cd figma-mcp-auth
node bin/figma-mcp-auth.js doctor      # run without installing
npm link                               # or: npm i -g .
npm version patch && npm publish       # release
```

## License

MIT. Unofficial community tool — not affiliated with or endorsed by Figma.
Use with your own Figma account; the browser approval is always yours to give.
