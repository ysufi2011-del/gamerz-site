import { redis, read, yes } from '../lib/store.js';
const env = process.env;
const SECTIONS = {
  schedule: ['🎬 المواعيد', 'type:النوع (video أو live)', 'title:العنوان', 'time:الميعاد', 'url:الرابط؟'],
  posts: ['📰 المنشورات', 'title:العنوان', 'body:النص', 'image:رابط الصورة؟'],
  events: ['🏆 الفعاليات', 'title:الاسم', 'details:التفاصيل', 'start:البداية', 'end:النهاية؟', 'url:رابط الاشتراك؟', 'image:رابط الصورة؟'],
  polls: ['🗳 التصويتات', 'question:السؤال', 'options:الاختيارات بينهم |', 'image:رابط الصورة؟', 'end:ينتهي إمتى؟'],
  codes: ['🔐 الصندوق السري', 'video:اسم الفيديو', 'gift:رابط فيديو الهدية (غير مدرج)', 'message:رسالة للمشترك'],
  games: ['🎮 المتجر', 'name:اسم اللعبة', 'category:التصنيف', 'desc:وصف قصير', 'size:الحجم؟', 'image:رابط الصورة', 'url:رابط التنزيل'],
  designs: ['🎨 تصاميم البطاقات', 'name:اسم التصميم', 'image:رابط الخلفية (1080×1350)', 'color:لون الكتابة مثل #ffd23f'],
  platforms: ['📱 المنصات', 'name:اسم المنصة', 'url:رابطها', 'image:رابط الأيقونة؟'],
  support: ['💰 الدعم المادي', 'title:طريقة الدعم', 'details:التفاصيل', 'url:رابط الدفع؟'],
  settings: ['📢 الإعلان والروابط', 'name:الاسم (ad_text أو ad_url أو ad_on أو اسم زرار)', 'value:القيمة']
};
const fields = list => SECTIONS[list].slice(1).map(f => { const [key, label] = f.split(':'); return { key, label: label.replace(/؟$/, ''), optional: label.endsWith('؟') }; });
const tg = (method, body) => fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const say = (chat, text, rows) => tg('sendMessage', { chat_id: chat, text, ...(rows && { reply_markup: { inline_keyboard: rows.map(r => r.map(([t, d]) => ({ text: t, callback_data: d }))) } }) });
const save = (list, items) => redis('SET', `gp:${list}`, JSON.stringify(items));
const HELP = {
  schedule: 'عداد على الرئيسية للفيديو الجاي أو البث.',
  posts: 'أخبار القناة في قسم المجتمع.',
  events: 'مسابقات وتحديات بميعاد ورابط اشتراك.',
  polls: 'تصويت الجمهور بيصوت عليه من الموقع.',
  codes: 'كود تقوله في آخر الفيديو، والمشترك يفتح بيه هدية وبطاقة.',
  games: 'متجر الألعاب: أيقونة ورابط تنزيل رسمي.',
  designs: 'خلفيات جديدة لبطاقات المشتركين.',
  platforms: 'حساباتكم على المنصات التانية.',
  support: 'طرق الدعم المادي للقناة.',
  settings: 'شريط إعلان أعلى الموقع وأزرار روابط.'
};
const menu = chat => {
  const all = Object.entries(SECTIONS).map(([k, v]) => [v[0], `s:${k}`]);
  const rows = [];
  for (let i = 0; i < all.length; i += 2) rows.push(all.slice(i, i + 2));
  return say(chat, '🎮 لوحة تحكم Gamerz Play\nاختار قسم، وهتلاقي شرحه جواه.', [...rows,
    [['💬 مراقبة المجتمع', 'mod'], ['📊 ملخص', 'stats']],
    [['👥 الفريق', 'admins'], ['❓ إرشادات', 'help']]]);
};
const title = x => x.title || x.question || x.name || x.video || '';

// Cairo wall time -> UTC
function toUTC(text) {
  const m = text.match(/^(\d{4})-(\d\d?)-(\d\d?) (\d\d?):(\d\d)$/);
  if (!m) return null;
  const guess = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5]);
  const offset = t => Date.parse(new Date(t).toLocaleString('en-US', { timeZone: 'Africa/Cairo' }) + ' UTC') - t;
  return new Date(guess - offset(guess - offset(guess))).toISOString();
}
function check(key, text) {
  if (['time', 'start', 'end'].includes(key)) return toUTC(text) || [null, 'اكتبه كده: 2027-01-05 20:00'];
  if (['url', 'image', 'gift'].includes(key) && !/^https:\/\/\S+$/.test(text)) return [null, 'الرابط لازم يبدأ بـ https://'];
  if (key === 'color' && !/^#[0-9a-f]{6}$/i.test(text)) return [null, 'اكتب اللون كده: #ffd23f'];
  if (key === 'type' && !['video', 'live'].includes(text)) return [null, 'اكتب video أو live'];
  if (key === 'options' && text.split('|').filter(s => s.trim()).length < 2) return [null, 'اختيارين على الأقل، كده: ماينكرافت | فورتنايت'];
  return text;
}

async function ask(chat, state) {
  const f = fields(state.list)[state.i];
  await redis('SET', `gp:state:${chat}`, JSON.stringify(state), 'EX', 3600);
  return say(chat, f.label + ':', [[...(f.optional ? [['⏭ تخطي', 'skip']] : []), ['❌ إلغاء', 'cancel']]]);
}
async function answer(chat, state, value) {
  const all = fields(state.list), f = all[state.i];
  state.data[f.key] = value;
  if (!state.id && ++state.i < all.length) return ask(chat, state);
  await redis('DEL', `gp:state:${chat}`);
  const items = await read(state.list);
  let item = items.find(x => x.key === state.id);
  if (item) Object.assign(item, state.data);
  else {
    item = { key: Date.now().toString(36), ...state.data };
    if (state.list === 'codes') Object.assign(item, { code: 'GP-' + crypto.randomUUID().slice(0, 6).toUpperCase(), active: true });
    items.push(item);
  }
  await save(state.list, items);
  return say(chat, '✅ اتحفظ واتنشر' + (item.code ? `\n🔐 الكود: ${item.code}` : ''), [[['⬅️ القايمة', 'menu']]]);
}

export default async function handler(req, res) {
  if (req.method === 'GET') {
    if (!env.SITE_KEY || req.query.key !== env.SITE_KEY) return res.status(403).end('wrong key');
    return res.json(await tg('setWebhook', { url: `https://${req.headers.host}/api/telegram`, secret_token: env.SITE_KEY }));
  }
  if (!env.SITE_KEY || req.headers['x-telegram-bot-api-secret-token'] !== env.SITE_KEY) return res.status(403).end();
  try { await update(req.body); } catch (e) { console.error(e); }
  res.status(200).end();
}

async function update({ message, callback_query: q }) {
  const user = q?.from || message?.from, chat = q?.message.chat.id || message?.chat.id;
  if (!user || (q?.message || message).chat.type !== 'private') return;
  if (q) await tg('answerCallbackQuery', { callback_query_id: q.id });
  const main = String(user.id) === String(env.ADMIN_ID).trim();
  const admins = await read('admins'), owners = await read('owners');
  const handle = user.username && '@' + user.username.toLowerCase();
  // first visit: swap the username for the permanent ID
  for (const [name, team] of [['admins', admins], ['owners', owners]]) {
    if (handle && team.includes(handle)) {
      team.splice(team.indexOf(handle), 1, String(user.id));
      await save(name, team);
    }
  }
  const owner = main || owners.includes(String(user.id));
  if (!owner && !admins.includes(String(user.id))) return say(chat, `البوت خاص. الـ ID بتاعك: ${user.id}`);
  const state = JSON.parse(await redis('GET', `gp:state:${chat}`) || 'null');
  const text = message?.text?.trim();
  const [cmd, list, id, key] = (q?.data || '').split(':');

  if (cmd === 'menu' || cmd === 'cancel' || text === '/start') { await redis('DEL', `gp:state:${chat}`); return menu(chat); }
  if (cmd === 's') return say(chat, `${SECTIONS[list][0]}\n\nℹ️ ${HELP[list]}`, [[['➕ إضافة', `add:${list}`], ['📋 عرض', `ls:${list}`]], [['⬅️ رجوع', 'menu']]]);
  if (cmd === 'add') {
    if (list === 'designs') await say(chat, '📐 قوانين التصميم:\n• المقاس 1080×1350\n• النص التحتاني من الصورة غامق وهادي عشان الاسم يبان\n• الجزء اللي فوق للرسمة\n• صورة ليك حق استخدامها\n• رابط مباشر بـ https من موقع بيسمح بالعرض (مثلاً imgur)');
    return ask(chat, { list, i: 0, data: {} });
  }
  if (cmd === 'mod') {
    const a = await redis('HGETALL', 'gp:feed');
    const posts = a.filter((_, i) => i % 2).map(p => JSON.parse(p)).sort((x, y) => y.at - x.at).slice(0, 10);
    if (!posts.length) return say(chat, 'مفيش منشورات');
    for (const p of posts) await say(chat, `${p.name}: ${p.text}`, [[['🗑 امسح', `pdel:${p.id}`], ['⛔ احظر', `pban:${p.id}`]]]);
    return;
  }
  if (cmd === 'pdel' || cmd === 'pban') {
    const p = JSON.parse(await redis('HGET', 'gp:feed', list) || 'null');
    if (!p) return say(chat, 'اتمسح خلاص');
    if (cmd === 'pban') await redis('SADD', 'gp:banned', p.uid);
    await redis('HDEL', 'gp:feed', list);
    return say(chat, cmd === 'pban' ? '⛔ اتحظر واتمسح المنشور' : '🗑 اتمسح');
  }
  if (cmd === 'ls') {
    const items = (await read(list)).slice(-15);
    if (!items.length) return say(chat, 'القسم فاضي', [[['⬅️ رجوع', `s:${list}`]]]);
    for (const x of items) await say(chat, `${yes(x.hidden) ? '🙈 ' : ''}${title(x)}${x.code ? `\n${x.code}` : ''}`,
      [[['✏️', `ed:${list}:${x.key}`], ['👁', `hide:${list}:${x.key}`], ...(owner ? [['🗑', `del:${list}:${x.key}`]] : [])]]);
    return;
  }
  if (cmd === 'ed') return say(chat, 'تعدل إيه؟', fields(list).map(f => [[f.label, `f:${list}:${id}:${f.key}`]]));
  if (cmd === 'f') return ask(chat, { list, id, i: fields(list).findIndex(f => f.key === key), data: {} });
  if (cmd === 'del') return owner && say(chat, 'متأكد من الحذف؟', [[['نعم احذف', `rm:${list}:${id}`], ['لا', 'menu']]]);
  if (cmd === 'hide' || cmd === 'rm') {
    if (cmd === 'rm' && !owner) return;
    let items = await read(list);
    const x = items.find(i => i.key === id);
    if (!x) return say(chat, 'العنصر مش موجود');
    if (cmd === 'rm') items = items.filter(i => i !== x);
    // a hidden code stops working
    else { x.hidden = !yes(x.hidden); if (list === 'codes') x.active = !x.hidden; }
    await save(list, items);
    return say(chat, cmd === 'rm' ? '🗑 اتحذف' : x.hidden ? '🙈 اتخفى' : '👁 ظهر');
  }
  if (cmd === 'stats') {
    const lines = await Promise.all(Object.entries(SECTIONS).map(async ([k, v]) => `${v[0]}: ${(await read(k)).length}`));
    return say(chat, lines.join('\n'), [[['⬅️ القايمة', 'menu']]]);
  }
  if (cmd === 'help' || text === '/help') return say(chat, ['❓ إزاي تستخدم البوت',
    '• اختار القسم ← ➕ إضافة ← جاوب سؤال سؤال.',
    '• 📋 عرض: ✏️ تعديل، 👁 إخفاء، 🗑 حذف.',
    '• ❌ إلغاء بيوقف أي عملية.',
    '• المواعيد كده: 2027-01-05 20:00 (توقيت القاهرة).',
    '• الروابط لازم تبدأ بـ https://',
    '', 'الصلاحيات:',
    '👑 المالك الأساسي: كل حاجة، وهو اللي يضيف ملاك.',
    '⭐ المالك: يحذف ويضيف مشرفين.',
    '🛠 المشرف: يضيف ويعدل ويراقب المجتمع.',
    '', 'الأقسام:', ...Object.entries(SECTIONS).map(([k, v]) => `${v[0]}: ${HELP[k]}`)].join('\n'), [[['⬅️ القايمة', 'menu']]]);
  if (cmd === 'admins') {
    if (!owner) return say(chat, 'للمالك بس');
    return say(chat, `👥 فريق العمل\n⭐ ملاك: ${owners.length}\n🛠 مشرفين: ${admins.length}\n\nدوس على ❌ عشان تشيل حد.`, [
      ...(main ? owners.map(a => [[`❌ ⭐ ${a}`, `unowner:${a}`]]) : []),
      ...admins.map(a => [[`❌ 🛠 ${a}`, `unadmin:${a}`]]),
      [['➕ مشرف', 'new:admins'], ...(main ? [['➕ مالك', 'new:owners']] : [])],
      [['⬅️ رجوع', 'menu']]]);
  }
  const allowed = team => team === 'owners' ? main : owner;
  if (cmd === 'new' && allowed(list)) {
    await redis('SET', `gp:state:${chat}`, JSON.stringify({ team: list }), 'EX', 3600);
    return say(chat, `ابعت يوزر ${list === 'owners' ? 'المالك الجديد' : 'المشرف'} (مثلاً @ahmed_1) أو الـ ID بتاعه`, [[['❌ إلغاء', 'cancel']]]);
  }
  if (cmd === 'unadmin' || cmd === 'unowner') {
    const team = cmd === 'unowner' ? 'owners' : 'admins';
    if (!allowed(team)) return;
    await save(team, (team === 'owners' ? owners : admins).filter(a => a !== list));
    return say(chat, '✅ اتشال', [[['⬅️ القايمة', 'menu']]]);
  }
  if (state?.team && allowed(state.team) && text) {
    const who = text.toLowerCase();
    if (!/^(@[a-z]\w{3,31}|\d+)$/.test(who)) return say(chat, '⚠️ ابعت @يوزر أو رقم');
    await redis('DEL', `gp:state:${chat}`);
    const team = state.team === 'owners' ? owners : admins;
    if (!team.includes(who)) await save(state.team, [...team, who]);
    return say(chat, '✅ اتضاف. خليه يبعت /start للبوت', [[['⬅️ القايمة', 'menu']]]);
  }
  if (cmd === 'skip' && state && fields(state.list)[state.i].optional) return answer(chat, state, '');
  if (state && text) {
    const v = check(fields(state.list)[state.i].key, text);
    return Array.isArray(v) ? say(chat, '⚠️ ' + v[1]) : answer(chat, state, v);
  }
  return menu(chat);
}
