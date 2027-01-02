import {
  B2BOrder,
  CartEntry,
  KitchenHistoryItem,
  KitchenItemTier,
  KitchenSheetEntry,
  PantryListItem,
  PLASTICS_AISLES,
  PlasticsAisleId,
  PRODUCE_AISLES,
  ProduceAisleId,
  WholesaleProduct,
} from '../types/tawrida';
import { getPlasticsProductRank } from '../data/plasticsCatalog';
import {
  buildSearchIndex,
  getEffectivePrice,
  normalizeArabicDigits,
  normalizeArabicText,
  normalizePhoneKey,
  parseCsvRow,
} from './tawridaLogic';

const VALID_PRODUCE_AISLES = new Set<string>(PRODUCE_AISLES.map((a) => a.id));
const VALID_PLASTICS_AISLES = new Set<string>(PLASTICS_AISLES.map((a) => a.id));

const AISLE_ORDER: Record<ProduceAisleId, number> = {
  cooking_basics: 0,
  salad_veg: 1,
  herbs_greens: 2,
  citrus_fruits: 3,
  other_produce: 4,
};

const PLASTICS_AISLE_ORDER: Record<PlasticsAisleId, number> = {
  bags_liners: 0,
  takeaway_boxes: 1,
  plates_bowls: 2,
  foil_containers: 3,
  cups_holders: 4,
  cutlery_skewers: 5,
  tissues_rolls: 6,
  gloves_hygiene: 7,
  cleaning_pos: 8,
};

/**
 * Classifies a Plastics & Disposables product into one of the 9 restaurant supply sub-aisles.
 * Respects an explicit `subCategory` if it already matches a PlasticsAisleId.
 */
export function classifyPlasticsAisle(
  product: Pick<WholesaleProduct, 'nameAr' | 'nameEn' | 'subCategory'>
): PlasticsAisleId {
  const explicit = (product.subCategory || '').trim().toLowerCase();
  if (VALID_PLASTICS_AISLES.has(explicit)) {
    return explicit as PlasticsAisleId;
  }

  const text = normalizeArabicText(`${product.nameAr || ''} ${product.nameEn || ''}`);

  if (/(قفاز|glove|كمام|mask|رباط راس|غطاء راس|hair net|tagia)/.test(text)) {
    return 'gloves_hygiene';
  }
  if (/(مناديل|منديل|فاين|رول ماكسي|انترفولد|تنشيف|قماش|ميكروفايبر|tissue|towel|microfiber|interfold|maxi roll)/.test(text)) {
    return 'tissues_rolls';
  }
  if (/(قصدير|المنيوم|قدر مقلوبه|foil|aluminum|gedir)/.test(text)) {
    return 'foil_containers';
  }
  if (/(ملاعق|ملعق|شوك|سكاكين|اعواد اسنان|spoon|fork|knife|toothpick|cutlery)/.test(text)) {
    return 'cutlery_skewers';
  }
  if (/(كوب|اكواب|حامل اكواب|مصاص|شاليمو|cup|holder|straw)/.test(text)) {
    return 'cups_holders';
  }
  if (/(كلوركس|فيري|ديتول|جنتو|صابون|مطهر|منظف|ملمع|سائل|اسفنج|ورق طابعه|كاشير|clorox|fairy|dettol|gento|soap|cleaner|thermal|receipt|bleach)/.test(text)) {
    return 'cleaning_pos';
  }
  if (/(صحن|صحون|plate|bowl|sohan|مشاوي|برياني|مقسم)/.test(text)) {
    return 'plates_bowls';
  }
  if (/(علب|علبه|بروست|ايدام|ثوم|شطه|box|sauce|brost|broast|alba)/.test(text)) {
    return 'takeaway_boxes';
  }
  return 'bags_liners';
}

/**
 * Classifies a Fresh Produce product into a logical kitchen station sub-aisle.
 * Respects an explicit `subCategory` if it already matches a ProduceAisleId.
 */
export function classifyProduceAisle(
  product: Pick<WholesaleProduct, 'nameAr' | 'nameEn' | 'subCategory'>
): ProduceAisleId {
  const explicit = (product.subCategory || '').trim().toLowerCase();
  if (VALID_PRODUCE_AISLES.has(explicit)) {
    return explicit as ProduceAisleId;
  }

  const text = normalizeArabicText(`${product.nameAr || ''} ${product.nameEn || ''}`);

  // 1. Herbs & Leafy Greens (check green onion BEFORE generic onion)
  if (
    /(بصل اخضر|green onion|spring onion|scallion|بقدونس|معدنوس|parsley|كزبر|coriander|cilantro|نعناع|mint|جرجير|arugula|rocket|شبث|شبت|dill|ريحان|basil|زعتر|thyme|روزماري|اكليل الجبل|rosemary|سبانخ|spinach|كراث|كرات|leek|حبق|رجله|بقل|ورقي|مريميه|sage|طرخون|chives)/.test(
      text
    )
  ) {
    return 'herbs_greens';
  }

  // 2. Salad & Fresh Veg (check bell peppers BEFORE generic chili/pepper)
  if (
    /(فلفل رومي|فلفل بارد|فلفل حلو|فلفل ملون|فليفله|bell pepper|sweet pepper|capsicum|طماطم|طماط|بندور|شيري|tomato|خيار|cucumber|خس|lettuce|ايسبرج|iceberg|romaine|ملفوف|كرنب|cabbage|جزر|carrot|فجل|radish)/.test(
      text
    )
  ) {
    return 'salad_veg';
  }

  // 3. Citrus & Fruits
  if (
    /(ليمون|lemon|lime|برتقال|orange|رمان|pomegranate|تفاح|apple|موز|banana|عنب|grape|فراول|strawberry|مانجو|مانجا|mango|كيوي|kiwi|اناناس|pineapple|بطيخ|حبحب|جح|watermelon|شمام|خربز|melon|cantaloupe|يوسفي|افندي|مندرين|tangerine|mandarin|كمثر|pear|خوخ|peach|مشمش|apricot|جواف|guava|توت|berry|blueberry|raspberry|تمر|رطب|dates|جريب فروت|grapefruit|تين|fig|برقوق|بخاري|plum|كرز|cherry|بابايا|papaya|جوز الهند|coconut|كاكا|persimmon|فاكه|فواك|fruit)/.test(
      text
    )
  ) {
    return 'citrus_fruits';
  }

  // 4. Cooking Basics (core aromatics, roots, chilies, squash)
  if (
    /(بصل|onion|بطاط|potato|ثوم|garlic|زنجبيل|ginger|قرع|يقطين|pumpkin|فلفل حار|فلفل اخضر حار|شطه|هالبينو|chili|chilli|jalapeno|hot pepper|فلفل|كركم طازج|turmeric)/.test(
      text
    )
  ) {
    return 'cooking_basics';
  }

  // 5. Other Vegetables (zucchini, eggplant, broccoli, mushrooms, okra, avocado, etc.)
  return 'other_produce';
}

const CONTAINER_PREFIX_RE =
  /^(?:صحن|كرتون|كيس|شوال|صندوق|فلين|ربطه|شده|علبه|كيلو|حبه|عبوه|سله|طقم|مجموعه|بكت|باكت|بوكس|كيلوغرام|كجم|وزن)\s+/g;

/**
 * Extracts a clean core produce name by removing packaging prefixes (e.g. "صحن طماطم" -> "طماطم")
 * so variants of the same ingredient group side-by-side.
 */
export function stripPackagingPrefixes(normalizedName: string): string {
  let prev = normalizedName.trim();
  for (let i = 0; i < 3; i++) {
    const next = prev.replace(CONTAINER_PREFIX_RE, '').trim();
    if (next === prev || !next) break;
    prev = next;
  }
  return prev;
}

const STAPLE_FAMILY_PATTERNS: Array<{ family: string; rank: number; re: RegExp }> = [
  // Cooking basics
  { family: 'onion', rank: 10, re: /(بصل|onion)/ },
  { family: 'potato', rank: 20, re: /(بطاط|potato)/ },
  { family: 'garlic', rank: 30, re: /(ثوم|garlic)/ },
  { family: 'ginger', rank: 40, re: /(زنجبيل|ginger)/ },
  { family: 'chili', rank: 50, re: /(فلفل حار|شطه|هالبينو|chili|chilli|jalapeno)/ },
  { family: 'pumpkin', rank: 60, re: /(قرع|يقطين|pumpkin)/ },
  // Salad veg
  { family: 'cucumber', rank: 10, re: /(خيار|cucumber)/ },
  { family: 'tomato', rank: 20, re: /(طماطم|طماط|بندور|tomato)/ },
  { family: 'lettuce', rank: 30, re: /(خس|lettuce|ايسبرج|iceberg)/ },
  { family: 'bell_pepper', rank: 40, re: /(فلفل رومي|فلفل ملون|فلفل بارد|فلفل حلو|فليفله|bell pepper|capsicum)/ },
  { family: 'cabbage', rank: 50, re: /(ملفوف|كرنب|cabbage)/ },
  { family: 'carrot', rank: 60, re: /(جزر|carrot)/ },
  { family: 'radish', rank: 70, re: /(فجل|radish)/ },
  // Herbs & greens
  { family: 'parsley', rank: 10, re: /(بقدونس|معدنوس|parsley)/ },
  { family: 'coriander', rank: 20, re: /(كزبر|coriander|cilantro)/ },
  { family: 'mint', rank: 30, re: /(نعناع|mint)/ },
  { family: 'arugula', rank: 40, re: /(جرجير|arugula|rocket)/ },
  { family: 'dill', rank: 50, re: /(شبث|شبت|dill)/ },
  { family: 'green_onion', rank: 60, re: /(بصل اخضر|green onion|spring onion|scallion)/ },
  { family: 'basil', rank: 70, re: /(ريحان|حبق|basil)/ },
  { family: 'spinach', rank: 80, re: /(سبانخ|spinach)/ },
  // Citrus & fruits
  { family: 'lemon', rank: 10, re: /(ليمون|lemon|lime)/ },
  { family: 'orange', rank: 20, re: /(برتقال|orange)/ },
  { family: 'pomegranate', rank: 30, re: /(رمان|pomegranate)/ },
  { family: 'apple', rank: 40, re: /(تفاح|apple)/ },
  { family: 'banana', rank: 50, re: /(موز|banana)/ },
  { family: 'strawberry', rank: 60, re: /(فراول|strawberry)/ },
  { family: 'mango', rank: 70, re: /(مانجو|مانجا|mango)/ },
  { family: 'watermelon', rank: 80, re: /(بطيخ|حبحب|watermelon|شمام|melon)/ },
  // Other veg
  { family: 'zucchini', rank: 10, re: /(كوس|zucchini)/ },
  { family: 'eggplant', rank: 20, re: /(باذنجان|eggplant)/ },
  { family: 'mushroom', rank: 30, re: /(مشروم|فطر|mushroom)/ },
  { family: 'broccoli', rank: 40, re: /(بروكلي|قرنبيط|زهر|broccoli|cauliflower)/ },
  { family: 'avocado', rank: 50, re: /(افوكاد|avocado)/ },
  { family: 'okra', rank: 60, re: /(بامي|okra)/ },
  { family: 'beans', rank: 70, re: /(فاصولي|بازل|beans|peas)/ },
  { family: 'corn', rank: 80, re: /(ذر|corn)/ },
];

export function getProduceFamilySortKey(
  product: Pick<WholesaleProduct, 'nameAr' | 'nameEn' | 'subCategory'>
): { aisleOrder: number; familyRank: number; baseName: string } {
  const aisle = classifyProduceAisle(product);
  const norm = normalizeArabicText(product.nameAr || product.nameEn || '');
  const stripped = stripPackagingPrefixes(norm);

  // Match green onion and bell pepper carefully before generic onion/pepper
  if (/(بصل اخضر|green onion|spring onion|scallion)/.test(norm)) {
    return { aisleOrder: AISLE_ORDER[aisle], familyRank: 60, baseName: stripped };
  }
  if (/(فلفل رومي|فلفل ملون|فلفل بارد|فلفل حلو|فليفله|bell pepper|capsicum)/.test(norm)) {
    return { aisleOrder: AISLE_ORDER[aisle], familyRank: 40, baseName: stripped };
  }

  for (const pat of STAPLE_FAMILY_PATTERNS) {
    if (pat.re.test(norm)) {
      return { aisleOrder: AISLE_ORDER[aisle], familyRank: pat.rank, baseName: stripped };
    }
  }
  return { aisleOrder: AISLE_ORDER[aisle], familyRank: 999, baseName: stripped };
}

/**
 * Sorts wholesale catalog items logically for restaurant buyers:
 * - In-stock items before out-of-stock items
 * - Produce sorted by Kitchen Sub-Aisle -> Core Staple Family -> Variant (short name & price)
 *   so e.g. "جزر" and "جزر ببي" or "ثوم" and "ثوم مقشر" always appear side-by-side.
 * - Non-produce sorted cleanly by name so nothing appears randomly shuffled.
 */
export function sortCatalogProductsForKitchen<T extends WholesaleProduct>(products: T[]): T[] {
  return [...products].sort((a, b) => {
    const aAvail = a.inStock && a.stockQuantity > 0 ? 0 : 1;
    const bAvail = b.inStock && b.stockQuantity > 0 ? 0 : 1;
    if (aAvail !== bAvail) return aAvail - bAvail;

    if (a.category === 'produce' && b.category === 'produce') {
      const ka = getProduceFamilySortKey(a);
      const kb = getProduceFamilySortKey(b);
      if (ka.aisleOrder !== kb.aisleOrder) return ka.aisleOrder - kb.aisleOrder;
      if (ka.familyRank !== kb.familyRank) return ka.familyRank - kb.familyRank;
      const baseCmp = ka.baseName.localeCompare(kb.baseName, 'ar');
      if (baseCmp !== 0) return baseCmp;
      if (a.nameAr.length !== b.nameAr.length) return a.nameAr.length - b.nameAr.length;
      return (a.price || 0) - (b.price || 0);
    }

    if (a.category === 'disposables' && b.category === 'disposables') {
      const aisleA = PLASTICS_AISLE_ORDER[classifyPlasticsAisle(a)] ?? 99;
      const aisleB = PLASTICS_AISLE_ORDER[classifyPlasticsAisle(b)] ?? 99;
      if (aisleA !== aisleB) return aisleA - aisleB;
      const rankA = getPlasticsProductRank(a);
      const rankB = getPlasticsProductRank(b);
      if (rankA !== rankB) return rankA - rankB;
      const nameCmp = (a.nameAr || a.nameEn || '').localeCompare(b.nameAr || b.nameEn || '', 'ar');
      if (nameCmp !== 0) return nameCmp;
      return (a.price || 0) - (b.price || 0);
    }

    const nameCmp = (a.nameAr || a.nameEn || '').localeCompare(b.nameAr || b.nameEn || '', 'ar');
    if (nameCmp !== 0) return nameCmp;
    return (a.price || 0) - (b.price || 0);
  });
}

/**
 * Classifies an item into Daily Staple (>=60%), Regular (25-59%), or Occasional (<25%).
 */
export function classifyKitchenTier(orderFrequencyPercent: number): KitchenItemTier {
  if (orderFrequencyPercent >= 60) return 'daily';
  if (orderFrequencyPercent >= 25) return 'regular';
  return 'occasional';
}

function computeMedianQuantity(values: number[]): number {
  if (values.length === 0) return 1;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const raw = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return Math.max(1, Math.round(raw));
}

/**
 * Aggregates a restaurant's non-cancelled past orders by phone number into per-product
 * orderCount, orderFrequencyPercent (0..100), typicalQty (median), and lastQty.
 */
export function computeRestaurantOrderHistory(
  orders: B2BOrder[],
  rawPhone: string
): {
  totalOrders: number;
  historyItems: KitchenHistoryItem[];
  latestRestaurantName?: string;
} {
  const normPhone = normalizePhoneKey(rawPhone);
  if (!normPhone || normPhone.length < 9) {
    return { totalOrders: 0, historyItems: [] };
  }

  const matching = orders
    .filter((o) => o.status !== 'cancelled' && normalizePhoneKey(o.contactPhone) === normPhone)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));

  const totalOrders = matching.length;
  if (totalOrders === 0) {
    return { totalOrders: 0, historyItems: [] };
  }

  const latestRestaurantName = matching[0]?.restaurantName;

  const stats = new Map<
    string,
    {
      orderCount: number;
      quantities: number[];
      lastQty: number;
      lastOrderedAt: string;
    }
  >();

  for (const order of matching) {
    const seenInOrder = new Set<string>();
    for (const item of order.items || []) {
      if (!item.productId || !Number.isFinite(item.quantity) || item.quantity <= 0) continue;
      const existing = stats.get(item.productId);
      if (existing) {
        if (!seenInOrder.has(item.productId)) {
          existing.orderCount += 1;
          seenInOrder.add(item.productId);
        }
        existing.quantities.push(item.quantity);
      } else {
        seenInOrder.add(item.productId);
        stats.set(item.productId, {
          orderCount: 1,
          quantities: [item.quantity],
          lastQty: item.quantity,
          lastOrderedAt: order.createdAt || '',
        });
      }
    }
  }

  const historyItems: KitchenHistoryItem[] = Array.from(stats.entries())
    .map(([productId, s]) => ({
      productId,
      orderCount: s.orderCount,
      orderFrequencyPercent: Math.min(100, Math.round((s.orderCount / totalOrders) * 100)),
      typicalQty: computeMedianQuantity(s.quantities),
      lastQty: Math.max(1, Math.round(s.lastQty)),
      lastOrderedAt: s.lastOrderedAt,
    }))
    .sort(
      (a, b) =>
        b.orderFrequencyPercent - a.orderFrequencyPercent ||
        b.orderCount - a.orderCount ||
        b.lastOrderedAt.localeCompare(a.lastOrderedAt)
    );

  return { totalOrders, historyItems, latestRestaurantName };
}

/**
 * Merges a restaurant's admin-assigned list, server order-history frequency profile,
 * and locally pinned items against the live active catalog into a single prioritized
 * Kitchen Order Sheet.
 */
export function buildKitchenSheetEntries(params: {
  products: WholesaleProduct[];
  assignedList?: PantryListItem[];
  historyItems?: KitchenHistoryItem[];
  totalOrders?: number;
  localPinned?: PantryListItem[];
}): KitchenSheetEntry[] {
  const {
    products,
    assignedList = [],
    historyItems = [],
    totalOrders = 0,
    localPinned = [],
  } = params;

  const activeMap = new Map<string, WholesaleProduct>();
  for (const p of products) {
    if (p.active) activeMap.set(p.id, p);
  }

  const assignedMap = new Map<string, PantryListItem>();
  for (const item of assignedList) {
    if (item?.productId) assignedMap.set(item.productId, item);
  }

  const historyMap = new Map<string, KitchenHistoryItem>();
  for (const item of historyItems) {
    if (item?.productId) historyMap.set(item.productId, item);
  }

  const localMap = new Map<string, PantryListItem>();
  for (const item of localPinned) {
    if (item?.productId) localMap.set(item.productId, item);
  }

  const allIds = new Set<string>([
    ...assignedMap.keys(),
    ...historyMap.keys(),
    ...localMap.keys(),
  ]);

  const entries: KitchenSheetEntry[] = [];

  for (const productId of allIds) {
    const product = activeMap.get(productId);
    if (!product) continue;

    const assigned = assignedMap.get(productId);
    const history = historyMap.get(productId);
    const local = localMap.get(productId);

    // Prefer live order history frequency once >= 2 orders exist; otherwise preserve imported CSV frequency
    let orderFrequencyPercent = 0;
    let orderCount = 0;
    if (history && totalOrders >= 2) {
      orderFrequencyPercent = history.orderFrequencyPercent;
      orderCount = history.orderCount;
    } else if (
      typeof assigned?.orderFrequencyPercent === 'number' &&
      Number.isFinite(assigned.orderFrequencyPercent) &&
      assigned.orderFrequencyPercent > 0
    ) {
      orderFrequencyPercent = Math.min(100, Math.round(assigned.orderFrequencyPercent));
      orderCount = Math.max(0, Math.round(assigned.orderCount || 0));
    } else if (
      typeof local?.orderFrequencyPercent === 'number' &&
      Number.isFinite(local.orderFrequencyPercent) &&
      local.orderFrequencyPercent > 0
    ) {
      orderFrequencyPercent = Math.min(100, Math.round(local.orderFrequencyPercent));
      orderCount = Math.max(0, Math.round(local.orderCount || 0));
    } else if (history) {
      orderFrequencyPercent = history.orderFrequencyPercent;
      orderCount = history.orderCount;
    }

    const rawQty =
      (local?.defaultQty && local.defaultQty > 0 ? local.defaultQty : undefined) ??
      (history?.typicalQty && history.typicalQty > 0 ? history.typicalQty : undefined) ??
      (assigned?.defaultQty && assigned.defaultQty > 0 ? assigned.defaultQty : undefined) ??
      product.moq;

    const defaultQty = Math.max(product.moq || 1, Math.round(rawQty));

    entries.push({
      product,
      defaultQty,
      orderCount,
      orderFrequencyPercent,
      tier: classifyKitchenTier(orderFrequencyPercent),
      inAssignedList: Boolean(assigned),
      inOrderHistory: Boolean(history),
      inLocalPinned: Boolean(local),
      lastOrderedAt: history?.lastOrderedAt,
    });
  }

  const tierRank: Record<KitchenItemTier, number> = {
    daily: 0,
    regular: 1,
    occasional: 2,
  };

  return entries.sort((a, b) => {
    const aAvail = a.product.inStock && a.product.stockQuantity > 0 ? 0 : 1;
    const bAvail = b.product.inStock && b.product.stockQuantity > 0 ? 0 : 1;
    if (aAvail !== bAvail) return aAvail - bAvail;

    const tierDiff = tierRank[a.tier] - tierRank[b.tier];
    if (tierDiff !== 0) return tierDiff;

    if (b.orderFrequencyPercent !== a.orderFrequencyPercent) {
      return b.orderFrequencyPercent - a.orderFrequencyPercent;
    }
    if (b.orderCount !== a.orderCount) {
      return b.orderCount - a.orderCount;
    }

    const ka = getProduceFamilySortKey(a.product);
    const kb = getProduceFamilySortKey(b.product);
    if (ka.aisleOrder !== kb.aisleOrder) return ka.aisleOrder - kb.aisleOrder;
    if (ka.familyRank !== kb.familyRank) return ka.familyRank - kb.familyRank;
    return a.product.nameAr.localeCompare(b.product.nameAr, 'ar');
  });
}

// =========================================================================
// SMART WHATSAPP & CSV QUICK-LIST PARSER + FUZZY SKU MATCHER
// =========================================================================

const ARABIC_TOKEN_SYNONYMS: Record<string, string> = {
  شبت: 'شبث',
  بطاطا: 'بطاطس',
  كوسا: 'كوسه',
  كرنب: 'ملفوف',
  معدنوس: 'بقدونس',
  بندوره: 'طماطم',
  طماط: 'طماطم',
  بنجر: 'شمندر',
  زهره: 'قرنبيط',
  حبحب: 'بطيخ',
  افندي: 'يوسفي',
  فليفله: 'فلفل رومي',
};

function canonicalizeProduceTokens(input: string): string {
  const normalized = normalizeArabicText(input);
  if (!normalized) return '';
  return normalized
    .split(/\s+/)
    .map((tok) => ARABIC_TOKEN_SYNONYMS[tok] ?? tok)
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const UNIT_HINT_WORDS: Array<{ keyword: string; re: RegExp }> = [
  { keyword: 'كرتون', re: /(?:كرتون|كراتين|carton|ctn|box)/i },
  { keyword: 'كيس', re: /(?:كيس|اكياس|شوال|sack|bag)/i },
  { keyword: 'صندوق', re: /(?:صندوق|صناديق|فلين|crate)/i },
  { keyword: 'صحن', re: /(?:صحن|صحون|tray|plate)/i },
  { keyword: 'شدة', re: /(?:شده|شدات|ربطه|ربطات|حزمه|بكت|باكت|pack|bunch)/i },
  { keyword: 'كيلو', re: /(?:كيلو|كجم|kg|kilo)/i },
  { keyword: 'علبة', re: /(?:علبه|علب)/i },
];

export interface QuickListParsedLine {
  rawLine: string;
  queryName: string;
  quantity: number;
  unitHint?: string;
  orderCount?: number;
  orderFrequencyPercent?: number;
}

export interface QuickListMatchedLine extends QuickListParsedLine {
  id: string;
  matchedProduct: WholesaleProduct | null;
  candidates: WholesaleProduct[];
  confidence: 'exact' | 'high' | 'medium' | 'none';
}

export interface QuickListMatchResult {
  format: 'csv' | 'text';
  lines: QuickListMatchedLine[];
  matchedCount: number;
  unmatchedCount: number;
}

function detectQuickListCsvHeader(firstLine: string): boolean {
  const lower = firstLine.replace(/^\uFEFF/, '').trim().toLowerCase();
  return (
    (lower.includes(',') || lower.includes(';') || lower.includes('\t')) &&
    /(product_name|name_ar|item_name|اسم_الصنف|اسم_المنتج|الصنف|sku)/.test(lower)
  );
}

/**
 * Parses either:
 * 1) A CSV sheet (including the exact restaurant analytics format:
 *    product_name_ar,in_your_list,in_extracted_list,order_count,order_frequency_percent)
 * 2) A raw WhatsApp/text list (e.g. "بصل 2", "3 كرتون طماطم", "• خيار × 4", "بصل، خيار، خس")
 */
export function parseQuickListLines(rawText: string): {
  format: 'csv' | 'text';
  lines: QuickListParsedLine[];
} {
  const cleaned = (rawText || '').replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { format: 'text', lines: [] };

  const rawLines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (rawLines.length === 0) return { format: 'text', lines: [] };

  // Mode 1: CSV format (with header)
  if (rawLines.length >= 2 && detectQuickListCsvHeader(rawLines[0])) {
    const headerLine = rawLines[0];
    const delim =
      (headerLine.match(/;/g) || []).length > (headerLine.match(/,/g) || []).length
        ? ';'
        : (headerLine.match(/\t/g) || []).length > (headerLine.match(/,/g) || []).length
          ? '\t'
          : ',';

    const normHeader = (h: string) => h.trim().toLowerCase().replace(/[\s\-]+/g, '_');
    const headers = parseCsvRow(headerLine, delim).map(normHeader);
    const col = (...aliases: string[]) => {
      for (const a of aliases) {
        const idx = headers.indexOf(normHeader(a));
        if (idx >= 0) return idx;
      }
      return -1;
    };

    const nameIdx = col(
      'product_name_ar',
      'name_ar',
      'product_name',
      'name',
      'item_name',
      'product',
      'sku',
      'اسم_الصنف',
      'اسم_المنتج',
      'الصنف'
    );
    const qtyIdx = col('default_qty', 'qty', 'quantity', 'الكمية', 'كمية');
    const countIdx = col('order_count', 'orders_count', 'count', 'عدد_الطلبات');
    const freqIdx = col(
      'order_frequency_percent',
      'frequency_percent',
      'frequency',
      'freq',
      'نسبة_التكرار'
    );
    const inYourListIdx = col('in_your_list');
    const inExtractedIdx = col('in_extracted_list');

    const parsed: QuickListParsedLine[] = [];
    for (let i = 1; i < rawLines.length; i++) {
      const cells = parseCsvRow(rawLines[i], delim);
      const get = (idx: number) => (idx >= 0 ? (cells[idx] ?? '').trim() : '');
      const queryName = get(nameIdx);
      if (!queryName) continue;

      if (inYourListIdx >= 0 || inExtractedIdx >= 0) {
        const inA = get(inYourListIdx);
        const inB = get(inExtractedIdx);
        if (inA === '0' && inB === '0') continue;
      }

      const qtyNum = Number(normalizeArabicDigits(get(qtyIdx)));
      const quantity = Number.isFinite(qtyNum) && qtyNum > 0 ? Math.round(qtyNum) : 1;

      const countStr = normalizeArabicDigits(get(countIdx));
      const countNum = countStr ? Number(countStr) : NaN;
      const orderCount = Number.isFinite(countNum) && countNum >= 0 ? Math.round(countNum) : undefined;

      const freqStr = normalizeArabicDigits(get(freqIdx)).replace(/%/g, '');
      const freqNum = freqStr ? Number(freqStr) : NaN;
      const orderFrequencyPercent =
        Number.isFinite(freqNum) && freqNum >= 0
          ? Math.min(100, Math.round(freqNum))
          : undefined;

      parsed.push({
        rawLine: rawLines[i],
        queryName,
        quantity,
        ...(orderCount !== undefined ? { orderCount } : {}),
        ...(orderFrequencyPercent !== undefined ? { orderFrequencyPercent } : {}),
      });
    }
    return { format: 'csv', lines: parsed };
  }

  // Mode 2: WhatsApp / Plain-text list (also supports comma/Arabic-comma separated items on one line)
  const expanded: string[] = [];
  for (const line of rawLines) {
    if (/[،,]/.test(line) && !/^\d+,\d+$/.test(line)) {
      const parts = line
        .split(/[،,]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      expanded.push(...parts);
    } else {
      expanded.push(line);
    }
  }

  const parsed: QuickListParsedLine[] = [];
  for (const rawLine of expanded) {
    // Strip leading bullets & list numbering like "1. ", "١- ", "• ", "- ", "* "
    let working = normalizeArabicDigits(rawLine)
      .replace(/^[\s•●▪︎◦\-*✅☑️🔹🔸➡️]+/, '')
      .replace(/^\d+\s*[.)\-–—:]\s+/, '')
      .trim();

    if (!working) continue;

    // Extract unit hint if mentioned
    let unitHint: string | undefined;
    for (const u of UNIT_HINT_WORDS) {
      if (u.re.test(working)) {
        unitHint = u.keyword;
        break;
      }
    }

    let quantity = 1;
    // Pattern A: trailing quantity like "بصل 2", "طماطم × 3", "خيار - 4 كرتون", "خس (2)"
    const trailingMatch = working.match(
      /(?:^|\s|[×xX*:\-–—(])(\d+(?:\.\d+)?)\s*(?:كرتون|كراتين|كيس|اكياس|شوال|صندوق|صناديق|فلين|صحن|صحون|شدة|شدات|ربطة|ربطات|حبة|حبات|علبة|علب|كيلو|كجم|pack|carton|crate|sack|kg|box|pcs)?\s*\)?$/i
    );
    // Pattern B: leading quantity like "2 بصل", "3 كرتون طماطم", "5x خيار"
    const leadingMatch = working.match(
      /^(\d+(?:\.\d+)?)\s*[×xX*]?\s*(?:كرتون|كراتين|كيس|اكياس|شوال|صندوق|صناديق|فلين|صحن|صحون|شدة|شدات|ربطة|ربطات|حبة|حبات|علبة|علب|كيلو|كجم|pack|carton|crate|sack|kg|box|pcs)?\s+(.+)$/i
    );

    if (leadingMatch && leadingMatch[2].trim().length >= 2) {
      const q = Number(leadingMatch[1]);
      if (Number.isFinite(q) && q > 0 && q <= 500) {
        quantity = Math.max(1, Math.round(q));
        working = leadingMatch[2].trim();
      }
    } else if (trailingMatch) {
      const q = Number(trailingMatch[1]);
      const before = working.slice(0, trailingMatch.index).replace(/[×xX*:\-–—(\s]+$/, '').trim();
      if (before.length >= 2 && Number.isFinite(q) && q > 0 && q <= 500) {
        quantity = Math.max(1, Math.round(q));
        working = before;
      }
    }

    // Clean standalone packaging words from the query only if other words remain
    const withoutUnit = working
      .replace(
        /(?:^|\s)(?:كرتون|كراتين|كيس|اكياس|شوال|صندوق|صناديق|فلين|صحن|صحون|شدة|شده|شدات|ربطة|ربطه|ربطات|علبة|علبه|علب|كيلو|كجم|حبة|حبه)(?=\s|$)/gi,
        ' '
      )
      .replace(/[×xX*:\-–—()]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const queryName = withoutUnit.length >= 2 ? withoutUnit : working.trim();
    if (!queryName) continue;

    parsed.push({
      rawLine,
      queryName,
      quantity,
      ...(unitHint ? { unitHint } : {}),
    });
  }

  return { format: 'text', lines: parsed };
}

interface IndexedMatcherProduct {
  product: WholesaleProduct;
  normNameAr: string;
  strippedNameAr: string;
  normNameEn: string;
  normSku: string;
  searchIndex: string;
  tokens: string[];
  unitText: string;
}

function scoreProductMatch(
  queryCanon: string,
  queryTokens: string[],
  unitHint: string | undefined,
  item: IndexedMatcherProduct
): number {
  if (!queryCanon) return 0;

  let score = 0;

  // 1. Exact SKU match
  if (item.normSku && item.normSku === queryCanon) {
    score = 120;
  } else if (item.normNameAr === queryCanon || item.normNameEn === queryCanon) {
    // 2. Exact full name match (e.g. "جزر" matches "جزر" over "جزر ببي")
    score = 100;
  } else if (item.strippedNameAr === queryCanon) {
    // 3. Exact core name after stripping packaging word (e.g. "طماطم" -> "صحن طماطم")
    score = 92;
  } else if (item.normNameAr.startsWith(`${queryCanon} `) || item.strippedNameAr.startsWith(`${queryCanon} `)) {
    // 4. Starts with full query as a complete word (e.g. "برتقال" -> "برتقال عصير كبير كرتون")
    const extraWords = Math.max(0, item.tokens.length - queryTokens.length);
    score = Math.max(70, 86 - extraWords * 3);
  } else if (queryTokens.length > 0 && queryTokens.every((t) => item.tokens.includes(t))) {
    // 5. All query words appear as whole tokens in product name
    const extraWords = Math.max(0, item.tokens.length - queryTokens.length);
    score = Math.max(62, 82 - extraWords * 4);
  } else if (
    queryTokens.length > 0 &&
    queryTokens.every((t) => item.normNameAr.includes(t) || item.normNameEn.includes(t))
  ) {
    // 6. All query tokens appear as substrings in product name (handles prefix/plural like طماطم/بصل/بطاطس)
    const extraWords = Math.max(0, item.tokens.length - queryTokens.length);
    score = Math.max(52, 72 - extraWords * 3);
  } else if (queryTokens.length > 0 && queryTokens.every((t) => item.searchIndex.includes(t))) {
    // 7. All tokens appear somewhere in full search index
    score = 46;
  } else if (queryTokens.length >= 2) {
    // 8. Partial token overlap (e.g. "فلفل رومي ملون" vs "فلفل رومي" -> 2/3 tokens match)
    const matched = queryTokens.filter(
      (t) => t.length >= 2 && (item.normNameAr.includes(t) || item.normNameEn.includes(t))
    );
    if (matched.length >= 2 && matched.length / queryTokens.length >= 0.6) {
      score = Math.round(45 * (matched.length / queryTokens.length));
    }
  }

  if (score <= 0) return 0;

  // Prefer in-stock products slightly when scores tie
  if (item.product.inStock && item.product.stockQuantity > 0) {
    score += 4;
  }

  // Unit hint bonus (e.g. "برتقال كرتون" strongly prefers carton SKU)
  if (unitHint) {
    const normHint = normalizeArabicText(unitHint);
    if (item.unitText.includes(normHint) || item.normNameAr.includes(normHint)) {
      score += 12;
    }
  }

  return score;
}

/**
 * Parses a pasted WhatsApp list or restaurant CSV and matches each line to live catalog SKUs,
 * returning the best match plus up to 5 alternative variants for 1-tap switching.
 */
export function parseAndMatchQuickList(
  rawText: string,
  catalog: WholesaleProduct[]
): QuickListMatchResult {
  const { format, lines } = parseQuickListLines(rawText);
  const activeProducts = catalog.filter((p) => p.active);

  const indexed: IndexedMatcherProduct[] = activeProducts.map((product) => {
    const normNameAr = canonicalizeProduceTokens(product.nameAr || '');
    const strippedNameAr = stripPackagingPrefixes(normNameAr);
    const normNameEn = normalizeArabicText(product.nameEn || '');
    const normSku = normalizeArabicText(product.sku || '');
    const searchIndex = canonicalizeProduceTokens(buildSearchIndex(product));
    const tokens = Array.from(
      new Set([...normNameAr.split(/\s+/), ...normNameEn.split(/\s+/)].filter(Boolean))
    );
    const unitText = normalizeArabicText(
      `${product.unitLabelAr || ''} ${product.unitLabelEn || ''} ${product.packSpecsAr || ''}`
    );

    return {
      product,
      normNameAr,
      strippedNameAr,
      normNameEn,
      normSku,
      searchIndex,
      tokens,
      unitText,
    };
  });

  const matchedLines: QuickListMatchedLine[] = lines.map((line, idx) => {
    const queryCanon = canonicalizeProduceTokens(line.queryName);
    const queryTokens = queryCanon.split(/\s+/).filter(Boolean);

    const scored = indexed
      .map((item) => ({
        product: item.product,
        score: scoreProductMatch(queryCanon, queryTokens, line.unitHint, item),
      }))
      .filter((s) => s.score > 0)
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.product.nameAr.length - b.product.nameAr.length ||
          (a.product.price || 0) - (b.product.price || 0)
      );

    const top = scored[0];
    const candidates = scored.slice(0, 6).map((s) => s.product);
    const confidence: QuickListMatchedLine['confidence'] = !top
      ? 'none'
      : top.score >= 95
        ? 'exact'
        : top.score >= 72
          ? 'high'
          : 'medium';

    return {
      ...line,
      id: `ql_${idx}_${queryCanon.slice(0, 16)}`,
      matchedProduct: top ? top.product : null,
      candidates,
      confidence,
    };
  });

  const matchedCount = matchedLines.filter((l) => l.matchedProduct !== null).length;
  return {
    format,
    lines: matchedLines,
    matchedCount,
    unmatchedCount: matchedLines.length - matchedCount,
  };
}

// =========================================================================
// ONE-TAP DAILY REORDER SHEET HELPERS (Fill Report, Usual Qty, Sheet Filter)
// =========================================================================

export type KitchenSheetFilterMode = 'all' | 'missing' | 'in_cart';

export interface KitchenFillCappedItem {
  product: WholesaleProduct;
  requested: number;
  capped: number;
}

export interface KitchenFillReport {
  entriesToFill: CartEntry[];
  filledCount: number;
  skippedOutOfStock: WholesaleProduct[];
  cappedItems: KitchenFillCappedItem[];
  estimatedSubtotal: number;
}

/**
 * Computes the authoritative result of a 1-tap kitchen reorder action so the UI can fill
 * all in-stock items AND immediately flag any out-of-stock or stock-capped items inline.
 */
export function planKitchenFillEntries(
  targets: Array<{ product: WholesaleProduct; quantity: number }>,
  currentCartMap: Record<string, number> = {}
): KitchenFillReport {
  const entriesToFill: CartEntry[] = [];
  const skippedOutOfStock: WholesaleProduct[] = [];
  const cappedItems: KitchenFillCappedItem[] = [];
  let estimatedSubtotal = 0;

  for (const target of targets) {
    const { product } = target;
    if (!product || !product.active) continue;
    if (!product.inStock || product.stockQuantity <= 0) {
      skippedOutOfStock.push(product);
      continue;
    }

    const requested = Math.max(product.moq || 1, Math.round(target.quantity || 1));
    const capped = Math.min(product.stockQuantity, requested);
    if (capped < requested) {
      cappedItems.push({ product, requested, capped });
    }

    const existingQty = currentCartMap[product.id] || 0;
    const effectiveQty = Math.min(product.stockQuantity, Math.max(existingQty, capped));
    entriesToFill.push({ productId: product.id, quantity: effectiveQty });
    estimatedSubtotal += getEffectivePrice(product, effectiveQty) * effectiveQty;
  }

  return {
    entriesToFill,
    filledCount: entriesToFill.length,
    skippedOutOfStock,
    cappedItems,
    estimatedSubtotal: Math.round(estimatedSubtotal * 100) / 100,
  };
}

/**
 * Saves a chef's current cart quantities into their personal pinned kitchen sheet
 * as updated usual quantities (`defaultQty`) without losing existing saved items or tiers.
 */
export function mergeCartIntoPinnedList(
  currentCart: CartEntry[],
  existingPinned: PantryListItem[],
  productMap: ReadonlyMap<string, WholesaleProduct>
): PantryListItem[] {
  const byId = new Map<string, PantryListItem>(
    existingPinned.map((item) => [item.productId, { ...item }])
  );

  for (const entry of currentCart) {
    if (!entry?.productId || !Number.isFinite(entry.quantity) || entry.quantity <= 0) continue;
    const prod = productMap.get(entry.productId);
    if (!prod || !prod.active) continue;
    const prev = byId.get(entry.productId);
    const qty = Math.max(prod.moq || 1, Math.round(entry.quantity));
    byId.set(entry.productId, {
      ...(prev || { productId: entry.productId }),
      productId: entry.productId,
      defaultQty: qty,
    });
  }

  return Array.from(byId.values());
}

/**
 * Updates (or pins) a single product's usual quantity on the chef's device.
 */
export function updateSinglePinnedUsualQty(
  productId: string,
  usualQty: number,
  existingPinned: PantryListItem[],
  minQty = 1
): PantryListItem[] {
  const cleanQty = Math.max(minQty, Math.min(9999, Math.round(usualQty || 1)));
  let found = false;
  const next = existingPinned.map((item) => {
    if (item.productId !== productId) return item;
    found = true;
    return { ...item, defaultQty: cleanQty };
  });
  if (!found) {
    next.push({ productId, defaultQty: cleanQty });
  }
  return next;
}

/**
 * Filters a chef's Kitchen Sheet by completion state (`all` / `missing` / `in_cart`)
 * and instant multilingual text search (Arabic, English, SKU, or localized name).
 */
export function filterKitchenSheetEntries(
  entries: KitchenSheetEntry[],
  params: {
    query?: string;
    filterMode?: KitchenSheetFilterMode;
    cartMap: Record<string, number>;
    getLocalizedName?: (product: WholesaleProduct) => string;
  }
): KitchenSheetEntry[] {
  const { query = '', filterMode = 'all', cartMap, getLocalizedName } = params;
  const normQuery = normalizeArabicText(query);
  const tokens = normQuery ? normQuery.split(/\s+/).filter(Boolean) : [];

  return entries.filter((entry) => {
    const qtyInCart = cartMap[entry.product.id] || 0;
    if (filterMode === 'missing' && qtyInCart > 0) return false;
    if (filterMode === 'in_cart' && qtyInCart <= 0) return false;

    if (tokens.length > 0) {
      const locName = getLocalizedName ? getLocalizedName(entry.product) : '';
      const hay = normalizeArabicText(
        `${entry.product.nameAr} ${entry.product.nameEn} ${entry.product.sku} ${locName}`
      );
      if (!tokens.every((tok) => hay.includes(tok))) return false;
    }

    return true;
  });
}

