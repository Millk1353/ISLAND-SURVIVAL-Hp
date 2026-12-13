# ISLAND SURVIVAL V54

لعبة بقاء ثنائية الأبعاد بواجهة عربية وسيرفر جماعي عبر WebSocket، مع حسابات دائمة وحفظ سحابي لتقدم اللاعب.

## التشغيل
- Node.js 18 أو أحدث.
- `npm start` لتشغيل السيرفر.
- `npm run check` لفحص صياغة السيرفر والواجهة.
- `npm test` لاختبارات قواعد القتال/التعدين واختبارات التكامل المحلية.
- `npm run test:e2e` اختبار متصفح اختياري (يتطلب Playwright).

## الجديد في V50
- تحسين رسومات أيقونات الأدوات والدروع، وإظهار خامات الدروع على الشخصية، وتنعيم حركة تأرجح الأدوات دون تغيير قواعد V49 أو بروتوكول السيرفر.

## الجديد في V49
- الضرر يعتمد فقط على العنصر الممسوك في خانة الـ Hotbar المحددة (اليد الفارغة = ضرر اليد)، والقوس لا يعمل إلا ممسوكًا ومعه سهام، والمتانة تُخصم من الممسوك فقط.
- نظام تعدين جديد: أدوات حسب الفئة (فأس/معول/مجرفة/معزقة/يد) ومستويات خشب→نذرايت بسرعات مختلفة، والمستوى الأقل لا يعطي موارد، وBedrock غير قابل للكسر.
- مزامنة ضرر الوحوش بين اللاعبين (`mob:hit`) وإضافة المعازق الناقصة. التفاصيل في `CHANGELOG_V49_AR.md` والنتائج في `TEST_REPORT_V49_AR.md`.

## الأنظمة الجديدة في V48
- عالم مستقل لكل ردهة بمعرّف `lobby:<id>` وبذرة ثابتة، مع حفظ تعديلات البلوكات والأبواب والوقت ونقطة السبون.
- مزامنة وحفظ بيانات المحاصيل والصناديق والأفران؛ اللاعب الجديد يستلم آخر نسخة محفوظة من عالم ردهته.
- حفظ موقع اللاعب ومخزونه وتقدمه داخل الردهة.
- زر للعودة إلى سبون الردهة، وخمسة مواقع شخصية مسماة يمكن حفظها والانتقال إليها.
- متجر الردهة يتيح إنشاء قبيلة مقابل **2 سبيكة حديد**.
- القبائل تدعم الدعوات والقبول والأعضاء (حتى 20) والرتب ومغادرة القبيلة والطرد ونقل القيادة وحل القبيلة.

## متغيرات البيئة
- `PORT`: المنفذ، الافتراضي 8080.
- `DATA_DIR`: مجلد البيانات الدائمة، الافتراضي `./data`.
- `MAX_PLAYERS`: السعة الافتراضية لكل ردهة، الافتراضي 20.
- `MAX_CONNECTIONS`: أقصى اتصالات WebSocket، الافتراضي 250.
- `MAX_LOBBIES`: أقصى عدد ردهات، الافتراضي 10000.
- `ADMIN_API_KEY`: مطلوب لإدارة إنشاء الردهـات عبر `POST /api/admin/lobbies`.

## نقاط الخدمة
- `GET /api/health` حالة السيرفر والسعة والذاكرة.
- `GET /api/lobbies` قائمة الردهـات العامة.
- WebSocket: `/ws`.

## مهم للاستضافة
الحفظ يتم في ملفات JSON داخل `DATA_DIR`. لكي تبقى العوالم والقبائل والمواقع بعد إعادة تشغيل الخدمة أو إعادة النشر، يجب أن توفر الاستضافة قرصًا دائمًا وتربط `DATA_DIR` به. التخزين المؤقت داخل حاوية مؤقتة لا يضمن بقاء البيانات بعد إعادة إنشاء الحاوية.

معرّف الضيف محفوظ في Local Storage؛ مسح بيانات المتصفح أو الانتقال لجهاز آخر يعني هوية ضيف جديدة. لا تستخدمه كوسيلة مصادقة لحسابات حساسة.


## V51
راجع `CHANGELOG_V51_AR.md` لتفاصيل لوحة الأنظمة الموحدة والقبائل والمواقع وتحسينات الانتقال والحركة. لتجنب فقدان العالم على الاستضافات ذات نظام الملفات المؤقت، اربط `DATA_DIR` بوحدة تخزين دائمة.

## V52 — الحسابات والحفظ السحابي والدردشة
- افتح زر **تسجيل / دخول** في شاشة البداية لإنشاء حساب أو تسجيل الدخول.
- الحسابات تحفظ في `DATA_DIR/accounts.json`، وكلمات المرور مخزنة باستخدام scrypt مع salt.
- تقدم السولو يتزامن إلى الخادم لكل حساب، وتتم استعادته عند تسجيل الدخول. عوالم السولو وقائمة العوالم تتزامن كذلك.
- شخصيتا الولد والبنت متاحتان في قائمة إنشاء العالم، وتتم مزامنة مظهر اللاعب في السيرفر.
- الدردشة القريبة محدودة بعشرة بلوكات، ودردشة القبيلة لا تصل إلا لأعضاء القبيلة.
- **ضروري:** اربط `DATA_DIR` بقرص دائم. ملفات `worlds.json` و`players.json` و`lobbies.json` و`accounts.json` كلها تحتاج إلى هذا التخزين.
- اختبارات التحقق: `npm test` و`npm run check`. اختبار المتصفح Playwright اختياري إذا كانت المكتبة مثبتة.


## V54 — الحركة والحيوانات والعالم الدائم
- جذوع الأشجار وجذوع أنواع الخشب المختلفة أصبحت غير مصمتة للحركة، مع بقائها قابلة للتكسير والجمع.
- ضبط القفز والتحكم الهوائي، وتحسين السباحة والتسارع والطفو داخل الماء.
- إضافة دورة حركة أكثر سلاسة للشخصية والكائنات، وتحسين شكل قوائم الأنظمة والقبيلة.
- توسيع قائمة الوحوش في العالم العادي والكهوف والنذر والإند، وإضافة أنواع مثل الهَسك والستراي والسيلفرفِش والإندَرمايت والحارس والـWarden والـRavager والـHoglin والـZoglin وغيرها. هذه مجموعة موسعة وليست تطابقًا كاملًا لكل كائنات Minecraft.
- توسيع الحيوانات القابلة للترويض والتكاثر: الذئب والقط والحصان والحمار واللاما والببغاء والجمل، مع تكاثر الأبقار والأغنام والخنازير والدجاج والأرانب والماعز والثعالب والنحل وغيرها بحسب الطعام الصحيح. يمكن جعل الحيوانات المروّضة تجلس أو تتبع اللاعب.
- حفظ حالات الحيوانات المروّضة والصغار ومواقع الوحوش على السيرفر وإرسال لقطة العالم للاعب الذي يدخل لاحقًا.
- زر **انتقال عشوائي** داخل لوحة القبيلة، ويعمل أيضًا من لوحة الأنظمة الاجتماعية.
- حفظ السيرفر ما زال يعتمد على ملفات JSON داخل `DATA_DIR`. يجب ربط هذا المسار بقرص دائم على الاستضافة؛ مجرد كتابة الملفات داخل حاوية مؤقتة لا يمنع فقدانها عند إعادة إنشاء الحاوية.
- فحوصات V54: فحص صياغة الواجهة والسيرفر، 31 اختبار قتال/تعدين، اختبارات تكامل السيرفر، و11 فحصًا ثابتًا للميزات الجديدة.


## V57 — Command password and durable world storage

- Multiplayer chat command password defaults to `Millk1353`.
- `COMMAND_PASSWORD` (or legacy `ADMIN_PASSWORD`) in the host environment overrides the default.
- Players authenticate with `/login Millk1353` after joining each server session.
- World snapshots use atomic writes, one `.bak` recovery copy, and periodic + change-triggered saves.
- Dynamic lobby worlds, block edits, doors, mobs, chests, furnaces, crops, tribes, and player inventories are restored from `DATA_DIR`.

### IMPORTANT: persistent hosting storage

Code-level saving cannot prevent a hosting provider from deleting an ephemeral container filesystem. On Render or another container host, attach a persistent disk and set `DATA_DIR` to its mount path (the example uses `/app/data`). Keep that disk attached during redeploys. If `DATA_DIR` is not configured, the server logs a warning because local container storage may be reset by the provider.


## V58: Enzonic PostgreSQL persistence
Attach a PostgreSQL database to the project in Enzonic Deploy (Settings → Databases). Enzonic must expose the connection string as `DATABASE_URL`. V58 uses the `pg` package and creates `island_survival_state` automatically. On an empty database it imports the existing local JSON snapshots once; on later boots PostgreSQL is restored before the HTTP/WebSocket server starts. Do not detach or reset the database after migration. Confirm `/api/health` reports `storage: "postgresql"` and `persistentStorageConfigured: true` after deployment. Spawn protection denies block placement within 10 tiles of each lobby's saved spawn.
