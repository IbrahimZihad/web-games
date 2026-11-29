# Nexus Play

![Nexus Play — instant browser gaming](public/og.png)

A CrazyGames-style HTML5 game portal built with Next.js App Router, React, TypeScript, Tailwind CSS, GraphQL Yoga, Prisma, and native MySQL 8. Express and Socket.IO provide realtime presence, rooms, and skill-based matchmaking; Redis and BullMQ provide shared rate limits and background jobs; and Vite builds the PixiJS and Three.js game cartridges. No Docker is required or used.

## Included

- Responsive public portal with featured carousels, category browsing, search, favorites, recently played games, ratings, comments, and game detail pages.
- Seven original playable games with keyboard and touch controls, including PixiJS Web Worker simulation and a Three.js 3D racer.
- Lazy-loaded sandboxed game player with theater mode, fullscreen, restart, sharing, and score messages.
- Persistent per-game leaderboards with automatic best-score submission and monotonic score updates.
- Player follow/unfollow controls and graph-based game recommendations from followed players.
- Realtime presence, game rooms, duplicate-safe matchmaking, and skill-based opponent selection.
- Ten implemented data structures and algorithms integrated into runtime request, matchmaking, catalog, and gameplay paths.
- JWT sessions in an HTTP-only cookie with PLAYER and ADMIN roles.
- Guest favorites and play history that synchronize after sign-in.
- Protected admin analytics, game library, four-step add/edit wizard, and category/tag management.
- Admin-only ZIP build and media upload endpoints with bounded parsing, rate limits, safe extraction, and atomic build publishing.
- COOP/COEP headers for uploaded games.

## Requirements

- Node.js 20.19 or newer, or Node.js 22.12 or newer.
- MySQL 8.0 or newer. The included local setup assumes the Windows installer location `C:\Program Files\MySQL\MySQL Server 8.0`.
- npm.
- Optional Redis 7 for shared rate limits, sorted-set leaderboards, Socket.IO scale-out, and BullMQ jobs. Without Redis, rate limits, leaderboards, and the play-count worker use bounded local fallbacks; matchmaking remains process-local in either mode.
- Optional native OpenTelemetry Collector, Prometheus, Grafana, Sentry, and k6 binaries for monitoring and test execution.

## Local setup

### 1. Install dependencies

```bash
npm install
```

### 2. Start an isolated MySQL instance

The project uses port `3307` and a data directory inside `.runtime/mysql/data`, leaving an existing MySQL Windows service untouched. Adjust the installation and project paths below if this checkout is moved.

Create the data directory and initialize it once:

```powershell
New-Item -ItemType Directory -Force .runtime/mysql/data | Out-Null
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" --initialize-insecure --datadir="F:\Ibrahim\web-games\.runtime\mysql\data" --basedir="C:\Program Files\MySQL\MySQL Server 8.0"
```

Start MySQL in a separate terminal and leave it running:

```powershell
& "C:\Program Files\MySQL\MySQL Server 8.0\bin\mysqld.exe" --datadir="F:\Ibrahim\web-games\.runtime\mysql\data" --basedir="C:\Program Files\MySQL\MySQL Server 8.0" --port=3307 --bind-address=127.0.0.1 --log-error="F:\Ibrahim\web-games\.runtime\mysql\mysql-error.log" --pid-file="F:\Ibrahim\web-games\.runtime\mysql\mysql.pid"
```

If `.runtime/mysql/data` is already initialized and the server is running, skip this step.

### 3. Configure the database and environment

```bash
npm run db:setup
npm run db:migrate
npm run db:seed
```

`db:setup` creates `gameportal` and `gameportal_shadow`, grants a local application user access, and writes `.env` with generated database credentials and a random JWT secret. It does not print secrets. Running it again rotates the application password and JWT secret.

For an existing externally managed MySQL instance, copy `.env.example` to `.env` and provide valid `DATABASE_URL`, `SHADOW_DATABASE_URL`, and `JWT_SECRET` values instead.

### 4. Run the portal

```bash
npm run dev
```

Open `http://localhost:3000`. For live presence, start the realtime sidecar in a second terminal:

```bash
npm run dev:realtime
```

It listens on `127.0.0.1:3001` by default. Set `NEXT_PUBLIC_REALTIME_URL` when the browser cannot reach that address directly.

## Demo accounts

The seed creates these local demo accounts:

- Administrator: `admin@gameportal.local` / `Admin@12345`
- Player: `player@gameportal.local` / `Player@12345`

Change the administrator password before exposing the portal publicly.

## Scripts

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the development server. |
| `npm run build` | Create an optimized production build. |
| `npm run start` | Serve the production build. |
| `npm run dev:realtime` | Start the Express/Socket.IO presence service. |
| `npm run games:build` | Build the Vite PixiJS and Three.js cartridges. |
| `npm run worker:play-counts` | Run BullMQ jobs when Redis is configured, otherwise the local polling fallback. |
| `npm run start:pm2` | Start the web, realtime, and worker processes under PM2. |
| `npm run k6:smoke` | Run the small k6 HTTP/GraphQL smoke scenario. |
| `npm run k6:load` | Run the configurable k6 player scenario. |
| `npm run cdn:configure` | Validate and print the managed Cloudflare cache rules without changing external state. |
| `npm run cdn:apply` | Merge the managed cache rules into the configured Cloudflare zone. |
| `npm run cdn:verify` | Assert public HTML/asset cache hits and private, API, RSC, and prefetch cache bypasses. |
| `npm run lint` | Run ESLint. |
| `npm run typecheck` | Run strict TypeScript checks. |
| `npm test` | Run the DSA unit and regression suite. |
| `npm run db:setup` | Configure local databases and generate `.env`. |
| `npm run db:setup -- --repair` | Restore the isolated local database accounts from the existing `.env` keys without replacing other settings. |
| `npm run db:migrate` | Apply Prisma migrations during local development. |
| `npm run db:migrate:deploy` | Apply committed Prisma migrations in production. |
| `npm run db:seed` | Seed categories, tags, games, comments, and demo users. |
| `npm run db:generate` | Regenerate the Prisma client. |

## Data structures and algorithms

The implementations below are used by application behavior, not isolated demonstrations.

| Structure | Runtime use | Main files |
| --- | --- | --- |
| Hash Maps | Session and room registries, online-user lookup, and per-game skill buckets. | [`services/realtime/src/room-registry.ts`](services/realtime/src/room-registry.ts), [`services/realtime/src/matchmaking.ts`](services/realtime/src/matchmaking.ts) |
| Hash Sets | Unique online users, deduplicated room membership, and duplicate queue prevention. | [`services/realtime/src/room-registry.ts`](services/realtime/src/room-registry.ts), [`services/realtime/src/matchmaking.ts`](services/realtime/src/matchmaking.ts) |
| Queues | FIFO matchmaking intake and a bounded, serialized Socket.IO event queue. | [`services/realtime/src/queues.ts`](services/realtime/src/queues.ts), [`services/realtime/src/server.mts`](services/realtime/src/server.mts) |
| Sorted Sets | Descending leaderboards with deterministic ties and best-only score updates; Redis sorted sets with a local fallback. | [`src/lib/leaderboard.ts`](src/lib/leaderboard.ts), [`src/lib/sorted-set.ts`](src/lib/sorted-set.ts) |
| LRU Cache | TTL caching for frequently requested category counts, with catalog invalidation. | [`src/lib/lru-cache.ts`](src/lib/lru-cache.ts), [`src/lib/data.ts`](src/lib/data.ts) |
| Token Bucket | Continuous-refill API rate limiting with an atomic Redis Lua implementation and local fallback. | [`src/lib/token-bucket.ts`](src/lib/token-bucket.ts), [`src/lib/rate-limit.ts`](src/lib/rate-limit.ts) |
| Spatial Hash Grid | Bullet/enemy broad-phase collision queries inside the Prism Pilot Web Worker. | [`games/prism-pilot/src/spatial-hash.ts`](games/prism-pilot/src/spatial-hash.ts), [`games/prism-pilot/src/simulation.worker.ts`](games/prism-pilot/src/simulation.worker.ts) |
| Priority Queues | Binary min-heaps for oldest-first selection inside each game and skill bucket. | [`services/realtime/src/queues.ts`](services/realtime/src/queues.ts), [`services/realtime/src/matchmaking.ts`](services/realtime/src/matchmaking.ts) |
| A* | Four-neighbor grid pathfinding with a Manhattan heuristic for the Void Rally rival. | [`games/void-rally/src/pathfinding.ts`](games/void-rally/src/pathfinding.ts), [`games/void-rally/src/main.ts`](games/void-rally/src/main.ts) |
| Graphs | Directed user/game relationships with bounded BFS distances and shortest paths for network recommendations. | [`src/lib/graph.ts`](src/lib/graph.ts), [`src/lib/data.ts`](src/lib/data.ts) |

JavaScript `Map` and `Set` back the in-process hash structures. Redis sorted sets back shared leaderboard caching when configured, while MySQL remains the source of truth for scores and social follows.

## Realtime and player network

The realtime service exposes `GET /healthz` with its presence mode plus current `sessions`, `onlinePlayers`, `rooms`, `matchmakingQueue`, and `eventQueue` counts.

Socket.IO clients can emit:

- `matchmaking:queue` with `{ gameId, skill }`
- `matchmaking:cancel`
- `matchmaking:leave`

The service responds with `matchmaking:queued`, `matchmaking:matched`, `matchmaking:cancelled`, `matchmaking:left`, `matchmaking:opponent-left`, or `matchmaking:error`. Queueing is duplicate-safe, matches only players for the same game within the configured skill gap, and removes empty rooms.

GraphQL exposes:

- Queries: `leaderboard(gameId, limit)`, `myFollowing`, `myFollowers`, and `networkRecommendations(limit)`.
- Mutations: `submitScore(gameId, score)`, `followUser(userId)`, and `unfollowUser(userId)`.

Leaderboards are public. Personalized queries and mutations require a valid session. Scores must be integers from `0` to `999999999`, are rate-limited per user, and can only improve a stored best score. Client-submitted scores are validated for shape, range, and rate, but are not a cryptographic anti-cheat system.

## Load testing

The k6 player scenario ramps to 10,000 VUs over two minutes, holds for five minutes, and ramps down over one minute. Each iteration loads a game page, queries the catalog through GraphQL, records a play, and waits 5–15 seconds. The acceptance thresholds are unchanged:

```text
http_req_failed                         rate < 1%
checks                                  rate > 99%
http_req_duration{route:game}           p(95) < 800 ms
http_req_duration{route:graphql}        p(95) < 800 ms
http_req_duration{route:play}           p(95) < 1000 ms
```

This scenario validates HTTP/GraphQL player sessions. It does not claim 10,000 simultaneous Socket.IO connections or distributed matchmaking.

### Measured local result

On 2026-11-29, the post-fix 5,000-VU native Windows run passed all thresholds over the full eight-minute scenario:

| Metric | Result |
| --- | --- |
| HTTP requests | 580,851 at 1,178.17/s |
| Completed player iterations | 193,617 at 392.72/s |
| HTTP failures | 0.00% |
| Checks passed | 100.00% |
| Game page p95 | 59.74 ms |
| GraphQL catalog p95 | 163.73 ms |
| Play mutation p95 | 196.06 ms |
| Fresh Nginx errors | 0 |

The resource sampler observed peaks of 500% combined web CPU, 102% Nginx CPU, 78% MySQL CPU, 378% k6 CPU, and 1,870.9 MB k6 RSS, with 1,426.4 MB minimum free RAM. Nginx served 192,467 game-page requests from cache, 240 from stale cache, and only 16 as cache misses.

## Verification

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

The test suite covers LRU recency/expiry/eviction, token-bucket bursts/refills, sorted-set ordering, FIFO and heap contracts, unique room membership, duplicate-safe and game-isolated matchmaking, spatial queries, A* detours, and graph traversal. `npm run build` also rebuilds both Vite cartridges before creating the Next.js production bundle.

## Upload API

Both endpoints require an authenticated administrator.

### Game build

`POST /api/upload/game-build` accepts `multipart/form-data` with:

- `slug`: lowercase letters, numbers, and single hyphens.
- `bundle`: a ZIP file, up to 250 MB.

A successful upload returns:

```json
{ "embedUrl": "/uploads/games/<slug>/index.html" }
```

The ZIP must contain `index.html` at its root. Extraction rejects traversal paths, backslashes, drive paths, symlinks, unsupported entry types, executable/script extensions, encrypted archives, excessive entry counts, uncompressed sizes above 750 MB, and suspicious compression ratios. Builds are extracted to a temporary directory and atomically published with rollback protection.

### Media

`POST /api/upload/media` accepts one `file` field. Supported formats are JPEG, PNG, WebP, MP4, and WebM. Images are limited to 10 MB and videos to 100 MB. The response contains a local `/uploads/media/...` URL.

Uploaded files are stored under `public/uploads`. Multi-instance or serverless deployments need shared persistent storage and a cross-process publishing lock; the current local implementation serializes publishes per slug within one Node process.

## SEO

- Public pages generate dynamic titles, descriptions, keywords, canonical URLs, Open Graph cards, and Twitter cards from the catalog.
- Game, category, tag, collection, and breadcrumb structured data is emitted as JSON-LD.
- `/sitemap.xml` includes published games and non-empty categories/tags; `/robots.txt` exposes the sitemap and blocks private or utility routes.
- Search, sign-in, personalized library, admin, API, and raw uploaded-game URLs are excluded from indexing.
- Set `NEXT_PUBLIC_APP_URL` to the final public HTTPS origin before deployment. Canonicals, sitemap URLs, structured data, and social images use this value.

## CDN configuration

Cloudflare is the configured CDN provider. The managed rules live in [`deploy/cdn/cloudflare/cache-rules.json`](deploy/cdn/cloudflare/cache-rules.json) and are applied by [`scripts/configure-cdn.mjs`](scripts/configure-cdn.mjs).

Set these values in `.env`:

- `CDN_PROVIDER=cloudflare`
- `CDN_HOSTNAME` — the browser-facing hostname, without a scheme or path.
- `CDN_ZONE_ID` — the Cloudflare zone ID.
- `CDN_API_TOKEN` — a token with **Zone > Zone > Read** and **Zone > Cache Rules > Edit** permissions, scoped to the target zone.
- `CDN_BASE_URL` — the browser-facing CDN URL, including `https://`, used by `npm run cdn:verify` and k6.

The rules cache immutable Next.js assets for one year, uploaded game cartridges for one hour, public static files for seven days, and remaining public HTML for 30 seconds. API, admin, Socket.IO, authenticated, prefetch, and Next.js RSC requests bypass the CDN cache. Nginx also emits `private, no-store` for API, admin, cookie, authorization, RSC, and prefetch responses. The apply script preserves unmanaged cache rules and replaces only rules with `nexus-*` refs.

After proxying the hostname through Cloudflare, restrict origin access to Cloudflare IP ranges and include [`deploy/nginx/conf/cloudflare-realip.conf`](deploy/nginx/conf/cloudflare-realip.conf) from the Nginx `http` block so rate limits use `CF-Connecting-IP`. Do not enable that include while the origin remains directly reachable from untrusted clients.

External activation requires a Cloudflare-managed hostname, zone ID, and API token. No credentials were present in the current environment, so the repository configuration is validated locally but not applied to a live zone.

## Production notes

- Serve the app over HTTPS so secure session cookies are enabled.
- Replace the seeded administrator password and keep `.env` private.
- Use a managed MySQL database and persistent upload storage for production.
- Configure a trusted reverse proxy before relying on forwarded client IP headers for rate limiting.
- Keep the `portal_session` cookie HTTP-only and do not expose the JWT secret to client code.
- Build with `npm run build`, then run `npm run start:pm2`. The ecosystem starts Next.js, the realtime sidecar, and the play-count worker without Docker.
- Configure `REDIS_URL` before relying on multi-process presence, shared sorted-set leaderboards, distributed rate limits, or BullMQ. The Socket.IO Redis adapter does not make the matchmaker distributed; multi-instance matchmaking needs a separate shared queue/registry design. `DATABASE_POOL_SIZE` applies per Node process, so size the total pool against the MySQL connection limit.
- Native monitoring configuration lives in `deploy/monitoring`. Point `OTEL_EXPORTER_OTLP_ENDPOINT` at the collector and optionally configure `NEXT_PUBLIC_SENTRY_DSN`.
- The Nginx profile proxies `/socket.io/` to port 3001 with WebSocket upgrade headers. Add every browser-facing app origin to `REALTIME_ALLOWED_ORIGINS`; the local profile uses `http://127.0.0.1:8080` and `http://localhost:8080`. Validate it with the included Nginx binary using `scripts/start-nginx.ps1`.
- The Windows Nginx profile uses one active `poll` worker, 30,000 worker connections, a 4,096-connection Next.js upstream keepalive cache, and 65-second client/origin keepalive. Upstream connections bind to `127.0.0.17`, separating the proxy's socket pool from loopback load-generator traffic. PM2 starts four independent Next.js fork processes on ports 3002–3005 with `--keepAliveTimeout 65000`, 768 MB V8 old-space caps, and 1.5 GB PM2 RSS restart ceilings, leaving port 3000 available for direct development. Nginx distributes requests with `least_conn`. Loopback load generators use per-connection rate-limit buckets so a single-IP k6 run does not masquerade as 10,000 abusive clients; real client IPs remain rate-limited per IP. `DATABASE_POOL_SIZE=12` applies once per Node process, giving the four web processes and worker a 60-connection ceiling. The local play-count worker aggregates once per configured interval rather than continuously while work remains.
- k6 scenarios are provided in `scripts/k6`. Set `K6_BASE_URL`, `K6_GAME_ID`, `K6_GAME_SLUG`, `K6_TARGET_VUS`, `K6_RAMP_UP`, `K6_HOLD_DURATION`, and `K6_RAMP_DOWN` before a run; use a CDN URL for `K6_BASE_URL` when validating edge delivery. For same-machine capacity tests, target Nginx directly and shard loopback destinations to avoid Windows ephemeral-port pressure:

  ```bash
  GOMAXPROCS=4 GOMEMLIMIT=2GiB K6_LOOPBACK_SHARDS=16 K6_BASE_URL=http://127.0.0.1:8080 npm run k6:load
  ```

  Caddy remains an optional browser-facing edge on port 8081, bound to loopback by default, routing API and Socket.IO traffic separately and other requests through Nginx. It is excluded from the same-host capacity path because the additional proxy hop consumes CPU and doubles live sockets on the test machine.
