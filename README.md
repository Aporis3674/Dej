<a id="top"></a>

<h1 align="center">دژ · Dej</h1>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/dnd-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="docs/dnd-light.svg">
    <img src="docs/dnd-dark.svg" alt="Dungeons &amp; Dragons" width="300">
  </picture>
</p>

<p align="center" dir="rtl">
  <b>یه میز مجازی برای دی‌انددی، به فارسی و انگلیسی</b><br>
  نقشه و شخصیت‌ها روی کامپیوتر میزبان می‌مونن؛ دوستات با مرورگر گوشیشون هم می‌تونن بازی کنن.
</p>

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/Aporis3674/Dej?style=for-the-badge&label=License&labelColor=18141f&color=eac48a" alt="MIT License"></a>
  <a href="https://github.com/Aporis3674/Dej/stargazers"><img src="https://img.shields.io/github/stars/Aporis3674/Dej?style=for-the-badge&logo=github&logoColor=eac48a&label=Stars&labelColor=18141f&color=2d2638" alt="GitHub Stars"></a>
  <a href="https://github.com/Aporis3674/Dej/commits/main"><img src="https://img.shields.io/github/last-commit/Aporis3674/Dej?style=for-the-badge&logo=git&logoColor=eac48a&label=Updated&labelColor=18141f&color=2d2638" alt="Last Commit"></a>
  <a href="https://github.com/Aporis3674/Dej/issues"><img src="https://img.shields.io/github/issues/Aporis3674/Dej?style=for-the-badge&logo=github&logoColor=eac48a&label=Issues&labelColor=18141f&color=2d2638" alt="Open Issues"></a>
</p>

<p align="center">
  <img src="https://img.shields.io/badge/D%26D%205e-Virtual%20Tabletop-eac48a?style=flat-square&logo=dungeonsanddragons&logoColor=eac48a&labelColor=18141f" alt="D&D 5e Virtual Tabletop">
  <img src="https://img.shields.io/badge/Node.js-20%2B-3c873a?style=flat-square&logo=nodedotjs&logoColor=white&labelColor=18141f" alt="Node.js 20+">
  <img src="https://img.shields.io/badge/Dependencies-Zero-8ad9ad?style=flat-square&labelColor=18141f" alt="Zero Dependencies">
  <img src="https://img.shields.io/badge/Bilingual-FA%20%7C%20EN-eac48a?style=flat-square&labelColor=18141f" alt="Bilingual Persian and English">
  <img src="https://img.shields.io/badge/Network-LAN%20%26%20Offline-4a6fa5?style=flat-square&labelColor=18141f" alt="LAN and Offline Ready">
  <img src="https://img.shields.io/github/languages/top/Aporis3674/Dej?style=flat-square&logo=javascript&logoColor=f7df1e&labelColor=18141f&color=2d2638" alt="Top Language">
</p>

<p align="center">
  <img src="docs/dej.gif" alt="اژدهای پیکسلی دژ بر فراز قلعه، زیر نور ماه" width="100%">
</p>

<p align="center">
  <a href="https://github.com/Aporis3674/Dej/archive/refs/heads/main.zip"><img src="https://img.shields.io/badge/Download-Dej%20ZIP-eac48a?style=for-the-badge&logo=github&logoColor=eac48a&labelColor=18141f" alt="دانلود دژ"></a>
  &nbsp;
  <a href="#english"><img src="https://img.shields.io/badge/Guide-English%20Quick%20Start-2d2638?style=for-the-badge&labelColor=18141f" alt="English Quick Start"></a>
</p>

<p align="center" dir="rtl">
  <a href="#start">راه‌اندازی</a> ·
  <a href="#player">ورود بازیکن</a> ·
  <a href="#dm">راهنمای گرداننده</a> ·
  <a href="#gallery">عکس‌ها</a> ·
  <a href="#help">عیب‌یابی</a> ·
  <a href="#backup">پشتیبان‌گیری</a> ·
  <a href="#dev">توسعه</a>
</p>

---

<div dir="rtl">

> فرض کن گروه رسیده به یه پل چوبی وسط جنگل. صدای بارون میاد و اون‌طرف پل توی مهه. یکی می‌گه «من یواشکی می‌رم جلو». گرداننده قسمت اول پل رو از مه درمیاره، بازیکن تاس مخفی‌کاری می‌ریزه و همه نتیجه رو روی همون میز می‌بینن.

برای همچین جلسه‌ای فقط **یه میزبان** لازم داری. دژ روی کامپیوتر اون اجرا می‌شه. برای بازی توی یه شبکهٔ محلی، بعد از دانلود پروژه و نصب Node.js، اینترنت و حساب کاربری آنلاین لازم نداری.

### در یک نگاه

| قابلیت | توضیح |
| ---: | ---: |
| **دوزبانه و راست‌به‌چپ** | رابط کامل فارسی و انگلیسی با جابه‌جایی سریع در همان میز |
| **اجرای محلی بدون وابستگی** | فقط با Node.js 20+ و بدون نیاز به `npm install` یا حساب آنلاین |
| **نقشه، مه جنگ و نوبت‌ها** | همگام‌سازی زنده روی کامپیوتر و مرورگر گوشی در شبکهٔ محلی |
| **ورود برگهٔ شخصیت** | پشتیبانی از فایل PDF، تصویر، متن و JSON با بررسی قبل از تأیید |
| **موسیقی و صدای محیط** | کنترل جداگانهٔ موسیقی، افکت‌های محیطی و توقف گروهی |
| **۱۴ افزونهٔ اختیاری قوانین** | قواعد ۲۰۱۴ به‌صورت خاموش در اتاق تازه؛ هرکدوم جداگانه قابل فعال‌سازی |

<br>

<a id="start"></a>

## امشب میزبان تویی؟

۱. روی کامپیوتر میزبان [Node.js](https://nodejs.org/) نسخهٔ ۲۰ یا بالاتر رو نصب کن. پیشنهاد ما نسخهٔ LTS هست.

۲. [فایل ZIP](https://github.com/Aporis3674/Dej/archive/refs/heads/main.zip) رو بگیر و از حالت فشرده دربیار. پوشه رو یه جایی نگه دار که بتونی توش فایل ذخیره کنی.

۳. توی ویندوز روی <code>Start.cmd</code> دوبار کلیک کن. برای تعیین رمز گرداننده گزینهٔ <b>۲</b> و برای اجرای سرور گزینهٔ <b>۱</b> رو بزن. پنجرهٔ سرور رو تا پایان بازی باز بذار.

۴. توی [صفحهٔ شروع](http://127.0.0.1:4187/welcome) روی «ایجاد اتاق» بزن. یه اسم براش بذار و از بخش «دعوت»، لینک بازیکن‌ها رو بفرست.

<details>
<summary><b>اگه با ترمینال راحت‌تری</b></summary>

<div dir="ltr">

```bash
git clone https://github.com/Aporis3674/Dej.git
cd Dej
node server.cjs
```

</div>

برای اجرای معمولی نیازی به <code>npm install</code> نداری. توی ترمینال آدرس محلی و آدرس شبکه رو می‌بینی. برای بستن سرور <kbd>Ctrl</kbd> + <kbd>C</kbd> رو بزن.

</details>

<br>

<a id="player"></a>

## اگه فقط می‌خوای بازی کنی

- به شبکهٔ میزبان وصل شو. لینک دعوت رو باز کن، یا توی صفحهٔ شروع میزبان «پیوستن به اتاق» رو بزن و کد اتاق رو وارد کن.
- اسمت، رنگت و اگه دوست داشتی عکست رو انتخاب کن. از «شخصیت‌های من» هم می‌تونی شخصیت بسازی یا یکی از قبلی‌ها رو برداری.
- اگه عجله داری «ورود بدون تکمیل پروفایل» رو بزن. بعداً از بخش بازیکنان می‌تونی پروفایلت رو کامل کنی.
- برگهٔ آماده داری؟ **بعد از ورود** فایل PDF، تصویر، متن یا JSON رو وارد کن. قبل از تأیید، جان، کلاس زره و پاداش‌ها رو چک کن. برای برگه‌های اسکن‌شده، تشخیص متن محلی به امکانات ویندوز میزبان وابسته است.
- برای نگه داشتن شخصیت واردشده، از «بازیکنان ← شخصیت‌های من ← افزودن از میز» استفاده کن. هر صحنه وضعیت خودش رو نگه می‌داره. برای به‌روزرسانی نسخهٔ ذخیره‌شده، «ذخیرهٔ وضعیت میز در فهرست» رو بزن.

### این سه تا کد رو قاطی نکن

| کد | کِی به دردت می‌خوره؟ | به کی بدی؟ |
| ---: | ---: | ---: |
| **کد اتاق** | برای ورود به همون اتاق | اعضای گروه |
| **کد دستگاه قبلی** | وقتی دستگاه قبلیت کنارته و می‌خوای روی دستگاه دوم وارد شی. یک‌بارمصرفه و سه دقیقه وقت داری | فقط دستگاه خودت |
| **کد بازیابی دائمی** | وقتی به دستگاه قبلی دسترسی نداری و می‌خوای شخصیت‌هات رو روی همون سرور برگردونی | هیچ‌کس |

> **کد بازیابی رو همون بار اول کپی کن و یه جای امن نگه دار.** از صفحهٔ ورود، «قبلاً بازی کردی؟ ورود با کد» رو باز کن. اگه هنوز داخل حسابتی و کد رو گم کردی، از ویرایش پروفایل کد تازه بساز. با این کار کد قبلی باطل می‌شه.

</div>

<br>

<p align="center">
  <img src="docs/tour.gif" alt="از ورود به دژ تا انتخاب شخصیت و باز کردن ابزارهای میز" width="100%">
</p>

<br>

<div dir="rtl">

<a id="dm"></a>

## پشت میز گرداننده

| کاری که می‌خوای بکنی | از کجا شروع کنی؟ |
| ---: | ---: |
| اتاق بعدی رو مخفی نگه داری | نقشه رو باز کن و قسمت‌های کشف‌نشده رو با مه جنگ بپوشون |
| بازیکن فقط مهرهٔ خودش رو تکون بده | مالک مهره رو مشخص کن و مجوز حرکت و محدودیت مالکیت رو بررسی کن |
| همه به یه نقطه نگاه کنن | دوربین رو روی مقصد ببر و «ارسال نمای فعلی» رو بزن. مهره‌ها جابه‌جا نمی‌شن |
| گروه از جنگل وارد سیاه‌چال بشه | برای بردن مهره‌ها و برگه‌های متصل، از انتقال گروه به صحنهٔ مقصد استفاده کن. تغییر صحنه به‌تنهایی مهره‌ها رو نمی‌بره |
| بارون بیاد ولی موسیقی زیر صدا گم نشه | از پنل موسیقی، صدای محیط رو روی باران بذار و بلندی محیط و موسیقی رو جدا تنظیم کن |
| وقت استراحت همه‌چیز ساکت بشه | توقف گروهی، موسیقی و میکسر رو متوقف می‌کنه و صدای محیط رو می‌بنده |

### چقدر از قوانین رو بسپریم به دژ؟

۱۴ افزونهٔ اختیاری برای قواعد نسخهٔ ۲۰۱۴ و مدیریت میز داری. توی اتاق تازه خاموشن و می‌تونی هرکدوم رو جدا روشن کنی. برای جلسهٔ اول با حرکت و نوبت‌ها شروع کن. وقتی گروه راه افتاد، هر چیزی رو که به درد سبک بازیتون می‌خوره اضافه کن.

| دسته | افزونه‌ها |
| ---: | ---: |
| **حرکت و نبرد** | حرکت، کنش‌ها، حمله، دفاع، برد و حملهٔ فرصت |
| **وضعیت شخصیت** | نجات از مرگ، وضعیت‌ها، جادو و تمرکز، استراحت، تجهیزات، تجربه |
| **مدیریت میز** | دید، هماهنگی تغییرات، استثناهای هر شخصیت |

### یه تاس آزمایشی بریز

فرض کن پاداش مخفی‌کاری‌ات ۵ و درجهٔ سختی ۱۴ باشه. توی پنل تاس <code dir="ltr">1d20+5</code> رو بنویس. اگه روی تاس ۹ بیاد، جمعش می‌شه ۱۴ و از کنار نگهبان رد می‌شی. اگه پاداش کامل کنار Stealth نوشته شده، دوباره پاداش تسلط رو بهش اضافه نکن.

</div>

<br>

<p align="center">
  <img src="docs/roll.gif" alt="پرتاب تاس بیست‌وجهی در یک جلسهٔ نمونه" width="100%">
</p>

<br>

<a id="gallery"></a>

<h2 dir="rtl">یه نگاه به محیط بازی</h2>

<p dir="rtl">روی هر عکس بزن تا بزرگ‌تر ببینیش. همهٔ عکس‌ها از اتاق آزمایشی گرفته شدن.</p>

| صفحهٔ شروع | ورود بازیکن |
| :---: | :---: |
| [![خوشامد](docs/welcome.jpg)](docs/welcome.jpg) | [![ورود](docs/join.jpg)](docs/join.jpg) |
| **نقشه و ابزارها** | **ترتیب نوبت‌ها** |
| [![نقشه](docs/board.jpg)](docs/board.jpg) | [![نوبت‌ها](docs/turn.jpg)](docs/turn.jpg) |
| **موسیقی و آب‌وهوا** | **راهنمای فارسی** |
| [![صدا](docs/mix.jpg)](docs/mix.jpg) | [![راهنما](docs/help.jpg)](docs/help.jpg) |

<br>

<div dir="rtl">

<a id="help"></a>

## اگه وسط بازی گیر کردی

<details>
<summary><b>روی کامپیوتر باز می‌شه ولی روی گوشی نه</b></summary>

آدرس <code>127.0.0.1</code> همیشه به خود دستگاه اشاره می‌کنه. روی گوشی از لینک دعوت یا آدرس LAN که سرور چاپ کرده استفاده کن. مثلاً اگه آدرس میزبان <code>192.168.1.20</code> باشه، روی گوشی <code dir="ltr">http://192.168.1.20:4187/welcome</code> رو باز کن. هر دو دستگاه باید توی یک شبکه باشن. دسترسی Node.js به شبکهٔ خصوصی رو هم توی فایروال بررسی کن.

</details>

<details>
<summary><b>موسیقی برای بقیه پخش می‌شه ولی من نمی‌شنوم</b></summary>

اگه مرورگر پخش خودکار رو بسته، روی «شنیدن صدای میز» بزن. بعد توی پنل موسیقی، صدای دستگاه خودت و وضعیت بی‌صدای تب رو بررسی کن. تنظیم صدای شخصی روی بقیه اثر نداره.

</details>

<details>
<summary><b>پورت ۴۱۸۷ اشغاله</b></summary>

توی PowerShell داخل پوشهٔ دژ این دو خط رو اجرا کن. بعد لینک تازهٔ سرور رو به گروه بده.

<div dir="ltr">

```powershell
$env:DEJ_PORT = "4190"
node server.cjs
```

</div>
</details>

<details>
<summary><b>راهنما و کتاب یدالله کجان؟</b></summary>

وقتی سرور روی پورت پیش‌فرض روشنه، [راهنمای تعاملی](http://127.0.0.1:4187/Guide.html?lang=fa) و [فهرست امکانات](http://127.0.0.1:4187/Features.html) رو باز کن. [راهنمای متنی](Guide.txt) بدون سرور هم باز می‌شه. خود PDF کتاب داخل مخزن نیست. اگه نسخه‌اش رو داری، از دکمهٔ انتخاب PDF توی راهنما استفاده کن.

</details>

<br>

<a id="backup"></a>

## قبل از آپدیت یا جابه‌جایی میز

سرور رو ببند و از پوشه‌های <code>data/</code>، <code>player-library/</code> و اگه وجود داره <code>backups/</code> با هم یه نسخهٔ امن بگیر. موقع انتقال، همین پوشه‌ها رو کنار <code>server.cjs</code> توی مسیر جدید برگردون. کد بازیابی به‌تنهایی نمی‌تونه فایل‌های پاک‌شدهٔ سرور رو برگردونه.

> **هشدار امنیتی:** لینکی که توش <code>?gm=</code> داره، رمز گرداننده، کد بازیابی و فایل‌های این پوشه‌ها رو منتشر نکن. راه‌اندازی پیش‌فرض برای شبکهٔ محلی مورد اعتماده. پورت رو مستقیم روی اینترنت باز نکن.

<br>

<a id="dev"></a>

## برای کسی که می‌خواد کد رو تغییر بده

</div>

```bash
node --test game.test.cjs rules.test.cjs
```

<div dir="rtl">

| فایل | نقش |
| ---: | ---: |
| [server.cjs](server.cjs) | منطق اتاق‌ها، سرور و دسترسی‌ها |
| [app.js](app.js) | رابط کاربری میز بازی |
| [extensions/rules.cjs](extensions/rules.cjs) | قواعد اختیاری نسخهٔ ۲۰۱۴ |
| [i18n.js](i18n.js) | ترجمه‌های فارسی و انگلیسی |
| [Start.cmd](Start.cmd) | راه‌اندازی سریع و مدیریت رمز گرداننده در ویندوز |

اگه باگی دیدی، توی [Issues](https://github.com/Aporis3674/Dej/issues) بگو با چه مرورگری، در نقش بازیکن یا گرداننده، چه کار کردی و انتظار داشتی چی بشه. قبل از ارسال عکس، کدها و لینک‌های خصوصی رو بپوشون.

</div>

---

<a id="english"></a>

## English Quick Start

**Dej** is a bilingual (Persian & English) virtual tabletop for D&D 5e designed to run locally on the host's machine over a LAN. Players join from any desktop or mobile browser—no online accounts or `npm install` required.

1. Install [Node.js](https://nodejs.org/) **20+** on the host machine.
2. Download the [ZIP archive](https://github.com/Aporis3674/Dej/archive/refs/heads/main.zip) (or clone with `git clone https://github.com/Aporis3674/Dej.git`).
3. Run `Start.cmd` on Windows, or start the server directly with `node server.cjs`.
4. Open [the local welcome page](http://127.0.0.1:4187/welcome?lang=en), create a room, and share the player invitation link with your group on the same LAN. Keep the host window running throughout the session.

```bash
node --test game.test.cjs rules.test.cjs
```

- **Local docs (while server is running):** [English Guide](http://127.0.0.1:4187/Guide.html?lang=en) · [Features](http://127.0.0.1:4187/Features.html) · **Offline:** [Guide.txt](Guide.txt)
- **Bug reports:** [GitHub Issues](https://github.com/Aporis3674/Dej/issues) (remember to redact private codes and `?gm=` links before sharing screenshots)

---

<p align="center">
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-eac48a?style=flat-square&labelColor=18141f" alt="MIT License"></a>
  <a href="font-license.txt"><img src="https://img.shields.io/badge/Font-Vazirmatn-2d2638?style=flat-square&labelColor=18141f" alt="Vazirmatn License"></a>
  <a href="icons/LICENSE"><img src="https://img.shields.io/badge/Icons-Lucide-2d2638?style=flat-square&labelColor=18141f" alt="Lucide Icons License"></a>
  <a href="fflate-license.txt"><img src="https://img.shields.io/badge/Compression-fflate-2d2638?style=flat-square&labelColor=18141f" alt="fflate License"></a>
  <a href="#top"><img src="https://img.shields.io/badge/%E2%86%91-Back%20to%20Top-18141f?style=flat-square&labelColor=2d2638" alt="Back to Top"></a>
</p>

<p align="center">
  <sub>Dej is an independent project. Dungeons &amp; Dragons and its marks belong to their respective owners.</sub>
</p>
