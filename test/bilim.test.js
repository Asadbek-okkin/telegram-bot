// 📚 Bilim daftari sinovlari: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Har sinov fayli uchun yangi vaqtinchalik data papkasi; tashqi modullar (tg, miya, sessiya) stub
const ROOT = path.join(__dirname, '..');
const stub = (nom, exp) => {
  const p = require.resolve(path.join(ROOT, nom));
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exp };
};
const yuborilgan = [];
let miyaJavob = '[]';
const tgStub = {
  apiCall: async (m, p) => { yuborilgan.push(['api', m, p]); return m === 'getMe' ? { ok: true, result: { username: 'claude_asadbek_bot' } } : { ok: true }; },
  sendMessage: async (c, t, e) => { yuborilgan.push(['send', String(c), t, e]); return { ok: true, result: { message_id: 500 + yuborilgan.length } }; },
  editMessageText: async (c, i, t, e) => { yuborilgan.push(['edit', String(c), t, e]); return { ok: true }; },
  answerCallbackQuery: async () => ({ ok: true }),
  reaksiya: async (c, i, e) => { yuborilgan.push(['reak', String(c), i, e]); },
  faylYukla: async () => Buffer.from('x'),
};
stub('telegram-api.js', tgStub);
stub('miya.js', { fikrla: async () => miyaJavob });
const bilim = require('../bilim');

function yangiPapka() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bilim-'));
  bilim._sinov(d);
  yuborilgan.length = 0;
  return d;
}

// ---------------------------------------------------------------- Task 1: daftar
test('yangi bilim kutilmoqda holatida qo\'shiladi', () => {
  yangiPapka();
  const r = bilim.qosh({ matn: "Zakaz-kroyda mas'ul bitta bo'ladi", tur: 'bilim', manba: 'guruh' });
  assert.strictEqual(r.yangi, true);
  assert.strictEqual(bilim.royxat('kutilmoqda').length, 1);
});

test('katta harf va ortiqcha probel bilan takror qo\'shilmaydi', () => {
  yangiPapka();
  bilim.qosh({ matn: "Zakaz-kroyda mas'ul bitta bo'ladi", tur: 'bilim', manba: 'guruh' });
  const r = bilim.qosh({ matn: "  ZAKAZ-KROYDA   mas'ul bitta bo'ladi. ", tur: 'bilim', manba: 'claude' });
  assert.strictEqual(r.yangi, false);
  assert.strictEqual(bilim.royxat().length, 1);
});

test('saqlangan bilim kontekstga tushadi, rad etilgani tushmaydi', () => {
  yangiPapka();
  const { id } = bilim.qosh({ matn: 'CNC da avval kontur kesiladi', tur: 'odat', manba: 'guruh' });
  bilim.holatQoy(id, 'saqlangan');
  assert.match(bilim.kontekst(), /CNC da avval kontur kesiladi/);
  bilim.holatQoy(id, 'rad');
  assert.strictEqual(bilim.kontekst(), '');
});

test('daftar diskdan qayta o\'qiladi (bot qayta ishga tushsa)', () => {
  const d = yangiPapka();
  bilim.qosh({ matn: 'Smeta har juma yangilanadi', tur: 'bilim', manba: 'guruh' });
  bilim._sinov(d); // xuddi qayta yuklangandek
  assert.strictEqual(bilim.royxat().length, 1);
});
