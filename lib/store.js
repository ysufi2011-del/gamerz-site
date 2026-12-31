const URL_ = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const LISTS = ['schedule', 'posts', 'events', 'codes', 'games', 'polls', 'settings'];
export async function redis(...cmd) {
  const r = await fetch(URL_, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(cmd) });
  const j = await r.json();
  if (j.error) throw new Error(j.error);
  return j.result;
}
export const read = async name => JSON.parse(await redis('GET', `gp:${name}`) || '[]');
export const yes = v => v === true || v === 'true' || v === 1 || v === '1';
