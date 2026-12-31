// The bot sends a whole list here after every change
import { redis, LISTS } from '../lib/store.js';
export default async function handler(req, res) {
  const key = process.env.SITE_KEY;
  if (req.method !== 'POST' || !key || req.headers['x-site-key'] !== key) return res.status(403).json({ ok: false });
  let { list, items } = req.body || {};
  try { if (typeof items === 'string') items = JSON.parse(items); } catch {}
  if (!LISTS.includes(list) || !Array.isArray(items)) return res.status(400).json({ ok: false, error: 'bad list or items' });
  await redis('SET', `gp:${list}`, JSON.stringify(items.map(x => ({ key: x.key, ...(x.fields || x) }))));
  res.json({ ok: true, count: items.length });
}
