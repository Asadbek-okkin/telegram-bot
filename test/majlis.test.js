// 🏛 Majlis paneli: tugmalar bilan vazifa/vaqt, bo'sh kun tartibida avtomatik majlis o'tkazilmaydi
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.MAJLIS_FAYL = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'majlis-')), 'majlis.json');
const yuborilgan = [];
const stub = (nom, exp) => {
  const p = require.resolve(path.join(__dirname, '..', nom));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exp };
};
stub('telegram-api.js', {
  sendMessage: async (c, t, e) => { yuborilgan.push(['send', String(c), t, e]); return { ok: true, result: { message_id: 5 } }; },
  editMessageText: async (c, i, t, e) => { yuborilgan.push(['edit', String(c), t, e]); return { ok: true }; },
  answerCallbackQuery: async () => ({ ok: true }),
  reaksiya: async () => {},
  apiCall: async () => ({ ok: true, result: { username: 'claude_asadbek_bot' } }),
});
stub('miya.js', { sora: async () => '' });
stub('statistika.js', { qayd: () => {}, botlarHisoboti: () => '📊' });
const ag = require('../agentlar');

const EGA = '313364362';
const GURUH = '-100777';
const cb = (data) => ag.handleCallback({ id: 'q', data, from: { id: Number(EGA) }, message: { message_id: 3, chat: { id: Number(EGA) } } });
const tugmalar = () => JSON.stringify(yuborilgan[yuborilgan.length - 1][3] || {});

test('bo\'sh kun tartibida «tozalash» tugmasi yo\'q, «vazifa qo\'shish» va «vaqt» tugmalari bor', async () => {
  ag.start(EGA, () => GURUH, async () => '');
  yuborilgan.length = 0;
  await ag.handleText(EGA, '🏛 Majlis');
  const t = tugmalar();
  assert.doesNotMatch(t, /ag:tozala/);
  assert.match(t, /ag:qosh/);
  assert.match(t, /ag:vaqt/);
});

test('«➕ Vazifa qo\'shish» bosilgach yozilgan matn kun tartibiga tushadi', async () => {
  await cb('ag:qosh');
  assert.strictEqual(ag.kutyaptimi(), true);
  assert.strictEqual(await ag.handleText(EGA, 'Kroy rejasini tekshirish'), true);
  assert.strictEqual(ag.kutyaptimi(), false);
  yuborilgan.length = 0;
  await ag.handleText(EGA, '🏛 Majlis');
  assert.match(yuborilgan[0][2], /Kroy rejasini tekshirish/);
  assert.match(tugmalar(), /ag:tozala/);
});

test('⏰ vaqt tugmasi bilan majlis soati o\'zgaradi', async () => {
  await cb('ag:soat:1000');
  yuborilgan.length = 0;
  await ag.handleText(EGA, '🏛 Majlis');
  assert.match(yuborilgan[0][2], /10:00/);
});

test('kun tartibi bo\'sh bo\'lsa belgilangan soatda avtomatik majlis guruhga yozilmaydi', async () => {
  await cb('ag:tozala');
  yuborilgan.length = 0;
  ag.kunlikTekshir(new Date('2026-12-11T05:01:00Z')); // Toshkent 10:01
  await new Promise((r) => setTimeout(r, 20));
  assert.strictEqual(yuborilgan.filter((x) => x[1] === GURUH).length, 0);
});
