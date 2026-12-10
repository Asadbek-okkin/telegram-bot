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
stub('telegram-api.js', { apiCall: async () => ({ ok: true }), sendMessage: async () => ({ ok: true }), editMessageText: async () => ({ ok: true }), answerCallbackQuery: async () => ({}), reaksiya: async () => {} });
stub('statistika.js', { qayd: () => {} });
const cs = require('../claude-sessiya');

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
  assert.match(m, /🗂 Sessiya: Guruh boti buyruqlari/);
  assert.match(m, /🔧 Bajarilgan harakatlar: 1 ta/);
});
