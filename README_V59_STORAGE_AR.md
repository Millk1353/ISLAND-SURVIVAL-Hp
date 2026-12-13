# نشر ISLAND SURVIVAL V59 على Enzonic

1. اربط قاعدة PostgreSQL الحالية بالمشروع في Enzonic Deploy.
2. تأكد أن متغير DATABASE_URL متاح تلقائيًا من ربط قاعدة البيانات.
3. من مجلد المشروع نفّذ `npm install --package-lock-only --ignore-scripts` لتوليد package-lock.json متوافق مع package.json (لا ترفع package-lock قديمًا).
4. نفّذ `npm install` إذا احتجت تثبيت الحزم محليًا، ثم ارفع كل الملفات إلى GitHub.
5. بعد النشر افتح `/api/health` وتأكد من:
   - `version: "59.0.0"`
   - `storage: "postgresql"`
   - `postgresConnected: true`

مهم: لا تحذف قاعدة البيانات الحالية ولا تنشئ قاعدة جديدة. V59 تقرأ الحالة الموجودة من PostgreSQL مباشرة، ولا تكتب إلى ملفات JSON عندما يكون الاتصال جاهزًا.

إذا لم يظهر `postgresConnected: true` فلا تختبر العالم؛ راجع Logs أولًا.
