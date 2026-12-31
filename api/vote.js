import { redis, read, yes } from '../lib/store.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const { poll, option } = req.body || {};
  const p = (await read('polls')).find(x => String(x.key) === String(poll));
  const count = String(p?.options || '').split('|').filter(s => s.trim()).length;
  if (!p || yes(p.hidden) || Date.parse(p.end) < Date.now() || !Number.isInteger(option) || option < 0 || option >= count)
    return res.status(400).json({ error: 'التصويت مقفول' });
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0];
  if (await redis('SET', `gp:voted:${p.key}:${ip}`, 1, 'NX', 'EX', 2592000)) await redis('HINCRBY', `gp:vote:${p.key}`, option, 1);
  const a = await redis('HGETALL', `gp:vote:${p.key}`);
  const votes = {};
  for (let i = 0; i < a.length; i += 2) votes[a[i]] = Number(a[i + 1]);
  res.json({ votes });
}
