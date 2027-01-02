import type {
  CatalogCategory,
  PlasticsAisleId,
  PlasticsAisleMeta,
  ProduceAisleId,
  ProduceAisleMeta,
  StoreConfig,
  WholesaleProduct,
  WholesaleUnit,
} from '../types/tawrida';
import {
  findCuratedPlasticsEntry,
  getCuratedPlasticsTranslation,
} from '../data/plasticsCatalog';
import { getAllCategories, normalizeArabicDigits, normalizeArabicText } from './tawridaLogic';
import type { ShopperLang } from './shopperI18n';

type NonArabicLang = Exclude<ShopperLang, 'ar'>;

interface QuadTerm {
  en: string;
  ur: string;
  hi: string;
  bn: string;
}

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

/**
 * Returns true if the given string contains Arabic characters.
 */
export function hasArabicScript(text: string): boolean {
  return ARABIC_SCRIPT_RE.test(text || '');
}

/**
 * Repairs common POS import quirks (dots instead of spaces, fused Arabic adjectives/packaging,
 * glued digits like "5كيلو", duplicate whitespace) before dictionary lookup.
 */
function preprocessCatalogText(raw: string): string {
  let s = normalizeArabicDigits(String(raw || ''))
    .replace(/[._]+/g, ' ')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/(\d)([\u0600-\u06FFa-zA-Z])/g, '$1 $2')
    .replace(/([\u0600-\u06FFa-zA-Z])(\d)/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim();

  // Separate common fused words seen in wholesale Arabic POS exports
  const fusedFixes: Array<[RegExp, string]> = [
    [/مقشرشربتلي/g, 'مقشر شربتلي'],
    [/مقشركبير/g, 'مقشر كبير'],
    [/مقشرصغير/g, 'مقشر صغير'],
    [/حارصحن/g, 'حار صحن'],
    [/مدوربوكس/g, 'مدور بوكس'],
    [/جزرشربتلي/g, 'جزر شربتلي'],
    [/ابوصره/g, 'ابو صره'],
    [/ابوصرة/g, 'ابو صرة'],
    [/ابوزهير/g, 'ابو زهير'],
    [/بصلصحن/g, 'بصل صحن'],
    [/خيارفلين/g, 'خيار فلين'],
    [/طماطمصحن/g, 'طماطم صحن'],
    [/كرتونصغير/g, 'كرتون صغير'],
    [/كرتونكبير/g, 'كرتون كبير'],
    [/فلينوسط/g, 'فلين وسط'],
    [/فلينصغير/g, 'فلين صغير'],
    [/فلينكبير/g, 'فلين كبير'],
  ];

  for (const [re, replacement] of fusedFixes) {
    s = s.replace(re, replacement);
  }

  return normalizeArabicText(s);
}

/**
 * Multi-word phrases matched longest-first before single-token translation.
 * Keys are normalized via normalizeArabicText (no hamza, ة->ه, ى->ي, no diacritics).
 */
const PHRASE_DICT: Record<string, QuadTerm> = {
  // === Onions & Alliums ===
  'بصل اخضر': { en: 'Green Onion', ur: 'ہری پیاز', hi: 'हरा प्याज़', bn: 'পেঁয়াজ পাতা' },
  'بصل اخظر': { en: 'Green Onion', ur: 'ہری پیاز', hi: 'हरा प्याज़', bn: 'পেঁয়াজ পাতা' },
  'بصل ابيض': { en: 'White Onion', ur: 'سفید پیاز', hi: 'सफ़ेद प्याज़', bn: 'সাদা পেঁয়াজ' },
  'بصل احمر': { en: 'Red Onion', ur: 'لال پیاز', hi: 'लाल प्याज़', bn: 'লাল পেঁয়াজ' },
  'بصل بيبي': { en: 'Baby Onion', ur: 'بے بی پیاز', hi: 'बेबी प्याज़', bn: 'বেবি পেঁয়াজ' },
  'بصل ببي': { en: 'Baby Onion', ur: 'بے بی پیاز', hi: 'बेबी प्याज़', bn: 'বেবি পেঁয়াজ' },
  'بصل مكرمل': { en: 'Sweet Caramelizing Onion', ur: 'میٹھی پیاز', hi: 'मीठा प्याज़', bn: 'মিষ্টি পেঁয়াজ' },
  'بصل يمني': { en: 'Yemeni Onion', ur: 'یمنی پیاز', hi: 'यमनी प्याज़', bn: 'ইয়েমেনি পেঁয়াজ' },
  'بصل مصفي': { en: 'Sorted Onion', ur: 'صاف پیاز', hi: 'छंटा प्याज़', bn: 'বাছাই করা পেঁয়াজ' },

  // === Garlic & Potatoes ===
  'ثوم مقشر': { en: 'Peeled Garlic', ur: 'چھیلا ہوا لہسن', hi: 'छिला लहसुन', bn: 'খোসা ছাড়ানো রসুন' },
  'بطاطس حلوه': { en: 'Sweet Potato', ur: 'شکر قندی', hi: 'शकरकंद', bn: 'মিষ্টি আলু' },
  'بطاطا حلوه': { en: 'Sweet Potato', ur: 'شکر قندی', hi: 'शकरकंद', bn: 'মিষ্টি আলু' },

  // === Tomatoes ===
  'طماطم شيري': { en: 'Cherry Tomato', ur: 'چیری ٹماٹر', hi: 'चेरी टमाटर', bn: 'চেরি টমেটো' },
  'طماطم شري': { en: 'Cherry Tomato', ur: 'چیری ٹماٹر', hi: 'चेरी टमाटर', bn: 'চেরি টমেটো' },
  'طماطم كرزي': { en: 'Cherry Tomato', ur: 'چیری ٹماٹر', hi: 'चेरी टमाटर', bn: 'চেরি টমেটো' },

  // === Peppers & Chilies ===
  'فلفل رومي': { en: 'Bell Pepper', ur: 'شملہ مرچ', hi: 'शिमला मिर्च', bn: 'ক্যাপসিকাম' },
  'فلفل بارد': { en: 'Sweet Bell Pepper', ur: 'شملہ مرچ', hi: 'शिमला मिर्च', bn: 'মিষ্টি ক্যাপসিকাম' },
  'فلفل حلو': { en: 'Sweet Pepper', ur: 'میٹھی شملہ مرچ', hi: 'मीठी मिर्च', bn: 'মিষ্টি মরিচ' },
  'فلفل الوان': { en: 'Mixed Bell Peppers', ur: 'رنگین شملہ مرچ', hi: 'रंगीन शिमला मिर्च', bn: 'রঙিন ক্যাপসিকাম' },
  'فلفل اللوان': { en: 'Mixed Bell Peppers', ur: 'رنگین شملہ مرچ', hi: 'रंगीन शिमला मिर्च', bn: 'রঙিন ক্যাপসিকাম' },
  'فلفل ملون': { en: 'Mixed Bell Peppers', ur: 'رنگین شملہ مرچ', hi: 'रंगीन शिमला मिर्च', bn: 'রঙিন ক্যাপসিকাম' },
  'فلفله ملون': { en: 'Mixed Bell Peppers', ur: 'رنگین شملہ مرچ', hi: 'रंगीन शिमला मिर्च', bn: 'রঙিন ক্যাপসিকাম' },
  'فلفل حار': { en: 'Hot Chili Pepper', ur: 'تیز ہری مرچ', hi: 'तीखी हरी मिर्च', bn: 'ঝাল মরিচ' },
  'فلفل احمر طويل': { en: 'Long Red Chili', ur: 'لمبی لال مرچ', hi: 'लंबी लाल मिर्च', bn: 'লম্বা লাল মরিচ' },
  'فلفل شقره': { en: 'Shaqra Chili Pepper', ur: 'شقراء مرچ', hi: 'शक़रा मिर्च', bn: 'শাকরা মরিচ' },
  'فلفل طرشي': { en: 'Pickling Pepper', ur: 'اچاری مرچ', hi: 'अचारी मिर्च', bn: 'আচারের মরিচ' },
  'فلفل كرزي': { en: 'Cherry Pepper', ur: 'چیری مرچ', hi: 'चेरी मिर्च', bn: 'চেরি মরিচ' },
  'هلبينو': { en: 'Jalapeño', ur: 'ہیلاپینو', hi: 'हलापिनो', bn: 'হ্যালাপিনো' },
  'هالبينو': { en: 'Jalapeño', ur: 'ہیلاپینو', hi: 'हलापिनो', bn: 'হ্যালাপিনো' },

  // === Lettuce & Cabbage ===
  'خس بوستن امريكي': { en: 'American Boston Lettuce', ur: 'امریکن بوسٹن سلاد پتا', hi: 'अमेरिकन बोस्टन सलाद पत्ता', bn: 'আমেরিকান বোস্টন লেটুস' },
  'خس بوستن': { en: 'Boston Lettuce', ur: 'بوسٹن سلاد پتا', hi: 'बोस्टन सलाद पत्ता', bn: 'বোস্টন লেটুস' },
  'خس امركي مدور': { en: 'Round Iceberg Lettuce', ur: 'گول امریکن سلاد پتا', hi: 'गोल आइसबर्ग सलाद पत्ता', bn: 'গোল আইসবার্গ লেটুস' },
  'خس امريكي مدور': { en: 'Round Iceberg Lettuce', ur: 'گول امریکن سلاد پتا', hi: 'गोल आइसबर्ग सलाद पत्ता', bn: 'গোল আইসবার্গ লেটুস' },
  'خس ايسبرج': { en: 'Iceberg Lettuce', ur: 'آئس برگ سلاد پتا', hi: 'आइसबर्ग सलाद पत्ता', bn: 'আইসবার্গ লেটুস' },
  'خس لولو': { en: 'Lollo Lettuce', ur: 'لولو سلاد پتا', hi: 'लोलो सलाद पत्ता', bn: 'লোলো লেটুস' },
  'خس مدور': { en: 'Round Lettuce', ur: 'گول سلاد پتا', hi: 'गोल सलाद पत्ता', bn: 'গোল লেটুস' },
  'خس وطني': { en: 'Local Lettuce', ur: 'لوکل سلاد پتا', hi: 'स्थानीय सलाद पत्ता', bn: 'স্থানীয় লেটুস' },
  'ملفوف احمر': { en: 'Red Cabbage', ur: 'لال بند گوبھی', hi: 'लाल पत्ता गोभी', bn: 'লাল বাঁধাকপি' },
  'ملفوف اخضر': { en: 'Green Cabbage', ur: 'ہری بند گوبھی', hi: 'हरी पत्ता गोभी', bn: 'সবুজ বাঁধাকপি' },
  'ملفوف محشي': { en: 'Stuffing Cabbage', ur: 'بھرواں بند گوبھی', hi: 'भरवां पत्ता गोभी', bn: 'ভরাট বাঁধাকপি' },

  // === Carrots, Pumpkin, Herbs ===
  'جزر بيبي مستورد': { en: 'Imported Baby Carrots', ur: 'امپورٹڈ بے بی گاجر', hi: 'इम्पोर्टेड बेबी गाजर', bn: 'আমদানিকৃত বেবি গাজর' },
  'جزر بيبي': { en: 'Baby Carrots', ur: 'بے بی گاجر', hi: 'बेबी गाजर', bn: 'বেবি গাজর' },
  'جزر ببي': { en: 'Baby Carrots', ur: 'بے بی گاجر', hi: 'बेबी गाजर', bn: 'বেবি গাজর' },
  'نعناع مغربي': { en: 'Moroccan Mint', ur: 'مغربی پودینہ', hi: 'मोरक्कन पुदीना', bn: 'মরক্কান পুদিনা' },
  'قرع امريكي': { en: 'American Pumpkin', ur: 'امریکن کدو', hi: 'अमेरिकन कद्दू', bn: 'আমেরিকান কুমড়া' },
  'اكليل الجبل': { en: 'Rosemary', ur: 'روزمیری', hi: 'रोज़मेरी', bn: 'রোজমেরি' },
  'ورق ليمون': { en: 'Lemon Leaves', ur: 'لیموں کے پتے', hi: 'नींबू के पत्ते', bn: 'লেবু পাতা' },
  'ورق عنب': { en: 'Grape Leaves', ur: 'انگور کے پتے', hi: 'अंगूर के पत्ते', bn: 'আঙুর পাতা' },

  // === Citrus & Fruits ===
  'ليمون ابو زهير': { en: 'Abu Zuhair Key Lime', ur: 'ابو زہیر لیموں', hi: 'अबू ज़ुहैर नींबू', bn: 'আবু জুহাইর লেবু' },
  'ليمون زهيري': { en: 'Zuhairi Key Lime', ur: 'زہیری لیموں', hi: 'ज़ुहैरी नींबू', bn: 'জুহাইরি লেবু' },
  'ليمون شعيري': { en: 'Yellow Lemon', ur: 'پیلا لیموں', hi: 'पीला नींबू', bn: 'হলুদ লেবু' },
  'ليمون حلو': { en: 'Sweet Lemon', ur: 'میٹھا لیموں', hi: 'मीठा नींबू', bn: 'মিষ্টি লেবু' },
  'برتقال ابو صره مصري': { en: 'Egyptian Navel Orange', ur: 'مصری ناف والا مالٹا', hi: 'मिस्री नेवल संतरा', bn: 'মিশরীয় নাভেল কমলা' },
  'برتقال مصري ابو صره': { en: 'Egyptian Navel Orange', ur: 'مصری ناف والا مالٹا', hi: 'मिस्री नेवल संतरा', bn: 'মিশরীয় নাভেল কমলা' },
  'برتقال ابو صره': { en: 'Navel Orange', ur: 'ناف والا مالٹا', hi: 'नेवल संतरा', bn: 'নাভেল কমলা' },
  'برتقال سره': { en: 'Navel Orange', ur: 'ناف والا مالٹا', hi: 'नेवल संतरा', bn: 'নাভেল কমলা' },
  'برتقال عصير': { en: 'Juice Orange', ur: 'جوس والا مالٹا', hi: 'जूस संतरा', bn: 'জুসের কমলা' },
  'برتقال ملكي': { en: 'Royal Orange', ur: 'رائل مالٹا', hi: 'रॉयल संतरा', bn: 'রয়্যাল কমলা' },
  'برتقال سكري': { en: 'Sweet Sukari Orange', ur: 'میٹھا سکری مالٹا', hi: 'मीठा सुकरी संतरा', bn: 'মিষ্টি সুকারি কমলা' },
  'جريب فروت': { en: 'Grapefruit', ur: 'چکوترا', hi: 'चकोतरा', bn: 'জাম্বুরা' },
  'جوز الهند': { en: 'Coconut', ur: 'ناریل', hi: 'नारियल', bn: 'নারিকেল' },
  'رمان يمني': { en: 'Yemeni Pomegranate', ur: 'یمنی انار', hi: 'यमनी अनार', bn: 'ইয়েমেনি ডালিম' },
  'فاصوليا خضراء': { en: 'Green Beans', ur: 'ہری پھلیاں', hi: 'हरी बीन्स', bn: 'সবুজ শিম' },
  'فاصوليا خضرا': { en: 'Green Beans', ur: 'ہری پھلیاں', hi: 'हरी बीन्स', bn: 'সবুজ শিম' },
  'ذره حلوه': { en: 'Sweet Corn', ur: 'میٹھی مکئی', hi: 'स्वीट कॉर्न', bn: 'মিষ্টি ভুট্টা' },
  'موز صغير': { en: 'Small Banana', ur: 'چھوٹا کیلا', hi: 'छोटा केला', bn: 'ছোট কলা' },

  // === Disposables & Cleaning Common Phrases ===
  'اكواب ورقيه': { en: 'Paper Cups', ur: 'کاغذ کے کپ', hi: 'पेपर कप', bn: 'পেপার কাপ' },
  'اكواب بلاستيك': { en: 'Plastic Cups', ur: 'پلاسٹک کپ', hi: 'प्लास्टिक कप', bn: 'প্লাস্টিক কাপ' },
  'اكياس قمامه': { en: 'Trash Bags', ur: 'کوڑا تھیلے', hi: 'कचरा बैग', bn: 'ময়লার ব্যাগ' },
  'اكياس نفايات': { en: 'Garbage Bags', ur: 'کوڑا تھیلے', hi: 'कचरा बैग', bn: 'ময়লার ব্যাগ' },
  'اكياس تغليف': { en: 'Packing Bags', ur: 'پیکنگ بیگ', hi: 'पैकिंग बैग', bn: 'প্যাকিং ব্যাগ' },
  'اكياس علاقي': { en: 'Carry Bags', ur: 'شاپر بیگ', hi: 'कैरी बैग', bn: 'ক্যারি ব্যাগ' },
  'اكياس ورق': { en: 'Paper Bags', ur: 'پیپر بیگ', hi: 'पेपर बैग', bn: 'পেপার ব্যাগ' },
  'رول قصدير': { en: 'Aluminum Foil Roll', ur: 'ایلومینیم فوائل رول', hi: 'एल्युमिनियम फॉइल रोल', bn: 'অ্যালুমিনিয়াম ফয়েল রোল' },
  'ورق زبده': { en: 'Baking Parchment', ur: 'بیکنگ پیپر', hi: 'बेकिंग पेपर', bn: 'বেকিং পেপার' },
  'ورق طابعه': { en: 'Thermal Receipt Paper', ur: 'تھرمل رسید پیپر', hi: 'थर्मल रसीद पेपर', bn: 'থার্মাল রিসিট পেপার' },
  'سائل صحون': { en: 'Dishwashing Liquid', ur: 'برتن دھونے کا صابن', hi: 'बर्तन धोने का लिक्विड', bn: 'বাসন ধোয়ার লিকুইড' },
  'سائل غسيل': { en: 'Washing Liquid', ur: 'دھلائی لیکوڈ', hi: 'धुलाई लिक्विड', bn: 'ধোয়ার লিকুইড' },
  'صابون يد': { en: 'Hand Wash Soap', ur: 'ہاتھ دھونے کا صابن', hi: 'हैंड वॉश साबुन', bn: 'হ্যান্ড ওয়াশ সাবান' },
  'ملمع زجاج': { en: 'Glass Cleaner', ur: 'شیشہ کلینر', hi: 'ग्लास क्लीनर', bn: 'গ্লাস ক্লিনার' },
  'غطاء راس': { en: 'Hair Net', ur: 'ہیئر نیٹ', hi: 'हेयर नेट', bn: 'হেয়ার নেট' },
  'رباط راس': { en: 'Hair Net', ur: 'ہیئر نیٹ', hi: 'हेयर नेट', bn: 'হেয়ার নেট' },
  'اعواد اسنان': { en: 'Toothpicks', ur: 'ٹوتھ پکس', hi: 'टूथपिक', bn: 'টুথপিক' },
  'قدر مقلوبه': { en: 'Maqluba Aluminum Pot', ur: 'مقلوبہ ایلومینیم دیگچہ', hi: 'मकलूबा एल्युमिनियम पॉट', bn: 'মাকলুবা অ্যালুমিনিয়াম পাত্র' },
  'حبه / عبوه': { en: 'Unit / Pack', ur: 'عدد / پیک', hi: 'पीस / पैक', bn: 'পিস / প্যাক' },
  'وزن / كيلو': { en: 'By Weight / Kg', ur: 'وزن / کلو', hi: 'वज़न / किलो', bn: 'ওজন / কেজি' },
};

/**
 * Single-token dictionary covering all produce items, herbs, fruits, modifiers, origins,
 * brands, packaging/unit words, and common disposables/cleaning vocabulary.
 */
const TOKEN_DICT: Record<string, QuadTerm> = {
  // === Core Produce ===
  بصل: { en: 'Onion', ur: 'پیاز', hi: 'प्याज़', bn: 'পেঁয়াজ' },
  بطاطس: { en: 'Potato', ur: 'آلو', hi: 'आलू', bn: 'আলু' },
  بطاطا: { en: 'Potato', ur: 'آلو', hi: 'आलू', bn: 'আলু' },
  ثوم: { en: 'Garlic', ur: 'لہسن', hi: 'लहसुन', bn: 'রসুন' },
  زنجبيل: { en: 'Ginger', ur: 'ادرک', hi: 'अदरक', bn: 'আদা' },
  خيار: { en: 'Cucumber', ur: 'کھیرا', hi: 'खीरा', bn: 'শসা' },
  طماطم: { en: 'Tomato', ur: 'ٹماٹر', hi: 'टमाटर', bn: 'টমেটো' },
  طماط: { en: 'Tomato', ur: 'ٹماٹر', hi: 'टमाटर', bn: 'টমেটো' },
  بندوره: { en: 'Tomato', ur: 'ٹماٹر', hi: 'टमाटर', bn: 'টমেটো' },
  خس: { en: 'Lettuce', ur: 'سلاد پتا', hi: 'सलाद पत्ता', bn: 'লেটুস' },
  فلفل: { en: 'Pepper', ur: 'مرچ', hi: 'मिर्च', bn: 'মরিচ' },
  فلفله: { en: 'Bell Pepper', ur: 'شملہ مرچ', hi: 'शिमला मिर्च', bn: 'ক্যাপসিকাম' },
  فليفله: { en: 'Bell Pepper', ur: 'شملہ مرچ', hi: 'शिमला मिर्च', bn: 'ক্যাপসিকাম' },
  شطه: { en: 'Chili', ur: 'مرچ', hi: 'मिर्च', bn: 'মরিচ' },
  ملفوف: { en: 'Cabbage', ur: 'بند گوبھی', hi: 'पत्ता गोभी', bn: 'বাঁধাকপি' },
  كرنب: { en: 'Cabbage', ur: 'بند گوبھی', hi: 'पत्ता गोभी', bn: 'বাঁধাকপি' },
  جزر: { en: 'Carrot', ur: 'گاجر', hi: 'गाजर', bn: 'গাজর' },
  فجل: { en: 'Radish', ur: 'مولی', hi: 'मूली', bn: 'মুলা' },
  قرع: { en: 'Pumpkin', ur: 'کدو', hi: 'कद्दू', bn: 'কুমড়া' },
  يقطين: { en: 'Pumpkin', ur: 'کدو', hi: 'कद्दू', bn: 'কুমড়া' },
  كوسه: { en: 'Zucchini', ur: 'توری', hi: 'तोरी', bn: 'জুকিনি' },
  كوسا: { en: 'Zucchini', ur: 'توری', hi: 'तोरी', bn: 'জুকিনি' },
  باذنجان: { en: 'Eggplant', ur: 'بینگن', hi: 'बैंगन', bn: 'বেগুন' },
  مشروم: { en: 'Mushroom', ur: 'مشروم', hi: 'मशरूम', bn: 'মাশরুম' },
  فطر: { en: 'Mushroom', ur: 'مشروم', hi: 'मशरूम', bn: 'মাশরুম' },
  بروكلي: { en: 'Broccoli', ur: 'بروکلی', hi: 'ब्रोकली', bn: 'ব্রকলি' },
  قرنبيط: { en: 'Cauliflower', ur: 'پھول گوبھی', hi: 'फूल गोभी', bn: 'ফুলকপি' },
  زهره: { en: 'Cauliflower', ur: 'پھول گوبھی', hi: 'फूल गोभी', bn: 'ফুলকপি' },
  باميه: { en: 'Okra', ur: 'بھنڈی', hi: 'भिंडी', bn: 'ঢেঁড়স' },
  بامي: { en: 'Okra', ur: 'بھنڈی', hi: 'भिंडी', bn: 'ঢেঁড়স' },
  فاصوليا: { en: 'Beans', ur: 'پھلیاں', hi: 'बीन्स', bn: 'শিম' },
  بازلاء: { en: 'Peas', ur: 'مٹر', hi: 'मटर', bn: 'মটরশুঁটি' },
  بازيلا: { en: 'Peas', ur: 'مٹر', hi: 'मटर', bn: 'মটরশুঁটি' },
  ذره: { en: 'Corn', ur: 'مکئی', hi: 'मक्का', bn: 'ভুট্টা' },
  شمندر: { en: 'Beetroot', ur: 'چقندر', hi: 'चुकंदर', bn: 'বিট' },
  بنجر: { en: 'Beetroot', ur: 'چقندر', hi: 'चुकंदर', bn: 'বিট' },
  لفت: { en: 'Turnip', ur: 'شلجم', hi: 'शलजम', bn: 'শালগম' },
  افوكادو: { en: 'Avocado', ur: 'ایووکاڈو', hi: 'एवोकाडो', bn: 'অ্যাভোকাডো' },
  كرفس: { en: 'Celery', ur: 'سیلری', hi: 'सेलेरी', bn: 'সেলারি' },
  خرشوف: { en: 'Artichoke', ur: 'آرٹی چوک', hi: 'आर्टिचोक', bn: 'আর্টিচোক' },
  كرات: { en: 'Leek', ur: 'لیک', hi: 'लीक', bn: 'লিক' },
  كراث: { en: 'Leek', ur: 'لیک', hi: 'लीक', bn: 'লিক' },
  ملوخيه: { en: 'Molokhia', ur: 'ملوخیا', hi: 'मोलोखिया', bn: 'মোলোখিয়া' },

  // === Herbs & Leafy Greens ===
  شبت: { en: 'Dill', ur: 'سویا', hi: 'सोया साग', bn: 'শুলফা' },
  شبث: { en: 'Dill', ur: 'سویا', hi: 'सोया साग', bn: 'শুলফা' },
  بقدونس: { en: 'Parsley', ur: 'پارسلے', hi: 'पार्सले', bn: 'পার্সলে' },
  معدنوس: { en: 'Parsley', ur: 'پارسلے', hi: 'पार्सले', bn: 'পার্সলে' },
  كزبره: { en: 'Coriander', ur: 'دھنیا', hi: 'धनिया', bn: 'ধনে পাতা' },
  نعناع: { en: 'Mint', ur: 'پودینہ', hi: 'पुदीना', bn: 'পুদিনা' },
  جرجير: { en: 'Arugula', ur: 'جرجیر', hi: 'अरगुला', bn: 'রকেট শাক' },
  ريحان: { en: 'Basil', ur: 'تلسی', hi: 'तुलसी', bn: 'তুলসী' },
  حبق: { en: 'Sweet Basil', ur: 'حبق', hi: 'तुलसी', bn: 'তুলসী' },
  زعتر: { en: 'Thyme', ur: 'تھائم', hi: 'थाइम', bn: 'থাইম' },
  روزماري: { en: 'Rosemary', ur: 'روزمیری', hi: 'रोज़मेरी', bn: 'রোজমেরি' },
  سبانخ: { en: 'Spinach', ur: 'پالک', hi: 'पालक', bn: 'পালং শাক' },
  رجله: { en: 'Purslane', ur: 'کلفہ', hi: 'कुल्फा', bn: 'নুনিয়া শাক' },
  ورق: { en: 'Leaves', ur: 'پتے', hi: 'पत्ते', bn: 'পাতা' },
  مريميه: { en: 'Sage', ur: 'سیج', hi: 'सेज', bn: 'সেজ' },

  // === Citrus & Fruits ===
  ليمون: { en: 'Lemon', ur: 'لیموں', hi: 'नींबू', bn: 'লেবু' },
  برتقال: { en: 'Orange', ur: 'مالٹا', hi: 'संतरा', bn: 'কমলা' },
  يوسفي: { en: 'Mandarin', ur: 'کینو', hi: 'संतरा (किनू)', bn: 'ম্যান্ডারিন' },
  افندي: { en: 'Mandarin', ur: 'کینو', hi: 'किनू', bn: 'ম্যান্ডারিন' },
  مندرين: { en: 'Mandarin', ur: 'کینو', hi: 'किनू', bn: 'ম্যান্ডারিন' },
  رمان: { en: 'Pomegranate', ur: 'انار', hi: 'अनार', bn: 'ডালিম' },
  تفاح: { en: 'Apple', ur: 'سیب', hi: 'सेब', bn: 'আপেল' },
  موز: { en: 'Banana', ur: 'کیلا', hi: 'केला', bn: 'কলা' },
  عنب: { en: 'Grapes', ur: 'انگور', hi: 'अंगूर', bn: 'আঙুর' },
  فراوله: { en: 'Strawberry', ur: 'اسٹرابیری', hi: 'स्ट्रॉबेरी', bn: 'স্ট্রবেরি' },
  مانجو: { en: 'Mango', ur: 'آم', hi: 'आम', bn: 'আম' },
  مانجا: { en: 'Mango', ur: 'آم', hi: 'आम', bn: 'আম' },
  كيوي: { en: 'Kiwi', ur: 'کیوی', hi: 'कीवी', bn: 'কিউই' },
  اناناس: { en: 'Pineapple', ur: 'انناس', hi: 'अनानास', bn: 'আনারস' },
  بطيخ: { en: 'Watermelon', ur: 'تربوز', hi: 'तरबूज', bn: 'তরমুজ' },
  حبحب: { en: 'Watermelon', ur: 'تربوز', hi: 'तरबूज', bn: 'তরমুজ' },
  جح: { en: 'Watermelon', ur: 'تربوز', hi: 'तरबूज', bn: 'তরমুজ' },
  شمام: { en: 'Melon', ur: 'خربوزہ', hi: 'खरबूजा', bn: 'খরমুজ' },
  خربز: { en: 'Melon', ur: 'خربوزہ', hi: 'खरबूजा', bn: 'খরমুজ' },
  كمثري: { en: 'Pear', ur: 'ناشپاتی', hi: 'नाशपाती', bn: 'নাশপাতি' },
  خوخ: { en: 'Peach', ur: 'آڑو', hi: 'आड़ू', bn: 'পিচ' },
  مشمش: { en: 'Apricot', ur: 'خوبانی', hi: 'खूबानी', bn: 'খুবানি' },
  جوافه: { en: 'Guava', ur: 'امرود', hi: 'अमरूद', bn: 'পেয়ারা' },
  توت: { en: 'Berries', ur: 'بیریز', hi: 'बेरी', bn: 'বেরি' },
  تمر: { en: 'Dates', ur: 'کھجور', hi: 'खजूर', bn: 'খেজুর' },
  رطب: { en: 'Fresh Dates', ur: 'تازہ کھجور', hi: 'ताज़ा खजूर', bn: 'তাজা খেজুর' },
  تين: { en: 'Fig', ur: 'انجیر', hi: 'अंजीर', bn: 'ডুমুর' },
  برقوق: { en: 'Plum', ur: 'آلو بخارا', hi: 'आलूबुखारा', bn: 'বরই / প্লাম' },
  كرز: { en: 'Cherry', ur: 'چیری', hi: 'चेरी', bn: 'চেরি' },
  بابايا: { en: 'Papaya', ur: 'پپیتا', hi: 'पपीता', bn: 'পেঁপে' },
  كاكا: { en: 'Persimmon', ur: 'املوک', hi: 'तेंदू फल', bn: 'পার্সিমন' },

  // === Modifiers, Colors, Sizes, Varieties ===
  احمر: { en: 'Red', ur: 'لال', hi: 'लाल', bn: 'লাল' },
  اخضر: { en: 'Green', ur: 'ہرا', hi: 'हरा', bn: 'সবুজ' },
  اخظر: { en: 'Green', ur: 'ہرا', hi: 'हरा', bn: 'সবুজ' },
  اصفر: { en: 'Yellow', ur: 'پیلا', hi: 'पीला', bn: 'হলুদ' },
  ابيض: { en: 'White', ur: 'سفید', hi: 'सफ़ेद', bn: 'সাদা' },
  اسود: { en: 'Black', ur: 'کالا', hi: 'काला', bn: 'কালো' },
  ملون: { en: 'Mixed Color', ur: 'رنگین', hi: 'रंगीन', bn: 'রঙিন' },
  الوان: { en: 'Mixed Color', ur: 'رنگین', hi: 'रंगीन', bn: 'রঙিন' },
  اللوان: { en: 'Mixed Color', ur: 'رنگین', hi: 'रंगीन', bn: 'রঙিন' },
  كبير: { en: 'Large', ur: 'بڑا', hi: 'बड़ा', bn: 'বড়' },
  صغير: { en: 'Small', ur: 'چھوٹا', hi: 'छोटा', bn: 'ছোট' },
  وسط: { en: 'Medium', ur: 'درمیانہ', hi: 'मध्यम', bn: 'মাঝারি' },
  طويل: { en: 'Long', ur: 'لمبا', hi: 'लंबा', bn: 'লম্বা' },
  مدور: { en: 'Round', ur: 'گول', hi: 'गोल', bn: 'গোল' },
  حار: { en: 'Hot', ur: 'تیز', hi: 'तीखा', bn: 'ঝাল' },
  بارد: { en: 'Sweet', ur: 'میٹھا', hi: 'मीठा', bn: 'মিষ্টি' },
  حلو: { en: 'Sweet', ur: 'میٹھا', hi: 'मीठा', bn: 'মিষ্টি' },
  سكري: { en: 'Sweet', ur: 'میٹھا', hi: 'मीठा', bn: 'মিষ্টি' },
  حامض: { en: 'Sour', ur: 'کھٹا', hi: 'खट्टा', bn: 'টক' },
  عادي: { en: 'Regular', ur: 'عام', hi: 'साधारण', bn: 'সাধারণ' },
  ممتاز: { en: 'Premium', ur: 'عمدہ', hi: 'प्रीमियम', bn: 'প্রিমিয়াম' },
  طازج: { en: 'Fresh', ur: 'تازہ', hi: 'ताज़ा', bn: 'তাজা' },
  عضوي: { en: 'Organic', ur: 'آرگینک', hi: 'ऑर्गेनिक', bn: 'অর্গানিক' },
  مقشر: { en: 'Peeled', ur: 'چھیلا ہوا', hi: 'छिला हुआ', bn: 'খোসা ছাড়ানো' },
  مقطع: { en: 'Cut', ur: 'کٹا ہوا', hi: 'कटा हुआ', bn: 'কাটা' },
  مصفي: { en: 'Sorted', ur: 'صاف', hi: 'छंटा', bn: 'বাছাই' },
  مكرمل: { en: 'Sweet', ur: 'میٹھی', hi: 'मीठा', bn: 'মিষ্টি' },
  مفتوش: { en: 'Open Pack', ur: 'کھلا پیک', hi: 'खुला पैक', bn: 'খোলা প্যাক' },
  بيبي: { en: 'Baby', ur: 'بے بی', hi: 'बेबी', bn: 'বেবি' },
  ببي: { en: 'Baby', ur: 'بے بی', hi: 'बेबी', bn: 'বেবি' },
  شيري: { en: 'Cherry', ur: 'چیری', hi: 'चेरी', bn: 'চেরি' },
  شري: { en: 'Cherry', ur: 'چیری', hi: 'चेरी', bn: 'চেরি' },
  كرزي: { en: 'Cherry', ur: 'چیری', hi: 'चेरी', bn: 'চেরি' },
  عصير: { en: 'Juice', ur: 'جوس', hi: 'जूस', bn: 'জুস' },
  ملكي: { en: 'Royal', ur: 'رائل', hi: 'रॉयल', bn: 'রয়্যাল' },
  محشي: { en: 'Stuffing', ur: 'بھرواں', hi: 'भरवां', bn: 'ভরাট' },
  ابو: { en: 'Abu', ur: 'ابو', hi: 'अबू', bn: 'আবু' },
  صره: { en: 'Navel', ur: 'ناف والا', hi: 'नेवल', bn: 'নাভেল' },
  زهير: { en: 'Zuhair', ur: 'زہیر', hi: 'ज़ुहैर', bn: 'জুহাইর' },
  زهيري: { en: 'Zuhairi', ur: 'زہیری', hi: 'ज़ुहैरी', bn: 'জুহাইরি' },
  شعيري: { en: 'Shairi', ur: 'شعیری', hi: 'शैरी', bn: 'শাইরি' },
  شقره: { en: 'Shaqra', ur: 'شقراء', hi: 'शक़रा', bn: 'শাকরা' },
  طرشي: { en: 'Pickling', ur: 'اچاری', hi: 'अचारी', bn: 'আচারের' },
  بوستن: { en: 'Boston', ur: 'بوسٹن', hi: 'बोस्टन', bn: 'বোস্টন' },
  لولو: { en: 'Lollo', ur: 'لولو', hi: 'लोलो', bn: 'লোলো' },
  هلبينو: { en: 'Jalapeño', ur: 'ہیلاپینو', hi: 'हलापिनो', bn: 'হ্যালাপিনো' },
  هالبينو: { en: 'Jalapeño', ur: 'ہیلاپینو', hi: 'हलापिनो', bn: 'হ্যালাপিনো' },
  شربتلي: { en: 'Sharbatly', ur: 'شربتلی', hi: 'शरबतली', bn: 'শরবতলি' },

  // === Origins ===
  بلدي: { en: 'Local', ur: 'دیسی', hi: 'देशी', bn: 'দেশি' },
  وطني: { en: 'Local', ur: 'لوکل', hi: 'स्थानीय', bn: 'স্থানীয়' },
  محلي: { en: 'Local', ur: 'لوکل', hi: 'स्थानीय', bn: 'স্থানীয়' },
  مستورد: { en: 'Imported', ur: 'امپورٹڈ', hi: 'इम्पोर्टेड', bn: 'আমদানিকৃত' },
  يمني: { en: 'Yemeni', ur: 'یمنی', hi: 'यमनी', bn: 'ইয়েমেনি' },
  مصري: { en: 'Egyptian', ur: 'مصری', hi: 'मिस्री', bn: 'মিশরীয়' },
  سعودي: { en: 'Saudi', ur: 'سعودی', hi: 'सऊदी', bn: 'সৌদি' },
  امريكي: { en: 'American', ur: 'امریکن', hi: 'अमेरिकन', bn: 'আমেরিকান' },
  امركي: { en: 'American', ur: 'امریکن', hi: 'अमेरिकन', bn: 'আমেরিকান' },
  هندي: { en: 'Indian', ur: 'انڈین', hi: 'भारतीय', bn: 'ভারতীয়' },
  مغربي: { en: 'Moroccan', ur: 'مغربی', hi: 'मोरक्कन', bn: 'মরক্কান' },
  هولندي: { en: 'Dutch', ur: 'ڈچ', hi: 'डच', bn: 'ডাচ' },
  تركي: { en: 'Turkish', ur: 'ترکی', hi: 'तुर्की', bn: 'তুর্কি' },
  اردني: { en: 'Jordanian', ur: 'اردنی', hi: 'जॉर्डन', bn: 'জর্ডানি' },
  لبناني: { en: 'Lebanese', ur: 'لبنانی', hi: 'लेबनानी', bn: 'লেবানিজ' },
  باكستاني: { en: 'Pakistani', ur: 'پاکستانی', hi: 'पाकिस्तानी', bn: 'পাকিস্তানি' },
  فلبيني: { en: 'Philippine', ur: 'فلپائنی', hi: 'फिलीपीन', bn: 'ফিলিপাইন' },
  افريقي: { en: 'African', ur: 'افریقی', hi: 'अफ़्रीकी', bn: 'আফ্রিকান' },
  صيني: { en: 'Chinese', ur: 'چینی', hi: 'चीनी', bn: 'চীনা' },

  // === Packaging & Units ===
  كرتون: { en: 'Carton', ur: 'کارٹن', hi: 'कार्टन', bn: 'কার্টন' },
  كراتين: { en: 'Cartons', ur: 'کارٹن', hi: 'कार्टन', bn: 'কার্টন' },
  كيس: { en: 'Sack', ur: 'بوری', hi: 'बोरा', bn: 'বস্তা' },
  اكياس: { en: 'Bags', ur: 'تھیلے', hi: 'बैग', bn: 'ব্যাগ' },
  شوال: { en: 'Sack', ur: 'بوری', hi: 'बोरा', bn: 'বস্তা' },
  صندوق: { en: 'Crate', ur: 'کریٹ', hi: 'क्रेट', bn: 'ক্রেট' },
  فلين: { en: 'Foam Box', ur: 'فوم باکس', hi: 'फोम बॉक्स', bn: 'ফোম বক্স' },
  صحن: { en: 'Tray', ur: 'ٹرے', hi: 'ट्रे', bn: 'ট্রে' },
  سله: { en: 'Basket', ur: 'ٹوکری', hi: 'टोकरी', bn: 'ঝুড়ি' },
  ربطه: { en: 'Bunch', ur: 'گٹھی', hi: 'गड्डी', bn: 'আঁটি' },
  حزمه: { en: 'Bunch', ur: 'گٹھی', hi: 'गड्डी', bn: 'আঁটি' },
  شده: { en: 'Pack', ur: 'پیک', hi: 'पैक', bn: 'প্যাক' },
  علبه: { en: 'Box', ur: 'ڈبہ', hi: 'डिब्बा', bn: 'বক্স' },
  عبوه: { en: 'Pack', ur: 'پیک', hi: 'पैक', bn: 'প্যাক' },
  بوكس: { en: 'Box', ur: 'باکس', hi: 'बॉक्स', bn: 'বক্স' },
  بكت: { en: 'Pack', ur: 'پیکٹ', hi: 'पैकेट', bn: 'প্যাকেট' },
  باكت: { en: 'Pack', ur: 'پیکٹ', hi: 'पैकेट', bn: 'প্যাকেট' },
  حبه: { en: 'Unit', ur: 'عدد', hi: 'पीस', bn: 'পিস' },
  كيلو: { en: 'Kg', ur: 'کلو', hi: 'किलो', bn: 'কেজি' },
  كجم: { en: 'Kg', ur: 'کلو', hi: 'किलो', bn: 'কেজি' },
  جرام: { en: 'g', ur: 'گرام', hi: 'ग्राम', bn: 'গ্রাম' },
  جم: { en: 'g', ur: 'گرام', hi: 'ग्राम', bn: 'গ্রাম' },
  وزن: { en: 'Weight', ur: 'وزن', hi: 'वज़न', bn: 'ওজন' },
  لتر: { en: 'L', ur: 'لیٹر', hi: 'लीटर', bn: 'লিটার' },
  جالون: { en: 'Gallon', ur: 'گیلن', hi: 'गैलन', bn: 'গ্যালন' },
  سطل: { en: 'Bucket', ur: 'بالٹی', hi: 'बाल्टी', bn: 'বালতি' },
  رول: { en: 'Roll', ur: 'رول', hi: 'रोल', bn: 'রোল' },

  // === Disposables & Cleaning Common Tokens ===
  اكواب: { en: 'Cups', ur: 'کپ', hi: 'कप', bn: 'কাপ' },
  كوب: { en: 'Cup', ur: 'کپ', hi: 'कप', bn: 'কাপ' },
  ملاعق: { en: 'Spoons', ur: 'چمچے', hi: 'चम्मच', bn: 'চামচ' },
  شوك: { en: 'Forks', ur: 'کانٹے', hi: 'कांटे', bn: 'কাঁটাচামচ' },
  سكاكين: { en: 'Knives', ur: 'چھریاں', hi: 'चाकू', bn: 'ছুরি' },
  مناديل: { en: 'Tissues', ur: 'ٹشو', hi: 'टिशू', bn: 'টিস্যু' },
  مناشف: { en: 'Towels', ur: 'تولیہ', hi: 'तौलिया', bn: 'তোয়ালে' },
  قفاز: { en: 'Gloves', ur: 'دستانے', hi: 'दस्ताने', bn: 'গ্লাভস' },
  قفازات: { en: 'Gloves', ur: 'دستانے', hi: 'दस्ताने', bn: 'গ্লাভস' },
  كمامه: { en: 'Face Mask', ur: 'فیس ماسک', hi: 'फेस मास्क', bn: 'ফেস মাস্ক' },
  كمامات: { en: 'Face Masks', ur: 'فیس ماسک', hi: 'फेस मास्क', bn: 'ফেস মাস্ক' },
  قصدير: { en: 'Foil', ur: 'فوائل', hi: 'फॉइल', bn: 'ফয়েল' },
  المنيوم: { en: 'Aluminum', ur: 'ایلومینیم', hi: 'एल्युमिनियम', bn: 'অ্যালুমিনিয়াম' },
  نايلون: { en: 'Cling Film', ur: 'کلنگ فلم', hi: 'क्लिंग फिल्म', bn: 'ক্লিং ফিল্ম' },
  صابون: { en: 'Soap', ur: 'صابن', hi: 'साबुन', bn: 'সাবান' },
  كلوركس: { en: 'Clorox Bleach', ur: 'کلوریکس بلیچ', hi: 'क्लोरॉक्स ब्लीच', bn: 'ক্লোরক্স ব্লিচ' },
  فيري: { en: 'Fairy', ur: 'فیری', hi: 'फेयरी', bn: 'ফেয়ারি' },
  ديتول: { en: 'Dettol', ur: 'ڈیٹول', hi: 'डेटॉल', bn: 'ডেটল' },
  جنتو: { en: 'Gento', ur: 'جنٹو', hi: 'जेंटो', bn: 'জেন্টো' },
  مبيض: { en: 'Bleach', ur: 'بلیچ', hi: 'ब्लीच', bn: 'ব্লিচ' },
  معقم: { en: 'Sanitizer', ur: 'سینیٹائزر', hi: 'सैनिटाइज़र', bn: 'স্যানিটাইজার' },
  مطهر: { en: 'Disinfectant', ur: 'ڈس انفیکٹنٹ', hi: 'कीटाणुनाशक', bn: 'জীবাণুনাশক' },
  منظف: { en: 'Cleaner', ur: 'کلینر', hi: 'क्लीनर', bn: 'ক্লিনার' },
  ملمع: { en: 'Polish', ur: 'پالش', hi: 'पॉलिश', bn: 'পলিশ' },
  زجاج: { en: 'Glass', ur: 'شیشہ', hi: 'शीशा', bn: 'কাচ' },
  اسفنج: { en: 'Sponge', ur: 'اسپنج', hi: 'स्पंज', bn: 'স্পঞ্জ' },
  بلاستيك: { en: 'Plastic', ur: 'پلاسٹک', hi: 'प्लास्टिक', bn: 'প্লাস্টিক' },
  ورقي: { en: 'Paper', ur: 'کاغذی', hi: 'पेपर', bn: 'পেপার' },
  ورقيه: { en: 'Paper', ur: 'کاغذی', hi: 'पेपर', bn: 'পেপার' },
  خشب: { en: 'Wooden', ur: 'لکڑی', hi: 'लकड़ी', bn: 'কাঠের' },
  ذهبي: { en: 'Gold', ur: 'گولڈن', hi: 'गोल्डन', bn: 'সোনালী' },
  فضي: { en: 'Silver', ur: 'سلور', hi: 'सिल्वर', bn: 'রুপালী' },
  شفاف: { en: 'Clear', ur: 'شفاف', hi: 'क्लियर', bn: 'স্বচ্ছ' },
  علاقي: { en: 'Carry Bag', ur: 'شاپر بیگ', hi: 'कैरी बैग', bn: 'ক্যারি ব্যাগ' },
  مقسم: { en: 'Compartment', ur: 'خانے والا', hi: 'कम्पार्टमेंट', bn: 'বিভক্ত' },
  مشاوي: { en: 'Grill', ur: 'گرل', hi: 'ग्रिल', bn: 'গ্রিল' },
  برياني: { en: 'Biryani', ur: 'بریانی', hi: 'बिरयानी', bn: 'বিরিয়ানি' },
  بروست: { en: 'Broast', ur: 'بروسٹ', hi: 'ब्रोस्ट', bn: 'ব্রোস্ট' },
  ايدام: { en: 'Curry', ur: 'سالن', hi: 'करी', bn: 'কারি' },
  قماش: { en: 'Cloth', ur: 'کپڑا', hi: 'कपड़ा', bn: 'কাপড়' },
  ميكروفايبر: { en: 'Microfiber', ur: 'مائیکرو فائبر', hi: 'माइक्रोफाइबर', bn: 'মাইক্রোফাইবার' },
  حامل: { en: 'Holder', ur: 'ہولڈر', hi: 'होल्डर', bn: 'হোল্ডার' },
  وعاء: { en: 'Container', ur: 'کنٹینر', hi: 'कंटेनर', bn: 'কন্টেইনার' },
  اوعيه: { en: 'Containers', ur: 'کنٹینر', hi: 'कंटेनर', bn: 'কন্টেইনার' },
  قدر: { en: 'Pot', ur: 'دیگچہ', hi: 'पॉट', bn: 'পাত্র' },
  باله: { en: 'Bale', ur: 'گانٹھ', hi: 'गांठ', bn: 'বেল' },
  سفري: { en: 'Takeaway', ur: 'ٹیک اوے', hi: 'टेकअवे', bn: 'টেকঅ্যাওয়ে' },
  غطاء: { en: 'Lid', ur: 'ڈھکن', hi: 'ढक्कन', bn: 'ঢাকনা' },
  اغطيه: { en: 'Lids', ur: 'ڈھکن', hi: 'ढक्कन', bn: 'ঢাকনা' },
  شاليمو: { en: 'Straws', ur: 'اسٹراز', hi: 'स्ट्रॉ', bn: 'স্ট্র' },
  مصاصات: { en: 'Straws', ur: 'اسٹراز', hi: 'स्ट्रॉ', bn: 'স্ট্র' },
  فحم: { en: 'Charcoal', ur: 'کوئلہ', hi: 'कोयला', bn: 'কয়লা' },
};

const SORTED_PHRASES = Object.keys(PHRASE_DICT).sort((a, b) => b.length - a.length);

const UNIT_LABELS: Record<WholesaleUnit, Record<ShopperLang, string>> = {
  carton: { ar: 'كرتون', en: 'Carton', ur: 'کارٹن', hi: 'कार्टन', bn: 'কার্টন' },
  sack: { ar: 'كيس', en: 'Sack', ur: 'بوری', hi: 'बोरा', bn: 'বস্তা' },
  crate: { ar: 'صندوق', en: 'Crate', ur: 'کریٹ', hi: 'क्रेट', bn: 'ক্রেট' },
  pack: { ar: 'شدة', en: 'Pack', ur: 'پیک', hi: 'पैक', bn: 'প্যাক' },
  kg: { ar: 'كيلو', en: 'Kg', ur: 'کلو', hi: 'किलो', bn: 'কেজি' },
};

const CATEGORY_TRANSLATIONS: Record<string, QuadTerm> = {
  disposables: {
    en: 'Plastics & Disposables',
    ur: 'پلاسٹک اور پیکجنگ',
    hi: 'प्लास्टिक और पैकेजिंग',
    bn: 'প্লাস্টিক ও প্যাকেজিং',
  },
  cleaning: {
    en: 'Cleaning & Hygiene',
    ur: 'صفائی و جراثیم کش',
    hi: 'सफाई और स्वच्छता',
    bn: 'পরিষ্কার ও স্বাস্থ্যবিধি',
  },
  produce: {
    en: 'Fresh Produce',
    ur: 'تازہ سبزیاں اور پھل',
    hi: 'ताज़ी सब्ज़ियाँ और फल',
    bn: 'তাজা সবজি ও ফল',
  },
};

const AISLE_TRANSLATIONS: Record<
  ProduceAisleId,
  { name: QuadTerm; hint: QuadTerm }
> = {
  cooking_basics: {
    name: {
      en: 'Cooking Basics',
      ur: 'پکوان کی بنیادی اشیاء',
      hi: 'खाना पकाने की मूल चीज़ें',
      bn: 'রান্নার মূল উপকরণ',
    },
    hint: {
      en: 'Onions · Potatoes · Garlic · Ginger',
      ur: 'پیاز · آلو · لہسن · ادرک',
      hi: 'प्याज़ · आलू · लहसुन · अदरक',
      bn: 'পেঁয়াজ · আলু · রসুন · আদা',
    },
  },
  salad_veg: {
    name: {
      en: 'Salad & Fresh Veg',
      ur: 'سلاد کی تازہ سبزیاں',
      hi: 'सलाद और ताज़ी सब्ज़ियाँ',
      bn: 'সালাদ ও তাজা সবজি',
    },
    hint: {
      en: 'Cucumber · Tomato · Lettuce · Peppers',
      ur: 'کھیرا · ٹماٹر · سلاد پتا · شملہ مرچ',
      hi: 'खीरा · टमाटर · सलाद पत्ता · मिर्च',
      bn: 'শসা · টমেটো · লেটুস · ক্যাপসিকাম',
    },
  },
  herbs_greens: {
    name: {
      en: 'Herbs & Leafy Greens',
      ur: 'پتے اور جڑی بوٹیاں',
      hi: 'हरी पत्तियाँ और हर्ब्स',
      bn: 'শাক ও ভেষজ পাতা',
    },
    hint: {
      en: 'Parsley · Coriander · Mint · Arugula · Dill',
      ur: 'پارسلے · دھنیا · پودینہ · جرجیر · سویا',
      hi: 'पार्सले · धनिया · पुदीना · अरगुला · सोया',
      bn: 'পার্সলে · ধনে পাতা · পুদিনা · রকেট · শুলফা',
    },
  },
  citrus_fruits: {
    name: {
      en: 'Citrus & Fruits',
      ur: 'پھل اور کھٹے پھل',
      hi: 'फल और नींबू-संतरा',
      bn: 'ফল ও লেবু-কমলা',
    },
    hint: {
      en: 'Lemon · Orange · Pomegranate · Fruits',
      ur: 'لیموں · مالٹا · انار · تازہ پھل',
      hi: 'नींबू · संतरा · अनार · ताज़े फल',
      bn: 'লেবু · কমলা · ডালিম · তাজা ফল',
    },
  },
  other_produce: {
    name: {
      en: 'Other Vegetables',
      ur: 'دیگر سبزیاں',
      hi: 'अन्य सब्ज़ियाँ',
      bn: 'অন্যান্য সবজি',
    },
    hint: {
      en: 'Zucchini · Eggplant · Mushroom · Broccoli',
      ur: 'توری · بینگن · مشروم · بروکلی',
      hi: 'तोरी · बैंगन · मशरूम · ब्रोकली',
      bn: 'জুকিনি · বেগুন · মাশরুম · ব্রকলি',
    },
  },
};

const PLASTICS_AISLE_TRANSLATIONS: Record<
  PlasticsAisleId,
  { name: QuadTerm; hint: QuadTerm }
> = {
  bags_liners: {
    name: {
      en: 'Bags & Trash Liners',
      ur: 'تھیلے اور کوڑا بیگز',
      hi: 'बैग और कचरा लाइनर',
      bn: 'ব্যাগ ও ময়লার ব্যাগ',
    },
    hint: {
      en: 'Paper bags · Carry bags · Food bags · Trash liners',
      ur: 'پیپر بیگ · شاپر بیگ · فوڈ بیگ · کوڑا تھیلے',
      hi: 'पेपर बैग · कैरी बैग · फूड बैग · कचरा बैग',
      bn: 'পেপার ব্যাগ · ক্যারি ব্যাগ · ফুড ব্যাগ · ময়লার ব্যাগ',
    },
  },
  takeaway_boxes: {
    name: {
      en: 'Takeaway Boxes & Sauce Cups',
      ur: 'ٹیک اوے باکس اور ساس کپ',
      hi: 'टेकअवे बॉक्स और सॉस कप',
      bn: 'টেকঅ্যাওয়ে বক্স ও সস কাপ',
    },
    hint: {
      en: 'Broast boxes · Meal bowls · Garlic & chili cups',
      ur: 'بروسٹ باکس · سالن پیالے · لہسن اور چلی کپ',
      hi: 'ब्रोस्ट बॉक्स · करी बाउल · लहसुन और चिली कप',
      bn: 'ব্রোস্ট বক্স · কারি বাটি · রসুন ও চিলি কাপ',
    },
  },
  plates_bowls: {
    name: {
      en: 'Plates & Bowls',
      ur: 'پلیٹیں اور پیالے',
      hi: 'प्लेट और बाउल',
      bn: 'প্লেট ও বাটি',
    },
    hint: {
      en: 'Grill plates · Biryani plates · Compartment · Gold',
      ur: 'گرل پلیٹ · بریانی پلیٹ · خانے والی · گولڈن',
      hi: 'ग्रिल प्लेट · बिरयानी प्लेट · कम्पार्टमेंट · गोल्डन',
      bn: 'গ্রিল প্লেট · বিরিয়ানি প্লেট · বিভক্ত · সোনালী',
    },
  },
  foil_containers: {
    name: {
      en: 'Aluminum Foil & Containers',
      ur: 'ایلومینیم فوائل اور کنٹینرز',
      hi: 'एल्युमिनियम फॉइल और कंटेनर',
      bn: 'অ্যালুমিনিয়াম ফয়েল ও কন্টেইনার',
    },
    hint: {
      en: 'Foil rolls · Foil containers · Maqluba pots · Trays',
      ur: 'فوائل رول · ایلومینیم کنٹینر · مقلوبہ دیگچہ · ٹرے',
      hi: 'फॉइल रोल · एल्युमिनियम कंटेनर · मकलूबा पॉट · ट्रे',
      bn: 'ফয়েল রোল · অ্যালুমিনিয়াম কন্টেইনার · মাকলুবা পাত্র · ট্রে',
    },
  },
  cups_holders: {
    name: {
      en: 'Cups, Lids & Holders',
      ur: 'کپ اور کپ ہولڈرز',
      hi: 'कप और कप होल्डर',
      bn: 'কাপ ও কাপ হোল্ডার',
    },
    hint: {
      en: 'Kraft 9oz cups · 2-cup coffee holders',
      ur: 'کرافٹ 9 اونس کپ · 2 کپ کافی ہولڈر',
      hi: 'क्राफ्ट 9 औंस कप · 2-कप कॉफी होल्डर',
      bn: 'ক্রাফট ৯ আউন্স কাপ · ২-কাপ কফি হোল্ডার',
    },
  },
  cutlery_skewers: {
    name: {
      en: 'Cutlery & Toothpicks',
      ur: 'چمچے اور ٹوتھ پکس',
      hi: 'चम्मच और टूथपिक',
      bn: 'চামচ ও টুথপিক',
    },
    hint: {
      en: 'Black & silver spoons · Wooden spoons · Toothpicks',
      ur: 'کالے اور سلور چمچے · لکڑی کے چمچے · ٹوتھ پکس',
      hi: 'काले और सिल्वर चम्मच · लकड़ी के चम्मच · टूथपिक',
      bn: 'কালো ও রুপালী চামচ · কাঠের চামচ · টুথপিক',
    },
  },
  tissues_rolls: {
    name: {
      en: 'Tissues, Rolls & Towels',
      ur: 'ٹشو، رولز اور تولیے',
      hi: 'टिशू, रोल और तौलिए',
      bn: 'টিস্যু, রোল ও তোয়ালে',
    },
    hint: {
      en: 'Fine tissues · Maxi rolls · Interfold · Microfiber',
      ur: 'فائن ٹشو · میکسی رول · انٹرفولڈ · مائیکرو فائبر',
      hi: 'फाइन टिशू · मैक्सी रोल · इंटरफोल्ड · माइक्रोफाइबर',
      bn: 'ফাইন টিস্যু · ম্যাক্সি রোল · ইন্টারফোল্ড · মাইক্রোফাইবার',
    },
  },
  gloves_hygiene: {
    name: {
      en: 'Gloves & Hygiene Apparel',
      ur: 'دستانے، ماسک اور ہیئر نیٹ',
      hi: 'दस्ताने, मास्क और हेयर नेट',
      bn: 'গ্লাভস, মাস্ক ও হেয়ার নেট',
    },
    hint: {
      en: 'Nitrile, black & clear gloves · Masks · Hair nets',
      ur: 'نائٹرائل، کالے اور شفاف دستانے · ماسک · ہیئر نیٹ',
      hi: 'नाइट्राइल, काले व क्लियर दस्ताने · मास्क · हेयर नेट',
      bn: 'নাইট্রাইল, কালো ও স্বচ্ছ গ্লাভস · মাস্ক · হেয়ার নেট',
    },
  },
  cleaning_pos: {
    name: {
      en: 'Kitchen Cleaning & POS Rolls',
      ur: 'کچن صفائی اور کیشیئر رول',
      hi: 'किचन सफाई और पीओएस रोल',
      bn: 'কিচেন ক্লিনিং ও পিওএস রোল',
    },
    hint: {
      en: 'Fairy · Clorox · Dettol · Hand soap · Thermal rolls',
      ur: 'فیری · کلوریکس · ڈیٹول · ہینڈ صابن · تھرمل رول',
      hi: 'फेयरी · क्लोरॉक्स · डेटॉल · हैंड सोप · थर्मल रोल',
      bn: 'ফেয়ারি · ক্লোরক্স · ডেটল · হ্যান্ড সোপ · থার্মাল রোল',
    },
  },
};

const ENGLISH_TOKEN_FALLBACK: Record<string, Record<Exclude<NonArabicLang, 'en'>, string>> = {
  onion: { ur: 'پیاز', hi: 'प्याज़', bn: 'পেঁয়াজ' },
  onions: { ur: 'پیاز', hi: 'प्याज़', bn: 'পেঁয়াজ' },
  potato: { ur: 'آلو', hi: 'आलू', bn: 'আলু' },
  potatoes: { ur: 'آلو', hi: 'आलू', bn: 'আলু' },
  tomato: { ur: 'ٹماٹر', hi: 'टमाटर', bn: 'টমেটো' },
  tomatoes: { ur: 'ٹماٹر', hi: 'टमाटर', bn: 'টমেটো' },
  cucumber: { ur: 'کھیرا', hi: 'खीरा', bn: 'শসা' },
  garlic: { ur: 'لہسن', hi: 'लहसुन', bn: 'রসুন' },
  ginger: { ur: 'ادرک', hi: 'अदरक', bn: 'আদা' },
  lemon: { ur: 'لیموں', hi: 'नींबू', bn: 'লেবু' },
  lime: { ur: 'لیموں', hi: 'नींबू', bn: 'লেবু' },
  orange: { ur: 'مالٹا', hi: 'संतरा', bn: 'কমলা' },
  banana: { ur: 'کیلا', hi: 'केला', bn: 'কলা' },
  apple: { ur: 'سیب', hi: 'सेब', bn: 'আপেল' },
  carrot: { ur: 'گاجر', hi: 'गाजर', bn: 'গাজর' },
  lettuce: { ur: 'سلاد پتا', hi: 'सलाद पत्ता', bn: 'লেটুস' },
  cabbage: { ur: 'بند گوبھی', hi: 'पत्ता गोभी', bn: 'বাঁধাকপি' },
  pepper: { ur: 'مرچ', hi: 'मिर्च', bn: 'মরিচ' },
  chili: { ur: 'تیز مرچ', hi: 'तीखी मिर्च', bn: 'ঝাল মরিচ' },
  parsley: { ur: 'پارسلے', hi: 'पार्सले', bn: 'পার্সলে' },
  coriander: { ur: 'دھنیا', hi: 'धनिया', bn: 'ধনে পাতা' },
  mint: { ur: 'پودینہ', hi: 'पुदीना', bn: 'পুদিনা' },
  dill: { ur: 'سویا', hi: 'सोया साग', bn: 'শুলফা' },
  pomegranate: { ur: 'انار', hi: 'अनार', bn: 'ডালিম' },
  pumpkin: { ur: 'کدو', hi: 'कद्दू', bn: 'কুমড়া' },
  red: { ur: 'لال', hi: 'लाल', bn: 'লাল' },
  green: { ur: 'ہرا', hi: 'हरा', bn: 'সবুজ' },
  white: { ur: 'سفید', hi: 'सफ़ेद', bn: 'সাদা' },
  yellow: { ur: 'پیلا', hi: 'पीला', bn: 'হলুদ' },
  black: { ur: 'کالا', hi: 'काला', bn: 'কালো' },
  blue: { ur: 'نیلا', hi: 'नीला', bn: 'নীল' },
  gold: { ur: 'گولڈن', hi: 'गोल्डन', bn: 'সোনালী' },
  silver: { ur: 'سلور', hi: 'सिल्वर', bn: 'রুপালী' },
  clear: { ur: 'شفاف', hi: 'क्लियर', bn: 'স্বচ্ছ' },
  large: { ur: 'بڑا', hi: 'बड़ा', bn: 'বড়' },
  small: { ur: 'چھوٹا', hi: 'छोटा', bn: 'ছোট' },
  medium: { ur: 'درمیانہ', hi: 'मध्यम', bn: 'মাঝারি' },
  fresh: { ur: 'تازہ', hi: 'ताज़ा', bn: 'তাজা' },
  carton: { ur: 'کارٹن', hi: 'कार्टन', bn: 'কার্টন' },
  sack: { ur: 'بوری', hi: 'बोरा', bn: 'বস্তা' },
  crate: { ur: 'کریٹ', hi: 'क्रेट', bn: 'ক্রেট' },
  pack: { ur: 'پیک', hi: 'पैक', bn: 'প্যাক' },
  box: { ur: 'باکس', hi: 'बॉक्स', bn: 'বক্স' },
  tray: { ur: 'ٹرے', hi: 'ट्रे', bn: 'ট্রে' },
  bag: { ur: 'بیگ', hi: 'बैग', bn: 'ব্যাগ' },
  bags: { ur: 'بیگز', hi: 'बैग', bn: 'ব্যাগ' },
  cup: { ur: 'کپ', hi: 'कप', bn: 'কাপ' },
  cups: { ur: 'کپ', hi: 'कप', bn: 'কাপ' },
  spoon: { ur: 'چمچہ', hi: 'चम्मच', bn: 'চামচ' },
  spoons: { ur: 'چمچے', hi: 'चम्मच', bn: 'চামচ' },
  gloves: { ur: 'دستانے', hi: 'दस्ताने', bn: 'গ্লাভস' },
  foil: { ur: 'فوائل', hi: 'फॉइल', bn: 'ফয়েল' },
  tissue: { ur: 'ٹشو', hi: 'टिशू', bn: 'টিস্যু' },
  tissues: { ur: 'ٹشو', hi: 'टिशू', bn: 'টিস্যু' },
  roll: { ur: 'رول', hi: 'रोल', bn: 'রোল' },
  bottle: { ur: 'بوتل', hi: 'बोतल', bn: 'বোতল' },
  gallon: { ur: 'گیلن', hi: 'गैलन', bn: 'গ্যালন' },
  soap: { ur: 'صابن', hi: 'साबुन', bn: 'সাবান' },
  bleach: { ur: 'بلیچ', hi: 'ब्लीच', bn: 'ব্লিচ' },
  kg: { ur: 'کلو', hi: 'किलो', bn: 'কেজি' },
};

/**
 * Translates an Arabic wholesale catalog string (product name or pack spec) into
 * English, Urdu, Hindi, or Bengali using longest-first phrase matching + token fallback.
 */
export function translateArabicCatalogText(
  rawText: string,
  targetLang: NonArabicLang
): string {
  const cleaned = preprocessCatalogText(rawText);
  if (!cleaned) return '';

  const tokens = cleaned.split(' ').filter(Boolean);
  const out: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    if (tok === '/' || tok === '-' || tok === '·') {
      out.push(tok);
      i += 1;
      continue;
    }

    // Try longest multi-word phrase starting at index i
    let matchedPhrase: { len: number; value: string } | null = null;
    for (const phrase of SORTED_PHRASES) {
      const pTokens = phrase.split(' ');
      if (pTokens.length < 2 || i + pTokens.length > tokens.length) continue;
      let ok = true;
      for (let j = 0; j < pTokens.length; j += 1) {
        if (tokens[i + j] !== pTokens[j]) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matchedPhrase = { len: pTokens.length, value: PHRASE_DICT[phrase][targetLang] };
        break;
      }
    }

    if (matchedPhrase) {
      out.push(matchedPhrase.value);
      i += matchedPhrase.len;
      continue;
    }

    // Single token lookup
    const single = TOKEN_DICT[tok];
    if (single) {
      out.push(single[targetLang]);
      i += 1;
      continue;
    }

    // Strip leading Arabic definite article "ال" and retry
    if (tok.startsWith('ال') && tok.length > 3) {
      const bare = tok.slice(2);
      const bareEntry = TOKEN_DICT[bare];
      if (bareEntry) {
        out.push(bareEntry[targetLang]);
        i += 1;
        continue;
      }
    }

    // English word fallback for ur/hi/bn
    if (targetLang !== 'en') {
      const enHit = ENGLISH_TOKEN_FALLBACK[tok.toLowerCase()];
      if (enHit) {
        out.push(enHit[targetLang]);
        i += 1;
        continue;
      }
    }

    // Preserve numbers, brands, SKUs, or unmapped words verbatim
    out.push(tok);
    i += 1;
  }

  return out.join(' ').replace(/\s+\/\s+/g, ' / ').replace(/\s+/g, ' ').trim();
}

/**
 * Returns true if the product still uses the curated entry's default name (or raw CSV name),
 * so custom owner renames in Firestore are always respected.
 */
function matchesCuratedName(
  product: Partial<Pick<WholesaleProduct, 'id' | 'sku' | 'nameAr' | 'nameEn'>>,
  entry: ReturnType<typeof findCuratedPlasticsEntry>
): boolean {
  if (!entry) return false;
  const ar = (product.nameAr || '').trim().toLowerCase();
  const en = (product.nameEn || '').trim().toLowerCase();
  const curatedAr = entry.name.ar.trim().toLowerCase();
  const curatedEn = entry.name.en.trim().toLowerCase();
  const legacy = entry.legacyRawName.trim().toLowerCase();
  return (
    ar === curatedAr ||
    ar === legacy ||
    en === curatedEn ||
    en === legacy
  );
}

/**
 * Returns the localized display name for any wholesale product in all 5 shopper languages.
 * - Uses curated 5-language plastics translations when matched (while honoring custom owner edits).
 * - `ar`: returns `nameAr` (or `nameEn`).
 * - `en`: uses curated `nameEn` if it has no Arabic script; otherwise translates `nameAr`.
 * - `ur` / `hi` / `bn`: translates `nameAr` (or `nameEn` if `nameAr` is empty) so buyers
 *   never see raw Arabic when shopping in Urdu, Hindi, or Bengali.
 */
export function getLocalizedProductName(
  product: Pick<WholesaleProduct, 'nameAr' | 'nameEn'> &
    Partial<Pick<WholesaleProduct, 'id' | 'sku'>>,
  lang: ShopperLang
): string {
  const curatedEntry = findCuratedPlasticsEntry(product);
  if (curatedEntry && matchesCuratedName(product, curatedEntry)) {
    return curatedEntry.name[lang];
  }

  const nameAr = (product.nameAr || '').trim();
  const nameEn = (product.nameEn || '').trim();

  if (lang === 'ar') {
    return nameAr || nameEn;
  }

  if (lang === 'en') {
    if (nameEn && !hasArabicScript(nameEn)) {
      return nameEn;
    }
    const source = nameAr || nameEn;
    return source ? translateArabicCatalogText(source, 'en') : '';
  }

  // ur, hi, bn
  const source = nameAr || nameEn;
  if (!source) return '';
  return translateArabicCatalogText(source, lang);
}

/**
 * Returns the localized wholesale unit label (e.g., Carton / کارٹن / कार्टन / কার্টন).
 */
export function getLocalizedUnitLabel(
  product: Pick<WholesaleProduct, 'unit' | 'unitLabelAr' | 'unitLabelEn'> &
    Partial<Pick<WholesaleProduct, 'id' | 'sku' | 'nameAr' | 'nameEn'>>,
  lang: ShopperLang
): string {
  const curatedUnit = getCuratedPlasticsTranslation(product, 'unitLabel', lang);
  if (curatedUnit) {
    const entry = findCuratedPlasticsEntry(product);
    if (
      entry &&
      ((product.unitLabelAr || '').trim() === entry.unitLabel.ar ||
        (product.unitLabelEn || '').trim() === entry.unitLabel.en)
    ) {
      return curatedUnit;
    }
  }

  if (lang === 'ar') {
    return product.unitLabelAr || UNIT_LABELS[product.unit]?.ar || product.unitLabelEn || '';
  }

  // Prefer translating custom Arabic unitLabelAr when it provides richer info (e.g. "صحن" or "ربطة")
  const rawAr = (product.unitLabelAr || '').trim();
  if (rawAr && hasArabicScript(rawAr)) {
    const norm = preprocessCatalogText(rawAr);
    if (TOKEN_DICT[norm]) {
      return TOKEN_DICT[norm][lang];
    }
    if (PHRASE_DICT[norm]) {
      return PHRASE_DICT[norm][lang];
    }
  }

  if (lang === 'en' && product.unitLabelEn && !hasArabicScript(product.unitLabelEn)) {
    return product.unitLabelEn;
  }

  return UNIT_LABELS[product.unit]?.[lang] || product.unitLabelEn || product.unitLabelAr || '';
}

/**
 * Returns the localized pack specification (e.g. "Unit / Pack" instead of "حبة / عبوة").
 */
export function getLocalizedPackSpec(
  product: Pick<WholesaleProduct, 'packSpecsAr' | 'packSpecsEn'> &
    Partial<Pick<WholesaleProduct, 'id' | 'sku' | 'nameAr' | 'nameEn'>>,
  lang: ShopperLang
): string {
  const curatedSpec = getCuratedPlasticsTranslation(product, 'packSpecs', lang);
  if (curatedSpec) {
    const entry = findCuratedPlasticsEntry(product);
    if (
      entry &&
      ((product.packSpecsAr || '').trim() === entry.packSpecs.ar ||
        (product.packSpecsEn || '').trim() === entry.packSpecs.en)
    ) {
      return curatedSpec;
    }
  }

  const specAr = (product.packSpecsAr || '').trim();
  const specEn = (product.packSpecsEn || '').trim();

  if (lang === 'ar') {
    return specAr || specEn;
  }

  if (lang === 'en') {
    if (specEn && !hasArabicScript(specEn)) return specEn;
    return specAr ? translateArabicCatalogText(specAr, 'en') : '';
  }

  const source = specAr || specEn;
  return source ? translateArabicCatalogText(source, lang) : '';
}

/**
 * Returns the localized category label for all 5 shopper languages.
 */
export function getLocalizedCategoryLabel(
  categoryId: string,
  config?: Pick<StoreConfig, 'customCategories'> | null,
  lang: ShopperLang = 'ar'
): string {
  const allCats: CatalogCategory[] = getAllCategories(config);
  const found = allCats.find((c) => c.id === categoryId);

  if (lang === 'ar') {
    return found?.ar || categoryId;
  }

  const builtin = CATEGORY_TRANSLATIONS[categoryId];
  if (builtin) {
    return builtin[lang];
  }

  if (lang === 'en') {
    if (found?.en && !hasArabicScript(found.en)) return found.en;
    return translateArabicCatalogText(found?.ar || categoryId, 'en');
  }

  // Custom category in ur/hi/bn
  const raw = found?.ar || found?.en || categoryId;
  return translateArabicCatalogText(raw, lang);
}

/**
 * Returns the localized Produce Aisle name & subtitle hint for all 5 shopper languages.
 */
export function getLocalizedAisleMeta(
  aisle: Pick<ProduceAisleMeta, 'id' | 'ar' | 'en' | 'hintAr' | 'hintEn'>,
  lang: ShopperLang
): { name: string; hint: string } {
  if (lang === 'ar') {
    return { name: aisle.ar, hint: aisle.hintAr };
  }
  const translated = AISLE_TRANSLATIONS[aisle.id];
  if (translated) {
    return {
      name: translated.name[lang],
      hint: translated.hint[lang],
    };
  }
  return { name: aisle.en || aisle.ar, hint: aisle.hintEn || aisle.hintAr };
}

/**
 * Returns the localized Plastics Sub-Aisle name & subtitle hint for all 5 shopper languages.
 */
export function getLocalizedPlasticsAisleMeta(
  aisle: Pick<PlasticsAisleMeta, 'id' | 'ar' | 'en' | 'hintAr' | 'hintEn'>,
  lang: ShopperLang
): { name: string; hint: string } {
  if (lang === 'ar') {
    return { name: aisle.ar, hint: aisle.hintAr };
  }
  const translated = PLASTICS_AISLE_TRANSLATIONS[aisle.id];
  if (translated) {
    return {
      name: translated.name[lang],
      hint: translated.hint[lang],
    };
  }
  return { name: aisle.en || aisle.ar, hint: aisle.hintEn || aisle.hintAr };
}

/**
 * Builds a combined lowercase search blob containing Arabic, English, Urdu, Hindi, and Bengali
 * product names (plus legacy POS raw names for plastics) so shoppers can search in any language.
 */
export function getMultilingualSearchTerms(
  product: Pick<WholesaleProduct, 'nameAr' | 'nameEn' | 'unit' | 'unitLabelAr' | 'unitLabelEn'> &
    Partial<Pick<WholesaleProduct, 'id' | 'sku'>>
): string {
  const curated = findCuratedPlasticsEntry(product);
  const parts = [
    getLocalizedProductName(product, 'ar'),
    getLocalizedProductName(product, 'en'),
    getLocalizedProductName(product, 'ur'),
    getLocalizedProductName(product, 'hi'),
    getLocalizedProductName(product, 'bn'),
    getLocalizedUnitLabel(product, 'en'),
    getLocalizedUnitLabel(product, 'ur'),
    getLocalizedUnitLabel(product, 'hi'),
    getLocalizedUnitLabel(product, 'bn'),
    curated ? curated.legacyRawName : '',
  ].filter(Boolean);
  return normalizeArabicText(parts.join(' '));
}
