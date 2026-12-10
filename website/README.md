# Misthaven on Cloudflare Pages

The static site and API run as Cloudflare Pages Functions. The Discord bot remains in Termux and pushes only a sanitized status payload over HTTPS; Pages does not read the bot's filesystem or receive its token or raw JSON database.

## GitHub-connected Pages setup

1. In Cloudflare, create a Pages project and connect the `kalndraa/serverweb` GitHub repository and production branch.
2. Set **Root directory** to `website`.
3. Set **Build command** to blank (there is no frontend build step).
4. Set **Build output directory** to `public`.
5. Use the `misthaven` project name to match [wrangler.toml](./wrangler.toml). Pages Functions are discovered from `website/functions/`.
6. Add the KV binding and environment settings below, then deploy. Preview deployments should use separate preview secrets and a separate KV namespace.

Cloudflare Pages manages its own runtime; do not configure `PORT` or `HOST` for production.

## KV storage

Create a namespace:

```sh
npx wrangler kv namespace create BOT_STATUS
```

In the Pages project dashboard, open **Settings → Functions → KV namespace bindings** and add:

- **Variable name:** `BOT_STATUS`
- **KV namespace:** the namespace created above

Add the binding for both Production and Preview environments (prefer separate namespaces). The Pages Function writes the latest validated bot payload under the `latest` key with a TTL. There is no global-variable or memory fallback in production. Without the binding, bot API endpoints return `503`.

For local development, `npm run dev` binds a Wrangler-local KV namespace named `BOT_STATUS`; local data is persisted under `.wrangler/` and is ignored by Git. API unit tests use an isolated fake KV implementation. Neither local mode changes production behavior.

## Environment and secret configuration

Set these in **Pages → Settings → Variables and Secrets**. Apply the relevant values to both environments.

| Name | Type / default | Purpose |
| --- | --- | --- |
| `BOT_SYNC_SECRET` | Encrypted secret; at least 32 bytes | Bearer credential for bot sync. Never put this in Git or a Pages plaintext variable. |
| `BOT_HEARTBEAT_TIMEOUT_MS` | Variable; `90000` | Maximum sync age before the bot is offline. |
| `CORS_ORIGINS` | Variable; empty for same-origin | Comma-separated exact allowed origins if a separate frontend needs cross-origin access. |
| `PUBLIC_STATS` | Variable; `false` | Set to `true` only to publish the legacy aggregate field; the `vouches` sync slot now carries Staff Points. |
| `PUBLIC_LEADERBOARD_CATEGORIES` | Variable; empty | Comma-separated approved API categories, for example `favor,vouches`; the `vouches` API category is labeled Staff in the website UI and provides member search/profile data. |
| `SUPPORT_URL`, `DISCORD_INVITE_URL` | Optional variables | Home-page destinations. |
| `OWNER_USERNAME`, `OWNER_DISPLAY_NAME`, `OWNER_BIO`, `OWNER_DISCORD_ID`, `OWNER_AVATAR_URL` | Optional variables | Owner profile. Blank values remain unconfigured, not fabricated. |
| `OWNER_LINKS_JSON` | Variable; `[]` | JSON array of labeled HTTP(S) links. |

`PORT` and `HOST` are local-server settings and are not used by Pages. The old `BOT_DATA_DIR` and `BOT_HEARTBEAT_FILE` settings are also obsolete because the bot is remote.

The previously exposed local sync secret has been rotated in the ignored `website/.env`. Copy its new value from that local file into the encrypted Pages `BOT_SYNC_SECRET` and Termux `WEBSITE_SYNC_SECRET`; the secret is intentionally never printed or committed. Preview deployments should have an independent secret and KV namespace.

## Local development and checks

```sh
npm ci
cp .dev.vars.example .dev.vars
# Set a private local-only BOT_SYNC_SECRET in .dev.vars.
npm run dev
```

Wrangler serves the site and Pages Functions locally on port `8788` and emulates the `BOT_STATUS` KV binding. Configure `.dev.vars` with local values only; it is ignored by Git. Test the API without starting the bot:

```sh
npm test
npm run check
```

The tests call each Pages Function directly with a test-only KV binding and verify storage failure behavior. Production Functions always require the actual `BOT_STATUS` binding and `BOT_SYNC_SECRET`.

## API

- `GET /api/health` — API availability and check time.
- `POST /api/bot/sync` — authenticated bot-to-Pages update; `202` accepted, `401` unauthorized, `400` malformed/expired payload, `409` replay, `413` oversized body, `503` missing or unavailable KV.
- `GET /api/bot/status` — current bot status and heartbeat time, plus `registeredHumanMembers` for current human guild members with a bot database record; stale details are omitted.
- `GET /api/bot/stats` — legacy `stats.vouches` total only when `PUBLIC_STATS=true`; because the existing `vouches` sync slot now carries Staff Points, that total is the synced Staff Points total. `?search=name` returns matching member previews after at least two characters, searching both the server nickname and Discord username (a leading `@` is accepted), and `?userId=...` returns the selected member profile. Profile search is limited to enabled public leaderboard categories and does not require `PUBLIC_STATS=true`.
- `GET /api/leaderboard/favor?page=1&limit=10` — paginated Favor scores, enabled only by `PUBLIC_LEADERBOARD_CATEGORIES` containing `favor`; scores use the bot's `catcoins + catcoinsPlus × 10` formula and the same eligible-member filters as its Discord leaderboard.
- `GET /api/leaderboard/vouches?page=1&limit=10` — paginated Staff Points (the website labels this category “Staff”), enabled only by `PUBLIC_LEADERBOARD_CATEGORIES` containing `vouches`; the endpoint/category contract is unchanged and `limit` is capped at 50.
- `GET /api/owner` — configured owner profile and safe HTTP(S) links.
- `GET /api/site-config` — configured support and Discord invite links.

CORS is enforced by `functions/api/_middleware.js`; origins must exactly match `CORS_ORIGINS`. Consider adding a Cloudflare rate-limiting rule for `/api/*` (120 requests per minute, matching the prior server limit) in the zone's WAF settings.

The bot's `autoStaff` message and voice fields describe staff-candidate activity, not community-wide totals, so they are not published. When cached by the bot, Discord member avatars are shared from Discord's CDN; missing or unavailable avatars fall back to initials. Favor and Staff Points sync are disabled by default.

## Termux bot integration

Add these values to the bot's Termux environment. `WEBSITE_API_URL` is the Pages hostname (no `/api` suffix); the same private secret must be configured as the Pages encrypted `BOT_SYNC_SECRET`.

```env
WEBSITE_API_URL=https://YOUR-PAGES-DOMAIN
WEBSITE_SYNC_SECRET=YOUR_NEW_SECRET
WEBSITE_SYNC_INTERVAL_MS=30000
WEBSITE_SYNC_FAVOR=false
WEBSITE_SYNC_VOUCHES=false
```

The bot sends status over outbound HTTPS, so Termux needs no inbound port and no shared directory with Pages. To show both categories and make their synced members searchable, set `WEBSITE_SYNC_FAVOR=true` and `WEBSITE_SYNC_VOUCHES=true` in Termux, then set `PUBLIC_LEADERBOARD_CATEGORIES=favor,vouches` in Pages. Favor entries follow the bot's Discord leaderboard eligibility, excluding owners and users who do not meet its member-role and score rules. The website's Staff category uses the existing `vouches` API slot, but its data now comes from `database.json` `staffPoints`, limited to human members currently holding a role listed in `STAFF_ID`; fractional values are floored to match the bot's existing staff leaderboard. The displayed name prefers the server nickname, then the Discord profile display name, and shows the selected name as `nickname (@username)`; if neither is set, it falls back to the username. Member profile search uses only these already-synced public leaderboard entries; it does not expose the bot's local database or stats that the current sync payload does not contain. Do not enable these unless the data is approved for public display.

The home-page Members count includes humans currently in the guild who have a registered bot database entry. It refreshes with the bot heartbeat and shows a dash while the bot is offline or before the first count is synced.

Restart the Termux bot with the updated sync code for nickname changes to appear on the website.

## Deployment limitations

This migration has been tested locally, but it has not been deployed to Cloudflare. Dashboard access is required to create/bind KV, set encrypted secrets and variables, connect GitHub, and trigger the production deployment.
