import { handleLeaderboard } from '../../_lib/leaderboard.js';

export function onRequestGet(context) {
  return handleLeaderboard(context, 'vouches');
}
