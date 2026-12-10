import {
  getHeartbeatTimeoutMs,
  hasKvBinding,
  heartbeatStatus,
  jsonResponse,
  readLatestSync,
  readLeaderboard
} from '../_shared.js';

function parseInteger(value, fallback) {
  const raw = value ?? String(fallback);
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) ? parsed : null;
}

export async function handleLeaderboard({ request, env }, category) {
  if (!hasKvBinding(env)) {
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }

  const url = new URL(request.url);
  if (url.searchParams.getAll('page').length > 1 || url.searchParams.getAll('limit').length > 1) {
    return jsonResponse({ error: 'page and limit may only be specified once.' }, 400);
  }
  const page = parseInteger(url.searchParams.get('page'), 1);
  const limit = parseInteger(url.searchParams.get('limit'), 10);
  if (page === null || page < 1) {
    return jsonResponse({ error: 'page must be a positive integer.' }, 400);
  }
  if (limit === null || limit < 1 || limit > 50) {
    return jsonResponse({ error: 'limit must be between 1 and 50.' }, 400);
  }
  if (!(env.PUBLIC_LEADERBOARD_CATEGORIES || '')
    .split(',')
    .map(value => value.trim().toLowerCase())
    .includes(category)) {
    return jsonResponse({ error: 'This leaderboard category is not enabled.' }, 404);
  }

  try {
    const snapshot = await readLatestSync(env);
    const status = heartbeatStatus(snapshot, getHeartbeatTimeoutMs(env));
    if (!status.online) {
      return jsonResponse({
        unavailable: true,
        error: 'The leaderboard is unavailable while the bot is offline.'
      }, 503);
    }
    const leaderboard = readLeaderboard(snapshot, category);
    if (!leaderboard) {
      return jsonResponse({
        unavailable: true,
        error: `Public ${category} data has not been enabled or synced.`
      }, 503);
    }

    const total = leaderboard.leaderboard.length;
    const pages = Math.ceil(total / limit);
    const start = (page - 1) * limit;
    return jsonResponse({
      category,
      page,
      limit,
      total,
      pages,
      items: leaderboard.leaderboard.slice(start, start + limit).map((entry, index) => ({
        rank: start + index + 1,
        ...entry,
        avatarUrl: entry.avatarUrl ?? null
      }))
    });
  } catch (error) {
    console.error('[pages-api] BOT_STATUS KV read failed:', error.message);
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }
}
