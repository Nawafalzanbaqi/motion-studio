<div dir="rtl">

# Motion Studio

[English](README.md)

استوديو فيديو يعمل داخل [Claude Code](https://code.claude.com/docs/en/setup). أنت تصف الفيديو وتعتمد الخطوات، وثمانية وكلاء يكتبون ويبنون ويسجلون الصوت ويراجعون ويُخرجون الملفات.

- موشن جرافيك **بالعربية والإنجليزية**، بمقاسي **16:9 و 9:16**
- أربعة أنواع: إعلان، وسوشيال، وشرح، ومنتج
- الصورة بـ [HyperFrames](https://github.com/heygen-com/hyperframes) و GSAP، والصوت من [ElevenLabs](https://elevenlabs.io)
- لوحة متابعة حية على جهازك: المراحل والوكلاء والتوكنز والأرصدة

> **نسخة مبكرة.** الرندر مجرّب على Windows 11. التجربة الكاملة بأصوات ElevenLabs الحقيقية ما زالت قيد الاختبار. لم يُجرَّب على macOS و Linux.

## 1. ما تحتاجه

| | |
|---|---|
| Claude Code | مع اشتراك Claude أو حساب API |
| [Node.js](https://nodejs.org) | نسخة 22.19 أو أحدث |
| [Git](https://git-scm.com) | |
| FFmpeg | على ويندوز: <code dir="ltr">winget install Gyan.FFmpeg</code> |
| حساب ElevenLabs | للصوت والموسيقى والمؤثرات، بخطة تسمح بمفتاح API |
| الذاكرة | 8 جيجابايت تكفي، على أن يكون 2 منها حرًا أثناء الرندر |

## 2. التثبيت

</div>

```
git clone https://github.com/Nawafalzanbaqi/motion-studio.git
cd motion-studio
npm run setup
```

<div dir="rtl">

الأمر `setup` يجهّز ملفات هويتك، ويحمّل HyperFrames، ويدخلك إلى Claude و ElevenLabs، ثم يفحص الجهاز. يمكنك تكراره في أي وقت.

## 3. الاتصال بـ Claude و ElevenLabs

- من الطرفية: `npm run connect`
- أو من لوحة المتابعة: زر «سجّل الدخول» لـ Claude، وزر «أضف المفتاح» لـ ElevenLabs.

مفتاح ElevenLabs تجده في موقعهم: Developers ثم API Keys. يُحفظ في ملف `.env` على جهازك فقط، ولا يظهر بعد الحفظ.

## 4. أول فيديو

افتح المجلد في Claude Code واكتب `/new-video`. سيسألك عن الفيديو، ثم يعرض عليك السكربت والستوريبورد وينتظر `/approve`. إن أردت تعديلًا فاكتب `/reject` مع ملاحظتك، أو قلها بكلامك.

بعد نجاح المراجعة يُخرج `/render` الملفات النهائية، وتجدها في <code dir="ltr">videos/my-video/out</code>، حيث `my-video` هو اسم الفيديو.

## 5. لوحة المتابعة

شغّل `npm run dashboard` ثم افتح http://localhost:4317. لرؤيتها ببيانات تجريبية: http://localhost:4317/?demo

## 6. الأوامر

داخل Claude Code:

</div>

```
/new-video  /approve  /reject  /status  /adapt  /render
/hooks  /save-as-preset  /batch  /doctor  /update
```

<div dir="rtl">

في الطرفية:

| الأمر | ماذا يفعل |
|---|---|
| `npm run connect` | الاتصال بـ Claude و ElevenLabs |
| `npm run doctor` | يفحص الجهاز ويقول ما الناقص |
| `npm run libs` | يعرض المكتبات ونسخها |
| `npm run libs -- update` | يحدّث المكتبات |
| `npm run libs -- set gsap 3.15.0` | يختار نسخة أخرى من مكتبة |
| `npm run update` | يثبّت أحدث نسخة من الاستوديو |
| `npm run smoke` | رندر تجريبي من 3 ثوانٍ بالمقاسين، دون أرصدة |
| `npm test` | كل الاختبارات، دون أرصدة. القائمة الكاملة: [docs/TESTING.md](docs/TESTING.md) |

## 7. عملك يبقى لك

فيديوهاتك وهويتك وأصواتك ومراجعك ودروسك ليست جزءًا من هذا المشروع. لا تُرفع إلى GitHub، ولا تمسّها التحديثات. كل اعتماد يُحفظ في سجل خاص على جهازك (`.private.git`).

## 8. التحديثات

عند صدور نسخة جديدة يظهر إشعار في لوحة المتابعة وفي Claude Code مع ما الجديد. للتثبيت اكتب `/update`. يسأل الاستوديو GitHub مرة كل 12 ساعة على الأكثر، ولا يرسل عنك شيئًا. لإيقاف ذلك اضبط المتغير `MOTION_STUDIO_NO_UPDATE_CHECK=1`.

## 9. التكلفة

الاستوديو مجاني. Claude و ElevenLabs يحاسبانك حسب خطتك عندهما. ويسألك الاستوديو قبل توليد صور أو فيديو تتجاوز تكلفتها الحد المكتوب في القالب.

لدفعات طويلة من الفيديوهات يمكنك استخدام `/autocompact` في Claude Code.

## الرخصة

[MIT](LICENSE). أعمال الآخرين المستخدمة مذكورة في [THIRD_PARTY.md](THIRD_PARTY.md).

</div>
