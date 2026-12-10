import {
  getHeartbeatTimeoutMs,
  hasKvBinding,
  jsonResponse,
  readJsonRequest,
  readLatestSync,
  safeHttpsUrl
} from '../../_shared.js';

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

function isAuthorized(request, secret) {
  if (typeof secret !== 'string' || new TextEncoder().encode(secret).byteLength < 32) {
    return false;
  }
  const provided = request.headers.get('Authorization') || '';
  return constantTimeEqual(provided, `Bearer ${secret}`);
}

function safeDiscordAvatarUrl(value) {
  const safeUrl = safeHttpsUrl(value);
  if (!safeUrl) return null;
  const hostname = new URL(safeUrl).hostname.toLowerCase();
  return ['cdn.discordapp.com', 'media.discordapp.net'].includes(hostname)
    ? safeUrl
    : null;
}

function validatePayload(payload, timeoutMs, now = Date.now()) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  if (
    typeof payload.timestamp !== 'number' ||
    !Number.isSafeInteger(payload.timestamp) ||
    payload.timestamp > now + 30000 ||
    now - payload.timestamp > timeoutMs ||
    typeof payload.online !== 'boolean'
  ) {
    return null;
  }
  if (
    payload.registeredHumanMembers != null &&
    (!Number.isSafeInteger(payload.registeredHumanMembers) ||
      payload.registeredHumanMembers < 0)
  ) {
    return null;
  }

  const bot = payload.bot;
  if (
    !bot ||
    typeof bot !== 'object' ||
    typeof bot.username !== 'string' ||
    bot.username.trim().length === 0 ||
    bot.username.length > 100 ||
    typeof bot.uptimeSeconds !== 'number' ||
    !Number.isFinite(bot.uptimeSeconds) ||
    bot.uptimeSeconds < 0
  ) {
    return null;
  }

  if (bot.avatarUrl != null && !safeHttpsUrl(bot.avatarUrl)) return null;
  if (
    bot.latencyMs != null &&
    (typeof bot.latencyMs !== 'number' ||
      !Number.isFinite(bot.latencyMs) ||
      bot.latencyMs < 0)
  ) {
    return null;
  }

  function validateLeaderboard(value) {
    if (value == null) return null;
    const entries = value.leaderboard;
    const total = value.total;
    if (
      !Array.isArray(entries) ||
      entries.length > 5000 ||
      !Number.isSafeInteger(total) ||
      total < 0
    ) {
      return null;
    }

    const seenUserIds = new Set();
    const leaderboard = [];
    for (const entry of entries) {
      if (
        !entry ||
        typeof entry.userId !== 'string' ||
        !/^\d{17,20}$/.test(entry.userId) ||
        seenUserIds.has(entry.userId) ||
        typeof entry.username !== 'string' ||
        entry.username.length > 100 ||
        (entry.nickname != null &&
          (typeof entry.nickname !== 'string' || entry.nickname.length > 100)) ||
        !Number.isSafeInteger(entry.score) ||
        entry.score < 1 ||
        (entry.avatarUrl != null && !safeDiscordAvatarUrl(entry.avatarUrl))
      ) {
        return null;
      }
      seenUserIds.add(entry.userId);
      leaderboard.push({
        userId: entry.userId,
        username: entry.username,
        nickname: typeof entry.nickname === 'string' ? entry.nickname.trim() || null : null,
        score: entry.score,
        avatarUrl: entry.avatarUrl == null ? null : safeDiscordAvatarUrl(entry.avatarUrl)
      });
    }

    const scoreTotal = leaderboard.reduce((sum, entry) => sum + entry.score, 0);
    if (!Number.isSafeInteger(scoreTotal) || scoreTotal !== total) return null;
    leaderboard.sort(
      (left, right) => right.score - left.score || left.username.localeCompare(right.username)
    );
    return { total, leaderboard };
  }

  const favor = validateLeaderboard(payload.favor);
  const vouches = validateLeaderboard(payload.vouches);
  if (
    (payload.favor != null && !favor) ||
    (payload.vouches != null && !vouches)
  ) return null;

  return {
    timestamp: payload.timestamp,
    online: payload.online,
    registeredHumanMembers: payload.registeredHumanMembers ?? null,
    bot: {
      username: bot.username,
      avatarUrl: safeHttpsUrl(bot.avatarUrl),
      latencyMs: bot.latencyMs ?? null,
      uptimeSeconds: bot.uptimeSeconds
    },
    favor,
    vouches
  };
}

export async function onRequestPost({ request, env }) {
  if (!env.BOT_SYNC_SECRET) {
    return jsonResponse({ error: 'Bot sync has not been configured.' }, 503);
  }
  if (!isAuthorized(request, env.BOT_SYNC_SECRET)) {
    return jsonResponse({ error: 'Unauthorized.' }, 401);
  }

  const body = await readJsonRequest(request);
  if (body.error === 'too-large') {
    return jsonResponse({ error: 'Bot sync payload is too large.' }, 413);
  }
  if (body.error) {
    return jsonResponse({ error: 'Bot sync payload must be valid JSON.' }, 400);
  }

  let timeoutMs;
  try {
    timeoutMs = getHeartbeatTimeoutMs(env);
  } catch {
    return jsonResponse({ error: 'Heartbeat configuration is invalid.' }, 500);
  }
  const payload = validatePayload(body.value, timeoutMs);
  if (!payload) {
    return jsonResponse({ error: 'Invalid or expired bot sync payload.' }, 400);
  }
  if (!hasKvBinding(env)) {
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }

  try {
    const latest = await readLatestSync(env);
    if (latest && payload.timestamp <= latest.timestamp) {
      return jsonResponse({ error: 'This bot sync is not newer than the latest update.' }, 409);
    }
    const expirationTtl = Math.max(60, Math.ceil(timeoutMs / 1000) + 60);
    await env.BOT_STATUS.put('latest', JSON.stringify(payload), { expirationTtl });
    return jsonResponse({ accepted: true }, 202);
  } catch (error) {
    console.error('[pages-api] BOT_STATUS KV write failed:', error.message);
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }
}
