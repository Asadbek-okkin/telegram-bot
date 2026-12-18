// 🧾 Guruh yozishmalari tahlili: /tahlil - AI xulosasi egasiga shaxsiy chatda
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const yuborilgan = [];
const tgStub = {
  apiCall: async (m, p) => { yuborilgan.push(['api', m, p]); return { ok: true }; },
  sendMessage: async (c, t, e) => { yuborilgan.push(['send', String(c), t, e]); return { ok: true, result: { message_id: 1 } }; },
  answerCallbackQuery: async (id, e) => { yuborilgan.push(['javob', id, e]); return { ok: true }; },
};
const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: tgStub };
const gt = require('../guruh-tahlil');

const EGA = '313364362';
const T = (s) => Date.parse(s);
const guruh = { id: -100777, type: 'supergroup', title: 'Ishxona' };
const xabar = (text, from, sana) => ({ message_id: Math.floor(Math.random() * 1e6), chat: guruh, from, text, date: Math.floor(sana / 1000) });
const bobur = { id: 42, first_name: 'Bobur' };
const ega = { id: Number(EGA), first_name: 'Asadbek' };
const sorovlar = [];
const yangi = () => {
  gt._sinov(fs.mkdtempSync(path.join(os.tmpdir(), 'gt-')), async (msgs, tizim) => { sorovlar.push({ msgs, tizim }); return '📌 Asosiy mavzu: stol buyurtmasi'; });
  yuborilgan.length = 0;
  sorovlar.length = 0;
};
const kut = () => new Promise((r) => setTimeout(r, 20));

test('guruh xabarlari yoziladi; /tahlil AI xulosasini egasiga shaxsiy chatda yuboradi', async () => {
  yangi();
  const now = T('2026-12-18T10:00:00Z');
  gt.yoz(xabar('Stol buyurtmasi qachon tayyor?', bobur, now - 3600e3));
  gt.yoz(xabar('Ertaga 15:00 da', { id: 43, first_name: 'Sardor', username: 'sardor_k' }, now - 1800e3));
  gt.yoz({ ...xabar('', bobur, now), text: undefined, photo: [{}] }); // matnsiz - yozilmaydi
  assert.strictEqual(gt.xabarlar(guruh.id, now).length, 2);

  assert.strictEqual(await gt.handleGroupMessage(xabar('/tahlil', ega, now), now), true);
  await kut();
  assert.ok(yuborilgan.some((x) => x[0] === 'api' && x[1] === 'deleteMessage')); // buyruq guruhda qolmaydi
  assert.ok(!yuborilgan.some((x) => x[0] === 'send' && x[1] === String(guruh.id))); // guruhga hech narsa yozilmaydi
  const javob = yuborilgan.filter((x) => x[0] === 'send' && x[1] === EGA).map((x) => x[2]).join('\n');
  assert.match(javob, /Ishxona/);
  assert.match(javob, /stol buyurtmasi/);
  assert.match(sorovlar[0].msgs[0].content, /Bobur: Stol buyurtmasi qachon tayyor\?/);
  assert.match(sorovlar[0].msgs[0].content, /Sardor: Ertaga 15:00 da/);
  assert.doesNotMatch(sorovlar[0].msgs[0].content, /\/tahlil/); // buyruqning o'zi tahlilga kirmaydi
});

test('/tahlil 2 — faqat oxirgi 2 soat; eski (48 soatdan oshgan) xabarlar tashlanadi', async () => {
  yangi();
  const now = T('2026-12-18T10:00:00Z');
  gt.yoz(xabar('juda eski', bobur, now - 50 * 3600e3));
  gt.yoz(xabar('kechagi gap', bobur, now - 5 * 3600e3));
  gt.yoz(xabar('yangi gap', bobur, now - 600e3));
  assert.deepStrictEqual(gt.xabarlar(guruh.id, now).map((x) => x.t), ['kechagi gap', 'yangi gap']);
  await gt.handleGroupMessage(xabar('/tahlil 2', ega, now), now);
  await kut();
  assert.match(sorovlar[0].msgs[0].content, /yangi gap/);
  assert.doesNotMatch(sorovlar[0].msgs[0].content, /kechagi gap/);
});

test('egasi bo\'lmasa /tahlil ishlamaydi; xabar bo\'lmasa AI so\'ralmaydi', async () => {
  yangi();
  const now = T('2026-12-18T10:00:00Z');
  assert.strictEqual(await gt.handleGroupMessage(xabar('/tahlil', bobur, now), now), false);
  assert.strictEqual(await gt.handleGroupMessage(xabar('/tahlil', ega, now), now), true);
  await kut();
  assert.strictEqual(sorovlar.length, 0);
  assert.match(yuborilgan.find((x) => x[0] === 'send' && x[1] === EGA)[2], /xabar yo'q/i);
});

test('shaxsiy chatda /tahlil — guruhlar ro\'yxati tugmalar bilan; tugma bosilsa tahlil', async () => {
  yangi();
  const now = Date.now();
  gt.yoz(xabar('salom hammaga', bobur, now - 60e3));
  assert.strictEqual(await gt.handleText(EGA, '/tahlil'), true);
  const s = yuborilgan.find((x) => x[0] === 'send');
  assert.match(s[2], /Ishxona/);
  const cb = s[3].reply_markup.inline_keyboard[0][0].callback_data;
  assert.strictEqual(cb, `gx:${guruh.id}`);
  assert.strictEqual(await gt.handleText(EGA, 'salom'), false);
  assert.strictEqual(await gt.handleCallback({ id: 'c1', from: ega, data: cb, message: { chat: { id: Number(EGA) } } }), true);
  await kut();
  assert.strictEqual(sorovlar.length, 1);
  assert.strictEqual(await gt.handleCallback({ id: 'c2', from: ega, data: 'boshqa' }), false);
});
