import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDriverStopDoc,
  buildOrderDocForFirestore,
  computeUnreconciledMonthlyTabCharges,
  deriveDriverKey,
  derivePhoneHash,
  generateClientOrderIdAndNumber,
  generateSecureToken,
  sanitizeForFirestore,
} from './firebaseKeys';
import type { B2BOrder, CreditAccount } from '../types/tawrida';

test('derivePhoneHash normalizes Saudi phone formats to the same 64-char SHA-256 hex', async () => {
  const h1 = await derivePhoneHash('0551234567');
  const h2 = await derivePhoneHash('+966 55 123 4567');
  const h3 = await derivePhoneHash('٠٥٥١٢٣٤٥٦٧');
  assert.equal(h1.length, 64);
  assert.match(h1, /^[a-f0-9]{64}$/);
  assert.equal(h1, h2);
  assert.equal(h1, h3);
  assert.equal(await derivePhoneHash('123'), '');
});

test('deriveDriverKey combines token and normalized Arabic/Latin PIN deterministically', async () => {
  const k1 = await deriveDriverKey('tok_abc123', '4590');
  const k2 = await deriveDriverKey(' tok_abc123 ', '٤٥٩٠');
  const kWrong = await deriveDriverKey('tok_abc123', '4591');
  assert.equal(k1.length, 64);
  assert.equal(k1, k2);
  assert.notEqual(k1, kWrong);
});

test('generateClientOrderIdAndNumber and generateSecureToken produce Firestore-rule-safe IDs', () => {
  const { id, orderNumber } = generateClientOrderIdAndNumber(new Date('2026-12-31T08:00:00Z'));
  assert.match(id, /^ord_\d+_[a-z0-9]{6}$/);
  assert.match(orderNumber, /^TWR-20261231-[A-Z0-9]{6}$/);
  const tok = generateSecureToken(16);
  assert.match(tok, /^[a-f0-9]{32}$/);
});

test('sanitizeForFirestore and doc builders strip undefined fields and disallowed keys', () => {
  const cleaned = sanitizeForFirestore({ a: 1, b: undefined, nested: { x: 'ok', y: undefined } });
  assert.deepEqual(cleaned, { a: 1, nested: { x: 'ok' } });

  const order: B2BOrder = {
    id: 'ord_1',
    orderNumber: 'TWR-20261231-ABC123',
    restaurantName: 'Al Nakheel Grill',
    contactPhone: '0551234567',
    deliveryAddress: 'Riyadh Main St',
    gpsUrl: undefined,
    deliveryNote: '',
    paymentMethod: 'cod',
    paymentStatus: 'unpaid',
    status: 'new',
    items: [
      {
        productId: 'p1',
        sku: 'SKU1',
        nameAr: 'طماطم',
        nameEn: 'Tomatoes',
        category: 'produce',
        unit: 'crate',
        unitLabelAr: 'صندوق',
        unitLabelEn: 'Crate',
        packSpecsAr: '5 كجم',
        unitPrice: 20,
        quantity: 2,
        lineTotal: 40,
        imageUrl: '',
      },
    ],
    itemsSummary: 'طماطم × 2',
    subtotal: 40,
    deliveryFee: 0,
    vatAmount: 6,
    grandTotal: 46,
    cutoffBatchDate: '2026-12-31',
    createdAt: '2026-12-31T00:00:00.000Z',
    updatedAt: '2026-12-31T00:00:00.000Z',
  };

  const docObj = buildOrderDocForFirestore(order, 'a'.repeat(64));
  assert.equal('gpsUrl' in docObj, false);
  assert.equal(docObj.phoneHash, 'a'.repeat(64));

  const stopObj = buildDriverStopDoc(order, 'b'.repeat(64));
  assert.equal(stopObj.driverKey, 'b'.repeat(64));
  assert.equal('bankSenderName' in stopObj, false);
});

test('computeUnreconciledMonthlyTabCharges finds only missing non-cancelled tab charges idempotently', () => {
  const accounts: CreditAccount[] = [
    {
      id: 'acc_1',
      restaurantName: 'Al Nakheel',
      contactPhone: '0551234567',
      normalizedPhone: '966551234567',
      creditLimit: 5000,
      currentBalance: 100,
      active: true,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
      ledger: [
        {
          id: 'chg_ord_existing',
          accountId: 'acc_1',
          type: 'charge',
          amount: 100,
          balanceAfter: 100,
          orderId: 'ord_existing',
          createdAt: '2026-12-20T00:00:00.000Z',
        },
      ],
    },
  ];

  const baseOrder: B2BOrder = {
    id: 'ord_new_1',
    orderNumber: 'TWR-20261231-111111',
    restaurantName: 'Al Nakheel',
    contactPhone: '0551234567',
    deliveryAddress: 'Riyadh',
    paymentMethod: 'monthly_tab',
    paymentStatus: 'on_tab',
    status: 'new',
    items: [],
    itemsSummary: '',
    subtotal: 200,
    deliveryFee: 0,
    vatAmount: 30,
    grandTotal: 230,
    cutoffBatchDate: '2026-12-31',
    creditAccountId: 'acc_1',
    createdAt: '2026-12-31T01:00:00.000Z',
    updatedAt: '2026-12-31T01:00:00.000Z',
  };

  const orders: B2BOrder[] = [
    { ...baseOrder, id: 'ord_existing', grandTotal: 100 },
    baseOrder,
    { ...baseOrder, id: 'ord_cancelled', status: 'cancelled', grandTotal: 500 },
  ];

  const pending = computeUnreconciledMonthlyTabCharges(orders, accounts);
  assert.equal(pending.length, 1);
  assert.equal(pending[0].entry.id, 'chg_ord_new_1');
  assert.equal(pending[0].entry.amount, 230);
  assert.equal(pending[0].account.currentBalance, 330);
});
