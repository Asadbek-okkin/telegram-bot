// 🖥 Serverlar: node --test test/
const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

const p = require.resolve(path.join(__dirname, '..', 'telegram-api.js'));
require.cache[p] = { id: p, filename: p, loaded: true, exports: { sendMessage: async () => ({ ok: true }) } };
const s = require('../serverlar');

test('15.12: bitta server - Hetzner, holat 127.0.0.1:8397 dan olinadi', () => {
  assert.strictEqual(s.SERVERLAR.length, 1);
  assert.strictEqual(s.SERVERLAR[0].url, 'http://127.0.0.1:8397/');
  assert.match(s.SERVERLAR[0].sarlavha, /Hetzner/);
});

// Quyidagi testlar ikki serverli holatni tekshiradi (mantiq server soniga bog'liq emas)
const S1 = { nom: 'server-1', sarlavha: 'Server-1', ip: '1.1.1.1', url: 'http://x/' };
const S2 = { nom: 'server-2', sarlavha: 'Server-2', ip: '2.2.2.2', url: 'http://y/' };
test('sinov serverlari', () => { s.SERVERLAR.splice(0, s.SERVERLAR.length, S1, S2); });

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

test('qarshi zaxira: bor bo\'lsa sanasi, eskirgan bo\'lsa ogohlantirish', () => {
  const hozir = Math.floor(Date.now() / 1000);
  const yangi = s.matnYasa([{ server: s.SERVERLAR[0], holat: { ...holat1, qarshi_zaxira: { soni: 4, oxirgi: hozir - 3600 } } }], []);
  assert.match(yangi, /🗄 Server-2 zaxirasi shu yerda: 4 ta/);
  const eski = s.matnYasa([{ server: s.SERVERLAR[0], holat: { ...holat1, qarshi_zaxira: { soni: 1, oxirgi: hozir - 3 * 86400 } } }], []);
  assert.match(eski, /⚠️.*3 kun/);
  const yoq = s.matnYasa([{ server: s.SERVERLAR[0], holat: { ...holat1, qarshi_zaxira: { soni: 0, oxirgi: null } } }], []);
  assert.match(yoq, /hali kelmagan/);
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

// 🛠 Boshqarish: callback oqimi (tg va server so'rovlari soxta)
function soxtaTg() {
  const tahrir = [];
  const tgMod = require.cache[p].exports;
  tgMod.answerCallbackQuery = async () => ({ ok: true });
  tgMod.editMessageText = async (c, m, t, e) => { tahrir.push({ t, e }); return { ok: true }; };
  return tahrir;
}
const cq = (data) => ({ id: 'q', data, message: { chat: { id: 1 }, message_id: 5 } });
const tugmaMatnlari = (e) => e.reply_markup.inline_keyboard.flat().map((b) => `${b.text}|${b.callback_data}`);

test('🛠 Boshqarish: faqat ruxsat etilgan loyihalar tugma bo\'ladi', async () => {
  const tahrir = soxtaTg();
  s._yuklash = async () => [{ server: s.SERVERLAR[0], holat: { ...holat1, boshqariladi: ['avtobot'] } }, { server: s.SERVERLAR[1], xato: 'x' }];
  assert.strictEqual(await s.handleCallback(cq('srv:b')), true);
  const t = tugmaMatnlari(tahrir[0].e);
  assert.ok(t.some((x) => x.endsWith('|srv:p:0:avtobot')), t);
  assert.ok(!t.some((x) => x.includes('uygoq') || x.includes('claude-akkaunt')), t);
});

test('📜 Oxirgi xatolar va 🔄 qayta yoqish (tasdiq bilan)', async () => {
  const tahrir = soxtaTg();
  const chaqiruv = [];
  s._amal = async (server, yol, unit, usul) => { chaqiruv.push([server.nom, yol, unit, usul]); return yol === '/log' ? { xato_bor: true, qatorlar: ['Traceback ...', 'KeyError'] } : { ok: true }; };
  await s.handleCallback(cq('srv:p:0:avtobot'));
  assert.ok(tugmaMatnlari(tahrir[0].e).includes('📜 Oxirgi xatolar|srv:l:0:avtobot'));
  await s.handleCallback(cq('srv:l:0:avtobot'));
  assert.match(tahrir[1].t, /KeyError/);
  await s.handleCallback(cq('srv:r:0:avtobot'));          // avval tasdiq so'raladi, hali qayta yoqilmaydi
  assert.ok(!chaqiruv.some((c) => c[1] === '/qayta'));
  assert.ok(tugmaMatnlari(tahrir[2].e).includes('✅ Ha, qayta yoq|srv:R:0:avtobot'));
  await s.handleCallback(cq('srv:R:0:avtobot'));
  assert.deepStrictEqual(chaqiruv.at(-1), ['server-1', '/qayta', 'avtobot', 'POST']);
  assert.match(tahrir.at(-1).t, /qayta yoqil/);
  assert.strictEqual(await s.handleCallback(cq('srv:R:9:avtobot')), true); // noto'g'ri server - jim
  assert.strictEqual(chaqiruv.filter((c) => c[1] === '/qayta').length, 1);
});

test('«🖥 Serverlar» tugmasi qabul qilinadi, boshqa matn yo\'q', async () => {
  const eski = s._yuklash;
  s._yuklash = async () => [{ server: s.SERVERLAR[0], holat: holat1 }];
  assert.strictEqual(await s.handleText('1', 'salom'), false);
  assert.strictEqual(await s.handleText('1', s.TUGMA), true);
  s._yuklash = eski;
});
