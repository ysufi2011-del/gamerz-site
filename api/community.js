import { redis } from '../lib/store.js';
const pairs = a => { const o = []; for (let i = 0; i < (a || []).length; i += 2) o.push([a[i], JSON.parse(a[i + 1])]); return o; };
const clean = (t, max) => String(t || '').replace(/\s+/g, ' ').trim().slice(0, max);
const hasLink = t => /(https?:|www\.|\.(com|net|org|me|io|gg|ly)\b)/i.test(t);
// allow `max` actions per window (seconds)
async function limit(key, max, seconds) {
  const n = await redis('INCR', key);
  if (n === 1) await redis('EXPIRE', key, seconds);
  return n <= max;
}
async function feed(me) {
  const posts = pairs(await redis('HGETALL', 'gp:feed')).map(p => p[1]).sort((a, b) => b.at - a.at).slice(0, 20);
  return Promise.all(posts.map(async p => ({
    id: p.id, name: p.name, text: p.text, at: p.at,
    likes: await redis('SCARD', `gp:likes:${p.id}`),
    liked: !!me && !!(await redis('SISMEMBER', `gp:likes:${p.id}`, me.id)),
    comments: (await redis('LRANGE', `gp:com:${p.id}`, -10, -1)).map(c => JSON.parse(c))
  })));
}
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end();
  if (!(process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL)) return res.status(503).json({ error: 'قاعدة البيانات Upstash مش متوصلة في Vercel' });
  const { action, token, name, text, id } = req.body || {};
  const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0];
  const fail = (error, code = 400) => res.status(code).json({ error });
  const me = token ? JSON.parse(await redis('GET', `gp:user:${token}`) || 'null') : null;
  if (action === 'list') return res.json({ posts: await feed(me) });
  if (action === 'register') {
    const n = clean(name, 20);
    if (n.length < 2 || hasLink(n) || /gamerz|admin|ادمن|أدمن/i.test(n)) return fail('اختار اسم تاني');
    if (!await limit(`gp:accounts:${ip}`, 2, 2592000)) return fail('وصلت لأقصى عدد حسابات (2)', 429);
    const t = crypto.randomUUID(), user = { id: crypto.randomUUID().slice(0, 8), name: n };
    await redis('SET', `gp:user:${t}`, JSON.stringify(user));
    return res.json({ token: t, name: n });
  }
  if (!me) return fail('سجّل الأول', 401);
  if (await redis('SISMEMBER', 'gp:banned', me.id)) return fail('حسابك موقوف', 403);
  const body = clean(text, action === 'post' ? 240 : 120);
  if ((action === 'post' || action === 'comment') && (body.length < 2 || hasLink(body))) return fail('اكتب كلام من غير روابط');
  if (action === 'post') {
    if (!await limit(`gp:p10:${ip}`, 1, 600)) return fail('منشور واحد كل 10 دقايق', 429);
    if (!await limit(`gp:pday:${ip}`, 3, 86400)) return fail('3 منشورات بس في اليوم', 429);
    const post = { id: Date.now().toString(36) + me.id.slice(0, 3), uid: me.id, name: me.name, text: body, at: Date.now() };
    await redis('HSET', 'gp:feed', post.id, JSON.stringify(post));
  } else {
    if (!await redis('HEXISTS', 'gp:feed', String(id))) return fail('المنشور اتمسح', 404);
    if (action === 'like') {
      if (!await redis('SADD', `gp:likes:${id}`, me.id)) await redis('SREM', `gp:likes:${id}`, me.id);
    } else if (action === 'comment') {
      if (!await limit(`gp:c:${ip}`, 5, 300)) return fail('استنى شوية قبل تعليق جديد', 429);
      await redis('RPUSH', `gp:com:${id}`, JSON.stringify({ name: me.name, text: body }));
    } else if (action === 'report') {
      await redis('SADD', `gp:rep:${id}`, ip);
      if (await redis('SCARD', `gp:rep:${id}`) >= 3) await redis('HDEL', 'gp:feed', String(id));
    } else return fail('طلب غير معروف');
  }
  res.json({ posts: await feed(me) });
}
