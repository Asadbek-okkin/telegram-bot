// Kompyuterga buyruqlar navbati: ketma-ket yuborilgan buyruqlar yo'qolmasligi kerak
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { EventEmitter } = require('events');

const ROOT = path.join(__dirname, '..');
const stub = (nom, exp) => {
  const p = require.resolve(path.join(ROOT, nom));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exp };
};
const yuborilgan = [];
stub('telegram-api.js', { apiCall: async () => ({ ok: true }), sendMessage: async (c, t, e) => { yuborilgan.push([t, e]); return { ok: true, result: { message_id: 500 + yuborilgan.length } }; }, editMessageText: async () => ({ ok: true }), answerCallbackQuery: async () => ({}), reaksiya: async () => {} });
stub('statistika.js', { qayd: () => {} });
process.env.CLAUDE_SESSIYA_FAYL = path.join(require('os').tmpdir(), `cs-sinov-${process.pid}.json`);
const cs = require('../claude-sessiya');

// Hook'ning /holat yoki /kut so'rovi: javob JSON'ini qaytaradi
function sorov(yol, tana) {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    Object.assign(req, { method: 'POST', url: '/claude-pc' + yol, headers: { 'x-kalit': 'k' } });
    const res = new EventEmitter();
    Object.assign(res, { writableEnded: false, writeHead() {}, end(s) { this.writableEnded = true; resolve(JSON.parse(s || '{}')); } });
    cs.handleHttp(req, res, () => true);
    req.emit('data', JSON.stringify(tana));
    req.emit('end');
  });
}

// Kuzatuvchining bitta /vs-kut so'rovi: javobda kelgan buyruqni qaytaradi
function vsKut() {
  return new Promise((resolve) => {
    const req = new EventEmitter();
    Object.assign(req, { method: 'POST', url: '/claude-pc/vs-kut', headers: { 'x-kalit': 'k' } });
    const res = new EventEmitter();
    Object.assign(res, { writableEnded: false, writeHead() {}, end(s) { this.writableEnded = true; resolve(JSON.parse(s || '{}').buyruq); } });
    cs.handleHttp(req, res, () => true);
    req.emit('end');
  });
}
function natija(id) {
  const req = new EventEmitter();
  Object.assign(req, { method: 'POST', url: '/claude-pc/vs-natija', headers: { 'x-kalit': 'k' } });
  const res = new EventEmitter();
  Object.assign(res, { writeHead() {}, end() {} });
  cs.handleHttp(req, res, () => true);
  req.emit('data', JSON.stringify({ id, ok: true }));
  req.emit('end');
}

const yokVaqt = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(null), ms))]);

test('kuzatuvchi band paytida ketma-ket yuborilgan buyruqlar yo\'qolmaydi - navbat bilan yetadi', async () => {
  const k1 = vsKut(); // kuzatuvchi ulangan va kutyapti
  await new Promise((r) => setImmediate(r)); // so'rov tanasi o'qilib, kutuvchi ro'yxatga tushsin
  const a = cs.kuzatuvchigaBuyruq({ amal: 'guruh', matn: 'A' }, 5000);
  const ba = await k1;
  assert.strictEqual(ba.matn, 'A');
  // kuzatuvchi A bilan band - B va C navbatda turishi kerak
  const b = cs.kuzatuvchigaBuyruq({ amal: 'guruh', matn: 'B' }, 5000);
  const c = cs.kuzatuvchigaBuyruq({ amal: 'guruh', matn: 'C' }, 5000);
  const bb = await yokVaqt(vsKut(), 300);
  const bc = await yokVaqt(vsKut(), 300);
  assert.deepStrictEqual([bb && bb.matn, bc && bc.matn], ['B', 'C']);
  natija(ba.id); natija(bb.id); natija(bc.id);
  const r = await Promise.all([a, b, c]);
  assert.ok(r.every((x) => x.ok));
});

test('📞 qo\'ng\'iroq/ovoz buyrug\'ining «kimga» maydoni kompyuterga yetadi', async () => {
  const k = vsKut();
  await new Promise((r) => setImmediate(r));
  const p = cs.kuzatuvchigaBuyruq({ amal: 'qongiroq', kimga: 313364362, matn: 'qalesiz' }, 5000);
  const b = await k;
  assert.strictEqual(b.kimga, 313364362);
  assert.strictEqual(b.matn, 'qalesiz');
  natija(b.id);
  await p;
});

test('jonli karta tushunarli: soxta jarayon chizig\'i yo\'q, sessiya nomi belgilangan', () => {
  const s = { mavzu: 'Guruh boti buyruqlari', qadamlar: [{ b: '💻', m: 'Buyruq — Bilimlarni qayta o\'qish' }], qadamSoni: 1 };
  const m = cs.jarayonMatni(s, { matn: 'salom' }, { boshlandi: Date.now(), iboraBosh: 0 }, 0);
  assert.doesNotMatch(m, /[▓░]/);
  assert.match(m, /🗂 Sessiya: \S+ Guruh boti buyruqlari/); // rangli belgi + nom
  assert.match(m, /🔧 Bajarilgan harakatlar: 1 ta/);
});

test('🧠 qaysi model ishlayotgani jonli kartada ko\'rinadi', async () => {
  const sid = '44444444-4444-4444-4444-444444444444';
  await sorov('/holat', { sid, holat: 'ishlayapti', model: 'claude-opus-5-5' });
  const s = cs._sinov.sessiya(sid);
  assert.match(cs.jarayonMatni(s, { matn: 'x' }, { boshlandi: Date.now(), iboraBosh: 0 }, 0), /🧠 Model: Opus 5\.5/);
  assert.strictEqual(cs.modelNomi('claude-sonnet-5-5'), 'Sonnet 5.5');
  assert.strictEqual(cs.modelNomi('claude-fable-5-2'), 'Fable 5.2');
  assert.strictEqual(cs.modelNomi('claude-haiku-4-5-20251001'), 'Haiku 4.5');
});

test('har sessiyaning o\'z rangli belgisi bor va unga o\'zingiz nom bera olasiz — hamma xabarda ko\'rinadi', async () => {
  const sid = '55555555-5555-5555-5555-555555555555';
  await sorov('/holat', { sid, holat: 'tayyor', mavzu: 'Guruh boti buyruqlari' });
  const s = cs._sinov.sessiya(sid);
  const r = cs.rang(s);
  assert.match(r, /^(🟦|🟩|🟪|🟧|🟥|🟫|🟨|⬛)$/);
  assert.strictEqual(cs.rang(s), r); // har doim bir xil
  // ✏️ Nom berish tugmasi -> keyingi matn sessiya nomi bo'ladi
  await cs.handleCallback({ id: 'c', data: `cs:nom:${sid.slice(0, 12)}`, message: { message_id: 1 } });
  assert.strictEqual(await cs.handleMessage({ message_id: 2, text: 'Botni kuchaytirish' }), true);
  const j = cs.jarayonMatni(s, { matn: 'x' }, { boshlandi: Date.now(), iboraBosh: 0 }, 0);
  assert.match(j, new RegExp(`${r} Botni kuchaytirish`));
  assert.doesNotMatch(j, /Guruh boti buyruqlari/);
});

test('↩️ har «Claude javobi» ostida «shu sessiyaga javob» tugmasi — bosilsa keyingi matn aynan o\'sha sessiyaga ketadi', async () => {
  const a = '66666666-6666-6666-6666-666666666666';
  const b = '77777777-7777-7777-7777-777777777777';
  await sorov('/holat', { sid: a, holat: 'tayyor', mavzu: 'A sessiya', xabar: 'A dan savol?', bildir: true });
  await sorov('/holat', { sid: b, holat: 'tayyor', mavzu: 'B sessiya', xabar: 'B dan savol?', bildir: true });
  await new Promise((r) => setTimeout(r, 20));
  const aJavob = yuborilgan.find(([t]) => /A dan savol/.test(t));
  const tugma = JSON.stringify(aJavob[1] && aJavob[1].reply_markup);
  assert.match(tugma, new RegExp(`cs:jav:${a.slice(0, 12)}`));
  await cs.handleCallback({ id: 'c', data: `cs:jav:${a.slice(0, 12)}`, message: { message_id: 9 } });
  assert.strictEqual(await cs.handleMessage({ message_id: 10, text: 'A ga javobim' }), true);
  assert.deepStrictEqual(cs._sinov.sessiya(a).navbat.map((n) => n.matn), ['A ga javobim']);
  assert.deepStrictEqual(cs._sinov.sessiya(b).navbat || [], []);
});

test('➕ «Yangi sessiya» tugmasi: yozilgan topshiriq kompyuterga yangi Claude sessiyasini ochish buyrug\'i bo\'lib boradi', async () => {
  const sid = '88888888-8888-8888-8888-888888888888';
  await sorov('/holat', { sid, holat: 'tayyor', mavzu: 'Bor sessiya' });
  // sessiyalar ro'yxatida tugma bor
  await cs.handleCallback({ id: 'c', data: 'cs:yangila', message: { message_id: 1 } });
  const k = vsKut();
  await new Promise((r) => setImmediate(r));
  await cs.handleCallback({ id: 'c', data: 'cs:yangi', message: { message_id: 11 } });
  assert.match(yuborilgan[yuborilgan.length - 1][0], /topshiriq/i);
  const ish = cs.handleMessage({ message_id: 12, text: 'Kamera skriptini tekshir' });
  const b = await yokVaqt(k, 500);
  assert.ok(b, 'kompyuterga buyruq bormadi');
  assert.strictEqual(b.amal, 'yangi_sessiya');
  assert.strictEqual(b.matn, 'Kamera skriptini tekshir');
  natija(b.id);
  assert.strictEqual(await ish, true);
  assert.match(yuborilgan[yuborilgan.length - 1][0], /✅ Yangi sessiya ochildi/);
  // keyingi oddiy matn endi yangi sessiya ochmaydi
  assert.strictEqual(await cs.handleMessage({ message_id: 13, text: 'oddiy gap' }), false);
});

test('➕ ro\'yxat tugmalarida «Yangi sessiya» bor', () => {
  assert.match(JSON.stringify(cs.tugmalar([])), /cs:yangi"/);
});

test('bo\'sh sessiya xabarni olib uyg\'onmasa - xabar yo\'qolmaydi, navbatga qaytadi va ogohlantiriladi', async () => {
  const sid = '11111111-1111-1111-1111-111111111111';
  await sorov('/holat', { sid, holat: 'tayyor', mavzu: 'SSH tunnel' });
  cs._sinov.navbatgaQoy(cs._sinov.sessiya(sid), 'vazifa 1', null, null);
  const r = await sorov('/kut', { sid });
  assert.deepStrictEqual(r.xabarlar, ['vazifa 1']);
  // 2 daqiqa o'tdi, sessiya ishlay boshlamadi (uyg'onmadi)
  const ogoh = cs.yetkazishTekshir(Date.now() + 120000);
  assert.deepStrictEqual(ogoh, [sid]);
  assert.deepStrictEqual(cs._sinov.sessiya(sid).navbat.map((n) => n.matn), ['vazifa 1']);
  // uyg'onmagan sessiyaning kutuvchisiga qayta berilmaydi (aylanib qolmasin)...
  const r2 = await Promise.race([sorov('/kut', { sid }), new Promise((ok) => setTimeout(() => ok('ushlandi'), 200))]);
  assert.strictEqual(r2, 'ushlandi');
  // ...sessiya ishlay boshlaganda (PostToolUse) xabar yetadi
  const r3 = await sorov('/holat', { sid, holat: 'ishlayapti', ol: true });
  assert.deepStrictEqual(r3.xabarlar, ['vazifa 1']);
});

test('sessiya xabarni olib asbobsiz javob bersa (faqat Stop + javob) - ogohlantirish yo\'q', async () => {
  const sid = '33333333-3333-3333-3333-333333333333';
  await sorov('/holat', { sid, holat: 'tayyor' });
  cs._sinov.navbatgaQoy(cs._sinov.sessiya(sid), 'salom', null, null);
  await sorov('/kut', { sid });
  await sorov('/holat', { sid, holat: 'tayyor', xabar: 'Va alaykum assalom', ol: true });
  assert.deepStrictEqual(cs.yetkazishTekshir(Date.now() + 120000), []);
});

test('sessiya xabarni olib ishlay boshlasa - ogohlantirish yo\'q', async () => {
  const sid = '22222222-2222-2222-2222-222222222222';
  await sorov('/holat', { sid, holat: 'tayyor' });
  cs._sinov.navbatgaQoy(cs._sinov.sessiya(sid), 'vazifa 2', null, null);
  await sorov('/kut', { sid });
  await sorov('/holat', { sid, holat: 'ishlayapti' });
  assert.deepStrictEqual(cs.yetkazishTekshir(Date.now() + 120000), []);
  assert.deepStrictEqual(cs._sinov.sessiya(sid).navbat, []);
});
