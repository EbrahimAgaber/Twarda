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
