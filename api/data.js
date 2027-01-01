import { redis, read, yes } from '../lib/store.js';
const CHANNEL = 'UCg4kNDT2W9c-GJLOz-arbvg';
async function videos() {
  try {
    const xml = await (await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL}`)).text();
    return xml.split('<entry>').slice(1, 16).map(e => ({
      id: e.match(/<yt:videoId>(.*?)</)?.[1],
      title: (e.match(/<title>(.*?)</)?.[1] || '').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    }));
  } catch { return []; }
}
export default async function handler(req, res) {
  // codes are never sent to the browser
  const names = ['schedule', 'posts', 'events', 'games', 'polls', 'settings', 'designs', 'platforms', 'support'];
  const all = await Promise.all(names.map(n => read(n).catch(() => [])));
  const out = Object.fromEntries(names.map((n, i) => [n, all[i].filter(x => !yes(x.hidden))]));
  await Promise.all(out.polls.map(async p => {
    const a = (await redis('HGETALL', `gp:vote:${p.key}`).catch(() => [])) || [];
    p.votes = {};
    for (let i = 0; i < a.length; i += 2) p.votes[a[i]] = Number(a[i + 1]);
  }));
  res.setHeader('Cache-Control', 's-maxage=30, stale-while-revalidate=60');
  res.json({ ...out, videos: await videos(), channel: CHANNEL });
}
