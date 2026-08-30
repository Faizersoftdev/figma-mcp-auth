"use strict";

const { execFileSync } = require("child_process");
const { MCP_URL, KEYRING_ACCOUNT, KEYRING_SERVICE_PREFIX } = require("./constants");

/**
 * Extract Figma MCP token blobs that the Codex CLI stores in the OS keyring
 * after `codex mcp login <name>` succeeds.
 *
 * Layout per platform:
 *  - Windows: Credential Manager, target "figma|<client_id>.Codex MCP Credentials",
 *             blob is the JSON document encoded UTF-16LE.
 *  - macOS:   login keychain generic password, service "figma|<client_id>",
 *             account "Codex MCP Credentials", data is the JSON document (UTF-8).
 *  - Linux:   Secret Service (GNOME Keyring/KWallet), best-effort via secret-tool.
 *
 * Returns an array of parsed token documents (may be empty).
 */
function extractFigmaTokens() {
  switch (process.platform) {
    case "win32":
      return safe(readWindows);
    case "darwin":
      return safe(readMacOS);
    case "linux":
      return safe(readLinux);
    default:
      return [];
  }
}

function safe(fn) {
  try {
    return fn().filter(Boolean).filter((d) => d.url === MCP_URL && d.token_response && d.token_response.access_token);
  } catch (err) {
    console.error(`keyring read failed: ${err && err.message ? err.message : err}`);
    return [];
  }
}

/* ------------------------------ Windows ------------------------------ */

// CredEnumerate "figma|*" then dump each blob as UTF-16LE text, one JSON doc per line.
const PS_SCRIPT = `
$src = @'
using System;
using System.Runtime.InteropServices;
public class CM {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public struct CRED {
    public int Flags;
    public int Type;
    public string TargetName;
    public string Comment;
    public System.Runtime.InteropServices.ComTypes.FILETIME LastWritten;
    public int CredentialBlobSize;
    public IntPtr CredentialBlob;
    public int Persist;
    public int AttributeCount;
    public IntPtr Attributes;
    public string TargetAlias;
    public string UserName;
  }
  [DllImport("advapi32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool CredEnumerate(string filter, int flag, out int count, out IntPtr p);
  [DllImport("advapi32.dll")]
  public static extern void CredFree(IntPtr b);
}
'@
Add-Type -TypeDefinition $src
[IntPtr]$p = [IntPtr]::Zero
[int]$n = 0
if (-not [CM]::CredEnumerate('${KEYRING_SERVICE_PREFIX}*', 0, [ref]$n, [ref]$p)) { exit 1 }
$ptrSize = [Runtime.InteropServices.Marshal]::SizeOf([type][IntPtr])
for ($i = 0; $i -lt $n; $i++) {
  $ip = [Runtime.InteropServices.Marshal]::ReadIntPtr($p, $ptrSize * $i)
  $c = [Runtime.InteropServices.Marshal]::PtrToStructure($ip, [type][CM+CRED])
  if ($c.CredentialBlobSize -le 0) { continue }
  $b = New-Object byte[] $c.CredentialBlobSize
  [Runtime.InteropServices.Marshal]::Copy($c.CredentialBlob, $b, 0, $c.CredentialBlobSize)
  $t = [Text.Encoding]::Unicode.GetString($b)
  if ($t.TrimStart().StartsWith('{')) { Write-Output $t }
}
`;

function readWindows() {
  const encoded = Buffer.from(PS_SCRIPT.replace("${KEYRING_SERVICE_PREFIX}", KEYRING_SERVICE_PREFIX), "utf16le").toString("base64");
  const out = execFileSync(
    "powershell.exe",
    ["-NoProfile", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
    { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
  );
  return out
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    });
}

/* -------------------------------- macOS -------------------------------- */

function readMacOS() {
  // Enumerate keychain items metadata (no prompts), find services that look
  // like figma|<client_id>, then read the matching password (may prompt once).
  let dump = "";
  try {
    dump = execFileSync("security", ["dump-keychain"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  } catch {
    return [];
  }
  const services = new Set();
  const lines = dump.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/"svce"<blob>="([^"]*)"/);
    if (m && m[1].startsWith(KEYRING_SERVICE_PREFIX)) {
      // Confirm the account on the next attribute lines when possible.
      const near = lines.slice(i, i + 6).join("\n");
      if (near.includes(KEYRING_ACCOUNT) || true) services.add(m[1]);
    }
  }
  const docs = [];
  for (const svc of services) {
    try {
      const out = execFileSync(
        "security",
        ["find-generic-password", "-s", svc, "-a", KEYRING_ACCOUNT, "-w"],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }
      );
      docs.push(parseMacBlob(out));
    } catch {
      // User declined the keychain prompt, or item mismatch — skip.
    }
  }
  return docs;
}

function parseMacBlob(raw) {
  const text = raw.trim();
  try {
    return JSON.parse(text);
  } catch {}
  // `security -w` prints binary blobs as hex pairs — decode and retry.
  const hex = text.replace(/[^0-9a-fA-F]/g, "");
  if (hex.length % 2 === 0) {
    try {
      return JSON.parse(Buffer.from(hex, "hex").toString("utf8"));
    } catch {}
  }
  return null;
}

/* -------------------------------- Linux -------------------------------- */

function readLinux() {
  if (!hasBinary("secret-tool")) {
    console.error("secret-tool not found. Install libsecret-tools, or extract the token manually (see SKILL.md).");
    return [];
  }
  for (const args of [
    ["search", "--all", "account", KEYRING_ACCOUNT],
    ["search", "--all", "service", `${KEYRING_SERVICE_PREFIX}`],
    ["search", "--all", "xdg:schema", "org.gnome.keyring.NetworkPassword"],
  ]) {
    try {
      const out = execFileSync("secret-tool", args, { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
      const docs = (out.match(/\{[\s\S]*?\}/g) || [])
        .map((b) => {
          try {
            return JSON.parse(b);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
      if (docs.length) return docs;
    } catch {
      // try next query shape
    }
  }
  return [];
}

function hasBinary(name) {
  try {
    execFileSync("which", [name], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

module.exports = { extractFigmaTokens };
