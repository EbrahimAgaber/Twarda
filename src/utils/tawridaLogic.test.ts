import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import type { B2BOrder, WholesaleProduct } from '../types/tawrida';
import {
  aggregateMorningBatch,
  buildDriverDeliverySummary,
  buildDriverOnTheWayWhatsAppUrl,
  buildGoogleMapsDirectionsUrl,
  buildTawridaWhatsAppMessage,
  calculateAuthoritativeOrder,
  calculateProfitMargin,
  evaluateCutoffStatus,
  exportMorningBatchCsv,
  filterIndexedProducts,
  findDuplicateProducts,
  formatBulkTiersString,
  getAllCategories,
  getEffectivePrice,
  indexWholesaleProducts,
  normalizePhoneKey,
  paginateItems,
  parseBulkTiersString,
  parseTawridaCatalogCsv,
  recalculateAdjustedOrder,
  slugifyCategoryId,
} from './tawridaLogic';
import {
  buildKitchenSheetEntries,
  classifyProduceAisle,
  computeRestaurantOrderHistory,
  parseAndMatchQuickList,
  sortCatalogProductsForKitchen,
} from './kitchenListLogic';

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

