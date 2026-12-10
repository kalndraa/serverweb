import {
  getHeartbeatTimeoutMs,
  hasKvBinding,
  heartbeatStatus,
  jsonResponse,
  readLatestSync
} from '../../_shared.js';

export async function onRequestGet({ env }) {
  if (!hasKvBinding(env)) {
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }

  try {
    const [snapshot, timeoutMs] = await Promise.all([
      readLatestSync(env),
      Promise.resolve(getHeartbeatTimeoutMs(env))
    ]);
    return jsonResponse(heartbeatStatus(snapshot, timeoutMs));
  } catch (error) {
    console.error('[pages-api] BOT_STATUS KV read failed:', error.message);
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }
}
