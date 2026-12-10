import { jsonResponse } from '../_shared.js';

export async function onRequestGet() {
  return jsonResponse({ available: true, checkedAt: new Date().toISOString() });
}
