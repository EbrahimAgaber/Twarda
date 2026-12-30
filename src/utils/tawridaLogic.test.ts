import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import type { B2BOrder, CreditAccount, WholesaleProduct } from '../types/tawrida';
import {
  aggregateMorningBatch,
  buildDriverArrivingWhatsAppUrl,
  buildDriverDeliverySummary,
  buildDriverOnTheWayWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  buildInvoiceWhatsAppMessage,
  buildStoreQrUrl,
  buildTawridaWhatsAppMessage,
  calculateAuthoritativeOrder,
  calculateProfitMargin,
  computeBatchMarketProfit,
  computeBulkPriceChanges,
  evaluateCutoffStatus,
  exportMorningBatchCsv,
  filterIndexedProducts,
  findDuplicateProducts,
  formatBulkTiersString,
  getAdminOrderAttentionCounts,
  getAllCategories,
  getDailyMarketDeals,
  getEffectivePrice,
  getPosterCategoryLabels,
  indexWholesaleProducts,
  isDevOrLocalUrl,
  isMissingProductImageUrl,
  isValidDriverPin,
  normalizePhoneKey,
  paginateItems,
  parseBulkTiersString,
  parseTawridaCatalogCsv,
  recalculateAdjustedOrder,
  resolvePublicBaseUrl,
  sanitizeDiscountPercent,
  slugifyCategoryId,
} from './tawridaLogic';
import {
  buildKitchenSheetEntries,
  classifyProduceAisle,
  computeRestaurantOrderHistory,
  parseAndMatchQuickList,
  sortCatalogProductsForKitchen,
} from './kitchenListLogic';
import { computeAdminAnalytics } from './analyticsLogic';
import {
  buildOrderReminderWhatsAppUrl,
  findInactiveRegularRestaurants,
} from './reminderLogic';
import {
  SHOPPER_LANGUAGES,
  formatShopperPrice,
  getShopperCopy,
  getShopperLangMeta,
  isShopperLang,
} from './shopperI18n';

const SAMPLE_PRODUCTS: WholesaleProduct[] = [
  {
    id: 'tw-dsp-001',
    sku: 'TW-DSP-001',
    nameAr: 'علب وجبات كرافت تيك أواي مقاس وسط',
    nameEn: 'Kraft Takeaway Meal Boxes Medium',
    category: 'disposables',
    unit: 'carton',
    unitLabelAr: 'كرتون',
    unitLabelEn: 'Carton',
    packSpecsAr: '300 علبة / كرتون',
    packSpecsEn: '300 pcs / carton',
    price: 165,
    salePrice: 148,
    moq: 1,
    stockQuantity: 40,
    inStock: true,
    active: true,
    imageUrl: '/images/catalog/takeaway-packaging.jpg',
    updatedAt: '2026-12-28T06:00:00.000Z',
  },
  {
    id: 'tw-dsp-013',
    sku: 'TW-DSP-013',
    nameAr: 'أكياس نفايات جامبو 70 جالون XL',
    nameEn: 'Heavy Duty Garbage Bags XL',
    category: 'disposables',
    unit: 'carton',
    unitLabelAr: 'كرتون',
    unitLabelEn: 'Carton',
    packSpecsAr: '20 رول / كرتون',
    packSpecsEn: '20 rolls / carton',
    price: 112,
    moq: 1,
    stockQuantity: 50,
    inStock: true,
    active: true,
    imageUrl: '/images/catalog/garbage-bags.jpg',
    updatedAt: '2026-12-28T06:00:00.000Z',
  },
  {
    id: 'tw-cln-002',
    sku: 'TW-CLN-002',
    nameAr: 'مزيل دهون وشحوم أفران صناعي',
    nameEn: 'Heavy Kitchen Oven Degreaser',
    category: 'cleaning',
    unit: 'carton',
    unitLabelAr: 'كرتون',
    unitLabelEn: 'Carton',
    packSpecsAr: '4 × 5 لتر',
    packSpecsEn: '4 x 5L',
    price: 115,
    moq: 1,
    stockQuantity: 25,
    inStock: true,
    active: true,
    imageUrl: '/images/catalog/cleaning-supplies.jpg',
    updatedAt: '2026-12-28T06:00:00.000Z',
  },
  {
    id: 'tw-prd-001',
    sku: 'TW-PRD-001',
    nameAr: 'طماطم بلدي طازج درجة أولى',
    nameEn: 'Fresh Local Tomatoes Grade A',
    category: 'produce',
    unit: 'crate',
    unitLabelAr: 'صندوق',
    unitLabelEn: 'Crate',
    packSpecsAr: 'صندوق 7 كجم',
    packSpecsEn: '7kg Crate',
    price: 34,
    salePrice: 29,
    moq: 1,
    stockQuantity: 80,
    inStock: true,
    active: true,
    imageUrl: '/images/catalog/fresh-vegetables.jpg',
    updatedAt: '2026-12-28T06:00:00.000Z',
  },
  {
    id: 'tw-prd-012',
    sku: 'TW-PRD-012',
    nameAr: 'ثوم أبيض مقشر وطازج',
    nameEn: 'Fresh Peeled White Garlic',
    category: 'produce',
    unit: 'kg',
    unitLabelAr: 'كيلو',
    unitLabelEn: 'Kg',
    packSpecsAr: 'الحد الأدنى 3 كيلو',
    packSpecsEn: 'MOQ 3 kg',
    price: 16,
    moq: 3,
    stockQuantity: 60,
    inStock: true,
    active: true,
    imageUrl: '/images/catalog/fresh-vegetables.jpg',
    updatedAt: '2026-12-28T06:00:00.000Z',
  },
];

const SAMPLE_ORDERS: B2BOrder[] = [
  {
    id: 'ord-1',
    orderNumber: 'TW-261228-101',
    restaurantName: 'مطعم مذاق الديرة',
    contactPhone: '0554128890',
    deliveryAddress: 'حي النخيل',
    paymentMethod: 'monthly_tab',
    paymentStatus: 'on_tab',
    status: 'new',
    items: [
      {
        productId: 'tw-prd-001',
        sku: 'TW-PRD-001',
        nameAr: 'طماطم بلدي طازج درجة أولى',
        nameEn: 'Fresh Local Tomatoes Grade A',
        category: 'produce',
        unit: 'crate',
        unitLabelAr: 'صندوق',
        unitLabelEn: 'Crate',
        packSpecsAr: 'صندوق 7 كجم',
        unitPrice: 29,
        quantity: 8,
        lineTotal: 232,
        imageUrl: '/images/catalog/fresh-vegetables.jpg',
      },
      {
        productId: 'tw-dsp-013',
        sku: 'TW-DSP-013',
        nameAr: 'أكياس نفايات جامبو 70 جالون XL',
        nameEn: 'Heavy Duty Garbage Bags XL',
        category: 'disposables',
        unit: 'carton',
        unitLabelAr: 'كرتون',
        unitLabelEn: 'Carton',
        packSpecsAr: '20 رول / كرتون',
        unitPrice: 112,
        quantity: 2,
        lineTotal: 224,
        imageUrl: '/images/catalog/garbage-bags.jpg',
      },
    ],
    itemsSummary: '8 صندوق طماطم، 2 كرتون أكياس نفايات',
    subtotal: 456,
    deliveryFee: 0,
    vatAmount: 59.48,
    grandTotal: 456,
    cutoffBatchDate: '2026-12-28',
    createdAt: '2026-12-28T05:00:00.000Z',
    updatedAt: '2026-12-28T05:00:00.000Z',
  },
  {
    id: 'ord-2',
    orderNumber: 'TW-261228-102',
    restaurantName: 'شاورما الساحة',
    contactPhone: '0507731294',
    deliveryAddress: 'طريق الملك فهد',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    status: 'preparing',
    items: [
      {
        productId: 'tw-prd-001',
        sku: 'TW-PRD-001',
        nameAr: 'طماطم بلدي طازج درجة أولى',
        nameEn: 'Fresh Local Tomatoes Grade A',
        category: 'produce',
        unit: 'crate',
        unitLabelAr: 'صندوق',
        unitLabelEn: 'Crate',
        packSpecsAr: 'صندوق 7 كجم',
        unitPrice: 29,
        quantity: 6,
        lineTotal: 174,
        imageUrl: '/images/catalog/fresh-vegetables.jpg',
      },
      {
        productId: 'tw-dsp-013',
        sku: 'TW-DSP-013',
        nameAr: 'أكياس نفايات جامبو 70 جالون XL',
        nameEn: 'Heavy Duty Garbage Bags XL',
        category: 'disposables',
        unit: 'carton',
        unitLabelAr: 'كرتون',
        unitLabelEn: 'Carton',
        packSpecsAr: '20 رول / كرتون',
        unitPrice: 112,
        quantity: 3,
        lineTotal: 336,
        imageUrl: '/images/catalog/garbage-bags.jpg',
      },
    ],
    itemsSummary: '6 صندوق طماطم، 3 كرتون أكياس نفايات',
    subtotal: 510,
    deliveryFee: 0,
    vatAmount: 66.52,
    grandTotal: 510,
    cutoffBatchDate: '2026-12-28',
    createdAt: '2026-12-28T05:30:00.000Z',
    updatedAt: '2026-12-28T05:30:00.000Z',
  },
];

test('normalizePhoneKey standardizes Saudi phone formats consistently', () => {
  assert.equal(normalizePhoneKey('0554128890'), '966554128890');
  assert.equal(normalizePhoneKey('+966 55 412 8890'), '966554128890');
  assert.equal(normalizePhoneKey('00966554128890'), '966554128890');
  assert.equal(normalizePhoneKey('٠٥٥٤١٢٨٨٩٠'), '966554128890');
});

test('precomputed search index matches Arabic, English, and SKU tokens', () => {
  const indexed = indexWholesaleProducts(SAMPLE_PRODUCTS);
  const bySku = filterIndexedProducts(indexed, 'tw-dsp-013', 'all');
  assert.equal(bySku.length, 1);
  assert.equal(bySku[0].id, 'tw-dsp-013');

  const byArabic = filterIndexedProducts(indexed, 'طماطم', 'produce');
  assert.equal(byArabic.length, 1);
  assert.equal(byArabic[0].sku, 'TW-PRD-001');

  const byEnglish = filterIndexedProducts(indexed, 'degreaser', 'cleaning');
  assert.equal(byEnglish.length, 1);
  assert.equal(byEnglish[0].sku, 'TW-CLN-002');
});

test('strict pagination bounds DOM to 36 items per page', () => {
  const largeList = Array.from({ length: 42 }, (_, idx) => ({
    ...SAMPLE_PRODUCTS[0],
    id: `p-${idx}`,
    sku: `SKU-${idx}`,
  }));
  const p1 = paginateItems(largeList, 1, 36);
  assert.equal(p1.pageItems.length, 36);
  assert.equal(p1.totalPages, 2);

  const p2 = paginateItems(largeList, 2, 36);
  assert.equal(p2.pageItems.length, 6);
  assert.equal(p2.currentPage, 2);
});

test('evaluateCutoffStatus accurately detects before and after cutoff in Asia/Riyadh time', () => {
  const before = evaluateCutoffStatus(DEFAULT_STORE_CONFIG, new Date('2026-12-28T18:30:00+03:00'));
  assert.equal(before.isBeforeCutoff, true);
  assert.equal(before.targetDeliveryDate, '2026-12-29');
  assert.equal(before.minutesUntilCutoff, 210);

  const after = evaluateCutoffStatus(DEFAULT_STORE_CONFIG, new Date('2026-12-28T22:15:00+03:00'));
  assert.equal(after.isBeforeCutoff, false);
  assert.equal(after.targetDeliveryDate, '2026-12-30');

  // Post-midnight cutoff (01:00 KSA for same-day 07:00 morning run)
  const lateCutoffCfg = { ...DEFAULT_STORE_CONFIG, cutoffTime: '01:00', deliveryTime: '07:00' };
  const sameDay = evaluateCutoffStatus(lateCutoffCfg, new Date('2026-12-29T00:30:00+03:00'));
  assert.equal(sameDay.isBeforeCutoff, true);
  assert.equal(sameDay.targetDeliveryDate, '2026-12-29');
  assert.equal(sameDay.minutesUntilCutoff, 30);
});

test('calculateAuthoritativeOrder computes 15% VAT accurately for phase_1 inclusive and exclusive configs', () => {
  const vatInclusive = calculateAuthoritativeOrder(
    [{ productId: 'tw-dsp-001', quantity: 2 }], // 2 * 148 = 296 (free delivery)
    SAMPLE_PRODUCTS,
    { ...DEFAULT_STORE_CONFIG, zatcaComplianceType: 'phase_1', pricesIncludeVat: true, vatRate: 0.15 }
  );
  assert.equal(vatInclusive.valid, true);
  assert.equal(vatInclusive.grandTotal, 296);
  assert.equal(vatInclusive.vatAmount, 38.61);

  const vatExclusive = calculateAuthoritativeOrder(
    [{ productId: 'tw-dsp-001', quantity: 2 }],
    SAMPLE_PRODUCTS,
    { ...DEFAULT_STORE_CONFIG, zatcaComplianceType: 'phase_1', pricesIncludeVat: false, vatRate: 0.15 }
  );
  assert.equal(vatExclusive.valid, true);
  assert.equal(vatExclusive.vatAmount, 44.4);
  assert.equal(vatExclusive.grandTotal, 340.4);
});

test('calculateAuthoritativeOrder enforces MOQ, stock, sale price, and free delivery', () => {
  const moqFail = calculateAuthoritativeOrder(
    [{ productId: 'tw-prd-012', quantity: 1 }],
    SAMPLE_PRODUCTS,
    DEFAULT_STORE_CONFIG
  );
  assert.equal(moqFail.valid, false);

  const smallOrder = calculateAuthoritativeOrder(
    [{ productId: 'tw-prd-001', quantity: 2 }],
    SAMPLE_PRODUCTS,
    DEFAULT_STORE_CONFIG
  );
  assert.equal(smallOrder.valid, true);
  assert.equal(smallOrder.subtotal, 58);
  assert.equal(smallOrder.deliveryFee, 25);
  assert.equal(smallOrder.grandTotal, 83);

  const bulkOrder = calculateAuthoritativeOrder(
    [{ productId: 'tw-dsp-001', quantity: 3 }],
    SAMPLE_PRODUCTS,
    DEFAULT_STORE_CONFIG
  );
  assert.equal(bulkOrder.valid, true);
  assert.equal(bulkOrder.subtotal, 444);
  assert.equal(bulkOrder.deliveryFee, 0);
  assert.equal(bulkOrder.grandTotal, 444);
});

test('aggregateMorningBatch combines overnight quantities per product across restaurants', () => {
  const batch = aggregateMorningBatch(SAMPLE_ORDERS, { batchDate: '2026-12-28' });
  const tomatoes = batch.find((b) => b.productId === 'tw-prd-001');
  assert.ok(tomatoes);
  assert.equal(tomatoes.totalQuantity, 14);
  assert.equal(tomatoes.orderCount, 2);

  const bags = batch.find((b) => b.productId === 'tw-dsp-013');
  assert.ok(bags);
  assert.equal(bags.totalQuantity, 5);
  assert.equal(bags.orderCount, 2);

  const csv = exportMorningBatchCsv(batch, '2026-12-28');
  assert.ok(csv.includes('TW-PRD-001'));
  assert.ok(csv.includes('TW-DSP-013'));
});

test('buildTawridaWhatsAppMessage formats Arabic B2B summary with invoice URL', () => {
  const msg = buildTawridaWhatsAppMessage(
    SAMPLE_ORDERS[0],
    DEFAULT_STORE_CONFIG,
    'https://tawrida.sa/?invoice=TW-261228-101',
    'ar'
  );
  assert.ok(msg.includes('TW-261228-101'));
  assert.ok(msg.includes('مطعم مذاق الديرة'));
  assert.ok(msg.includes('https://tawrida.sa/?invoice=TW-261228-101'));
});

test('bulk price tiers apply highest matching tier in getEffectivePrice and calculateAuthoritativeOrder', () => {
  const tieredProduct: WholesaleProduct = {
    ...SAMPLE_PRODUCTS[1],
    id: 'tw-tier-001',
    sku: 'TW-TIER-001',
    price: 95,
    costPrice: 68,
    bulkTiers: parseBulkTiersString('5:80|10:74'),
  };

  assert.equal(formatBulkTiersString(tieredProduct.bulkTiers), '5:80|10:74');
  assert.equal(getEffectivePrice(tieredProduct, 1), 95);
  assert.equal(getEffectivePrice(tieredProduct, 4), 95);
  assert.equal(getEffectivePrice(tieredProduct, 5), 80);
  assert.equal(getEffectivePrice(tieredProduct, 12), 74);

  const calc = calculateAuthoritativeOrder(
    [{ productId: 'tw-tier-001', quantity: 5 }],
    [tieredProduct],
    DEFAULT_STORE_CONFIG
  );
  assert.equal(calc.valid, true);
  assert.equal(calc.items[0].unitPrice, 80);
  assert.equal(calc.subtotal, 400);
  assert.equal(calc.deliveryFee, 0);
  assert.equal(calc.grandTotal, 400);
});

test('calculateProfitMargin and custom category helpers work accurately', () => {
  const margin = calculateProfitMargin(100, 75);
  assert.ok(margin);
  assert.equal(margin.profit, 25);
  assert.equal(margin.marginPct, 25);
  assert.equal(calculateProfitMargin(100, undefined), null);

  const slug = slugifyCategoryId('Spices & Sauces');
  assert.equal(slug, 'spices_sauces');

  const cats = getAllCategories({
    ...DEFAULT_STORE_CONFIG,
    customCategories: [{ id: slug, ar: 'بهارات وصلصات', en: 'Spices & Sauces' }],
  });
  assert.equal(cats.length, 4);
  assert.equal(cats[3].id, 'spices_sauces');
});

test('recalculateAdjustedOrder handles 5 AM short-ships, stock returns, and monthly-tab credit deltas', () => {
  const original = SAMPLE_ORDERS[0]; // monthly_tab, grandTotal 456 (8 tomatoes @ 29 = 232, 2 bags @ 112 = 224)
  const result = recalculateAdjustedOrder(
    original,
    [
      { productId: 'tw-prd-001', quantity: 5 }, // short-shipped 3 crates -> stockDelta +3
      { productId: 'tw-dsp-013', quantity: 0 }, // unavailable -> removed, stockDelta +2
    ],
    DEFAULT_STORE_CONFIG,
    'نقص في حراج الخضار'
  );

  assert.equal(result.valid, true);
  assert.ok(result.updatedOrder);
  assert.equal(result.updatedOrder.items.length, 1);
  assert.equal(result.updatedOrder.items[0].quantity, 5);
  assert.equal(result.updatedOrder.subtotal, 145); // 5 * 29
  assert.equal(result.updatedOrder.deliveryFee, 25); // below 250 free threshold
  assert.equal(result.updatedOrder.grandTotal, 170);
  assert.equal(result.updatedOrder.adjustmentNote, 'نقص في حراج الخضار');
  assert.ok(result.updatedOrder.adjustedAt);

  // Stock returns: +3 crates tomatoes, +2 cartons garbage bags
  assert.equal(result.stockDeltas.find((d) => d.productId === 'tw-prd-001')?.delta, 3);
  assert.equal(result.stockDeltas.find((d) => d.productId === 'tw-dsp-013')?.delta, 2);

  // Credit account refund delta: 170 - 456 = -286 SAR
  assert.equal(result.creditDelta, -286);
});

test('driver run sheet summary and GPS/WhatsApp links compute accurately', () => {
  const summary = buildDriverDeliverySummary(SAMPLE_ORDERS, '2026-12-28');
  assert.equal(summary.totalStops, 2);
  assert.equal(summary.deliveredStops, 0);
  assert.equal(summary.totalCodToCollect, 510);
  assert.equal(summary.totalOnTabValue, 456);

  const gpsUrl = buildGoogleMapsDirectionsUrl({
    ...SAMPLE_ORDERS[1],
    gpsUrl: 'https://maps.google.com/?q=26.3259,43.9749',
  });
  assert.equal(gpsUrl, 'https://maps.google.com/?q=26.3259,43.9749');

  const fallbackMaps = buildGoogleMapsDirectionsUrl(SAMPLE_ORDERS[1], DEFAULT_STORE_CONFIG);
  assert.ok(fallbackMaps.includes('google.com/maps/search'));

  const waUrl = buildDriverOnTheWayWhatsAppUrl(SAMPLE_ORDERS[1], DEFAULT_STORE_CONFIG, 'ar');
  assert.ok(waUrl.startsWith('https://wa.me/966507731294?text='));
});

test('parseTawridaCatalogCsv parses external POS CSV format with Drive images and Arabic units', () => {
  const csv = [
    'ID,Product_Name,Price,Unit_ID,Unit,Quantity,Image_URL',
    '1000056,طماطم كرزي,20.0,3,Foam Crate (فلين),1000,https://drive.google.com/uc?export=view&id=1t6YXCccqMKzU2Rt9PEu1B4JNyVezwUFA',
    '1000080,زنجبيل,20.0,7,Weight / Kg (وزن / كيلو),500,https://drive.google.com/uc?export=view&id=1N_LxRX3ZHSX1SU5iyKwaWN49OnZHz9v_',
    '1000128,موز كرتون صغير عادي,20.0,6,Carton (كرتون),1000,https://drive.google.com/uc?export=view&id=1FAgFLhfEYJaX6tUqfykeF1OHpYVTkWeQ',
  ].join('\r\n');

  const items = parseTawridaCatalogCsv(csv);
  assert.equal(items.length, 3);
  assert.equal(items[0].sku, '1000056');
  assert.equal(items[0].nameAr, 'طماطم كرزي');
  assert.equal(items[0].price, 20);
  assert.equal(items[0].unit, 'crate');
  assert.equal(items[0].packSpecsAr, 'فلين');
  assert.equal(items[0].category, 'produce');
  assert.equal(items[0].stockQuantity, 1000);
  assert.equal(
    items[0].imageUrl,
    'https://lh3.googleusercontent.com/d/1t6YXCccqMKzU2Rt9PEu1B4JNyVezwUFA=w800'
  );
  assert.equal(items[1].unit, 'kg');
  assert.equal(items[2].unit, 'carton');
});

test('findDuplicateProducts detects SKU and normalized Arabic name+unit duplicates while keeping the best primary copy', () => {
  // Unique catalog has zero duplicates
  const cleanReport = findDuplicateProducts(SAMPLE_PRODUCTS);
  assert.equal(cleanReport.groups.length, 0);
  assert.equal(cleanReport.extraDuplicateCount, 0);
  assert.equal(cleanReport.extraDuplicateIds.length, 0);
  assert.equal(cleanReport.allDuplicateMemberIds.size, 0);

  const catalogWithDuplicates: WholesaleProduct[] = [
    // Duplicate group 1: Same SKU across two IDs (older inactive copy vs newer active copy)
    {
      ...SAMPLE_PRODUCTS[3],
      id: 'tw-old-tomato',
      sku: '1000056',
      nameAr: 'طماطم كرزي',
      active: false,
      updatedAt: '2026-12-20T06:00:00.000Z',
    },
    {
      ...SAMPLE_PRODUCTS[3],
      id: 'prod_1000056',
      sku: '1000056',
      nameAr: 'طماطم كرزي',
      active: true,
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
    // Duplicate group 2: Same normalized Arabic name (أ vs ا, ة vs ه, ى vs ي) + same unit, different SKUs
    {
      ...SAMPLE_PRODUCTS[1],
      id: 'dup-bags-1',
      sku: 'SKU-A',
      nameAr: 'أكياس نفاية جامبو',
      unit: 'carton',
      updatedAt: '2026-12-28T09:00:00.000Z',
    },
    {
      ...SAMPLE_PRODUCTS[1],
      id: 'dup-bags-2',
      sku: 'SKU-B',
      nameAr: 'اكياس نفايه جامبو',
      unit: 'carton',
      updatedAt: '2026-12-27T09:00:00.000Z',
    },
    // Not a duplicate: same Arabic name as group 1, but DIFFERENT unit (kg vs crate) and different SKU
    {
      ...SAMPLE_PRODUCTS[4],
      id: 'unique-cherry-kg',
      sku: '1000057',
      nameAr: 'طماطم كرزي',
      unit: 'kg',
    },
  ];

  const report = findDuplicateProducts(catalogWithDuplicates);
  assert.equal(report.groups.length, 2);
  assert.equal(report.extraDuplicateCount, 2);
  assert.equal(report.allDuplicateMemberIds.size, 4);
  assert.equal(report.allDuplicateMemberIds.has('unique-cherry-kg'), false);

  const skuGroup = report.groups.find((g) => g.reason === 'sku');
  assert.ok(skuGroup);
  assert.equal(skuGroup.keep.id, 'prod_1000056');
  assert.deepEqual(
    skuGroup.duplicates.map((d) => d.id),
    ['tw-old-tomato']
  );

  const nameGroup = report.groups.find((g) => g.reason === 'name_unit');
  assert.ok(nameGroup);
  assert.equal(nameGroup.keep.id, 'dup-bags-1');
  assert.deepEqual(
    nameGroup.duplicates.map((d) => d.id),
    ['dup-bags-2']
  );

  assert.deepEqual([...report.extraDuplicateIds].sort(), ['dup-bags-2', 'tw-old-tomato']);
});

test('classifyProduceAisle and sortCatalogProductsForKitchen organize produce into stations with variants side-by-side', () => {
  const makeProduce = (id: string, nameAr: string, price: number): WholesaleProduct => ({
    ...SAMPLE_PRODUCTS[3],
    id,
    sku: id.toUpperCase(),
    nameAr,
    nameEn: nameAr,
    category: 'produce',
    price,
    salePrice: undefined,
  });

  const scrambled: WholesaleProduct[] = [
    makeProduce('p-orange', 'برتقال عصير كبير كرتون', 85),
    makeProduce('p-baby-carrot', 'جزر ببي', 12),
    makeProduce('p-dill', 'شبث', 4),
    makeProduce('p-tomato-tray', 'صحن طماطم', 5),
    makeProduce('p-peeled-garlic', 'ثوم مقشر', 18),
    makeProduce('p-carrot', 'جزر', 6),
    makeProduce('p-bell-green', 'فلفل رومي أخضر', 22),
    makeProduce('p-garlic', 'ثوم', 14),
    makeProduce('p-onion', 'بصل', 25),
    makeProduce('p-green-onion', 'بصل أخضر', 3),
  ];

  assert.equal(classifyProduceAisle(scrambled[0]), 'citrus_fruits');
  assert.equal(classifyProduceAisle(scrambled[1]), 'salad_veg');
  assert.equal(classifyProduceAisle(scrambled[2]), 'herbs_greens');
  assert.equal(classifyProduceAisle(scrambled[3]), 'salad_veg');
  assert.equal(classifyProduceAisle(scrambled[4]), 'cooking_basics');
  assert.equal(classifyProduceAisle(scrambled[6]), 'salad_veg');
  assert.equal(classifyProduceAisle(scrambled[8]), 'cooking_basics');
  assert.equal(classifyProduceAisle(scrambled[9]), 'herbs_greens');

  const sorted = sortCatalogProductsForKitchen(scrambled);
  const ids = sorted.map((p) => p.id);

  // Cooking basics first: onion -> garlic -> peeled garlic
  assert.ok(ids.indexOf('p-onion') < ids.indexOf('p-garlic'));
  assert.equal(ids.indexOf('p-garlic') + 1, ids.indexOf('p-peeled-garlic'));

  // Salad veg next: tomato -> bell pepper -> carrot right next to baby carrot
  assert.ok(ids.indexOf('p-peeled-garlic') < ids.indexOf('p-tomato-tray'));
  assert.equal(ids.indexOf('p-carrot') + 1, ids.indexOf('p-baby-carrot'));

  // Herbs before citrus
  assert.ok(ids.indexOf('p-dill') < ids.indexOf('p-orange'));
});

test('parseAndMatchQuickList handles both WhatsApp lists and restaurant analytics CSV accurately', () => {
  const makeProd = (id: string, nameAr: string, price: number, unit: WholesaleProduct['unit'] = 'pack'): WholesaleProduct => ({
    ...SAMPLE_PRODUCTS[3],
    id,
    sku: id.toUpperCase(),
    nameAr,
    nameEn: nameAr,
    category: 'produce',
    unit,
    unitLabelAr: unit === 'carton' ? 'كرتون' : 'شدة',
    unitLabelEn: unit === 'carton' ? 'Carton' : 'Pack',
    price,
    salePrice: undefined,
  });

  const catalog: WholesaleProduct[] = [
    makeProd('p-onion', 'بصل', 25, 'sack'),
    makeProd('p-cucumber', 'خيار', 18, 'crate'),
    makeProd('p-lettuce', 'خس', 16, 'carton'),
    makeProd('p-tomato-tray', 'صحن طماطم', 5, 'pack'),
    makeProd('p-carrot', 'جزر', 6, 'pack'),
    makeProd('p-baby-carrot', 'جزر ببي', 12, 'pack'),
    makeProd('p-orange-carton', 'برتقال عصير كبير كرتون', 85, 'carton'),
    makeProd('p-lemon', 'ليمون', 32, 'carton'),
    makeProd('p-dill', 'شبت', 4, 'pack'), // synonym of شبث
    makeProd('p-parsley', 'بقدونس', 3, 'pack'),
  ];

  // 1. WhatsApp plain-text list with Arabic digits, bullets, leading & trailing quantities
  const waText = `• بصل ٢
3 خيار
طماطم - 4
جزر 2
شبت 5
برتقال كرتون 1`;
  const waResult = parseAndMatchQuickList(waText, catalog);
  assert.equal(waResult.format, 'text');
  assert.equal(waResult.matchedCount, 6);
  assert.equal(waResult.unmatchedCount, 0);
  assert.equal(waResult.lines[0].matchedProduct?.id, 'p-onion');
  assert.equal(waResult.lines[0].quantity, 2);
  assert.equal(waResult.lines[1].matchedProduct?.id, 'p-cucumber');
  assert.equal(waResult.lines[1].quantity, 3);
  assert.equal(waResult.lines[2].matchedProduct?.id, 'p-tomato-tray');
  assert.equal(waResult.lines[2].quantity, 4);
  // Exact match "جزر" must beat "جزر ببي", while keeping "جزر ببي" in alternatives!
  assert.equal(waResult.lines[3].matchedProduct?.id, 'p-carrot');
  assert.ok(waResult.lines[3].candidates.some((c) => c.id === 'p-baby-carrot'));
  assert.equal(waResult.lines[5].matchedProduct?.id, 'p-orange-carton');

  // 2. Real restaurant analytics CSV format (including شبث -> شبت synonym & frequency preservation)
  const analyticsCsv = [
    'product_name_ar,in_your_list,in_extracted_list,order_count,order_frequency_percent',
    'خيار,1,1,8.0,80.0',
    'طماطم,1,1,4.0,40.0',
    'شبث,0,1,2.0,20.0',
    'برتقال,1,1,7.0,70.0',
  ].join('\n');
  const csvResult = parseAndMatchQuickList(analyticsCsv, catalog);
  assert.equal(csvResult.format, 'csv');
  assert.equal(csvResult.matchedCount, 4);
  assert.equal(csvResult.lines[0].orderFrequencyPercent, 80);
  assert.equal(csvResult.lines[0].orderCount, 8);
  assert.equal(csvResult.lines[2].matchedProduct?.id, 'p-dill');
  assert.equal(csvResult.lines[2].orderFrequencyPercent, 20);

  // Build tiered kitchen sheet from imported CSV items
  const sheet = buildKitchenSheetEntries({
    products: catalog,
    assignedList: csvResult.lines
      .filter((l) => l.matchedProduct)
      .map((l) => ({
        productId: l.matchedProduct!.id,
        defaultQty: l.quantity,
        orderCount: l.orderCount,
        orderFrequencyPercent: l.orderFrequencyPercent,
      })),
  });
  assert.equal(sheet.length, 4);
  assert.equal(sheet[0].product.id, 'p-cucumber'); // 80% -> daily
  assert.equal(sheet[0].tier, 'daily');
  assert.equal(sheet[1].product.id, 'p-orange-carton'); // 70% -> daily
  assert.equal(sheet[1].tier, 'daily');
  assert.equal(sheet[2].product.id, 'p-tomato-tray'); // 40% -> regular
  assert.equal(sheet[2].tier, 'regular');
  assert.equal(sheet[3].product.id, 'p-dill'); // 20% -> occasional
  assert.equal(sheet[3].tier, 'occasional');
});

test('computeRestaurantOrderHistory calculates real order frequency and median typical quantity', () => {
  const mkOrder = (id: string, phone: string, status: B2BOrder['status'], items: B2BOrder['items']): B2BOrder => ({
    ...SAMPLE_ORDERS[0],
    id,
    orderNumber: id,
    contactPhone: phone,
    status,
    items,
  });

  const orders: B2BOrder[] = [
    mkOrder('o1', '0551112222', 'delivered', [
      { ...SAMPLE_ORDERS[0].items[0], productId: 'tw-prd-001', quantity: 6 },
      { ...SAMPLE_ORDERS[0].items[1], productId: 'tw-dsp-013', quantity: 2 },
    ]),
    mkOrder('o2', '+966551112222', 'delivered', [
      { ...SAMPLE_ORDERS[0].items[0], productId: 'tw-prd-001', quantity: 8 },
    ]),
    mkOrder('o3', '966551112222', 'new', [
      { ...SAMPLE_ORDERS[0].items[0], productId: 'tw-prd-001', quantity: 10 },
    ]),
    // Cancelled order must be excluded
    mkOrder('o4', '0551112222', 'cancelled', [
      { ...SAMPLE_ORDERS[0].items[1], productId: 'tw-dsp-013', quantity: 99 },
    ]),
  ];

  const hist = computeRestaurantOrderHistory(orders, '0551112222');
  assert.equal(hist.totalOrders, 3);
  assert.equal(hist.historyItems.length, 2);
  // tw-prd-001 appeared in 3/3 = 100%, median(6,8,10) = 8
  assert.equal(hist.historyItems[0].productId, 'tw-prd-001');
  assert.equal(hist.historyItems[0].orderFrequencyPercent, 100);
  assert.equal(hist.historyItems[0].typicalQty, 8);
  // tw-dsp-013 appeared in 1/3 = 33%, typicalQty = 2
  assert.equal(hist.historyItems[1].productId, 'tw-dsp-013');
  assert.equal(hist.historyItems[1].orderFrequencyPercent, 33);
  assert.equal(hist.historyItems[1].typicalQty, 2);
});

test('computeAdminAnalytics calculates Riyadh daily revenue, gross profit margin, payment split, and cost alerts', () => {
  const now = new Date('2026-12-30T10:00:00.000Z'); // 13:00 Asia/Riyadh
  const products: WholesaleProduct[] = [
    {
      ...SAMPLE_PRODUCTS[0],
      id: 'p-cost',
      costPrice: 50,
      stockQuantity: 4, // low stock
      inStock: true,
      active: true,
    },
    {
      ...SAMPLE_PRODUCTS[1],
      id: 'p-nocost',
      costPrice: undefined,
      stockQuantity: 0, // out of stock
      inStock: false,
      active: true,
    },
  ];

  const orders: B2BOrder[] = [
    {
      ...SAMPLE_ORDERS[0],
      id: 'a1',
      status: 'delivered',
      paymentMethod: 'cod',
      grandTotal: 250,
      createdAt: '2026-12-30T08:00:00.000Z', // Today in Riyadh
      items: [
        {
          ...SAMPLE_ORDERS[0].items[0],
          productId: 'p-cost',
          quantity: 2,
          unitPrice: 100,
          lineTotal: 200,
        },
        {
          ...SAMPLE_ORDERS[0].items[1],
          productId: 'p-nocost',
          quantity: 1,
          unitPrice: 50,
          lineTotal: 50,
        },
      ],
    },
    {
      ...SAMPLE_ORDERS[0],
      id: 'a2',
      status: 'new',
      paymentMethod: 'monthly_tab',
      grandTotal: 300,
      createdAt: '2026-12-29T08:00:00.000Z', // Yesterday
      items: [
        {
          ...SAMPLE_ORDERS[0].items[0],
          productId: 'p-cost',
          quantity: 3,
          unitPrice: 100,
          lineTotal: 300,
        },
      ],
    },
    // Cancelled order excluded
    {
      ...SAMPLE_ORDERS[0],
      id: 'a3',
      status: 'cancelled',
      paymentMethod: 'bank_transfer',
      grandTotal: 999,
      createdAt: '2026-12-30T09:00:00.000Z',
      items: [],
    },
  ];

  const summary = computeAdminAnalytics(orders, products, now);
  assert.equal(summary.todayOrdersCount, 1);
  assert.equal(summary.todayRevenue, 250);
  assert.equal(summary.todayEstimatedProfit, 100); // 200 - (50*2)
  assert.equal(summary.todayMarginPercent, 50); // 100 / 200 known-cost revenue
  assert.equal(summary.totalOrdersCount, 2);
  assert.equal(summary.cancelledOrdersCount, 1);
  assert.equal(summary.totalRevenue, 550);
  assert.equal(summary.totalEstimatedProfit, 250); // (200-100) + (300-150)
  assert.equal(summary.costCoveragePercent, 91); // 500 / 550
  assert.equal(summary.productsMissingCostCount, 1);
  assert.equal(summary.lowStockCount, 1);
  assert.equal(summary.outOfStockCount, 1);
  assert.equal(summary.last7Days.length, 7);
  assert.equal(summary.topProducts[0].productId, 'p-cost');
  assert.equal(summary.paymentBreakdown.find((p) => p.method === 'monthly_tab')?.revenue, 300);
});

test('VIP discountPercent clamps safely, applies to totals and delivery threshold, and survives adjustments', () => {
  assert.equal(sanitizeDiscountPercent(-5), 0);
  assert.equal(sanitizeDiscountPercent(12.34), 12.3);
  assert.equal(sanitizeDiscountPercent(80), 50);

  const product: WholesaleProduct = {
    ...SAMPLE_PRODUCTS[0],
    id: 'vip-item',
    price: 100,
    salePrice: undefined,
    bulkTiers: undefined,
    moq: 1,
    stockQuantity: 100,
    inStock: true,
    active: true,
  };
  const cfg = {
    ...DEFAULT_STORE_CONFIG,
    zatcaComplianceType: 'phase_1' as const,
    pricesIncludeVat: false,
    vatRate: 0.15,
    freeDeliveryThreshold: 500,
    deliveryFee: 25,
  };

  // Subtotal 500 with 10% VIP discount -> discounted 450 (< 500 threshold, so 25 delivery fee applies)
  // preVatTotal = 450 + 25 = 475, VAT 15% = 71.25, grandTotal = 546.25
  const calc = calculateAuthoritativeOrder([{ productId: 'vip-item', quantity: 5 }], [product], cfg, {
    discountPercent: 10,
  });
  assert.equal(calc.valid, true);
  assert.equal(calc.subtotal, 500);
  assert.equal(calc.discountPercent, 10);
  assert.equal(calc.discountAmount, 50);
  assert.equal(calc.deliveryFee, 25);
  assert.equal(calc.vatAmount, 71.25);
  assert.equal(calc.grandTotal, 546.25);

  const order: B2BOrder = {
    ...SAMPLE_ORDERS[0],
    items: calc.items,
    subtotal: calc.subtotal,
    discountPercent: calc.discountPercent,
    discountAmount: calc.discountAmount,
    deliveryFee: calc.deliveryFee,
    vatAmount: calc.vatAmount,
    grandTotal: calc.grandTotal,
  };

  // Adjust quantity from 5 -> 6 (subtotal 600, 10% off = 60, discounted = 540 >= 500 free delivery)
  const adjusted = recalculateAdjustedOrder(order, [{ productId: 'vip-item', quantity: 6 }], cfg, 'Added 1');
  assert.equal(adjusted.valid, true);
  assert.equal(adjusted.updatedOrder?.discountPercent, 10);
  assert.equal(adjusted.updatedOrder?.discountAmount, 60);
  assert.equal(adjusted.updatedOrder?.deliveryFee, 0);
  assert.equal(adjusted.updatedOrder?.vatAmount, 81);
  assert.equal(adjusted.updatedOrder?.grandTotal, 621);
});

test('buildInvoiceWhatsAppMessage formats shareable Arabic and English invoice summaries with discount and URL', () => {
  const order: B2BOrder = {
    ...SAMPLE_ORDERS[0],
    orderNumber: 'TW-261230-777',
    subtotal: 200,
    discountPercent: 5,
    discountAmount: 10,
    deliveryFee: 0,
    vatAmount: 28.5,
    grandTotal: 218.5,
  };
  const invoiceUrl = 'https://tawrida.example/?invoice=TW-261230-777';

  const arMsg = buildInvoiceWhatsAppMessage(order, DEFAULT_STORE_CONFIG, invoiceUrl, 'ar');
  assert.ok(arMsg.includes('TW-261230-777'));
  assert.ok(arMsg.includes('خصم VIP (5%): -10.00 ر.س'));
  assert.ok(arMsg.includes('218.50 ر.س'));
  assert.ok(arMsg.includes(invoiceUrl));

  const enMsg = buildInvoiceWhatsAppMessage(order, DEFAULT_STORE_CONFIG, invoiceUrl, 'en');
  assert.ok(enMsg.includes('Invoice #TW-261230-777'));
  assert.ok(enMsg.includes('VIP Discount (5%): -10.00 SAR'));
  assert.ok(enMsg.includes('Total Due: 218.50 SAR'));
  assert.ok(enMsg.includes(invoiceUrl));
});

test('findInactiveRegularRestaurants excludes today orders and cancelled blockers, ranks VIPs first', () => {
  const mkOrder = (
    id: string,
    phone: string,
    name: string,
    batchDate: string,
    status: B2BOrder['status'] = 'delivered'
  ): B2BOrder => ({
    ...SAMPLE_ORDERS[0],
    id,
    orderNumber: id,
    contactPhone: phone,
    restaurantName: name,
    cutoffBatchDate: batchDate,
    status,
    createdAt: `${batchDate}T04:00:00.000Z`,
  });

  const orders: B2BOrder[] = [
    // Already ordered for target batch 2026-12-30 -> MUST be excluded
    mkOrder('today-1', '0550001111', 'مطعم اليوم', '2026-12-30', 'new'),
    // Regular customer who ordered 2 days ago (2 orders) -> MUST be included
    mkOrder('reg-1', '0550002222', 'مطعم الشام', '2026-12-27'),
    mkOrder('reg-2', '+966550002222', 'مطعم الشام', '2026-12-28'),
    // Regular customer with cancelled order today -> still needs reminder!
    mkOrder('canc-1', '0550003333', 'مطبخ الخير', '2026-12-26', 'delivered'),
    mkOrder('canc-2', '0550003333', 'مطبخ الخير', '2026-12-30', 'cancelled'),
    // Stale non-VIP customer (> 45 days ago) -> excluded
    mkOrder('old-1', '0550004444', 'مطعم قديم', '2026-10-01', 'delivered'),
  ];

  const creditAccounts: CreditAccount[] = [
    {
      id: 'vip-1',
      restaurantName: 'مطعم النخبة VIP',
      contactPhone: '0550009999',
      normalizedPhone: '966550009999',
      creditLimit: 10000,
      currentBalance: 0,
      active: true,
      vipToken: 'tok-vip-1',
      ledger: [],
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    },
  ];

  const result = findInactiveRegularRestaurants({
    orders,
    creditAccounts,
    targetBatchDate: '2026-12-30',
  });

  // Expected order: VIP first, then highest order count (مطعم الشام = 2), then مطبخ الخير = 1
  assert.deepEqual(
    result.map((r) => r.normalizedPhone),
    ['966550009999', '966550002222', '966550003333']
  );
  assert.equal(result[0].isVip, true);
  assert.equal(result[0].daysSinceLastOrder, null);
  assert.equal(result[1].orderCount, 2);
  assert.equal(result[1].daysSinceLastOrder, 2);
  assert.equal(result[2].daysSinceLastOrder, 4);

  const waAr = buildOrderReminderWhatsAppUrl({
    phone: '0550002222',
    restaurantName: 'مطعم الشام',
    config: DEFAULT_STORE_CONFIG,
    storeUrl: 'https://tawrida.example/',
    lang: 'ar',
  });
  assert.ok(waAr.startsWith('https://wa.me/966550002222?text='));
  assert.ok(decodeURIComponent(waAr).includes('مطعم الشام'));
  assert.ok(decodeURIComponent(waAr).includes('https://tawrida.example/'));
});

test('shopperI18n supports all 5 kitchen staff languages with valid RTL/LTR direction and status labels', () => {
  assert.equal(SHOPPER_LANGUAGES.length, 5);
  assert.equal(isShopperLang('ur'), true);
  assert.equal(isShopperLang('hi'), true);
  assert.equal(isShopperLang('bn'), true);
  assert.equal(isShopperLang('fr'), false);

  assert.equal(getShopperLangMeta('ar').dir, 'rtl');
  assert.equal(getShopperLangMeta('ur').dir, 'rtl');
  assert.equal(getShopperLangMeta('en').dir, 'ltr');
  assert.equal(getShopperLangMeta('hi').dir, 'ltr');
  assert.equal(getShopperLangMeta('bn').dir, 'ltr');

  for (const meta of SHOPPER_LANGUAGES) {
    const copy = getShopperCopy(meta.code);
    assert.ok(copy.storeTitle.trim().length > 0);
    assert.ok(copy.orderNow.trim().length > 0);
    assert.ok(copy.searchPlaceholder.trim().length > 0);
    assert.ok(copy.onlyLeft(3).includes('3'));
    assert.ok(copy.statusLabels.new.trim().length > 0);
    assert.ok(copy.statusLabels.preparing.trim().length > 0);
    assert.ok(copy.statusLabels.out_for_delivery.trim().length > 0);
    assert.ok(copy.statusLabels.delivered.trim().length > 0);
    assert.ok(copy.statusLabels.cancelled.trim().length > 0);
    // Cutoff Banner, Cart Drawer & Paste Modal strings
    assert.ok(copy.storePausedFallback.trim().length > 0);
    assert.ok(copy.cutoffBeforeLabel(2, 15, '06:00').includes('2'));
    assert.ok(copy.cutoffAfterLabel('2026-12-31', '06:00').includes('2026-12-31'));
    assert.ok(copy.cartTitle.trim().length > 0);
    assert.ok(copy.freeDeliveryRemaining('50').includes('50'));
    assert.ok(copy.vipDiscountLabel(10).includes('10'));
    assert.ok(copy.cartCheckoutCta.trim().length > 0);
    assert.ok(copy.pasteTitle.trim().length > 0);
    assert.ok(copy.matchedSummary(3, 5).includes('3'));
    assert.ok(copy.needsPickSummary(2).includes('2'));
    assert.ok(copy.addItemsToCartBtn(4).includes('4'));
  }
});

test('computeBulkPriceChanges filters by category, rounds accurately, clamps percentage, and enforces 0.5 SAR floor', () => {
  // 0% yields no changes
  assert.deepEqual(
    computeBulkPriceChanges(SAMPLE_PRODUCTS, { category: 'all', percentDelta: 0, rounding: 'integer' }),
    []
  );

  // Produce +10% rounded to integer: 34 -> 37, 16 -> 18
  const produceUp = computeBulkPriceChanges(SAMPLE_PRODUCTS, {
    category: 'produce',
    percentDelta: 10,
    rounding: 'integer',
  });
  assert.equal(produceUp.length, 2);
  assert.equal(produceUp[0].productId, 'tw-prd-001');
  assert.equal(produceUp[0].newPrice, 37);
  assert.equal(produceUp[1].productId, 'tw-prd-012');
  assert.equal(produceUp[1].newPrice, 18);

  // Cleaning -5% rounded to nearest 0.5: 115 * 0.95 = 109.25 -> 109.5
  const cleaningHalf = computeBulkPriceChanges(SAMPLE_PRODUCTS, {
    category: 'cleaning',
    percentDelta: -5,
    rounding: 'half',
  });
  assert.equal(cleaningHalf.length, 1);
  assert.equal(cleaningHalf[0].newPrice, 109.5);

  // Decimal rounding + clamping to [-50, 100] + 0.5 SAR floor
  const tinyProduct: WholesaleProduct = { ...SAMPLE_PRODUCTS[0], id: 'tiny', price: 0.8 };
  const clampedDown = computeBulkPriceChanges([tinyProduct], {
    category: 'all',
    percentDelta: -90, // clamped to -50% -> 0.4 -> floored to 0.5
    rounding: 'decimal',
  });
  assert.equal(clampedDown.length, 1);
  assert.equal(clampedDown[0].newPrice, 0.5);

  const clampedUp = computeBulkPriceChanges([tinyProduct], {
    category: 'all',
    percentDelta: 250, // clamped to +100% -> 1.6
    rounding: 'decimal',
  });
  assert.equal(clampedUp.length, 1);
  assert.equal(clampedUp[0].newPrice, 1.6);
});

test('computeBatchMarketProfit computes spend, profit, margin %, and catalog fallbacks accurately', () => {
  const batch = aggregateMorningBatch(SAMPLE_ORDERS, { includeStatuses: ['new', 'preparing'] });
  // Empty cost maps yield null margin and 0 spend
  const empty = computeBatchMarketProfit(batch, {}, {});
  assert.equal(empty.totalMarketSpend, 0);
  assert.equal(empty.marginPercent, null);
  assert.equal(empty.pricedSkuCount, 0);
  assert.ok(empty.totalBatchRevenue > 0);

  // Mixed actual cost (with Arabic digits) + catalog fallback + unpriced SKU
  const first = batch[0];
  const second = batch[1];
  const mixed = computeBatchMarketProfit(
    batch,
    { [first.productId]: '٢٠' }, // 20 SAR per unit
    second ? { [second.productId]: 50 } : {}
  );
  const expectedFirstSpend = Math.round(20 * first.totalQuantity * 100) / 100;
  const expectedSecondSpend = second ? Math.round(50 * second.totalQuantity * 100) / 100 : 0;
  assert.equal(mixed.totalMarketSpend, Math.round((expectedFirstSpend + expectedSecondSpend) * 100) / 100);
  assert.equal(mixed.pricedSkuCount, second ? 2 : 1);
  assert.equal(mixed.marginPercent !== null, true);

  // Negative profit margin when actual market cost exceeds revenue
  const loss = computeBatchMarketProfit([first], { [first.productId]: 999 }, {});
  assert.ok(loss.estimatedProfit < 0);
  assert.ok(loss.marginPercent !== null && loss.marginPercent < 0);
});

test('isValidDriverPin enforces 4-6 digits and normalizes Arabic-Indic digits', () => {
  assert.equal(isValidDriverPin('1234'), true);
  assert.equal(isValidDriverPin('123456'), true);
  assert.equal(isValidDriverPin('٤٨٢٩'), true);
  assert.equal(isValidDriverPin('123'), false);
  assert.equal(isValidDriverPin('1234567'), false);
  assert.equal(isValidDriverPin('12ab'), false);
  assert.equal(isValidDriverPin(''), false);
});

test('dynamic QR URL helpers resolve public domain, detect dev hosts, and build target URLs', () => {
  assert.equal(
    resolvePublicBaseUrl({ publicStoreUrl: 'tawrida.sa/' }, 'http://localhost:3000'),
    'https://tawrida.sa'
  );
  assert.equal(
    resolvePublicBaseUrl({ publicStoreUrl: 'https://shop.tawrida.sa///' }, 'http://localhost:3000'),
    'https://shop.tawrida.sa'
  );
  assert.equal(
    resolvePublicBaseUrl({ publicStoreUrl: 'not a valid url' }, 'https://fallback.example/'),
    'https://fallback.example'
  );

  assert.equal(isDevOrLocalUrl('http://localhost:3000/'), true);
  assert.equal(
    isDevOrLocalUrl('https://ais-dev-abc123.europe-west2.run.app/'),
    true
  );
  assert.equal(
    isDevOrLocalUrl('https://ais-pre-abc123.europe-west2.run.app/'),
    false
  );
  assert.equal(isDevOrLocalUrl('https://tawrida.sa/'), false);

  assert.equal(
    buildStoreQrUrl({ baseUrl: 'https://tawrida.sa/', mode: 'storefront' }),
    'https://tawrida.sa/'
  );
  assert.equal(
    buildStoreQrUrl({ baseUrl: 'https://tawrida.sa', mode: 'category', categoryId: 'produce' }),
    'https://tawrida.sa/?category=produce'
  );
  assert.equal(
    buildStoreQrUrl({ baseUrl: 'https://tawrida.sa', mode: 'vip', vipToken: 'tok_abc 123' }),
    'https://tawrida.sa/?vip=tok_abc%20123'
  );
  assert.equal(
    buildStoreQrUrl({ baseUrl: 'https://tawrida.sa', mode: 'custom', customUrl: 'promo.tawrida.sa' }),
    'https://promo.tawrida.sa'
  );

  const cats = getPosterCategoryLabels(
    {
      customCategories: [
        { id: 'spices', ar: 'بهارات', en: 'Spices' },
        { id: 'dairy', ar: 'ألبان', en: 'Dairy' },
      ],
    },
    6
  );
  assert.equal(cats.length, 5);
  assert.equal(cats[3].ar, 'بهارات');
});

test('isMissingProductImageUrl and getAdminOrderAttentionCounts work accurately', () => {
  assert.equal(isMissingProductImageUrl(''), true);
  assert.equal(isMissingProductImageUrl('   '), true);
  assert.equal(isMissingProductImageUrl('ftp://example.com/a.jpg'), true);
  assert.equal(isMissingProductImageUrl('not-a-url'), true);
  assert.equal(isMissingProductImageUrl('/images/catalog/fresh-vegetables.jpg'), false);
  assert.equal(isMissingProductImageUrl('https://example.com/a.jpg'), false);
  assert.equal(isMissingProductImageUrl('data:image/png;base64,abc'), false);

  const sample: B2BOrder[] = [
    { ...SAMPLE_ORDERS[0], id: 'a1', status: 'new' },
    {
      ...SAMPLE_ORDERS[0],
      id: 'a2',
      status: 'delivered',
      deliveryClaim: {
        status: 'open',
        reason: 'missing',
        note: '1 crate missing',
        reportedAt: '2026-12-30T06:00:00Z',
      },
    },
    {
      ...SAMPLE_ORDERS[0],
      id: 'a3',
      status: 'preparing',
      paymentMethod: 'bank_transfer',
      paymentStatus: 'unpaid',
      bankReceiptUrl: '/uploads/receipt.jpg',
    },
    {
      ...SAMPLE_ORDERS[0],
      id: 'a4',
      status: 'cancelled',
      paymentMethod: 'bank_transfer',
      paymentStatus: 'unpaid',
      bankReceiptUrl: '/uploads/receipt2.jpg',
    },
  ];
  const counts = getAdminOrderAttentionCounts(sample);
  assert.equal(counts.newOrders, 1);
  assert.equal(counts.openClaims, 1);
  assert.equal(counts.pendingReceipts, 1);
  assert.equal(counts.totalAttention, 3);
});

test('buildDriverArrivingWhatsAppUrl creates valid localized ETA alerts and rejects invalid phones', () => {
  const order = {
    contactPhone: '0551234567',
    restaurantName: 'Al-Nakheel Grill',
    orderNumber: 'TW-1009',
    paymentMethod: 'cod' as const,
    paymentStatus: 'unpaid' as const,
    grandTotal: 425.5,
  };

  const urlAr = buildDriverArrivingWhatsAppUrl(order, DEFAULT_STORE_CONFIG, 'ar', 10);
  assert.ok(urlAr && urlAr.startsWith('https://wa.me/966551234567?text='));
  const decodedAr = decodeURIComponent(urlAr!);
  assert.ok(decodedAr.includes('TW-1009'));
  assert.ok(decodedAr.includes('10'));
  assert.ok(decodedAr.includes('425.50'));

  const urlEn = buildDriverArrivingWhatsAppUrl(
    { ...order, paymentStatus: 'paid' },
    DEFAULT_STORE_CONFIG,
    'en',
    10
  );
  assert.ok(urlEn);
  const decodedEn = decodeURIComponent(urlEn!);
  assert.ok(decodedEn.includes('10 minutes'));
  assert.ok(decodedEn.includes('TW-1009'));
  assert.ok(!decodedEn.includes('cash/card ready'));

  assert.equal(
    buildDriverArrivingWhatsAppUrl({ ...order, contactPhone: '123' }, DEFAULT_STORE_CONFIG, 'ar'),
    null
  );
});

test('getDailyMarketDeals ranks real in-stock sales, bulk tiers, and featured items without fabricating discounts', () => {
  const base = SAMPLE_PRODUCTS[0];
  const products: WholesaleProduct[] = [
    { ...base, id: 'd-sale-small', sku: 'S1', price: 100, salePrice: 90, inStock: true, stockQuantity: 5, active: true },
    { ...base, id: 'd-sale-big', sku: 'S2', price: 100, salePrice: 70, inStock: true, stockQuantity: 5, active: true },
    { ...base, id: 'd-sale-oos', sku: 'S3', price: 100, salePrice: 50, inStock: false, stockQuantity: 0, active: true },
    {
      ...base,
      id: 'd-bulk',
      sku: 'B1',
      price: 100,
      salePrice: undefined,
      bulkTiers: [{ minQty: 5, unitPrice: 80 }],
      inStock: true,
      stockQuantity: 10,
      active: true,
    },
    {
      ...base,
      id: 'd-feat',
      sku: 'F1',
      price: 100,
      salePrice: undefined,
      bulkTiers: undefined,
      featured: true,
      inStock: true,
      stockQuantity: 10,
      active: true,
    },
    {
      ...base,
      id: 'd-plain',
      sku: 'P1',
      price: 100,
      salePrice: undefined,
      bulkTiers: undefined,
      featured: false,
      inStock: true,
      stockQuantity: 10,
      active: true,
    },
  ];

  const deals = getDailyMarketDeals(products, 10);
  assert.deepEqual(
    deals.map((d) => `${d.product.id}:${d.kind}:${d.discountPercent}`),
    ['d-sale-big:sale:30', 'd-sale-small:sale:10', 'd-bulk:bulk:20', 'd-feat:featured:0']
  );

  // Returns empty array when no real deal/bulk/featured items exist
  assert.deepEqual(getDailyMarketDeals([products[5]], 10), []);
});

test('shopperI18n provides complete 5-language copy and script-matched price formatting', () => {
  for (const langMeta of SHOPPER_LANGUAGES) {
    const copy = getShopperCopy(langMeta.code);
    assert.ok(copy.dealsTitle.trim().length > 0, `dealsTitle missing for ${langMeta.code}`);
    assert.ok(copy.kitchenHubTitle.trim().length > 0, `kitchenHubTitle missing for ${langMeta.code}`);
    assert.ok(copy.checkoutSubtitle.trim().length > 0, `checkoutSubtitle missing for ${langMeta.code}`);
    assert.ok(copy.claimFormTitle.trim().length > 0, `claimFormTitle missing for ${langMeta.code}`);
    assert.ok(copy.receiptOptionalTitle.trim().length > 0, `receiptOptionalTitle missing for ${langMeta.code}`);
    assert.ok(copy.cutoffScheduleLine('9:00', '7:00').includes('9:00'));
    assert.ok(copy.bulkEntryTip.trim().length > 0);
  }

  assert.equal(formatShopperPrice(45, 'ar'), '45 ر.س');
  assert.equal(formatShopperPrice(45.5, 'ur'), '45.50 ر.س');
  assert.equal(formatShopperPrice(45, 'en'), 'SAR 45');
  assert.equal(formatShopperPrice(45.5, 'hi'), 'SAR 45.50');
  assert.equal(formatShopperPrice(45.5, 'bn'), 'SAR 45.50');
});
