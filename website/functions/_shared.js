export function jsonResponse(body, status = 200, headers = {}) {
  const responseHeaders = new Headers(headers);
  responseHeaders.set('Content-Type', 'application/json; charset=utf-8');
  responseHeaders.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}

export function getHeartbeatTimeoutMs(env) {
  const configured = env.BOT_HEARTBEAT_TIMEOUT_MS;
  const timeout = configured == null || configured === '' ? 90000 : Number(configured);
  if (!Number.isSafeInteger(timeout) || timeout < 1000) {
    throw new Error('BOT_HEARTBEAT_TIMEOUT_MS must be an integer of at least 1000.');
  }
  return timeout;
}

export function hasKvBinding(env) {
  return Boolean(
    env?.BOT_STATUS &&
    typeof env.BOT_STATUS.get === 'function' &&
    typeof env.BOT_STATUS.put === 'function'
  );
}

export async function readLatestSync(env) {
  if (!hasKvBinding(env)) {
    throw new Error('BOT_STATUS KV binding is unavailable.');
  }
  return env.BOT_STATUS.get('latest', { type: 'json' });
}

export function heartbeatStatus(snapshot, timeoutMs, now = Date.now()) {
  if (!snapshot || typeof snapshot !== 'object') {
    return { online: false, lastHeartbeatAt: null };
  }

  const timestamp = snapshot.timestamp;
  const validTimestamp = typeof timestamp === 'number' && Number.isSafeInteger(timestamp);
  const lastHeartbeatAt = validTimestamp && Number.isFinite(new Date(timestamp).getTime())
    ? new Date(timestamp).toISOString()
    : null;
  const age = now - timestamp;

  if (
    snapshot.online !== true ||
    !validTimestamp ||
    age < 0 ||
    age > timeoutMs
  ) {
    return { online: false, lastHeartbeatAt };
  }

  const sourceBot = snapshot.bot || {};
  const avatarUrl = safeHttpsUrl(sourceBot.avatarUrl);
  return {
    online: true,
    lastHeartbeatAt,
    registeredHumanMembers:
      Number.isSafeInteger(snapshot.registeredHumanMembers) &&
      snapshot.registeredHumanMembers >= 0
        ? snapshot.registeredHumanMembers
        : null,
    username: typeof sourceBot.username === 'string' ? sourceBot.username : null,
    avatarUrl,
    latencyMs:
      typeof sourceBot.latencyMs === 'number' &&
      Number.isFinite(sourceBot.latencyMs) &&
      sourceBot.latencyMs >= 0
        ? sourceBot.latencyMs
        : null,
    uptimeSeconds:
      typeof sourceBot.uptimeSeconds === 'number' &&
      Number.isFinite(sourceBot.uptimeSeconds) &&
      sourceBot.uptimeSeconds >= 0
        ? sourceBot.uptimeSeconds
        : null
  };
}

export function safeHttpUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.toString() : null;
  } catch {
    return null;
  }
}

export function safeHttpsUrl(value) {
  if (typeof value !== 'string' || value.length === 0) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseOwnerLinks(value) {
  let links;
  try {
    links = JSON.parse(value || '[]');
  } catch {
    throw new Error('OWNER_LINKS_JSON must be valid JSON.');
  }

  if (!Array.isArray(links)) {
    throw new Error('OWNER_LINKS_JSON must be a JSON array.');
  }

  return links.map((link, index) => {
    const url = link && safeHttpUrl(link.url);
    if (
      typeof link?.label !== 'string' ||
      typeof link.url !== 'string' ||
      !url
    ) {
      throw new Error(`OWNER_LINKS_JSON item ${index} must have a label and HTTP(S) URL.`);
    }
    return { label: link.label.trim(), url };
  });
}

export function readVouches(snapshot) {
  return readLeaderboard(snapshot, 'vouches');
}

export function readLeaderboard(snapshot, category) {
  const leaderboard = snapshot?.[category];
  if (
    !leaderboard ||
    !Number.isSafeInteger(leaderboard.total) ||
    leaderboard.total < 0 ||
    !Array.isArray(leaderboard.leaderboard)
  ) {
    return null;
  }
  return leaderboard;
}

export async function readJsonRequest(request, maxBytes = 1024 * 1024) {
  const contentType = (request.headers.get('content-type') || '')
    .split(';', 1)[0]
    .trim()
    .toLowerCase();
  if (contentType !== 'application/json') {
    return { error: 'invalid-json' };
  }

  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    return { error: 'too-large' };
  }
  if (!request.body) return { error: 'invalid-json' };

  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        await reader.cancel();
        return { error: 'too-large' };
      }
      chunks.push(value);
    }
  } catch {
    return { error: 'invalid-json' };
  }

  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }

  try {
    return { value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { error: 'invalid-json' };
  }
}
