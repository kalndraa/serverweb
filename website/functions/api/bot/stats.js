import {
  getHeartbeatTimeoutMs,
  hasKvBinding,
  heartbeatStatus,
  jsonResponse,
  readLatestSync,
  readLeaderboard,
  readVouches
} from '../../_shared.js';

function tierForRank(rank, total) {
  if (!rank || total <= 0) return 'Unranked';
  const topCount = Math.max(1, Math.ceil(total * 0.05));
  const highCount = Math.max(topCount, Math.ceil(total * 0.2));
  const midCount = Math.max(highCount, Math.ceil(total * 0.5));
  if (rank <= topCount) return 'Top Tier';
  if (rank <= highCount) return 'High Tier';
  if (rank <= midCount) return 'Mid Tier';
  return 'Low Tier';
}

function getPublicMemberProfiles(snapshot, env) {
  const enabled = new Set((env.PUBLIC_LEADERBOARD_CATEGORIES || '')
    .split(',')
    .map(category => category.trim().toLowerCase()));
  const profiles = new Map();

  for (const category of ['favor', 'vouches']) {
    if (!enabled.has(category)) continue;
    const leaderboard = readLeaderboard(snapshot, category);
    if (!leaderboard) continue;

    leaderboard.leaderboard.forEach((entry, index) => {
      const profile = profiles.get(entry.userId) || {
        userId: entry.userId,
        username: entry.username,
        nickname: entry.nickname,
        avatarUrl: entry.avatarUrl
      };
      profile.username = entry.username;
      profile.nickname = entry.nickname || profile.nickname || null;
      profile.avatarUrl = entry.avatarUrl || profile.avatarUrl || null;
      profile[category] = {
        score: entry.score,
        rank: index + 1,
        ...(category === 'favor'
          ? { tier: tierForRank(index + 1, leaderboard.leaderboard.length) }
          : {})
      };
      profiles.set(entry.userId, profile);
    });
  }

  return [...profiles.values()];
}

export async function onRequestGet({ request, env }) {
  const url = request ? new URL(request.url) : null;
  const searchValues = url?.searchParams.getAll('search') || [];
  const userIds = url?.searchParams.getAll('userId') || [];
  if (
    searchValues.length > 1 ||
    userIds.length > 1 ||
    (searchValues.length && userIds.length)
  ) {
    return jsonResponse({ error: 'Specify one search or userId value.' }, 400);
  }
  const rawSearch = searchValues[0]?.trim() || '';
  const search = rawSearch.replace(/^@/, '').trim();
  if (searchValues.length && (search.length < 2 || search.length > 64)) {
    return jsonResponse({ error: 'search must be between 2 and 64 characters.' }, 400);
  }
  if (userIds.length && !/^\d{17,20}$/.test(userIds[0])) {
    return jsonResponse({ error: 'userId must be a valid Discord ID.' }, 400);
  }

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
    if (searchValues.length) {
      const profiles = getPublicMemberProfiles(snapshot, env);
      if (profiles.length === 0) {
        return jsonResponse({
          available: false,
          message: 'Member search is unavailable until a public leaderboard category is enabled.'
        });
      }
      const query = search.toLocaleLowerCase();
      const getMatchPriority = profile => {
        const nickname = (profile.nickname || '').toLocaleLowerCase();
        const username = profile.username.toLocaleLowerCase();
        if (nickname === query) return 0;
        if (username === query) return 1;
        if (nickname.startsWith(query)) return 2;
        if (username.startsWith(query)) return 3;
        return 4;
      };
      const results = profiles
        .filter(profile =>
          profile.username.toLocaleLowerCase().includes(query) ||
          (profile.nickname || '').toLocaleLowerCase().includes(query)
        )
        .sort((left, right) => {
          return getMatchPriority(left) - getMatchPriority(right) ||
            left.username.localeCompare(right.username);
        })
        .slice(0, 20)
        .map(({ userId, username, nickname, avatarUrl }) => ({
          userId,
          username,
          nickname: nickname || null,
          avatarUrl
        }));
      return jsonResponse({ available: true, results });
    }
    if (userIds.length) {
      const profile = getPublicMemberProfiles(snapshot, env)
        .find(member => member.userId === userIds[0]);
      if (!profile) {
        return jsonResponse({ available: false, message: 'No matching member stats were found.' }, 404);
      }
      return jsonResponse({ available: true, profile });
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
