"use strict";

const fs = require("fs");
const { STORE_DIR, STORE_PATH } = require("./constants");

function load() {
  try {
    return JSON.parse(fs.readFileSync(STORE_PATH, "utf8"));
  } catch {
    return null;
  }
}

function save(doc) {
  fs.mkdirSync(STORE_DIR, { recursive: true });
  fs.writeFileSync(STORE_PATH, JSON.stringify(doc, null, 2) + "\n");
}

function accessToken(doc) {
  return (doc && doc.token_response && doc.token_response.access_token) || null;
}

function expiresAt(doc) {
  return (doc && doc.expires_at) || 0;
}

function isExpired(doc, skewMs = 60_000) {
  const t = expiresAt(doc);
  return !t || Date.now() > t - skewMs;
}

function rememberInjected(doc, configPath, name) {
  doc.injected = doc.injected || [];
  if (!doc.injected.some((e) => e.path === configPath && e.name === name)) {
    doc.injected.push({ path: configPath, name });
    save(doc);
  }
}

module.exports = { load, save, accessToken, expiresAt, isExpired, rememberInjected, STORE_PATH };
