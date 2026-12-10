// 🌅 Ertalabki xulosa: 08:00 da server + kompyuter (kameralar, ofis kompyuterlari, CNC) holati bitta xabarda
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const xulosa = require('../xulosa');

const PC = {
  ok: true,
  kameralar: { jami: 14, ochiq: ['Hovli', 'kanal 10'] },
  kompyuterlar: { jami: 16, yoniq: ['Admin kompyuter', 'Rover', 'RDP server (doim yoniq)'], ochiq: ['Kassa', 'Arra'] },
};

test('kompyuter yoniq bo\'lsa - kameralar, ofis kompyuterlari, CNC va server qismi', () => {
  const m = xulosa.matnYasash({ pc: PC, kecha: { claude_xabar: 5, agent_claude: 2 }, bilimKutilmoqda: 3, botlar: { yoniq: 6, jami: 7, toxtagan: ['GPS'] } });
  assert.match(m, /🌅/);
  assert.match(m, /12\/14/); // kameralar
  assert.match(m, /Hovli/);
  assert.match(m, /3\/16/); // kompyuterlar
  assert.match(m, /Rover.*ishlayapti|CNC.*yoniq/i);
  assert.match(m, /6\/7/);
  assert.match(m, /GPS/);
  assert.match(m, /3 ta/); // bilim
  assert.match(m, /7/); // kechagi amallar jami
  assert.ok(m.length < 4000);
});

test('kompyuter o\'chiq bo\'lsa - shu aytiladi, server qismi baribir chiqadi', () => {
  const m = xulosa.matnYasash({ pc: { ok: false, xato: "kompyuter bilan aloqa yo'q", ulanmagan: true }, kecha: {}, bilimKutilmoqda: 0, botlar: { yoniq: 7, jami: 7, toxtagan: [] } });
  assert.match(m, /kompyuter o'chiq/i);
  assert.match(m, /7\/7/);
  assert.doesNotMatch(m, /undefined|NaN/);
});

test('08:00 da bir marta yuboriladi, kompyuterdan «xulosa» so\'raladi', async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'xulosa-'));
  const yuborildi = [];
  const berilgan = [];
  const yordam = {
    buyruq: async (b) => { berilgan.push(b); return PC; },
    yubor: async (m) => { yuborildi.push(m); return { ok: true }; },
    serverQismi: async () => ({ kecha: {}, bilimKutilmoqda: 0, botlar: { yoniq: 1, jami: 1, toxtagan: [] } }),
  };
  await xulosa.vaqtTekshir(new Date('2026-12-11T07:59:00+05:00'), d, yordam);
  await xulosa.vaqtTekshir(new Date('2026-12-11T08:00:00+05:00'), d, yordam);
  await xulosa.vaqtTekshir(new Date('2026-12-11T08:01:00+05:00'), d, yordam);
  assert.strictEqual(yuborildi.length, 1);
  assert.strictEqual(berilgan[0].amal, 'xulosa');
  await xulosa.vaqtTekshir(new Date('2026-12-12T08:00:00+05:00'), d, yordam);
  assert.strictEqual(yuborildi.length, 2);
});
