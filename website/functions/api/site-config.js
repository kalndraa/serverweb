import { jsonResponse, safeHttpUrl } from '../_shared.js';

export async function onRequestGet({ env }) {
  return jsonResponse({
    supportUrl: safeHttpUrl(env.SUPPORT_URL),
    discordInviteUrl: safeHttpUrl(env.DISCORD_INVITE_URL)
  });
}
