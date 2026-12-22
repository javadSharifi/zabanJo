import {
  GrammarPointRecord,
  SeasonMissionRecord,
  SeasonRecord,
  StoryRecord,
} from '../types';

export const SEASONS_SEED: SeasonRecord[] = [
  {
    id: 1,
    course_id: 'en-fa',
    title_fa: 'فصل اول: معرفی و زندگی روزمره',
    capability_fa: 'خودم، روزم و کارم را معرفی می‌کنم',
    week4_title_fa: 'هفتهٔ چهارم: تثبیت و مأموریت معرفی یک‌دقیقه‌ای',
    theme_gradient: 'from-sky-500/20 via-indigo-500/10 to-slate-900/5',
    topics: [
      { key: 'daily_routine', title_fa: 'صبح تا شب و روتین کار' },
      { key: 'coffee_chat', title_fa: 'آشنایی ساده و گپ دوستانه' },
    ],
  },
  {
    id: 2,
    course_id: 'en-fa',
    title_fa: 'فصل دوم: خرید، غذا و سفر ساده',
    capability_fa: 'خرید، غذا و سفر ساده را مدیریت می‌کنم',
    week4_title_fa: 'هفتهٔ چهارم: تثبیت و مأموریت نقش‌آفرینی در کافه و فرودگاه',
    theme_gradient: 'from-emerald-500/20 via-teal-500/10 to-slate-900/5',
    topics: [
      { key: 'cafe_food', title_fa: 'سفارش غذا و کافه' },
      { key: 'city_travel', title_fa: 'مسیرپرسیدن، خرید و سفر' },
    ],
  },
  {
    id: 3,
    course_id: 'en-fa',
    title_fa: 'فصل سوم: داستان و اتفاق‌های گذشته',
    capability_fa: 'داستان و اتفاق گذشته را تعریف می‌کنم',
    week4_title_fa: 'هفتهٔ چهارم: تثبیت و بازگویی یک خاطرهٔ واقعی',
    theme_gradient: 'from-amber-500/20 via-orange-500/10 to-slate-900/5',
    topics: [
      { key: 'weekend_story', title_fa: 'ماجرای آخر هفته' },
      { key: 'unexpected_trip', title_fa: 'اتفاق غیرمنتظره در راه' },
    ],
  },
  {
    id: 4,
    course_id: 'en-fa',
    title_fa: 'فصل چهارم: نظر، فیلم و علایق',
    capability_fa: 'نظر می‌دهم و دربارهٔ فیلم و علایقم حرف می‌زنم',
    week4_title_fa: 'هفتهٔ چهارم: تثبیت و گفت‌وگوی کوتاه دربارهٔ یک فیلم',
    theme_gradient: 'from-violet-500/20 via-blue-500/10 to-slate-900/5',
    topics: [
      { key: 'movie_opinion', title_fa: 'نقد و نظر دربارهٔ فیلم' },
      { key: 'hobbies_ideas', title_fa: 'علایق و تبادل ایده' },
    ],
  },
];

export const SEASON_MISSIONS_SEED: SeasonMissionRecord[] = [
  {
    id: 'mission_s1',
    season_id: 1,
    title_fa: 'معرفی خود و روز معمولی (بدون ضبط صدا)',
    prompt_fa:
      'در ۳ تا ۵ جملهٔ کوتاه به انگلیسی بگو اسمت چیست، چه‌کار می‌کنی و صبح‌ها معمولاً چطور روزت را شروع می‌کنی.',
    prompt_en: 'Introduce yourself, your work, and your morning routine in 3–5 short sentences.',
    sample_answer_en:
      'Hi, I am Ali and I work in software design. Usually I wake up at seven, make coffee, and plan my day before work.',
    key_phrases: ['I work in...', 'Usually I wake up at...', 'before work'],
  },
  {
    id: 'mission_s2',
    season_id: 2,
    title_fa: 'سفارش در کافه یا پرسیدن مسیر',
    prompt_fa:
      'تصور کن وارد یک کافه شده‌ای یا دنبال ایستگاه قطار می‌گردی. محترمانه درخواستت را بنویس یا بلند تکرار کن.',
    prompt_en: 'Order a drink politely and ask where the nearest station is.',
    sample_answer_en:
      'Could I have a hot coffee, please? Also, excuse me, how can I get to the train station from here?',
    key_phrases: ['Could I have...', 'Excuse me', 'how can I get to...'],
  },
  {
    id: 'mission_s3',
    season_id: 3,
    title_fa: 'تعریف یک اتفاق کوتاه از دیروز یا هفتهٔ قبل',
    prompt_fa:
      'یک اتفاق سادهٔ گذشته (مثل گم کردن کلید، دیدن یک دوست یا رفتن به جایی) را با زمان گذشته تعریف کن.',
    prompt_en: 'Tell a short story about something that happened to you last week.',
    sample_answer_en:
      'Last Friday I went to a quiet park near my house. On the way back, I met an old friend and we talked for an hour.',
    key_phrases: ['Last Friday...', 'On the way back...', 'we talked for...'],
  },
  {
    id: 'mission_s4',
    season_id: 4,
    title_fa: 'نظر دادن دربارهٔ فیلم یا کتاب موردعلاقه',
    prompt_fa:
      'بگو کدام فیلم یا موضوع را دوست داری و چرا، و یک دلیل ساده برای نظرت بیاور.',
    prompt_en: 'Share your opinion about a movie or hobby you enjoy and explain why.',
    sample_answer_en:
      'I really enjoy science documentaries because they explain complex ideas in a simple way and make me curious.',
    key_phrases: ['I really enjoy...', 'because...', 'in a simple way'],
  },
];

export const GRAMMAR_POINTS_SEED: GrammarPointRecord[] = [
  {
    id: 'gr_s1_articles',
    course_id: 'en-fa',
    season_id: 1,
    cefr: 'A1',
    title_fa: 'حرف تعریف a / an و the در معرفی روزمره',
    explanation_fa:
      'در فارسی معمولاً پیش از شغل یا اسم مفرد حرف تعریف نمی‌آوریم، اما در انگلیسی برای شغل و اسم مفرد ناشناس حتماً a/an لازم است (برای اسم شناخته‌شده از the استفاده می‌کنیم).',
    examples: [
      { en: 'I am a designer, and I work in an office.', fa: 'من طراح هستم و در یک دفتر کار می‌کنم.' },
      { en: 'The coffee on the table is still warm.', fa: 'قهوهٔ روی میز هنوز گرم است.' },
    ],
    drill_prompt_fa: 'حرف تعریف درست را انتخاب کن:',
    drill_sentence_before: 'My sister is',
    drill_sentence_after: 'engineer in Tehran.',
    drill_answer: 'an',
    drill_options: ['a', 'an', 'the'],
  },
  {
    id: 'gr_s1_word_order',
    course_id: 'en-fa',
    season_id: 1,
    cefr: 'A1',
    title_fa: 'ترتیب قید زمان و مکان (فاعل + فعل + مکان + زمان)',
    explanation_fa:
      'برخلاف فارسی که فعل آخر جمله می‌آید، در انگلیسی فعل بلافاصله بعد از فاعل قرار می‌گیرد و قید زمان معمولاً آخر جمله می‌نشیند.',
    examples: [
      { en: 'I drink tea in the kitchen every morning.', fa: 'هر صبح در آشپزخانه چای می‌نوشم.' },
      { en: 'We start work at nine.', fa: 'ساعت نه کار را شروع می‌کنیم.' },
    ],
    drill_prompt_fa: 'جملهٔ درست را کامل کن:',
    drill_sentence_before: 'She walks to the station',
    drill_sentence_after: '.',
    drill_answer: 'every morning',
    drill_options: ['every morning', 'morning every', 'is every morning'],
  },
  {
    id: 'gr_s2_prepositions',
    course_id: 'en-fa',
    season_id: 2,
    cefr: 'A2',
    title_fa: 'حرف اضافهٔ مکان و حرکت (at / in / to)',
    explanation_fa:
      'برای مقصد حرکت از to، برای داخل فضا از in و برای نقطهٔ مشخص مثل ایستگاه یا درِ ورودی از at استفاده می‌کنیم.',
    examples: [
      { en: 'Let us meet at the corner near the cafe.', fa: 'بیا سر نبش نزدیک کافه هم را ببینیم.' },
      { en: 'I am going to the market now.', fa: 'الان دارم به بازار می‌روم.' },
    ],
    drill_prompt_fa: 'حرف اضافهٔ مناسب را انتخاب کن:',
    drill_sentence_before: 'Wait for me',
    drill_sentence_after: 'the bus stop.',
    drill_answer: 'at',
    drill_options: ['at', 'to', 'into'],
  },
  {
    id: 'gr_s3_past_simple',
    course_id: 'en-fa',
    season_id: 3,
    cefr: 'A2',
    title_fa: 'بیان اتفاق گذشتهٔ تمام‌شده (Past Simple)',
    explanation_fa:
      'وقتی زمان گذشته مشخص است (yesterday, last week)، فقط شکل گذشتهٔ فعل می‌آید و در سؤال و منفی از did استفاده می‌کنیم.',
    examples: [
      { en: 'I forgot my umbrella at the office yesterday.', fa: 'دیروز چترم را در دفتر جا گذاشتم.' },
      { en: 'Did you find your ticket?', fa: 'بلیطت را پیدا کردی؟' },
    ],
    drill_prompt_fa: 'شکل درست فعل را انتخاب کن:',
    drill_sentence_before: 'Yesterday we',
    drill_sentence_after: 'a small museum near the river.',
    drill_answer: 'visited',
    drill_options: ['visit', 'visited', 'visiting'],
  },
  {
    id: 'gr_s4_present_perfect',
    course_id: 'en-fa',
    season_id: 4,
    cefr: 'B1',
    title_fa: 'تجربه و زمان حال کامل (have/has + p.p)',
    explanation_fa:
      'برای گفتن اینکه فیلمی را تا به حال دیده‌ای یا تجربه‌ای داشته‌ای بدون ذکر زمان دقیق، از زمان حال کامل استفاده می‌کنیم.',
    examples: [
      { en: 'I have watched that movie twice.', fa: 'آن فیلم را تا حالا دو بار دیده‌ام.' },
      { en: 'Have you ever tried making fresh bread?', fa: 'تا حالا پختن نان تازه را امتحان کرده‌ای؟' },
    ],
    drill_prompt_fa: 'گزینهٔ درست را برای بیان تجربه انتخاب کن:',
    drill_sentence_before: 'I',
    drill_sentence_after: 'never seen such a quiet beach.',
    drill_answer: 'have',
    drill_options: ['have', 'did', 'am'],
  },
];

export const STORIES_SEED: StoryRecord[] = [
  {
    id: 'story_s1_morning',
    course_id: 'en-fa',
    season_id: 1,
    topic_key: 'daily_routine',
    topic_title_fa: 'صبح تا شب و روتین کار',
    title_en: 'Ten Quiet Minutes Before Work',
    title_fa: 'ده دقیقهٔ آرام پیش از شروع کار',
    cefr: 'A1',
    duration_min: 3,
    word_ids: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    paragraphs: [
      {
        id: 'p1',
        en: 'Every morning, Sara wakes up before the city gets loud. She opens the window and feels the cool air on her face.',
        fa: 'هر صبح، سارا پیش از آنکه شهر شلوغ شود بیدار می‌شود. پنجره را باز می‌کند و هوای خنک را روی صورتش حس می‌کند.',
        phrases: [
          { en: 'wakes up', fa: 'بیدار می‌شود', word_id: 5 },
          { en: 'before the city gets loud', fa: 'پیش از آنکه شهر شلوغ شود' },
          { en: 'cool air', fa: 'هوای خنک', word_id: 8 },
        ],
      },
      {
        id: 'p2',
        en: 'She makes a small cup of coffee and writes three simple goals in her notebook. She never checks her phone during those ten minutes.',
        fa: 'یک فنجان کوچک قهوه درست می‌کند و سه هدف ساده در دفترچه‌اش می‌نویسد. در آن ده دقیقه هیچ‌وقت گوشی‌اش را چک نمی‌کند.',
        phrases: [
          { en: 'a small cup of coffee', fa: 'یک فنجان کوچک قهوه', word_id: 6 },
          { en: 'three simple goals', fa: 'سه هدف ساده', word_id: 9 },
          { en: 'during those ten minutes', fa: 'در طول آن ده دقیقه', word_id: 10 },
        ],
      },
      {
        id: 'p3',
        en: 'When she leaves home at eight, her mind feels clear and ready for work.',
        fa: 'وقتی ساعت هشت از خانه بیرون می‌رود، ذهنش شفاف و آمادهٔ کار است.',
        phrases: [
          { en: 'leaves home', fa: 'از خانه بیرون می‌رود', word_id: 11 },
          { en: 'ready for work', fa: 'آمادهٔ کار', word_id: 12 },
        ],
      },
    ],
  },
  {
    id: 'story_s1_coffee',
    course_id: 'en-fa',
    season_id: 1,
    topic_key: 'coffee_chat',
    topic_title_fa: 'آشنایی ساده و گپ دوستانه',
    title_en: 'The New Neighbor on the Stairs',
    title_fa: 'همسایهٔ تازه روی پله‌ها',
    cefr: 'A1',
    duration_min: 3,
    word_ids: [1, 2, 3, 4, 13, 14, 15, 16],
    paragraphs: [
      {
        id: 'p1',
        en: 'Omid sees a new neighbor carrying two heavy boxes up the stairs. He smiles and offers to help with one box.',
        fa: 'امید همسایهٔ تازه‌ای را می‌بیند که دو جعبهٔ سنگین را از پله‌ها بالا می‌برد. لبخند می‌زند و پیشنهاد می‌دهد در بردن یکی از جعبه‌ها کمک کند.',
        phrases: [
          { en: 'offers to help', fa: 'پیشنهاد کمک می‌دهد', word_id: 13 },
          { en: 'two heavy boxes', fa: 'دو جعبهٔ سنگین' },
        ],
      },
      {
        id: 'p2',
        en: 'They talk about the quiet street and the small bakery near the corner. Both of them like simple mornings.',
        fa: 'دربارهٔ خیابان آرام و نانوایی کوچک سر نبش صحبت می‌کنند. هر دویشان صبح‌های ساده را دوست دارند.',
        phrases: [
          { en: 'talk about', fa: 'دربارهٔ ... صحبت کردن', word_id: 2 },
          { en: 'near the corner', fa: 'نزدیک سر نبش', word_id: 15 },
        ],
      },
    ],
  },
  {
    id: 'story_s2_cafe',
    course_id: 'en-fa',
    season_id: 2,
    topic_key: 'cafe_food',
    topic_title_fa: 'سفارش غذا و کافه',
    title_en: 'A Warm Table by the Window',
    title_fa: 'یک میز گرم کنار پنجره',
    cefr: 'A2',
    duration_min: 4,
    word_ids: [17, 18, 19, 20, 21, 22, 23, 24],
    paragraphs: [
      {
        id: 'p1',
        en: 'Rain starts falling as Mina steps into a bright cafe. She asks for a menu and chooses a seat next to the glass window.',
        fa: 'باران شروع به باریدن می‌کند که مینا وارد یک کافهٔ روشن می‌شود. منو را می‌خواهد و صندلی کنار پنجرهٔ شیشه‌ای را انتخاب می‌کند.',
        phrases: [
          { en: 'asks for a menu', fa: 'منو می‌خواهد', word_id: 18 },
          { en: 'chooses a seat', fa: 'صندلی انتخاب می‌کند', word_id: 19 },
        ],
      },
      {
        id: 'p2',
        en: 'The waiter recommends fresh soup and warm bread. The price is fair, and Mina pays by card before leaving a polite thank-you.',
        fa: 'گارسون سوپ تازه و نان گرم را پیشنهاد می‌دهد. قیمت منصفانه است و مینا پیش از تشکر محترمانه با کارت پرداخت می‌کند.',
        phrases: [
          { en: 'The price is fair', fa: 'قیمت منصفانه است', word_id: 22 },
          { en: 'pays by card', fa: 'با کارت پرداخت می‌کند', word_id: 23 },
        ],
      },
    ],
  },
  {
    id: 'story_s2_travel',
    course_id: 'en-fa',
    season_id: 2,
    topic_key: 'city_travel',
    topic_title_fa: 'مسیرپرسیدن، خرید و سفر',
    title_en: 'Platform Four Before Noon',
    title_fa: 'سکوی چهار پیش از ظهر',
    cefr: 'A2',
    duration_min: 4,
    word_ids: [25, 26, 27, 28, 29, 30, 31, 32],
    paragraphs: [
      {
        id: 'p1',
        en: 'Reza arrives at the station fifteen minutes early. He buys a return ticket and looks up at the departure board.',
        fa: 'رضا پانزده دقیقه زودتر به ایستگاه می‌رسد. یک بلیط رفت‌وبرگشت می‌خرد و به تابلوی حرکت نگاه می‌کند.',
        phrases: [
          { en: 'return ticket', fa: 'بلیط رفت‌وبرگشت', word_id: 26 },
          { en: 'arrives early', fa: 'زودتر می‌رسد', word_id: 25 },
        ],
      },
      {
        id: 'p2',
        en: 'A helpful guard points toward platform four on the left. Reza carries his light bag and finds an empty window seat.',
        fa: 'یک مأمور خوش‌برخورد به سمت سکوی چهار در سمت چپ اشاره می‌کند. رضا کیف سبکش را برمی‌دارد و یک صندلی خالی کنار پنجره پیدا می‌کند.',
        phrases: [
          { en: 'on the left', fa: 'در سمت چپ', word_id: 29 },
          { en: 'empty window seat', fa: 'صندلی خالی کنار پنجره', word_id: 31 },
        ],
      },
    ],
  },
  {
    id: 'story_s3_weekend',
    course_id: 'en-fa',
    season_id: 3,
    topic_key: 'weekend_story',
    topic_title_fa: 'ماجرای آخر هفته',
    title_en: 'The Lost Key in the Garden',
    title_fa: 'کلید گم‌شده در باغچه',
    cefr: 'A2',
    duration_min: 4,
    word_ids: [33, 34, 35, 36, 37, 38, 39, 40],
    paragraphs: [
      {
        id: 'p1',
        en: 'Last Saturday evening, Nima returned home and noticed his front key was missing. He searched his coat pockets twice without luck.',
        fa: 'عصر شنبهٔ گذشته، نیما به خانه برگشت و متوجه شد کلید ورودی‌اش نیست. جیب‌های کتش را دو بار گشت اما پیدا نکرد.',
        phrases: [
          { en: 'noticed it was missing', fa: 'متوجه شد نیست', word_id: 34 },
          { en: 'without luck', fa: 'بدون نتیجه', word_id: 36 },
        ],
      },
      {
        id: 'p2',
        en: 'Then he remembered sitting on the wooden bench outside. Under a dry yellow leaf, the shiny silver key was waiting for him.',
        fa: 'بعد یادش افتاد که بیرون روی نیمکت چوبی نشسته بود. زیر یک برگ زرد خشک، کلید نقره‌ای براق منتظرش بود.',
        phrases: [
          { en: 'remembered sitting', fa: 'به یاد آورد که نشسته بود', word_id: 37 },
          { en: 'waiting for him', fa: 'منتظرش بود', word_id: 40 },
        ],
      },
    ],
  },
  {
    id: 'story_s4_movie',
    course_id: 'en-fa',
    season_id: 4,
    topic_key: 'movie_opinion',
    topic_title_fa: 'نقد و نظر دربارهٔ فیلم',
    title_en: 'Why That Quiet Film Stayed With Me',
    title_fa: 'چرا آن فیلم آرام در ذهنم ماند',
    cefr: 'B1',
    duration_min: 5,
    word_ids: [41, 42, 43, 44, 45, 46, 47, 48],
    paragraphs: [
      {
        id: 'p1',
        en: 'I watched an independent film last night that had almost no loud music. Instead, the story relied on honest dialogue and patient silence.',
        fa: 'دیشب یک فیلم مستقل دیدم که تقریباً هیچ موسیقی بلندی نداشت. در عوض، داستان به گفت‌وگوهای صادقانه و سکوت صبورانه تکیه داشت.',
        phrases: [
          { en: 'relied on', fa: 'تکیه داشت بر', word_id: 43 },
          { en: 'honest dialogue', fa: 'گفت‌وگوی صادقانه', word_id: 44 },
        ],
      },
      {
        id: 'p2',
        en: 'In my opinion, the ending felt realistic because the characters did not solve every problem overnight. I would recommend it to anyone who likes thoughtful cinema.',
        fa: 'به نظر من پایان فیلم واقعی حس می‌شد چون شخصیت‌ها هر مشکلی را یک‌شبه حل نکردند. آن را به هر کسی که سینمای تأمل‌برانگیز دوست دارد پیشنهاد می‌کنم.',
        phrases: [
          { en: 'In my opinion', fa: 'به نظر من', word_id: 46 },
          { en: 'solve every problem overnight', fa: 'هر مشکلی را یک‌شبه حل کردن', word_id: 48 },
        ],
      },
    ],
  },
];
