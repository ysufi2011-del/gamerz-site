import { redis, read, yes } from '../lib/store.js';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0];
  const tries = await redis('INCR', `gp:try:${ip}`);
  if (tries === 1) await redis('EXPIRE', `gp:try:${ip}`, 600);
  if (tries > 10) return res.status(429).json({ error: 'محاولات كتير، جرب بعد 10 دقايق' });
  const code = String(req.body?.code || '').trim().toUpperCase();
  const box = (await read('codes')).find(c => String(c.code).toUpperCase() === code);
  if (!box || (box.active !== undefined && box.active !== '' && !yes(box.active)) || Date.parse(box.expires) < Date.now())
    return res.status(404).json({ error: 'الكود غلط أو انتهى' });
  const seen = `gp:seen:${code}:${ip}`;
  let rank = Number(await redis('GET', seen));
  if (!rank) {
    rank = await redis('INCR', `gp:opened:${code}`);
    await redis('SET', seen, rank, 'EX', 31536000);
  }
  res.json({ rank, video: box.video, gift: box.gift, message: box.message });
}
