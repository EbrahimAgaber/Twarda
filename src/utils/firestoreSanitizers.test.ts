import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriverStopDoc,
  buildInvoiceShareUrl,
  buildKitchenPantryShareUrl,
  buildKitchenPantryWhatsAppUrl,
  buildPublicKitchenPantryDoc,
  buildPublicOrderStatusDoc,
  buildPublicVipLinkDoc,
  detectDriverOrderPatch,
  driverStopToOrderView,
  generateSecureToken,
  hashDriverRunKey,
  hashPhoneForPantry,
  mergeOrderWithPublicStatus,
  planCreditOrderReconciliations,
  resolveCategoryFallbackImage,
  resolveSafeProductImageUrl,
  sanitizeCreditAccountForFirestore,
  sanitizeProductForFirestore,
  sanitizeStoreConfigForFirestore,
} from './firestoreSanitizers';
import {
  buildKitchenSheetEntries,
  filterKitchenSheetEntries,
  mergeCartIntoPinnedList,
  planKitchenFillEntries,
  updateSinglePinnedUsualQty,
} from './kitchenListLogic';
import type { B2BOrder, CreditAccount, WholesaleProduct } from '../types/tawrida';

test('sanitizeStoreConfigForFirestore strips legacy loyalty/unit fields and preserves publicStoreUrl', () => {
  const dirty = {
    storeNameAr: 'توريدة العلا',
    storeNameEn: 'Tawrida AlUla',
    cutoffTime: '03:00',
    deliveryTime: '12:00',
    bannerNoticeAr: 'توصيل صباحي',
    bannerNoticeEn: 'Morning run',
    whatsappNumber: '966533174895',
    supportPhone: '966533174895',
    cityAr: 'العلا',
    cityEn: 'ALUAL',
    vatNumber: '311282430700003',
    commercialRegister: '1010101010',
    zatcaComplianceType: 'phase_1' as const,
    pricesIncludeVat: true,
    vatRate: 0.15,
    bankName: 'مصرف الراجحي',
    bankIban: 'SA7380205766053222121016',
    bankAccountHolder: 'شركة البصمة السادسة',
    freeDeliveryThreshold: 300,
    deliveryFee: 5,
    isAcceptingOrders: true,
    closedMessageAr: '',
    closedMessageEn: '',
    publicStoreUrl: 'https://tawrida-alula.web.app',
    // Legacy fields from live Firestore doc that previously caused PERMISSION_DENIED:
    loyaltyEnabled: true,
    loyaltyDiscountType: 'percent',
    loyaltyDiscountValue: 5,
    loyaltyExpiryDays: 30,
    loyaltyMinOrderTotal: 100,
    customUnits: [{ id: 'box', ar: 'صندوق' }],
    updatedAt: '2026-12-31T05:00:00.000Z',
  };

  const cleaned = sanitizeStoreConfigForFirestore(dirty) as unknown as Record<string, unknown>;
  assert.equal(cleaned.cityAr, 'العلا');
  assert.equal(cleaned.publicStoreUrl, 'https://tawrida-alula.web.app');
  assert.equal('loyaltyEnabled' in cleaned, false);
  assert.equal('loyaltyDiscountType' in cleaned, false);
  assert.equal('customUnits' in cleaned, false);
  assert.equal(cleaned.deliveryFee, 5);
});

test('sanitizeStoreConfigForFirestore omits empty publicStoreUrl and repairs invalid HH:mm', () => {
  const cleaned = sanitizeStoreConfigForFirestore({
    storeNameAr: 'توريدة',
    storeNameEn: 'Tawrida',
    cutoffTime: '99:99',
    deliveryTime: 'bad',
    publicStoreUrl: '   ',
  });
  assert.equal(cleaned.cutoffTime, '22:00');
  assert.equal(cleaned.deliveryTime, '07:00');
  assert.equal('publicStoreUrl' in cleaned, false);
});

test('sanitizeProductForFirestore splits costPrice out of public product doc and preserves data URLs', () => {
  const product: WholesaleProduct = {
    id: 'prod_carrot_1',
    sku: 'CAR-001',
    nameAr: 'جزر طازج',
    nameEn: 'Fresh Carrots',
    category: 'produce',
    unit: 'crate',
    unitLabelAr: 'صندوق',
    unitLabelEn: 'Crate',
    packSpecsAr: '10 كيلو',
    packSpecsEn: '10 kg',
    price: 45,
    salePrice: 40,
    costPrice: 30,
    moq: 1,
    stockQuantity: 25,
    inStock: true,
    active: true,
    imageUrl: 'data:image/webp;base64,' + 'A'.repeat(2500),
    updatedAt: '2026-12-31T05:00:00.000Z',
  };

  const { publicDoc, secretDoc } = sanitizeProductForFirestore(product);
  assert.equal('costPrice' in (publicDoc as unknown as Record<string, unknown>), false);
  assert.equal(publicDoc.imageUrl.length, 'data:image/webp;base64,'.length + 2500);
  assert.deepEqual(secretDoc, {
    id: 'prod_carrot_1',
    costPrice: 30,
    updatedAt: '2026-12-31T05:00:00.000Z',
  });
});

test('buildPublicOrderStatusDoc strips all customer PII fields', () => {
  const order: B2BOrder = {
    id: 'ord_123',
    orderNumber: 'TW-261231-1001',
    trackingToken: 'trk_abcdef0123456789abcdef0123456789',
    restaurantName: 'مطعم النخيل',
    contactPhone: '0551234567',
    deliveryAddress: 'شارع الملك عبدالعزيز، العلا',
    gpsUrl: 'https://maps.google.com/?q=26.6,37.9',
    deliveryNote: 'الباب الخلفي',
    paymentMethod: 'bank_transfer',
    paymentStatus: 'unpaid',
    status: 'new',
    items: [
      {
        productId: 'prod_1',
        sku: 'SKU-1',
        nameAr: 'طماطم',
        nameEn: 'Tomato',
        category: 'produce',
        unit: 'crate',
        unitLabelAr: 'صندوق',
        unitLabelEn: 'Crate',
        packSpecsAr: '5 كيلو',
        unitPrice: 20,
        quantity: 2,
        lineTotal: 40,
        imageUrl: '/images/catalog/fresh-vegetables.jpg',
      },
    ],
    itemsSummary: '2 صندوق طماطم',
    subtotal: 40,
    deliveryFee: 5,
    vatAmount: 0,
    grandTotal: 45,
    cutoffBatchDate: '2026-12-31',
    creditAccountId: 'cred_secret',
    bankSenderName: 'محمد أحمد',
    createdAt: '2026-12-31T05:00:00.000Z',
    updatedAt: '2026-12-31T05:00:00.000Z',
  };

  const pub = buildPublicOrderStatusDoc(order) as unknown as Record<string, unknown>;
  assert.equal(pub.orderNumber, 'TW-261231-1001');
  assert.equal(pub.trackingToken, 'trk_abcdef0123456789abcdef0123456789');
  assert.equal('contactPhone' in pub, false);
  assert.equal('deliveryAddress' in pub, false);
  assert.equal('gpsUrl' in pub, false);
  assert.equal('bankSenderName' in pub, false);
  assert.equal('creditAccountId' in pub, false);
});

test('mergeOrderWithPublicStatus merges customer receipts & open claims without reverting admin-resolved claims', () => {
  const baseOrder: B2BOrder = {
    id: 'ord_1',
    orderNumber: 'TW-261231-1002',
    trackingToken: 'trk_1234567890abcdef1234567890abcdef',
    restaurantName: 'مطعم العلا',
    contactPhone: '0551112222',
    deliveryAddress: 'حي العزيزية',
    paymentMethod: 'bank_transfer',
    paymentStatus: 'unpaid',
    status: 'delivered',
    items: [],
    itemsSummary: '',
    subtotal: 100,
    deliveryFee: 0,
    vatAmount: 0,
    grandTotal: 100,
    cutoffBatchDate: '2026-12-31',
    createdAt: '2026-12-31T05:00:00.000Z',
    updatedAt: '2026-12-31T05:00:00.000Z',
  };

  const pub = buildPublicOrderStatusDoc({
    ...baseOrder,
    bankReceiptUrl: 'data:image/webp;base64,RECEIPT',
    bankReceiptUploadedAt: '2026-12-31T06:00:00.000Z',
    deliveryClaim: {
      status: 'open',
      reason: 'missing',
      note: 'نقص صندوق خيار',
      reportedAt: '2026-12-31T07:00:00.000Z',
    },
  });

  const merged = mergeOrderWithPublicStatus(baseOrder, pub);
  assert.equal(merged.bankReceiptUrl, 'data:image/webp;base64,RECEIPT');
  assert.equal(merged.deliveryClaim?.status, 'open');
  assert.equal(merged.deliveryClaim?.note, 'نقص صندوق خيار');

  // If admin already resolved the claim on /orders, do NOT revert it back to open
  const resolvedOrder: B2BOrder = {
    ...baseOrder,
    deliveryClaim: {
      status: 'resolved',
      reason: 'missing',
      note: 'نقص صندوق خيار',
      reportedAt: '2026-12-31T07:00:00.000Z',
      resolvedAt: '2026-12-31T08:00:00.000Z',
      resolutionNote: 'تم التعويض',
    },
  };
  const mergedResolved = mergeOrderWithPublicStatus(resolvedOrder, pub);
  assert.equal(mergedResolved.deliveryClaim?.status, 'resolved');
  assert.equal(mergedResolved.deliveryClaim?.resolutionNote, 'تم التعويض');
});

test('buildPublicVipLinkDoc excludes phone PII and computes remainingCredit accurately', () => {
  const acc: CreditAccount = {
    id: 'cred_vip1',
    restaurantName: 'مطعم الشيف',
    contactPhone: '0501234567',
    normalizedPhone: '966501234567',
    creditLimit: 5000,
    currentBalance: 1250.5,
    discountPercent: 7.5,
    active: true,
    vipToken: 'vip_0123456789abcdef01234567',
    notes: 'VIP contract',
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-31T05:00:00.000Z',
  };

  const cleanAcc = sanitizeCreditAccountForFirestore(acc);
  assert.equal(cleanAcc.discountPercent, 7.5);
  assert.equal(cleanAcc.normalizedPhone, '966501234567');

  const vip = buildPublicVipLinkDoc(acc) as unknown as Record<string, unknown>;
  assert.ok(vip);
  assert.equal(vip.remainingCredit, 3749.5);
  assert.equal(vip.discountPercent, 7.5);
  assert.equal('contactPhone' in vip, false);
  assert.equal('normalizedPhone' in vip, false);
  assert.equal('notes' in vip, false);
});

test('hashPhoneForPantry normalizes Saudi phone variants to identical 64-char SHA-256 hex', async () => {
  const h1 = await hashPhoneForPantry('0551234567');
  const h2 = await hashPhoneForPantry('+966 55 123 4567');
  const h3 = await hashPhoneForPantry('٠٥٥١٢٣٤٥٦٧');
  assert.equal(h1.length, 64);
  assert.equal(h1, h2);
  assert.equal(h2, h3);

  const pantry = buildPublicKitchenPantryDoc([
    { productId: 'p1', defaultQty: 3 },
    { productId: 'p1', defaultQty: 5 }, // deduplicated
  ]);
  assert.equal(pantry.items.length, 1);
  assert.equal(pantry.items[0].defaultQty, 3);
});

test('generateSecureToken and buildInvoiceShareUrl produce high-entropy tracking links', () => {
  const t1 = generateSecureToken('trk');
  const t2 = generateSecureToken('trk');
  assert.ok(t1.startsWith('trk_'));
  assert.ok(t1.length >= 36);
  assert.notEqual(t1, t2);

  const url = buildInvoiceShareUrl('https://tawrida.sa/', {
    orderNumber: 'TW-261231-9999',
    trackingToken: t1,
  });
  assert.equal(url, `https://tawrida.sa/?invoice=TW-261231-9999&t=${encodeURIComponent(t1)}`);
});

test('hashDriverRunKey derives deterministic 64-char SHA-256 hex and rejects weak inputs', async () => {
  const token = generateSecureToken('drv');
  const k1 = await hashDriverRunKey(token, '1234');
  const k2 = await hashDriverRunKey(`  ${token}  `, '1234');
  const k3 = await hashDriverRunKey(token, '4321');
  assert.equal(k1.length, 64);
  assert.match(k1, /^[0-9a-f]{64}$/);
  assert.equal(k1, k2);
  assert.notEqual(k1, k3);

  assert.equal(await hashDriverRunKey('short', '1234'), '');
  assert.equal(await hashDriverRunKey(token, '12'), '');
  assert.equal(await hashDriverRunKey(token, 'abcd'), '');
});

test('buildDriverStopDoc strips confidential financial fields and detectDriverOrderPatch enforces forward progress', () => {
  const order: B2BOrder = {
    id: 'ord_drv_1',
    orderNumber: 'TW-261231-2001',
    trackingToken: 'trk_abcdef0123456789abcdef0123456789',
    restaurantName: 'مطعم العلا المركزي',
    contactPhone: '0559876543',
    deliveryAddress: 'طريق الأمير عبدالمجيد، العلا',
    gpsUrl: 'https://maps.google.com/?q=26.61,37.92',
    deliveryNote: 'تسليم قبل 7 صباحاً',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    status: 'preparing',
    items: [
      {
        productId: 'p1',
        sku: 'GAR-1',
        nameAr: 'ثوم كرتون',
        nameEn: 'Garlic Carton',
        category: 'produce',
        unit: 'carton',
        unitLabelAr: 'كرتون',
        unitLabelEn: 'Carton',
        packSpecsAr: '10 كيلو',
        unitPrice: 80,
        quantity: 2,
        lineTotal: 160,
        imageUrl: '/images/catalog/fresh-vegetables.jpg',
      },
    ],
    itemsSummary: '2 كرتون ثوم',
    subtotal: 160,
    deliveryFee: 5,
    vatAmount: 0,
    grandTotal: 165,
    cutoffBatchDate: '2026-12-31',
    creditAccountId: 'cred_private',
    bankSenderName: 'خالد',
    bankReceiptUrl: 'data:image/webp;base64,SECRETRECEIPT',
    deliveryClaim: {
      status: 'open',
      reason: 'missing',
      note: 'نقص',
      reportedAt: '2026-12-31T05:30:00.000Z',
    },
    createdAt: '2026-12-31T04:00:00.000Z',
    updatedAt: '2026-12-31T04:00:00.000Z',
  };

  const stop = buildDriverStopDoc(order);
  const rawStop = stop as unknown as Record<string, unknown>;
  assert.equal('creditAccountId' in rawStop, false);
  assert.equal('bankSenderName' in rawStop, false);
  assert.equal('bankReceiptUrl' in rawStop, false);
  assert.equal('deliveryClaim' in rawStop, false);
  assert.equal(stop.contactPhone, '0559876543');

  const view = driverStopToOrderView(stop);
  assert.equal(view.orderNumber, 'TW-261231-2001');
  assert.equal(view.grandTotal, 165);

  // Driver advances status to delivered, marks COD paid, and uploads proof
  const driverUpdatedStop = {
    ...stop,
    status: 'delivered' as const,
    paymentStatus: 'paid' as const,
    deliveryProofUrl: 'data:image/jpeg;base64,PROOF123',
    deliveredAt: '2026-12-31T06:45:00.000Z',
    updatedAt: '2026-12-31T06:45:00.000Z',
  };
  const patch = detectDriverOrderPatch(order, driverUpdatedStop);
  assert.deepEqual(patch, {
    status: 'delivered',
    deliveredAt: '2026-12-31T06:45:00.000Z',
    paymentStatus: 'paid',
    deliveryProofUrl: 'data:image/jpeg;base64,PROOF123',
  });

  // Does not allow backwards status regression or COD payment tampering on non-COD orders
  const bankOrder: B2BOrder = { ...order, paymentMethod: 'bank_transfer', status: 'delivered' };
  const tamperedStop = {
    ...stop,
    paymentMethod: 'bank_transfer' as const,
    status: 'out_for_delivery' as const,
    paymentStatus: 'paid' as const,
    updatedAt: '2026-12-31T04:00:00.000Z',
  };
  assert.equal(detectDriverOrderPatch(bankOrder, tamperedStop), null);
});

test('planCreditOrderReconciliations accumulates multiple overnight monthly_tab orders sequentially without overwriting', () => {
  const account: CreditAccount = {
    id: 'cred_vip_multi',
    restaurantName: 'مطعم الواحة',
    contactPhone: '0550001111',
    normalizedPhone: '966550001111',
    creditLimit: 5000,
    currentBalance: 200,
    discountPercent: 5,
    active: true,
    vipToken: 'vip_0123456789abcdef01234567',
    ledger: [
      {
        id: 'led_ord_old',
        accountId: 'cred_vip_multi',
        type: 'charge',
        amount: 200,
        balanceAfter: 200,
        orderId: 'old',
        createdAt: '2026-12-30T10:00:00.000Z',
      },
    ],
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
  };

  const mkOrder = (
    id: string,
    orderNumber: string,
    grandTotal: number,
    createdAt: string,
    overrides: Partial<B2BOrder> = {}
  ): B2BOrder => ({
    id,
    orderNumber,
    restaurantName: 'مطعم الواحة',
    contactPhone: '0550001111',
    deliveryAddress: 'العلا',
    paymentMethod: 'monthly_tab',
    paymentStatus: 'on_tab',
    status: 'new',
    items: [],
    itemsSummary: '',
    subtotal: grandTotal,
    deliveryFee: 0,
    vatAmount: 0,
    grandTotal,
    cutoffBatchDate: '2026-12-31',
    creditAccountId: 'cred_vip_multi',
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  });

  const orders: B2BOrder[] = [
    // Out of chronological order intentionally to verify chronological sorting
    mkOrder('ord_2', 'TW-2', 350.5, '2026-12-31T02:00:00.000Z'),
    mkOrder('ord_1', 'TW-1', 149.5, '2026-12-31T01:00:00.000Z'),
    // Already charged order -> must be skipped
    mkOrder('old', 'TW-0', 200, '2026-12-30T10:00:00.000Z'),
    // Cancelled order -> must be skipped
    mkOrder('ord_cancel', 'TW-3', 999, '2026-12-31T02:30:00.000Z', { status: 'cancelled' }),
    // COD order -> must be skipped
    mkOrder('ord_cod', 'TW-4', 100, '2026-12-31T02:45:00.000Z', { paymentMethod: 'cod', paymentStatus: 'unpaid' }),
  ];

  const plans = planCreditOrderReconciliations(orders, [account], new Set(), '2026-12-31T06:00:00.000Z');
  assert.equal(plans.length, 1);
  assert.equal(plans[0].newEntries.length, 2);
  assert.equal(plans[0].newEntries[0].id, 'led_ord_ord_1');
  assert.equal(plans[0].newEntries[0].balanceAfter, 349.5);
  assert.equal(plans[0].newEntries[1].id, 'led_ord_ord_2');
  assert.equal(plans[0].newEntries[1].balanceAfter, 700);
  assert.equal(plans[0].account.currentBalance, 700);
  assert.equal(plans[0].account.ledger?.length, 3);
});

test('resolveSafeProductImageUrl replaces legacy /api/media/* and empty URLs with category fallbacks', () => {
  assert.equal(
    resolveSafeProductImageUrl('/api/media/tawrida_1651f9086af9a36d', 'produce'),
    '/images/catalog/fresh-vegetables.jpg'
  );
  assert.equal(
    resolveSafeProductImageUrl('', 'cleaning'),
    '/images/catalog/cleaning-supplies.jpg'
  );
  assert.equal(
    resolveCategoryFallbackImage('disposables'),
    '/images/catalog/takeaway-packaging.jpg'
  );
  assert.equal(
    resolveSafeProductImageUrl('data:image/webp;base64,ABC', 'produce'),
    'data:image/webp;base64,ABC'
  );
  assert.equal(
    resolveSafeProductImageUrl('https://cdn.example.com/tomato.webp', 'produce'),
    'https://cdn.example.com/tomato.webp'
  );
});

test('buildPublicKitchenPantryDoc preserves frequency tiers and builds PII-free chef share links', async () => {
  const pantry = buildPublicKitchenPantryDoc([
    { productId: 'p_onion', defaultQty: 3, orderFrequencyPercent: 85, orderCount: 12 },
    { productId: 'p_mint', defaultQty: 2, orderFrequencyPercent: 40 },
  ]);
  assert.equal(pantry.items.length, 2);
  assert.equal(pantry.items[0].orderFrequencyPercent, 85);
  assert.equal(pantry.items[0].orderCount, 12);

  const hash = await hashPhoneForPantry('0551234567');
  const shareUrl = buildKitchenPantryShareUrl('https://tawrida.sa/', hash);
  assert.equal(shareUrl, `https://tawrida.sa/?pantry=${hash}`);
  assert.equal(shareUrl.includes('0551234567'), false);
  assert.equal(buildKitchenPantryShareUrl('https://tawrida.sa', 'not-a-hash'), '');

  const wa = buildKitchenPantryWhatsAppUrl({
    phone: '0551234567',
    restaurantName: 'مطعم النخيل',
    storeNameAr: 'توريدة',
    shareUrl,
    lang: 'ar',
  });
  assert.ok(wa.startsWith('https://wa.me/966551234567?text='));
  assert.ok(decodeURIComponent(wa).includes(shareUrl));
});

test('planKitchenFillEntries fills in-stock items, caps stock shortages, and flags out-of-stock items', () => {
  const mkProd = (id: string, nameAr: string, price: number, stock: number, inStock = true): WholesaleProduct => ({
    id,
    sku: `SKU-${id}`,
    nameAr,
    nameEn: id,
    category: 'produce',
    unit: 'crate',
    unitLabelAr: 'صندوق',
    unitLabelEn: 'Crate',
    packSpecsAr: '5 كيلو',
    packSpecsEn: '5 kg',
    price,
    moq: 1,
    stockQuantity: stock,
    inStock,
    active: true,
    imageUrl: '/images/catalog/fresh-vegetables.jpg',
    updatedAt: '2026-12-31T05:00:00.000Z',
  });

  const tomato = mkProd('tomato', 'طماطم', 20, 10, true);
  const cucumber = mkProd('cucumber', 'خيار', 15, 2, true);
  const zucchini = mkProd('zucchini', 'كوسة', 18, 0, false);

  const report = planKitchenFillEntries(
    [
      { product: tomato, quantity: 3 },
      { product: cucumber, quantity: 5 },
      { product: zucchini, quantity: 2 },
    ],
    {}
  );

  assert.equal(report.filledCount, 2);
  assert.deepEqual(report.entriesToFill, [
    { productId: 'tomato', quantity: 3 },
    { productId: 'cucumber', quantity: 2 },
  ]);
  assert.equal(report.skippedOutOfStock.length, 1);
  assert.equal(report.skippedOutOfStock[0].id, 'zucchini');
  assert.equal(report.cappedItems.length, 1);
  assert.equal(report.cappedItems[0].capped, 2);
  assert.equal(report.estimatedSubtotal, 90);
});

test('mergeCartIntoPinnedList, updateSinglePinnedUsualQty, and filterKitchenSheetEntries work accurately', () => {
  const mkProd = (id: string, nameAr: string, nameEn: string): WholesaleProduct => ({
    id,
    sku: `SKU-${id}`,
    nameAr,
    nameEn,
    category: 'produce',
    unit: 'crate',
    unitLabelAr: 'صندوق',
    unitLabelEn: 'Crate',
    packSpecsAr: '5 كيلو',
    packSpecsEn: '5 kg',
    price: 20,
    moq: 1,
    stockQuantity: 20,
    inStock: true,
    active: true,
    imageUrl: '/images/catalog/fresh-vegetables.jpg',
    updatedAt: '2026-12-31T05:00:00.000Z',
  });

  const p1 = mkProd('p1', 'بصل أحمر', 'Red Onion');
  const p2 = mkProd('p2', 'طماطم بلدي', 'Local Tomato');
  const p3 = mkProd('p3', 'ليمون أصفر', 'Yellow Lemon');
  const prodMap = new Map([p1, p2, p3].map((p) => [p.id, p]));

  const merged = mergeCartIntoPinnedList(
    [
      { productId: 'p1', quantity: 4 },
      { productId: 'p3', quantity: 2 },
    ],
    [{ productId: 'p1', defaultQty: 1, orderFrequencyPercent: 80 }],
    prodMap
  );
  assert.equal(merged.length, 2);
  assert.equal(merged.find((x) => x.productId === 'p1')?.defaultQty, 4);
  assert.equal(merged.find((x) => x.productId === 'p1')?.orderFrequencyPercent, 80);

  const updated = updateSinglePinnedUsualQty('p2', 6, merged, 1);
  assert.equal(updated.find((x) => x.productId === 'p2')?.defaultQty, 6);

  const sheetEntries = buildKitchenSheetEntries({
    products: [p1, p2, p3],
    localPinned: updated,
  });
  const cartMap = { p1: 4 };

  assert.equal(
    filterKitchenSheetEntries(sheetEntries, { filterMode: 'in_cart', cartMap }).length,
    1
  );
  assert.equal(
    filterKitchenSheetEntries(sheetEntries, { filterMode: 'missing', cartMap }).length,
    2
  );
  assert.equal(
    filterKitchenSheetEntries(sheetEntries, { query: 'ليمون', filterMode: 'all', cartMap }).length,
    1
  );
});


