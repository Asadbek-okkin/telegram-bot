// 🖥 Serverlar: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: { sendMessage: async () => ({ ok: true }) } };
const s = require('../serverlar');

const holat1 = {
  nom: 'server-1', uptime_s: 90000, yuklama: [0.4, 0.7, 0.8], cpu: 2,
  xotira_mb: { jami: 952, bosh: 478 }, swap_mb: { jami: 2047, bosh: 1828 }, disk_gb: { jami: 47.3, band: 6.8 },
  xizmatlar: [
    { unit: 'avtobot', nom: 'Avtobot (@AvtaRo_bot) - Telegram AI bot', holat: 'active', xotira_mb: 181, ishlayapti_s: 54736 },
    { unit: 'claude-akkaunt', nom: '«Claude Asadbek» Telegram akkaunti', holat: 'failed', xotira_mb: null, ishlayapti_s: null },
    { unit: 'uygoq', nom: 'idle himoya', holat: 'active', xotira_mb: 0, ishlayapti_s: 100 },
  ],
  loglar: { 'ovchi (katta server qidiruvi)': '12-13 07:31 urinish 271: hamma joy band' },
};

test('matn: loyihalar, disk, xotira va to\'xtagan xizmat ko\'rinadi', () => {
  const m = s.matnYasa([{ server: s.SERVERLAR[0], holat: holat1 }, { server: s.SERVERLAR[1], xato: 'timeout' }], []);
  assert.match(m, /Server-1/);
  assert.match(m, /Avtobot/);
  assert.match(m, /181 MB/);
  assert.match(m, /6\.8 \/ 47\.3 GB/);
  assert.match(m, /❌ «Claude Asadbek»/);           // to'xtagan loyiha ajralib turadi
  assert.doesNotMatch(m, /idle himoya/);            // yordamchi xizmatlar ro'yxatga kirmaydi
  assert.match(m, /Yordamchi xizmatlar: 1/);
  assert.match(m, /hamma joy band/);                // ovchi holati
  assert.match(m, /🔴 Server-2.*javob bermadi/s);   // yetib bo'lmagan server
});

test('tahlil: disk o\'sishi kunlik hisoblanadi va to\'lish muddati chiqadi', () => {
  const kun = 86400;
  const tarix = [
    { t: 1000, nom: 'server-1', disk: 5.8, disk_jami: 47.3, bosh_mb: 500 },
    { t: 1000 + 2 * kun, nom: 'server-1', disk: 6.8, disk_jami: 47.3, bosh_mb: 456 },
  ];
  const t = s.tahlil(tarix, 'server-1');
  assert.strictEqual(t.disk_kunlik_gb, 0.5);
  assert.strictEqual(t.tolish_kun, 81);   // (47.3-6.8)/0.5
  assert.strictEqual(t.min_bosh_mb, 456);
});

test('tahlil: tarix kam bo\'lsa hisoblamaydi', () => {
  assert.strictEqual(s.tahlil([{ t: 1, nom: 'server-1', disk: 5 }], 'server-1'), null);
});

test('«🖥 Serverlar» tugmasi qabul qilinadi, boshqa matn yo\'q', async () => {
  const eski = s._yuklash;
  s._yuklash = async () => [{ server: s.SERVERLAR[0], holat: holat1 }];
  assert.strictEqual(await s.handleText('1', 'salom'), false);
  assert.strictEqual(await s.handleText('1', s.TUGMA), true);
  s._yuklash = eski;
});
