// Every word on the board, in both languages. The two tables have the same keys: tests/dashboard.test.mjs checks it.
// Titles, tasks and notes come from the studio's files and stay in the language they were written in.

/** Arabic counts: 1, 2, 3 to 10, 11 and more. */
const many = (n, one, two, few, more) => (n === 1 ? one : n === 2 ? two : n % 100 >= 3 && n % 100 <= 10 ? `${n} ${few}` : `${n} ${more}`);

const ar = {
  dir: 'rtl', code: 'ar',
  sub: 'لوحة متابعة الإنتاج', language: 'اللغة', kpis: 'المؤشرات',
  live: 'مباشر · تحديث كل ثانية', lost: 'انقطع الاتصال بالخادم', connecting: 'جارٍ الاتصال', demo: 'بيانات تجريبية',

  accounts: 'الحسابات والتحديثات', claude: { ready: 'متصل', app: 'متصل من داخل التطبيق', signed_out: 'غير متصل', missing: 'Claude Code غير مثبت', unknown: 'جارٍ الفحص' },
  claude_sign_in: 'سجّل الدخول', claude_get: 'طريقة التثبيت', claude_opened: 'فُتحت نافذة تسجيل الدخول. أكمل الدخول في المتصفح، وستتحدث الحالة هنا وحدها.', claude_by_hand: 'لم نستطع فتح النافذة. اكتب هذا الأمر في الطرفية داخل مجلد المشروع:',
  account_key: { ok: 'متصل', hidden: 'متصل' },
  update_out: (latest, current) => `يوجد تحديث للاستوديو: ${latest}، ولديك ${current}`, update_how: 'للتحديث اكتب في Claude Code:',

  k_active: 'فيديوهات قيد العمل', k_active_sub: (open) => `من أصل ${open} في القائمة`, k_active_none: 'لا يوجد فيديو الآن',
  k_eta: 'الوقت المتبقي (تقديري)', k_eta_sub: { history: 'للفيديو الحالي، من متوسط الفيديوهات السابقة', preset: 'تقدير أولي، بلا فيديوهات سابقة كافية' }, k_eta_none: 'لا يوجد عمل جارٍ',
  k_tokens: 'توكنز اليوم', k_tokens_sub: (count) => `${count} للفيديو الحالي`, k_tokens_none: 'كل العمل في الاستوديو',
  k_credits: 'أرصدة ElevenLabs المتبقية', k_credits_sub: (limit) => `من ${limit} في هذه الدورة`,
  credits: { missing: 'لم يُضف المفتاح بعد', refused: 'رفض ElevenLabs المفتاح', hidden: 'المفتاح محفوظ، لكنه لا يسمح بقراءة الرصيد', offline: 'تعذّر الوصول إلى ElevenLabs', unknown: 'جارٍ السؤال عن الرصيد' },
  k_qa: 'نجاح المراجعة من أول مرة', k_qa_sub: (videos) => `آخر ${many(videos, 'فيديو', 'فيديوهين', 'فيديوهات', 'فيديو')}`, k_qa_none: 'لم يُراجع أي فيديو بعد',

  now: 'يعمل الآن', latest: 'آخر فيديو', empty_title: 'لا يوجد فيديو قيد العمل', empty_text: 'ابدأ فيديو جديدًا من Claude Code بالأمر', progress: 'الإنجاز',
  stage_of: (n, count) => `المرحلة ${n} من ${count}`, finished: 'اكتمل', fix_round: (n, max) => `جولة الإصلاح ${n} من ${max}`,
  seconds: (n) => many(n, 'ثانية واحدة', 'ثانيتان', 'ثوانٍ', 'ثانية'),
  waits: {
    waiting_approval: (stage) => `ينتظر اعتمادك: ${stage}. اكتب في Claude Code:`,
    waiting_hook: () => 'اختر واحدة من البدايات الثلاث. اكتب في Claude Code:',
    needs_producer: () => 'انتهت جولتا الإصلاح وبقيت ملاحظات. اقرأها في الأسفل ثم قرّر في Claude Code.',
  },
  preset: { ad: 'إعلان', social: 'سوشيال', explainer: 'شرح', product: 'منتج' }, lane: { full: 'المسار الكامل', fast: 'المسار السريع' }, lang: { ar: 'عربي', en: 'إنجليزي' },
  pipeline: 'خط الإنتاج',
  stage: { brief: 'الطلب', script: 'السكربت', storyboard: 'الستوريبورد', audio: 'الصوت والأصول', scenes: 'بناء المشاهد', check: 'الفحص الآلي', qa: 'المراجعة', render: 'رندر النسخة الأم', adapt: 'التكييف', deliver: 'الفحص والتسليم' },
  stage_status: { done: 'انتهت', running: 'جارية', approval: 'تنتظر اعتمادك', issue: 'تحتاج قرارك', waiting: 'في الانتظار' },
  outputs: 'النسخ النهائية', not_rendered: 'لم تُرندر بعد', watch: 'شاهد',

  agents: 'الوكلاء', agents_sub: (running, done, waiting) => `يعمل ${running} · انتهى ${done} · ينتظر ${waiting}`,
  agent: { director: 'المخرج', scriptwriter: 'كاتب السكربت', storyboarder: 'مخطط اللقطات', 'scene-builder': 'منفّذ المشاهد', audio: 'الصوت', assets: 'الأصول', 'qa-reviewer': 'المراجع البصري', adapter: 'التكييف', renderer: 'الرندر' },
  agent_status: { running: 'يعمل', done: 'انتهى', idle: 'بانتظارك', stopped: 'توقف', waiting: 'في الانتظار' },
  task: {
    director: { running: 'يدير العمل الحالي', idle: 'ينتظر رسالتك في Claude Code' },
    scriptwriter: 'يكتب بعد اكتمال الطلب', storyboarder: 'يبدأ بعد السكربت', 'scene-builder': 'يبدأ بعد الصوت والأصول', audio: 'يبدأ بعد اعتماد الستوريبورد', assets: 'يبدأ بعد اعتماد الستوريبورد',
    'qa-reviewer': 'يبدأ بعد الفحص الآلي', adapter: 'يبدأ بعد رندر النسخة الأم', renderer: 'يبدأ بعد نجاح المراجعة',
  },
  time: 'المدة', tokens: 'توكنز', counted_later: 'تُحسب عند الانتهاء',

  frames: 'إطارات المراجعة', frames_sub: (count) => many(count, 'إطار واحد', 'إطاران', 'إطارات', 'إطارًا'), frames_none: 'تظهر الإطارات هنا عندما تبدأ المراجعة البصرية.',
  scene: 'المشهد', frame: 'الإطار', verdict: { pass: 'سليم', issue: 'خطأ', checking: 'قيد الفحص' },
  log: 'سجل الأحداث', log_none: 'لا أحداث بعد.',
  event: {
    agent_start: (e) => `${e.agent}: بدأ العمل`, agent_stop: (e) => `${e.agent}: أنهى العمل`,
    stage_done: (e) => `انتهت مرحلة: ${e.stage}`, finished: () => 'اكتمل الفيديو وسُلّم', approved: (e) => `اعتمدتَ: ${e.stage}`, hook_picked: (e) => `اخترتَ البداية ${e.pick}`,
    sent_back: (e) => `طلبتَ تعديلًا في: ${e.stage}`, review_failed: () => 'المراجعة وجدت خطأ، وبدأ الإصلاح', created: () => 'فيديو جديد',
    credits: (e) => `${e.agent}: استهلك ${e.credits} من أرصدة ElevenLabs`, compact: () => 'ضُغطت المحادثة وحُفظت نقطة الاستئناف', session: () => 'بدأت جلسة في Claude Code',
  },

  table: 'التوكنز حسب الوكيل', table_sub: { video: 'للفيديو الحالي فقط، دون ما يُعاد قراءته من الذاكرة المؤقتة', today: 'عمل اليوم كله، دون ما يُعاد قراءته من الذاكرة المؤقتة' },
  c_agent: 'الوكيل', c_model: 'الموديل', c_tokens: 'التوكنز', c_share: 'النسبة', total: 'المجموع', usual_total: (count) => `المتوسط لهذا النوع: ${count}`,
  queue: 'قائمة الفيديوهات', queue_none: 'القائمة فارغة.', queue_hint: 'الاعتماد يتم من Claude Code، واللوحة للمتابعة فقط.',
  queue_status: { running: 'يعمل', approval: 'ينتظر اعتمادك', waiting: 'في القائمة', done: 'اكتمل' },

  key_add: 'أضف المفتاح', key_replace: 'بدّل المفتاح', key_title: 'مفتاح ElevenLabs', key_label: 'الصق المفتاح هنا',
  key_text: 'يُحفظ في ملف ‎.env على هذا الجهاز فقط، ولا تعرضه اللوحة بعد الحفظ.', key_save: 'احفظ وجرّب', key_saving: 'جارٍ التجربة',
  key_result: { invalid: 'هذا لا يشبه مفتاح ElevenLabs، فلم يُحفظ شيء. انسخه كاملًا وحاول مرة أخرى.', refused: 'حُفظ المفتاح، لكن ElevenLabs رفضه. تأكد أنه منسوخ كاملًا ثم الصقه مرة أخرى.', offline: 'حُفظ المفتاح، ولم نستطع تجربته الآن. تأكد من الإنترنت.', failed: 'لم يُحفظ المفتاح. جرّب الأمر npm run el:key في الطرفية.' },
  close: 'إغلاق', open_browser: 'افتحه في المتصفح',
};

const en = {
  dir: 'ltr', code: 'en',
  sub: 'Production monitor', language: 'Language', kpis: 'Key figures',
  live: 'Live · updates every second', lost: 'Lost the connection to the server', connecting: 'Connecting', demo: 'Demo data',

  accounts: 'Accounts and updates', claude: { ready: 'Connected', app: 'Connected through the app', signed_out: 'Not connected', missing: 'Claude Code is not installed', unknown: 'Checking' },
  claude_sign_in: 'Sign in', claude_get: 'How to install it', claude_opened: 'A sign-in window is open. Finish in the browser, the status here changes by itself.', claude_by_hand: 'The window could not be opened. Type this in a terminal in the project folder:',
  account_key: { ok: 'Connected', hidden: 'Connected' },
  update_out: (latest, current) => `An update of the studio is out: ${latest}, you have ${current}`, update_how: 'To install it, type in Claude Code:',

  k_active: 'Videos in progress', k_active_sub: (open) => `of ${open} in the queue`, k_active_none: 'No video right now',
  k_eta: 'Time left (estimate)', k_eta_sub: { history: 'for the current video, from past averages', preset: 'a first guess, too few past videos' }, k_eta_none: 'Nothing is running',
  k_tokens: 'Tokens today', k_tokens_sub: (count) => `${count} on the current video`, k_tokens_none: 'All work in the studio',
  k_credits: 'ElevenLabs credits left', k_credits_sub: (limit) => `of ${limit} in this period`,
  credits: { missing: 'No key yet', refused: 'ElevenLabs refused the key', hidden: 'The key is saved, but it may not read the balance', offline: 'Could not reach ElevenLabs', unknown: 'Asking for the balance' },
  k_qa: 'First-pass review rate', k_qa_sub: (videos) => (videos === 1 ? '1 video' : `last ${videos} videos`), k_qa_none: 'No video reviewed yet',

  now: 'Working now', latest: 'Latest video', empty_title: 'No video in progress', empty_text: 'Start a new video in Claude Code with', progress: 'Progress',
  stage_of: (n, count) => `Stage ${n} of ${count}`, finished: 'Finished', fix_round: (n, max) => `fix round ${n} of ${max}`,
  seconds: (n) => `${n} s`,
  waits: {
    waiting_approval: (stage) => `Needs your approval: ${stage}. Type in Claude Code:`,
    waiting_hook: () => 'Pick one of the three openings. Type in Claude Code:',
    needs_producer: () => 'Both fix rounds are used and notes remain. Read them below, then decide in Claude Code.',
  },
  preset: { ad: 'Ad', social: 'Social', explainer: 'Explainer', product: 'Product' }, lane: { full: 'Full lane', fast: 'Fast lane' }, lang: { ar: 'Arabic', en: 'English' },
  pipeline: 'Pipeline',
  stage: { brief: 'Brief', script: 'Script', storyboard: 'Storyboard', audio: 'Audio & assets', scenes: 'Scenes', check: 'Automatic check', qa: 'Review', render: 'Master render', adapt: 'Adapt', deliver: 'Check & deliver' },
  stage_status: { done: 'Done', running: 'Running', approval: 'Needs approval', issue: 'Needs your decision', waiting: 'Waiting' },
  outputs: 'Final versions', not_rendered: 'Not rendered yet', watch: 'Watch',

  agents: 'Agents', agents_sub: (running, done, waiting) => `${running} running · ${done} done · ${waiting} queued`,
  agent: { director: 'Director', scriptwriter: 'Scriptwriter', storyboarder: 'Storyboarder', 'scene-builder': 'Scene builder', audio: 'Audio', assets: 'Assets', 'qa-reviewer': 'Visual reviewer', adapter: 'Adapter', renderer: 'Renderer' },
  agent_status: { running: 'Running', done: 'Done', idle: 'Waiting for you', stopped: 'Stopped', waiting: 'Queued' },
  task: {
    director: { running: 'Directing the current work', idle: 'Waiting for your message in Claude Code' },
    scriptwriter: 'Writes once the brief is complete', storyboarder: 'Starts after the script', 'scene-builder': 'Starts after audio and assets', audio: 'Starts after the storyboard is approved', assets: 'Starts after the storyboard is approved',
    'qa-reviewer': 'Starts after the automatic check', adapter: 'Starts after the master render', renderer: 'Starts after the review passes',
  },
  time: 'Time', tokens: 'tokens', counted_later: 'counted at the end',

  frames: 'Review frames', frames_sub: (count) => (count === 1 ? '1 frame' : `${count} frames`), frames_none: 'Frames appear here once the visual review starts.',
  scene: 'Scene', frame: 'Frame', verdict: { pass: 'Pass', issue: 'Issue', checking: 'Checking' },
  log: 'Activity', log_none: 'Nothing yet.',
  event: {
    agent_start: (e) => `${e.agent}: started`, agent_stop: (e) => `${e.agent}: finished`,
    stage_done: (e) => `Stage finished: ${e.stage}`, finished: () => 'Video finished and delivered', approved: (e) => `You approved: ${e.stage}`, hook_picked: (e) => `You picked opening ${e.pick}`,
    sent_back: (e) => `You asked for a change in: ${e.stage}`, review_failed: () => 'The review found a problem, fixing started', created: () => 'New video',
    credits: (e) => `${e.agent}: used ${e.credits} ElevenLabs credits`, compact: () => 'Conversation compacted, resume point saved', session: () => 'A Claude Code session started',
  },

  table: 'Tokens by agent', table_sub: { video: 'current video only, without repeated reads from the cache', today: 'all of today’s work, without repeated reads from the cache' },
  c_agent: 'Agent', c_model: 'Model', c_tokens: 'Tokens', c_share: 'Share', total: 'Total', usual_total: (count) => `Average for this type: ${count}`,
  queue: 'Video queue', queue_none: 'The queue is empty.', queue_hint: 'Approvals happen in Claude Code; this board only monitors.',
  queue_status: { running: 'Running', approval: 'Needs your approval', waiting: 'Queued', done: 'Finished' },

  key_add: 'Add the key', key_replace: 'Replace the key', key_title: 'ElevenLabs key', key_label: 'Paste the key here',
  key_text: 'It is saved in the .env file on this PC only. The board never shows it again.', key_save: 'Save and test', key_saving: 'Testing',
  key_result: { invalid: 'That does not look like an ElevenLabs key, so nothing was saved. Copy all of it and try again.', refused: 'The key is saved, but ElevenLabs refused it. Check that you copied all of it, then paste it again.', offline: 'The key is saved, but could not be tested now. Check the internet connection.', failed: 'The key was not saved. Try npm run el:key in the terminal.' },
  close: 'Close', open_browser: 'Open in the browser',
};

export const STRINGS = { ar, en };
