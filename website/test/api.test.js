import assert from 'node:assert/strict';
import test from 'node:test';

import { onRequest as apiCors } from '../functions/api/_middleware.js';
import { onRequestGet as getHealth } from '../functions/api/health.js';
import { onRequestGet as getOwner } from '../functions/api/owner.js';
import { onRequestGet as getSiteConfig } from '../functions/api/site-config.js';
import { onRequestPost as postSync } from '../functions/api/bot/sync.js';
import { onRequestGet as getStatus } from '../functions/api/bot/status.js';
import { onRequestGet as getStats } from '../functions/api/bot/stats.js';
import { onRequestGet as getLeaderboard } from '../functions/api/leaderboard/vouches.js';
import { onRequestGet as getFavorLeaderboard } from '../functions/api/leaderboard/favor.js';

const syncSecret = 'test-secret-with-at-least-thirty-two-bytes';

class FakeKv {
  constructor() {
    this.values = new Map();
    this.lastExpirationTtl = null;
  }

  async get(key, options = {}) {
    const value = this.values.get(key);
    if (value == null) return null;
    return options.type === 'json' ? structuredClone(value) : JSON.stringify(value);
  }

  async put(key, value, options = {}) {
    this.values.set(key, JSON.parse(value));
    this.lastExpirationTtl = options.expirationTtl;
  }
}

function makeRequest(path, { method = 'GET', headers = {}, body } = {}) {
  return new Request(`https://misthaven.example${path}`, {
    method,
    headers,
    body
  });
}

async function responseJson(response) {
  return response.json();
}

function makeSyncPayload(overrides = {}) {
  return {
    timestamp: Date.now(),
    online: true,
    registeredHumanMembers: 123,
    bot: {
      username: 'Example Bot',
      avatarUrl: 'https://cdn.discordapp.com/avatars/123/avatar.png',
      latencyMs: 42,
      uptimeSeconds: 120
    },
    favor: {
      total: 26,
      leaderboard: [
        {
          userId: '100000000000000003',
          username: 'Star',
          nickname: 'Starry',
          score: 20,
          avatarUrl: 'https://cdn.discordapp.com/avatars/100000000000000003/avatar.png'
        },
        { userId: '100000000000000004', username: 'Glimmer', score: 6 }
      ]
    },
    vouches: {
      total: 3,
      leaderboard: [
        { userId: '100000000000000001', username: 'Moonlit', nickname: 'Moon Rider', score: 2 },
        { userId: '100000000000000002', username: 'Dusk', score: 1 }
      ]
    },
    ...overrides
  };
}

test('health, owner, and site configuration endpoints preserve their response shape', async () => {
  const env = {
    OWNER_USERNAME: 'nightkeeper',
    OWNER_DISPLAY_NAME: 'Night Keeper',
    OWNER_BIO: 'A short configured bio.',
    OWNER_DISCORD_ID: '123456789012345678',
    OWNER_AVATAR_URL: 'https://cdn.example/avatar.png',
    OWNER_LINKS_JSON: '[{"label":"Profile","url":"https://example.com/profile"}]',
    SUPPORT_URL: 'https://example.com/support',
    DISCORD_INVITE_URL: 'https://discord.gg/example'
  };

  const health = await responseJson(await getHealth({ env }));
  assert.equal(health.available, true);
  assert.equal(Number.isNaN(Date.parse(health.checkedAt)), false);

  const owner = await responseJson(await getOwner({ env }));
  assert.deepEqual(owner, {
    username: 'nightkeeper',
    displayName: 'Night Keeper',
    bio: 'A short configured bio.',
    discordId: '123456789012345678',
    avatarUrl: 'https://cdn.example/avatar.png',
    links: [{ label: 'Profile', url: 'https://example.com/profile' }]
  });

  const siteConfig = await responseJson(await getSiteConfig({ env }));
  assert.deepEqual(siteConfig, {
    supportUrl: 'https://example.com/support',
    discordInviteUrl: 'https://discord.gg/example'
  });

  const emptyOwner = await responseJson(await getOwner({ env: {} }));
  assert.equal(emptyOwner.username, null);
  assert.deepEqual(emptyOwner.links, []);
  const unsafeLinks = await getOwner({
    env: { OWNER_LINKS_JSON: '[{"label":"unsafe","url":"javascript:alert(1)"}]' }
  });
  assert.equal(unsafeLinks.status, 500);
});

test('API CORS allows configured origins and rejects others', async () => {
  const allowed = await apiCors({
    request: makeRequest('/api/health', {
      headers: { Origin: 'https://allowed.example' }
    }),
    env: { CORS_ORIGINS: 'https://allowed.example, https://other.example' },
    next: async () => new Response('ok')
  });
  assert.equal(allowed.status, 200);
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://allowed.example');
  assert.equal(allowed.headers.get('X-Content-Type-Options'), 'nosniff');
  assert.equal(allowed.headers.get('X-Frame-Options'), 'DENY');

  const denied = await apiCors({
    request: makeRequest('/api/health', {
      headers: { Origin: 'https://unlisted.example' }
    }),
    env: { CORS_ORIGINS: 'https://allowed.example' },
    next: async () => new Response('should not be called')
  });
  assert.equal(denied.status, 403);
  assert.deepEqual(await responseJson(denied), { error: 'Origin not allowed.' });

  const preflight = await apiCors({
    request: makeRequest('/api/bot/sync', {
      method: 'OPTIONS',
      headers: { Origin: 'https://allowed.example' }
    }),
    env: { CORS_ORIGINS: 'https://allowed.example' },
    next: async () => new Response('should not be called')
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('Access-Control-Allow-Headers'), /Authorization/);
});

test('bot sync authenticates, validates, stores in KV, and preserves API contracts', async () => {
  const kv = new FakeKv();
  const baseEnv = {
    BOT_STATUS: kv,
    BOT_SYNC_SECRET: syncSecret,
    BOT_HEARTBEAT_TIMEOUT_MS: '90000'
  };
  const authorizedHeaders = {
    Authorization: `Bearer ${syncSecret}`,
    'Content-Type': 'application/json'
  };

  const noSecret = await postSync({
    request: makeRequest('/api/bot/sync', { method: 'POST' }),
    env: { BOT_STATUS: kv }
  });
  assert.equal(noSecret.status, 503);

  const unauthorized = await postSync({
    request: makeRequest('/api/bot/sync', { method: 'POST' }),
    env: baseEnv
  });
  assert.equal(unauthorized.status, 401);

  const malformed = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: '{'
    }),
    env: baseEnv
  });
  assert.equal(malformed.status, 400);

  const tooLarge = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: ' '.repeat(1024 * 1024 + 1)
    }),
    env: baseEnv
  });
  assert.equal(tooLarge.status, 413);

  const invalidPayload = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(makeSyncPayload({
        vouches: { total: 4, leaderboard: makeSyncPayload().vouches.leaderboard }
      }))
    }),
    env: baseEnv
  });
  assert.equal(invalidPayload.status, 400);

  const invalidFavor = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(makeSyncPayload({
        favor: { total: 25, leaderboard: makeSyncPayload().favor.leaderboard }
      }))
    }),
    env: baseEnv
  });
  assert.equal(invalidFavor.status, 400);

  const invalidMemberCount = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(makeSyncPayload({ registeredHumanMembers: -1 }))
    }),
    env: baseEnv
  });
  assert.equal(invalidMemberCount.status, 400);

  const invalidNickname = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(makeSyncPayload({
        favor: {
          total: 26,
          leaderboard: makeSyncPayload().favor.leaderboard.map((entry, index) =>
            index === 0 ? { ...entry, nickname: { invalid: true } } : entry
          )
        }
      }))
    }),
    env: baseEnv
  });
  assert.equal(invalidNickname.status, 400);

  const unsafeAvatar = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(makeSyncPayload({
        favor: {
          total: 26,
          leaderboard: makeSyncPayload().favor.leaderboard.map((entry, index) =>
            index === 0 ? { ...entry, avatarUrl: 'https://evil.example/avatar.png' } : entry
          )
        }
      }))
    }),
    env: baseEnv
  });
  assert.equal(unsafeAvatar.status, 400);

  const noKv = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(makeSyncPayload())
    }),
    env: { ...baseEnv, BOT_STATUS: undefined }
  });
  assert.equal(noKv.status, 503);

  const payload = makeSyncPayload();
  const syncResponse = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(payload)
    }),
    env: baseEnv
  });
  assert.equal(syncResponse.status, 202);
  assert.equal(kv.lastExpirationTtl, 150);
  const stored = kv.values.get('latest');
  assert.deepEqual(Object.keys(stored).sort(), [
    'bot',
    'favor',
    'online',
    'registeredHumanMembers',
    'timestamp',
    'vouches'
  ]);
  assert.equal(stored.registeredHumanMembers, 123);
  assert.equal(stored.bot.username, 'Example Bot');
  assert.equal(stored.favor.leaderboard[0].avatarUrl, payload.favor.leaderboard[0].avatarUrl);
  assert.equal(stored.favor.leaderboard[0].nickname, 'Starry');
  assert.equal(stored.favor.leaderboard[1].avatarUrl, null);
  assert.equal('intro' in stored, false);

  const replay = await postSync({
    request: makeRequest('/api/bot/sync', {
      method: 'POST',
      headers: authorizedHeaders,
      body: JSON.stringify(payload)
    }),
    env: baseEnv
  });
  assert.equal(replay.status, 409);

  const statusResponse = await getStatus({ env: baseEnv });
  assert.equal(statusResponse.status, 200);
  const status = await responseJson(statusResponse);
  assert.equal(status.online, true);
  assert.equal(status.username, 'Example Bot');
  assert.equal(status.registeredHumanMembers, 123);
  assert.equal(status.latencyMs, 42);
  assert.equal(status.uptimeSeconds, 120);

  const defaultStats = await responseJson(await getStats({ env: baseEnv }));
  assert.equal(defaultStats.available, false);
  assert.match(defaultStats.message, /not been enabled/);
  const enabledStats = await responseJson(await getStats({
    env: { ...baseEnv, PUBLIC_STATS: 'true' }
  }));
  assert.deepEqual(enabledStats, { available: true, stats: { vouches: 3 } });

  const hiddenLeaderboard = await getLeaderboard({
    request: makeRequest('/api/leaderboard/vouches'),
    env: baseEnv
  });
  assert.equal(hiddenLeaderboard.status, 404);
  const hiddenFavorLeaderboard = await getFavorLeaderboard({
    request: makeRequest('/api/leaderboard/favor'),
    env: baseEnv
  });
  assert.equal(hiddenFavorLeaderboard.status, 404);
  assert.equal((await getFavorLeaderboard({
    request: makeRequest('/api/leaderboard/favor'),
    env: { ...baseEnv, PUBLIC_LEADERBOARD_CATEGORIES: 'vouches' }
  })).status, 404);

  const enabledEnv = { ...baseEnv, PUBLIC_LEADERBOARD_CATEGORIES: 'favor,vouches' };
  const originalSnapshot = kv.values.get('latest');
  const searchSnapshot = structuredClone(originalSnapshot);
  searchSnapshot.favor.leaderboard = [
    searchSnapshot.favor.leaderboard[0],
    {
      userId: '100000000000000005',
      username: 'KaiUser',
      nickname: 'Kai',
      score: 10,
      avatarUrl: 'https://cdn.discordapp.com/avatars/100000000000000005/avatar.png'
    },
    {
      userId: '100000000000000006',
      username: 'KaiiUser',
      nickname: 'Kaii',
      score: 9,
      avatarUrl: null
    },
    {
      userId: '100000000000000007',
      username: 'KaiselaUser',
      nickname: 'Kaisela',
      score: 8,
      avatarUrl: null
    },
    searchSnapshot.favor.leaderboard[1]
  ];
  searchSnapshot.favor.total = searchSnapshot.favor.leaderboard.reduce(
    (sum, entry) => sum + entry.score,
    0
  );
  kv.values.set('latest', searchSnapshot);

  const searchResponse = await getStats({
    request: makeRequest('/api/bot/stats?search=kAi'),
    env: enabledEnv
  });
  const searchResult = await responseJson(searchResponse);
  assert.equal(searchResponse.status, 200);
  assert.deepEqual(searchResult.results.map(member => member.nickname).sort(), ['Kai', 'Kaii', 'Kaisela']);
  assert.equal('score' in searchResult.results[0], false);
  assert.equal((await responseJson(await getStats({
    request: makeRequest('/api/bot/stats?search=@kaiselauser'),
    env: enabledEnv
  }))).results[0].username, 'KaiselaUser');

  const profileResponse = await getStats({
    request: makeRequest('/api/bot/stats?userId=100000000000000005'),
    env: enabledEnv
  });
  const profileResult = await responseJson(profileResponse);
  assert.equal(profileResponse.status, 200);
  assert.equal(profileResult.profile.username, 'KaiUser');
  assert.equal(profileResult.profile.nickname, 'Kai');
  assert.deepEqual(profileResult.profile.favor, { score: 10, rank: 2, tier: 'Mid Tier' });
  assert.equal('vouches' in profileResult.profile, false);
  const vouchNicknameSearch = await responseJson(await getStats({
    request: makeRequest('/api/bot/stats?search=moon%20rider'),
    env: enabledEnv
  }));
  assert.equal(vouchNicknameSearch.results[0].username, 'Moonlit');
  const vouchProfile = await responseJson(await getStats({
    request: makeRequest('/api/bot/stats?userId=100000000000000001'),
    env: enabledEnv
  }));
  assert.equal(vouchProfile.profile.nickname, 'Moon Rider');
  assert.deepEqual(vouchProfile.profile.vouches, { score: 2, rank: 1 });
  assert.equal((await getStats({
    request: makeRequest('/api/bot/stats?search=k'),
    env: enabledEnv
  })).status, 400);
  assert.equal((await getStats({
    request: makeRequest('/api/bot/stats?search=kai&userId=100000000000000005'),
    env: enabledEnv
  })).status, 400);
  assert.equal((await getStats({
    request: makeRequest('/api/bot/stats?userId=not-a-discord-id'),
    env: enabledEnv
  })).status, 400);
  assert.equal((await getStats({
    request: makeRequest('/api/bot/stats?userId=100000000000000099'),
    env: enabledEnv
  })).status, 404);
  const disabledSearch = await responseJson(await getStats({
    request: makeRequest('/api/bot/stats?search=kai'),
    env: baseEnv
  }));
  assert.equal(disabledSearch.available, false);
  kv.values.set('latest', originalSnapshot);

  const pageResponse = await getLeaderboard({
    request: makeRequest('/api/leaderboard/vouches?page=1&limit=1'),
    env: enabledEnv
  });
  const page = await responseJson(pageResponse);
  assert.equal(page.total, 2);
  assert.equal(page.pages, 2);
  assert.equal(page.items[0].username, 'Moonlit');
  assert.equal(page.items[0].nickname, 'Moon Rider');
  assert.deepEqual(Object.keys(page.items[0]).sort(), [
    'avatarUrl',
    'nickname',
    'rank',
    'score',
    'userId',
    'username'
  ]);
  assert.equal((await getLeaderboard({
    request: makeRequest('/api/leaderboard/vouches?page=0'),
    env: enabledEnv
  })).status, 400);
  assert.equal((await getLeaderboard({
    request: makeRequest('/api/leaderboard/vouches?page=1&page=2'),
    env: enabledEnv
  })).status, 400);

  const favorPageResponse = await getFavorLeaderboard({
    request: makeRequest('/api/leaderboard/favor?page=1&limit=1'),
    env: enabledEnv
  });
  const favorPage = await responseJson(favorPageResponse);
  assert.equal(favorPage.category, 'favor');
  assert.equal(favorPage.total, 2);
  assert.equal(favorPage.pages, 2);
  assert.equal(favorPage.items[0].username, 'Star');
  assert.equal(favorPage.items[0].nickname, 'Starry');
  assert.equal(favorPage.items[0].score, 20);
  assert.equal(
    favorPage.items[0].avatarUrl,
    'https://cdn.discordapp.com/avatars/100000000000000003/avatar.png'
  );
  assert.equal((await getFavorLeaderboard({
    request: makeRequest('/api/leaderboard/favor?page=1&page=2'),
    env: enabledEnv
  })).status, 400);

  kv.values.set('latest', { ...stored, timestamp: Date.now() - 90001 });
  const staleStatus = await responseJson(await getStatus({ env: baseEnv }));
  assert.equal(staleStatus.online, false);
  assert.equal('username' in staleStatus, false);
  assert.equal('latencyMs' in staleStatus, false);
  assert.equal((await getStats({ env: { ...baseEnv, PUBLIC_STATS: 'true' } })).status, 503);
  assert.equal((await getLeaderboard({
    request: makeRequest('/api/leaderboard/vouches'),
    env: enabledEnv
  })).status, 503);
  assert.equal((await getFavorLeaderboard({
    request: makeRequest('/api/leaderboard/favor'),
    env: enabledEnv
  })).status, 503);
});

test('bot endpoints report unavailable storage instead of using in-memory production fallback', async () => {
  const env = { BOT_HEARTBEAT_TIMEOUT_MS: '90000' };
  assert.equal((await getStatus({ env })).status, 503);
  assert.equal((await getStats({ env })).status, 503);
  assert.equal((await getLeaderboard({
    request: makeRequest('/api/leaderboard/vouches'),
    env: { ...env, PUBLIC_LEADERBOARD_CATEGORIES: 'vouches' }
  })).status, 503);
  assert.equal((await getFavorLeaderboard({
    request: makeRequest('/api/leaderboard/favor'),
    env: { ...env, PUBLIC_LEADERBOARD_CATEGORIES: 'favor' }
  })).status, 503);
});
