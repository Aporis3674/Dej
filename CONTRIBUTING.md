# مشارکت در دژ · Contributing

برای کمک لازم نیست برنامه‌نویس باشی. می‌تونی یک [گزارش باگ یا ترجمه](https://github.com/Aporis3674/Dej/issues/new/choose) بنویسی، راهنما رو با یک گروه تازه‌کار امتحان کنی یا برای یک مشکل روش تکرار پیدا کنی. فارسی و انگلیسی هر دو خوبن.

قبل از شروع [قواعد رفتار](CODE_OF_CONDUCT.md) رو بخون. مشکل امنیتی رو [خصوصی گزارش کن](SECURITY.md). برای تغییر بزرگ، اول توی [گفتگوها](https://github.com/Aporis3674/Dej/discussions) دربارهٔ مشکل و راه‌حلت بنویس. برای اصلاح کوچیک مستقیم درخواست ادغام بفرست.

## اولین تغییر

۱. روی گیت‌هاب از پروژه Fork بگیر. در دستورهای زیر YOUR-USERNAME رو با شناسهٔ خودت عوض کن. برای تغییر یک متن می‌تونی از ویرایشگر خود گیت‌هاب هم استفاده کنی.

~~~sh
git clone https://github.com/YOUR-USERNAME/Dej.git
cd Dej
git remote add upstream https://github.com/Aporis3674/Dej.git
git switch -c fix/room-guide
~~~

۲. یک تغییر مشخص انجام بده. برای پیدا کردن فایل مناسب [نقشهٔ کد](docs/USAGE.md#dev) رو ببین. به Node.js نسخهٔ ۲۰ یا بالاتر نیاز داری. مرحلهٔ نصب بسته‌های npm نداریم.

~~~sh
node verify.cjs
node --test
node server.cjs
~~~

۳. از [صفحهٔ شروع](http://127.0.0.1:4187/welcome) یک اتاق آزمایشی بساز. با پروفایل مرورگر جداگانه از طریق لینک بازیکن وارد شو. اگر تغییر روی شبکه اثر داره، یک بازیکن دوم رو هم وصل کن، صفحه رو دوباره بارگذاری کن و نتیجه رو از دید هر نقش ببین. برای تغییر ذخیره‌سازی، بعد از راه‌اندازی دوبارهٔ سرور هم نتیجه رو بررسی کن.

۴. با Ctrl+C سرور رو ببند. فقط فایل‌های مرتبط رو انتخاب کن. این مثال برای تغییر راهنماست.

~~~sh
git status --short
git add docs/USAGE.md
git diff --cached
git commit -m "Clarify how players join a room"
git push -u origin fix/room-guide
~~~

۵. از شاخهٔ خودت به شاخهٔ اصلی Aporis3674/Dej یک Pull Request باز کن. مشکل، نتیجهٔ مورد انتظار و روش بررسی رو بنویس. برای رفع باگ، اگه می‌شه تستی بذار که قبل از تغییر شکست می‌خوره. اصلاحات بازبینی رو روی همون شاخه بفرست.

## بازبینی و حقوق آثار

با ارسال کد خودت موافقت می‌کنی که با [MIT](LICENSE) منتشر بشه. برای محتوای دیگران، لینک منبع، نام سازنده، مجوز و تغییراتت رو در [NOTICE](NOTICE.md) ثبت کن. اگر اجازهٔ انتشار مشخص نیست، فایل رو نفرست.

برای تغییر رابط، روی موبایل و دسکتاپ هر دو زبان رو امتحان کن. با اتاق آزمایشی و پروفایل ساختگی عکس بگیر. کد بازیابی، لینک خصوصی، فایل‌های کاربران و کلید میزبان رو وارد گزارش یا کامیت نکن. برای گزارش امنیتی از مسیر خصوصی GitHub استفاده کن.

تصویر آموزشی دژ یک نمای ۱۲۸۰ در ۸۰۰ از مرورگره. قاب نهایی ۱۳۲۰ در ۸۹۶، پس‌زمینهٔ #141121، خط دور #d7a259 و عنوان وزیرمتن ۲۴ پیکسل داره. نسخهٔ فارسی و انگلیسی رو با پسوندهای fa و en توی welcome قرار بده. قبل از اضافه کردن هر دارایی، منبعش رو توی [فهرست مجوزها](NOTICE.md) بنویس.

گردش‌کار [Verify](.github/workflows/verify.yml) تست‌های ویندوز و لینوکس رو روی Node.js ۲۰، ۲۲ و ۲۴ اجرا می‌کنه. بعد از موفقیت روی main بستهٔ ZIP از فایل‌های گیت ساخته و دوباره تست می‌شه. فایل SHA256SUMS برای مقایسهٔ دانلود همراهشه. انتشار خودکار با تگ‌هایی که با v شروع می‌شن انجام می‌شه. [ریلیز ۱](https://github.com/Aporis3674/Dej/releases/tag/1) جداگانه با دو بسته منتشر شده.

## English

Fork the project, branch from main and keep each PR focused. Use Node.js 20+ and run the commands above. Test affected roles in separate browser profiles with disposable data. Include reproduction steps, tests and any migration concerns. Original code contributions are under MIT. Document third-party rights in [NOTICE](NOTICE.md). Follow our [code of conduct](CODE_OF_CONDUCT.md) and [report security issues privately](SECURITY.md).
