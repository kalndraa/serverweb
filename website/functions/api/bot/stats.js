import {
  getHeartbeatTimeoutMs,
  hasKvBinding,
  heartbeatStatus,
  jsonResponse,
  readLatestSync,
  readVouches
} from '../../_shared.js';

export async function onRequestGet({ env }) {
  if (!hasKvBinding(env)) {
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }

  try {
    const snapshot = await readLatestSync(env);
    const status = heartbeatStatus(snapshot, getHeartbeatTimeoutMs(env));
    if (!status.online) {
      return jsonResponse({
        unavailable: true,
        error: 'Statistics are unavailable while the bot is offline.'
      }, 503);
    }
    if (env.PUBLIC_STATS !== 'true') {
      return jsonResponse({
        available: false,
        message: 'Public statistics have not been enabled.'
      });
    }
    const vouches = readVouches(snapshot);
    if (!vouches) {
      return jsonResponse({
        available: false,
        message: 'Public vouch statistics have not been synced.'
      });
    }
    return jsonResponse({ available: true, stats: { vouches: vouches.total } });
  } catch (error) {
    console.error('[pages-api] BOT_STATUS KV read failed:', error.message);
    return jsonResponse({ error: 'Bot status storage is unavailable.' }, 503);
  }
}
