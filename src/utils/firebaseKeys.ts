import type {
  B2BOrder,
  CreditAccount,
  CreditLedgerEntry,
  StoreConfig,
} from '../types/tawrida';
import { normalizeArabicDigits, normalizePhoneKey } from './tawridaLogic';

const PHONE_HASH_DOMAIN = 'tawrida-phone-v1:';
const DRIVER_KEY_DOMAIN = 'tawrida-driver-v1:';

/**
 * Computes lowercase SHA-256 hex digest using standard Web Crypto (browser & Node 22+).
 */
export async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Derives a deterministic 64-char SHA-256 hash from a normalized phone number
 * so customer portal lookups work directly against Firestore without exposing PII or list queries.
 */
export async function derivePhoneHash(rawPhone: string): Promise<string> {
  const normalized = normalizePhoneKey(rawPhone);
  if (!normalized || normalized.length < 8) return '';
  return sha256Hex(`${PHONE_HASH_DOMAIN}${normalized}`);
}

/**
 * Derives a 64-char SHA-256 channel key from the private driver link token + 4-6 digit PIN.
 */
export async function deriveDriverKey(token: string, pin: string): Promise<string> {
  const cleanToken = token.trim();
  const cleanPin = normalizeArabicDigits(pin).trim();
  if (!cleanToken || !cleanPin) return '';
  return sha256Hex(`${DRIVER_KEY_DOMAIN}${cleanToken}:${cleanPin}`);
}

/**
 * Generates a cryptographically random lowercase hex token (default 32 hex chars / 128 bits).
 */
export function generateSecureToken(byteLength = 16): string {
  const arr = new Uint8Array(byteLength);
  globalThis.crypto.getRandomValues(arr);
  return Array.from(arr)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Generates Firestore-rule-safe order ID and human-friendly unguessable order number.
 */
export function generateClientOrderIdAndNumber(now: Date = new Date()): {
  id: string;
  orderNumber: string;
} {
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, '0');
  const d = String(now.getUTCDate()).padStart(2, '0');
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const randBytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(randBytes);
  let suffix = '';
  for (let i = 0; i < randBytes.length; i += 1) {
    suffix += alphabet[randBytes[i] % alphabet.length];
  }
  const orderNumber = `TWR-${y}${m}${d}-${suffix}`;
  const id = `ord_${now.getTime()}_${suffix.toLowerCase()}`;
  return { id, orderNumber };
}

/**
 * Recursively strips `undefined` properties so Firestore strict `hasOnly` rules never reject payloads.
 */
export function sanitizeForFirestore<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => sanitizeForFirestore(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = sanitizeForFirestore(v);
      }
    }
    return out as T;
  }
  return value;
}

/**
 * Extracts strictly the allowed Firestore schema fields for `/orders`, `/customerPortals/{phoneHash}/orders`,
 * and `/publicInvoices/{orderNumber}`.
 */
export function buildOrderDocForFirestore(
  order: B2BOrder,
  phoneHash?: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: order.id,
    orderNumber: order.orderNumber,
    restaurantName: order.restaurantName,
    contactPhone: order.contactPhone,
    ...(phoneHash ? { phoneHash } : {}),
    deliveryAddress: order.deliveryAddress,
    ...(order.gpsUrl ? { gpsUrl: order.gpsUrl.slice(0, 500) } : {}),
    ...(order.deliveryNote ? { deliveryNote: order.deliveryNote.slice(0, 500) } : {}),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    items: order.items,
    ...(order.itemsSummary ? { itemsSummary: order.itemsSummary.slice(0, 1000) } : {}),
    subtotal: order.subtotal,
    ...(typeof order.discountPercent === 'number' && order.discountPercent > 0
      ? { discountPercent: order.discountPercent }
      : {}),
    ...(typeof order.discountAmount === 'number' && order.discountAmount > 0
      ? { discountAmount: order.discountAmount }
      : {}),
    deliveryFee: order.deliveryFee,
    vatAmount: order.vatAmount,
    grandTotal: order.grandTotal,
    cutoffBatchDate: order.cutoffBatchDate,
    ...(order.creditAccountId ? { creditAccountId: order.creditAccountId } : {}),
    ...(order.bankSenderName ? { bankSenderName: order.bankSenderName.slice(0, 140) } : {}),
    ...(order.adjustmentNote ? { adjustmentNote: order.adjustmentNote.slice(0, 300) } : {}),
    ...(order.adjustedAt ? { adjustedAt: order.adjustedAt } : {}),
    ...(order.deliveryProofUrl ? { deliveryProofUrl: order.deliveryProofUrl.slice(0, 300000) } : {}),
    ...(order.deliveredAt ? { deliveredAt: order.deliveredAt } : {}),
    ...(order.deliveryClaim ? { deliveryClaim: order.deliveryClaim } : {}),
    ...(order.bankReceiptUrl ? { bankReceiptUrl: order.bankReceiptUrl.slice(0, 300000) } : {}),
    ...(order.bankReceiptUploadedAt ? { bankReceiptUploadedAt: order.bankReceiptUploadedAt } : {}),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
  return sanitizeForFirestore(payload);
}

/**
 * Extracts strictly the allowed Firestore schema fields for `/driverChannels/{driverKey}/stops/{orderId}`.
 */
export function buildDriverStopDoc(
  order: B2BOrder,
  driverKey: string
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    id: order.id,
    driverKey,
    orderNumber: order.orderNumber,
    restaurantName: order.restaurantName.slice(0, 140),
    contactPhone: order.contactPhone.slice(0, 30),
    deliveryAddress: order.deliveryAddress.slice(0, 300),
    ...(order.gpsUrl ? { gpsUrl: order.gpsUrl.slice(0, 500) } : {}),
    ...(order.deliveryNote ? { deliveryNote: order.deliveryNote.slice(0, 500) } : {}),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    status: order.status,
    items: order.items,
    ...(order.itemsSummary ? { itemsSummary: order.itemsSummary.slice(0, 1000) } : {}),
    subtotal: order.subtotal,
    ...(typeof order.discountPercent === 'number' && order.discountPercent > 0
      ? { discountPercent: order.discountPercent }
      : {}),
    ...(typeof order.discountAmount === 'number' && order.discountAmount > 0
      ? { discountAmount: order.discountAmount }
      : {}),
    deliveryFee: order.deliveryFee,
    vatAmount: order.vatAmount,
    grandTotal: order.grandTotal,
    cutoffBatchDate: order.cutoffBatchDate,
    ...(order.deliveryProofUrl ? { deliveryProofUrl: order.deliveryProofUrl.slice(0, 300000) } : {}),
    ...(order.deliveredAt ? { deliveredAt: order.deliveredAt } : {}),
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
  return sanitizeForFirestore(payload);
}

/**
 * Builds strictly the allowed Firestore schema fields for `/driverChannels/{driverKey}`.
 */
export function buildDriverChannelDoc(
  config: StoreConfig,
  enabled: boolean,
  updatedAt: string = new Date().toISOString()
): Record<string, unknown> {
  return sanitizeForFirestore({
    enabled,
    storeNameAr: (config.storeNameAr || 'توريدة').slice(0, 120),
    storeNameEn: (config.storeNameEn || 'Tawrida').slice(0, 120),
    cityAr: (config.cityAr || '').slice(0, 80),
    cityEn: (config.cityEn || '').slice(0, 80),
    deliveryTime: (config.deliveryTime || '07:00').slice(0, 10),
    whatsappNumber: (config.whatsappNumber || '').slice(0, 24),
    supportPhone: (config.supportPhone || '').slice(0, 30),
    updatedAt,
  });
}

export interface PendingCreditCharge {
  account: CreditAccount;
  entry: CreditLedgerEntry;
}

/**
 * Pure idempotent reconciler: finds any non-cancelled `monthly_tab` orders linked to a
 * CreditAccount that do not yet have a `charge` ledger entry (`chg_<orderId>`), and returns
 * the exact updated account balances and deterministic ledger entries to persist.
 */
export function computeUnreconciledMonthlyTabCharges(
  orders: B2BOrder[],
  accounts: CreditAccount[]
): PendingCreditCharge[] {
  const accountMap = new Map<string, CreditAccount>();
  for (const acc of accounts) {
    accountMap.set(acc.id, {
      ...acc,
      ledger: Array.isArray(acc.ledger) ? [...acc.ledger] : [],
    });
  }

  const pending: PendingCreditCharge[] = [];
  const sortedOrders = [...orders]
    .filter(
      (o) =>
        o.paymentMethod === 'monthly_tab' &&
        o.status !== 'cancelled' &&
        Boolean(o.creditAccountId) &&
        o.grandTotal > 0
    )
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));

  for (const order of sortedOrders) {
    const acc = order.creditAccountId ? accountMap.get(order.creditAccountId) : undefined;
    if (!acc) continue;
    const expectedEntryId = `chg_${order.id}`;
    const alreadyLogged = (acc.ledger || []).some(
      (e) => e.id === expectedEntryId || (e.type === 'charge' && e.orderId === order.id)
    );
    if (alreadyLogged) continue;

    const nextBalance = Math.round((acc.currentBalance + order.grandTotal) * 100) / 100;
    const now = order.createdAt || new Date().toISOString();
    const entry: CreditLedgerEntry = {
      id: expectedEntryId,
      accountId: acc.id,
      type: 'charge',
      amount: order.grandTotal,
      balanceAfter: nextBalance,
      orderId: order.id,
      note: `Order ${order.orderNumber}`,
      createdAt: now,
    };
    const updatedAcc: CreditAccount = {
      ...acc,
      currentBalance: nextBalance,
      updatedAt: new Date().toISOString(),
      ledger: [entry, ...(acc.ledger || [])],
    };
    accountMap.set(acc.id, updatedAcc);
    pending.push({ account: updatedAcc, entry });
  }

  return pending;
}
