const envPath = new URL("../.env", import.meta.url);
try {
  process.loadEnvFile(envPath);
} catch (error) {
  if (error?.code !== "ENOENT") throw error;
}

const baseUrl = (process.env.CDN_BASE_URL || "").trim().replace(/\/$/, "");
if (!baseUrl) {
  throw new Error("CDN_BASE_URL is required, for example https://games.example.com.");
}

const parsedBaseUrl = new URL(baseUrl);
if (!["http:", "https:"].includes(parsedBaseUrl.protocol)) {
  throw new Error("CDN_BASE_URL must be an HTTP or HTTPS URL.");
}

const gameSlug = process.env.K6_GAME_SLUG || "cyber-runner";
const publicPaths = ["/", "/games", `/games/${gameSlug}`];
const failures = [];

function printResponse(label, response) {
  const result = {
    label,
    status: response.status,
    cacheStatus: response.headers.get("cf-cache-status"),
    age: response.headers.get("age"),
    cacheControl: response.headers.get("cache-control"),
    server: response.headers.get("server"),
  };
  console.log(JSON.stringify(result));
  return result;
}

function expectCacheStatus(result, expected, detail = "") {
  if (result.cacheStatus !== expected) {
    failures.push(`${result.label}: expected cf-cache-status=${expected}, received ${result.cacheStatus || "missing"}${detail ? ` (${detail})` : ""}.`);
  }
}

async function readBody(response) {
  const buffer = Buffer.from(await response.arrayBuffer());
  return buffer.toString("utf8");
}

let staticAssetPath;
for (const path of publicPaths) {
  const firstResponse = await fetch(`${baseUrl}${path}`, { headers: { Accept: "text/html" } });
  const first = printResponse(`${path} (first)`, firstResponse);
  const html = await readBody(firstResponse);
  if (!staticAssetPath) {
    staticAssetPath = html.match(/(?:src|href)="(\/_next\/static\/[^"]+)"/)?.[1];
  }

  const repeatResponse = await fetch(`${baseUrl}${path}`, { headers: { Accept: "text/html" } });
  const repeat = printResponse(`${path} (repeat)`, repeatResponse);
  await readBody(repeatResponse);
  expectCacheStatus(repeat, "HIT", "anonymous HTML must be cached");
  if (!repeat.cacheControl?.toLowerCase().includes("public")) {
    failures.push(`${path} (repeat): expected public Cache-Control.`);
  }
}

if (!staticAssetPath) {
  failures.push("No /_next/static/ asset was found in the public HTML.");
} else {
  const firstResponse = await fetch(`${baseUrl}${staticAssetPath}`);
  printResponse(`${staticAssetPath} (first)`, firstResponse);
  await readBody(firstResponse);

  const repeatResponse = await fetch(`${baseUrl}${staticAssetPath}`);
  const repeat = printResponse(`${staticAssetPath} (repeat)`, repeatResponse);
  await readBody(repeatResponse);
  expectCacheStatus(repeat, "HIT", "immutable assets must be cached");
  if (!repeat.cacheControl?.toLowerCase().includes("immutable")) {
    failures.push(`${staticAssetPath} (repeat): expected immutable Cache-Control.`);
  }
}

const graphqlResponse = await fetch(`${baseUrl}/api/graphql`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    query: "query CdnVerify($slug: String!) { gameBySlug(slug: $slug) { id title slug } }",
    variables: { slug: gameSlug },
  }),
});
const graphql = printResponse("POST /api/graphql", graphqlResponse);
await readBody(graphqlResponse);
expectCacheStatus(graphql, "BYPASS", "API traffic must not be cached");
if (!graphql.cacheControl?.toLowerCase().includes("no-store")) {
  failures.push("POST /api/graphql: expected Cache-Control to include no-store.");
}

for (const [label, headers] of [
  ["Cookie bypass", { Cookie: "portal_session=invalid" }],
  ["RSC bypass", { RSC: "1" }],
  ["Prefetch bypass", { "Next-Router-Prefetch": "1" }],
]) {
  const response = await fetch(`${baseUrl}/games/${gameSlug}`, { headers });
  const result = printResponse(label, response);
  await readBody(response);
  expectCacheStatus(result, "BYPASS", "private and client-navigation traffic must not be cached");
  if (!result.cacheControl?.toLowerCase().includes("no-store")) {
    failures.push(`${label}: expected Cache-Control to include no-store.`);
  }
}

if (failures.length > 0) {
  console.error(`CDN verification failed:\n- ${failures.join("\n- ")}`);
  process.exitCode = 1;
} else {
  console.log("CDN verification passed: public HTML/assets are cached and private/API/RSC traffic bypasses cache.");
}
