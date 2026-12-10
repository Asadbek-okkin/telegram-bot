# 📚 Bilim daftari — botlar o'zaro va odamlardan o'rganadi

Sana: 2026-12-10 · Holat: loyiha, Asadbek tasdig'ini kutmoqda

## Nima uchun

Asadbek botlar (Claude Asadbek, jamoadagi boshqa botlar, Sirojiddinning «Claude»i va Claude Code) ishlash davomida
yangi bilim, yangi odat va yangi funksiyalarni o'rganib borishini, o'rganganlarini bir-biriga o'rgatishini va bu
haqda unga botdan hisobot berib turishini xohlaydi. Faqat Sirojiddinning botidan emas, hamma botlardan, kerak bo'lsa
guruhlardagi odamlardan ham o'rganishi kerak.

## Maqsadlar

- Bitta umumiy «Bilim daftari» (serverda) — hamma manbalar shu yerga yozadi, hamma iste'molchilar shu yerdan o'qiydi.
- Manbalar: guruh yozishmalari (odamlar + Sirojiddinning «Claude»i), jamoa botlari, Claude Code (yangi funksiyalar).
- Iste'molchilar: Claude Asadbek'ning guruh suhbati, «Guruh» Claude sessiyasi, jamoa botlari, Claude Code.
- Asadbekka har kuni «📚 Bugun o'rganilganlar» hisoboti, har bilimda ✅ Saqlash / ❌ Rad etish.

## Maqsad emas

- Boshqa odamlarning Telegram botlari (ko'k «claude», guruh_boshqar_boshqa_bot) bilan Telegram orqali almashish —
  Telegram'da botlar bir-birining xabarini ko'rmaydi. Ular faqat egasi rozi bo'lib API'ga ulansa qo'shiladi.
- Botlarning kodini o'zi o'zgartirishi — «yangi funksiya» bilimi = tavsif, kodni hamon Claude Code yozadi.

## Anti-maqsadlar (shunday bo'lsa — muvaffaqiyatsizlik)

- Tasdiqlanmagan, to'qilgan yoki hazil gaplar «bilim» bo'lib tarqalishi (bugun Gemini «cho'pni noto'g'ri kesdim»
  degan uydirma yozgan — shuning uchun tasdiq shart).
- Shaxsiy/maxfiy narsalar (parol, kalit, telefon, maosh, kimningdir xatosi) daftarga tushishi.
- Hisobot har kuni bo'sh yoki shovqin bilan to'lib, Asadbek uni o'qimay qo'yishi.

## Tanlangan yo'l: A — bot o'zi yig'adi, Asadbek tasdiqlaydi

Ko'rib chiqilgan yo'llar:
- **A (tanlandi):** avtomatik yig'ish + Asadbek tasdig'i. O'rganish o'z-o'zidan, xato bilim tarqalmaydi.
- **B:** tasdiqsiz avtomatik — uydirmalar tarqalish xavfi (anti-maqsad), rad etildi.
- **C:** faqat qo'lda «eslab qol» — sodda, lekin botlar o'zi o'rganmaydi; A ichida qo'shimcha kirish sifatida qoladi.

## Qanday ishlaydi

**Daftar:** `data/bilimlar.json` — `{id, matn, tur: bilim|odat|funksiya, manba, guruh, vaqt, holat: kutilmoqda|saqlangan|rad}`.
Bir xil/juda o'xshash bilim ikki marta kirmaydi (matn yaqinligi bo'yicha).

**Manbalar:**
1. *Guruhlar:* bot ko'rgan har bir guruhning matnli xabarlari kun davomida xotirada/faylda yig'iladi (oxirgi
   24 soat, faqat matn). Kuniga bir marta (kechqurun) Gemini ulardan yangi bilim/odat/qoidalarni ajratadi —
   qat'iy ko'rsatma: faqat aniq aytilgan, ish uchun foydali, shaxsiy bo'lmagan narsalar; hazil va taxmin emas.
2. *Qo'lda:* guruhda yoki shaxsiy chatda «📚 eslab qol: …» — darrov kutilmoqda holatiga tushadi (egasi yozsa — darrov saqlangan).
3. *Jamoa botlari:* `POST /claude-pc/bilim {matn, tur}` (X-Agent-Kalit — agentlar.json dagi kalit) — bot o'rgangan
   narsani yuboradi; `POST /claude-pc/bilimlar` — saqlangan bilimlarni oladi.
4. *Claude Code:* yangi «bot-bilimlari» skilli: botga yangi funksiya qo'shilganda daftarga yozish (X-Kalit bilan,
   mavjud /claude-pc kanal), sessiya boshida saqlangan bilimlarni o'qish.

**Iste'mol:**
- Guruh suhbati (SUHBAT_TIZIM) va «Guruh» Claude sessiyasi ko'rsatmasiga saqlangan bilimlar qo'shiladi.
- agentlar.js jamoa botlariga vazifa berganda saqlangan bilimlarni `kontekst` ga qo'shadi — botlarning kodini
  o'zgartirmasdan ham ular bilimdan foydalanadi.

**Hisobot:** har kuni 20:00 (Toshkent) — kutilmoqda bo'lgan bilimlar ro'yxati, har birida ✅/❌; yangi narsa
bo'lmasa xabar yuborilmaydi. `/bilimlar` — saqlangan bilimlar ro'yxati (o'chirish tugmasi bilan).

## Cheklovlar

- Telegram: botlar boshqa botlarning xabarini ko'rmaydi.
- Gemini bepul limiti — kuniga bitta ajratish so'rovi har guruhga.
- Server diskida faqat matn saqlanadi; xabarlar 24 soatdan keyin o'chiriladi, faqat tasdiqlangan bilim qoladi.

## Quruvchiga qoldirilgan

Matn yaqinligi usuli, hisobot formati tafsilotlari, skill fayli tuzilishi, BOT-ULASH.md ga /bilim bo'limi.
