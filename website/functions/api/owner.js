import { jsonResponse, parseOwnerLinks, safeHttpUrl } from '../_shared.js';

export async function onRequestGet({ env }) {
  try {
    return jsonResponse({
      username: env.OWNER_USERNAME || null,
      displayName: env.OWNER_DISPLAY_NAME || null,
      bio: env.OWNER_BIO || null,
      discordId: env.OWNER_DISCORD_ID || null,
      avatarUrl: safeHttpUrl(env.OWNER_AVATAR_URL),
      links: parseOwnerLinks(env.OWNER_LINKS_JSON)
    });
  } catch {
    return jsonResponse({ error: 'Owner profile configuration is invalid.' }, 500);
  }
}
