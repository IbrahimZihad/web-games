import { readFile } from "node:fs/promises";

const envPath = new URL("../.env", import.meta.url);
try {
  process.loadEnvFile(envPath);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const args = new Set(process.argv.slice(2));
if (args.has("--help")) {
  console.log("Usage: node scripts/configure-cdn.mjs [--apply] [--purge]");
  console.log("Default mode validates and prints the managed Cloudflare rules without changing external state.");
  console.log("--apply merges the managed rules into the zone cache-settings entrypoint.");
  console.log("--purge purges the entire zone cache after a successful apply.");
  process.exit(0);
}

const provider = (process.env.CDN_PROVIDER || "cloudflare").trim().toLowerCase();
if (provider !== "cloudflare") {
  throw new Error(`Unsupported CDN provider: ${provider}. Supported provider: cloudflare.`);
}

const configPath = new URL("../deploy/cdn/cloudflare/cache-rules.json", import.meta.url);
const config = JSON.parse(await readFile(configPath, "utf8"));
const hostname = process.env.CDN_HOSTNAME?.trim().toLowerCase();
if (hostname && !/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname)) {
  throw new Error("CDN_HOSTNAME must be a valid DNS hostname without a scheme or path.");
}

const hostExpression = hostname ? `(http.host eq "${hostname}")` : null;
const managedRules = config.rules.map((rule) => ({
  ...rule,
  expression: hostExpression ? `${hostExpression} and (${rule.expression})` : rule.expression,
}));

if (!args.has("--apply")) {
  console.log(JSON.stringify({ provider, hostname: hostname || null, mode: "dry-run", rules: managedRules }, null, 2));
  process.exit(0);
}

const zoneId = process.env.CDN_ZONE_ID?.trim();
const token = process.env.CDN_API_TOKEN?.trim();
if (!zoneId || !token) {
  throw new Error("CDN_ZONE_ID and CDN_API_TOKEN are required for --apply. Values are read from .env or the process environment and are never printed.");
}
if (!hostname) {
  throw new Error("CDN_HOSTNAME is required for --apply so the rules cannot affect unrelated sites in the zone.");
}

const baseUrl = `https://api.cloudflare.com/client/v4/zones/${encodeURIComponent(zoneId)}`;
const headers = {
  Authorization: `Bearer ${token}`,
  "Content-Type": "application/json",
};

async function readJson(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    return {};
  }
}

function assertSuccess(response, payload, operation) {
  if (!response.ok || payload.success === false) {
    const messages = Array.isArray(payload.errors)
      ? payload.errors.map((error) => `${error.code ?? "error"}: ${error.message ?? "request failed"}`).join("; ")
      : `HTTP ${response.status}`;
    throw new Error(`Cloudflare ${operation} failed: ${messages}`);
  }
}

const entrypointUrl = `${baseUrl}/rulesets/phases/http_request_cache_settings/entrypoint`;
const existingResponse = await fetch(entrypointUrl, { headers });
let existingRules = [];
if (existingResponse.status !== 404) {
  const existingPayload = await readJson(existingResponse);
  assertSuccess(existingResponse, existingPayload, "cache-rule read");
  existingRules = existingPayload.result?.rules ?? [];
}

const managedRefs = new Set(managedRules.map((rule) => rule.ref));
const preservedRules = existingRules
  .filter((rule) => !rule.ref || !managedRefs.has(rule.ref))
  .map((rule) => Object.fromEntries(
    ["ref", "description", "expression", "action", "action_parameters", "enabled"]
      .filter((key) => rule[key] !== undefined)
      .map((key) => [key, rule[key]]),
  ));

const updateResponse = await fetch(entrypointUrl, {
  method: "PUT",
  headers,
  body: JSON.stringify({
    name: config.name,
    description: config.description,
    rules: [...managedRules, ...preservedRules],
  }),
});
const updatePayload = await readJson(updateResponse);
assertSuccess(updateResponse, updatePayload, "cache-rule update");

console.log(`Cloudflare cache rules configured for ${hostname}.`);
console.log(`Managed rules: ${managedRules.length}; preserved unmanaged rules: ${preservedRules.length}.`);

if (args.has("--purge")) {
  const purgeResponse = await fetch(`${baseUrl}/purge_cache`, {
    method: "POST",
    headers,
    body: JSON.stringify({ purge_everything: true }),
  });
  const purgePayload = await readJson(purgeResponse);
  assertSuccess(purgeResponse, purgePayload, "cache purge");
  console.log("Cloudflare zone cache purged.");
}
