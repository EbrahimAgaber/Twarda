import type {
  B2BOrder,
  B2BOrderItem,
  CatalogCategory,
  CreditAccount,
  CreditLedgerEntry,
  DeliveryClaim,
  DriverStopDoc,
  PantryListItem,
  PublicKitchenPantryDoc,
  PublicOrderStatusDoc,
  PublicVipLinkDoc,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import {
  normalizePhoneKey,
  sanitizeBulkTiers,
  sanitizeDiscountPercent,
} from './tawridaLogic';

export const MAX_PRODUCT_IMAGE_URL_LEN = 120_000;
export const MAX_ORDER_MEDIA_URL_LEN = 180_000;

const VALID_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const VALID_DOC_ID = /^[a-zA-Z0-9_-]{1,128}$/;

function clampStr(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLen);
}

function clampNonNeg(value: unknown, fallback = 0): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return fallback;
  return Math.round(n * 100) / 100;
}

function sanitizeTimeHHMM(value: unknown, fallback: string): string {
  const s = typeof value === 'string' ? value.trim() : '';
  return VALID_HHMM.test(s) ? s : fallback;
}

function sanitizeIso(value: unknown): string {
  const s = clampStr(value, 40);
  return s || new Date().toISOString();
}

export function sanitizeDocId(raw: string, prefix: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 120);
  if (cleaned && VALID_DOC_ID.test(cleaned)) {
    return cleaned;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Generates a high-entropy URL-safe random token (>= 32 chars) for public split collections
 * such as /orderStatus/{trackingToken}, /vipLinks/{vipToken}, and /driverAccess share links.
 */
export function generateSecureToken(prefix: 'trk' | 'vip' | 'drv', byteLength = 18): string {
  const bytes = new Uint8Array(Math.max(12, byteLength));
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

/**
 * Computes a deterministic 64-char SHA-256 hex digest of a normalized Saudi phone number
 * for PII-free lookup at /kitchenPantry/{phoneHash}.
 */
export async function hashPhoneForPantry(rawPhone: string): Promise<string> {
  const normalized = normalizePhoneKey(rawPhone);
  if (!normalized || normalized.length < 8) return '';
  const data = new TextEncoder().encode(`tawrida_pantry_v1:${normalized}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Computes a deterministic 64-char SHA-256 capability key for /driverRuns/{runKey}
 * by combining the high-entropy driver link shareToken (144-bit) with the driver's 4-6 digit PIN.
 */
export async function hashDriverRunKey(shareToken: string, pin: string): Promise<string> {
  const cleanToken = (shareToken || '').trim();
  const cleanPin = (pin || '').trim();
  if (cleanToken.length < 20 || !/^\d{4,6}$/.test(cleanPin)) return '';
  const data = new TextEncoder().encode(`tawrida_driver_v1:${cleanToken}:${cleanPin}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Generates a clean human-friendly wholesale order number (e.g. TW-261231-4821).
 */
export function generateOrderNumber(now: Date = new Date()): string {
  const yy = String(now.getUTCFullYear()).slice(-2);
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(now.getUTCDate()).padStart(2, '0');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `TW-${yy}${mm}${dd}-${rand}`;
}

/**
 * Builds the canonical shareable invoice & order tracking URL, including the high-entropy
 * trackingToken (`&t=...`) when present so invoices open cross-device directly from Firestore.
 */
export function buildInvoiceShareUrl(
  baseUrl: string,
  order: Pick<B2BOrder, 'orderNumber' | 'trackingToken'>
): string {
  const cleanBase = (baseUrl || '').replace(/\/+$/, '') || 'https://tawrida.sa';
  const baseQuery = `${cleanBase}/?invoice=${encodeURIComponent(order.orderNumber)}`;
  if (order.trackingToken && order.trackingToken.trim().length >= 16) {
    return `${baseQuery}&t=${encodeURIComponent(order.trackingToken.trim())}`;
  }
  return baseQuery;
}

/**
 * Strictly allowlists ONLY the 26 canonical StoreConfig fields accepted by firestore.rules.
 * Automatically strips legacy/unknown keys (such as loyaltyEnabled, customUnits, etc.)
 * that previously caused silent PERMISSION_DENIED errors on /config/store writes.
 */
export function sanitizeStoreConfigForFirestore(
  input: Partial<StoreConfig> & Record<string, unknown>
): StoreConfig {
  const customCategories: CatalogCategory[] = [];
  if (Array.isArray(input.customCategories)) {
    const seen = new Set<string>();
    for (const raw of input.customCategories.slice(0, 30)) {
      if (!raw || typeof raw !== 'object') continue;
      const r = raw as unknown as Record<string, unknown>;
      const id = clampStr(r.id, 64).replace(/[^a-zA-Z0-9_-]/g, '_');
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const ar = clampStr(r.ar, 80) || clampStr(r.en, 80) || id;
      const en = clampStr(r.en, 80) || ar;
      const phaseAr = clampStr(r.phaseAr, 80);
      const phaseEn = clampStr(r.phaseEn, 80);
      customCategories.push({
        id,
        ar,
        en,
        ...(phaseAr ? { phaseAr } : {}),
        ...(phaseEn ? { phaseEn } : {}),
      });
    }
  }

  const vatRateRaw = Number(input.vatRate);
  const vatRate =
    Number.isFinite(vatRateRaw) && vatRateRaw >= 0 && vatRateRaw <= 1
      ? Math.round(vatRateRaw * 10000) / 10000
      : DEFAULT_STORE_CONFIG.vatRate;

  const publicStoreUrl = clampStr(input.publicStoreUrl, 300);

  return {
    storeNameAr: clampStr(input.storeNameAr, 120) || DEFAULT_STORE_CONFIG.storeNameAr,
    storeNameEn: clampStr(input.storeNameEn, 120) || DEFAULT_STORE_CONFIG.storeNameEn,
    cutoffTime: sanitizeTimeHHMM(input.cutoffTime, DEFAULT_STORE_CONFIG.cutoffTime),
    deliveryTime: sanitizeTimeHHMM(input.deliveryTime, DEFAULT_STORE_CONFIG.deliveryTime),
    bannerNoticeAr: clampStr(input.bannerNoticeAr, 240),
    bannerNoticeEn: clampStr(input.bannerNoticeEn, 240),
    whatsappNumber: clampStr(input.whatsappNumber, 24),
    supportPhone: clampStr(input.supportPhone, 30),
    cityAr: clampStr(input.cityAr, 80),
    cityEn: clampStr(input.cityEn, 80),
    vatNumber: clampStr(input.vatNumber, 40),
    commercialRegister: clampStr(input.commercialRegister, 40),
    zatcaComplianceType:
      input.zatcaComplianceType === 'phase_1' ? 'phase_1' : 'non_registered',
    pricesIncludeVat:
      typeof input.pricesIncludeVat === 'boolean'
        ? input.pricesIncludeVat
        : DEFAULT_STORE_CONFIG.pricesIncludeVat,
    vatRate,
    bankName: clampStr(input.bankName, 120),
    bankIban: clampStr(input.bankIban, 64),
    bankAccountHolder: clampStr(input.bankAccountHolder, 140),
    freeDeliveryThreshold: clampNonNeg(
      input.freeDeliveryThreshold,
      DEFAULT_STORE_CONFIG.freeDeliveryThreshold
    ),
    deliveryFee: clampNonNeg(input.deliveryFee, DEFAULT_STORE_CONFIG.deliveryFee),
    isAcceptingOrders:
      typeof input.isAcceptingOrders === 'boolean' ? input.isAcceptingOrders : true,
    closedMessageAr: clampStr(input.closedMessageAr, 300),
    closedMessageEn: clampStr(input.closedMessageEn, 300),
    ...(publicStoreUrl ? { publicStoreUrl } : {}),
    customCategories,
    updatedAt: sanitizeIso(input.updatedAt),
  };
}

/**
 * Splits a WholesaleProduct into:
 * 1) `publicDoc` for /products/{productId} (strictly excluding `costPrice`)
 * 2) `secretDoc` for admin-only /productSecrets/{productId} (only when `costPrice` is defined)
 */
export function sanitizeProductForFirestore(product: WholesaleProduct): {
  id: string;
  publicDoc: Omit<WholesaleProduct, 'costPrice'>;
  secretDoc: { id: string; costPrice: number; updatedAt: string } | null;
} {
  const id = sanitizeDocId(product.id, 'prod');
  const updatedAt = sanitizeIso(product.updatedAt);
  const price = clampNonNeg(product.price, 0);
  const salePriceRaw = Number(product.salePrice);
  const salePrice =
    typeof product.salePrice === 'number' &&
    Number.isFinite(salePriceRaw) &&
    salePriceRaw >= 0 &&
    salePriceRaw < price
      ? Math.round(salePriceRaw * 100) / 100
      : undefined;

  const bulkTiers = sanitizeBulkTiers(product.bulkTiers);
  const moq = Math.max(1, Math.floor(Number(product.moq) || 1));
  const stepRaw = Number(product.step);
  const step = Number.isFinite(stepRaw) && stepRaw >= 1 ? Math.floor(stepRaw) : undefined;
  const stockQuantity = Math.max(0, Number.isFinite(Number(product.stockQuantity)) ? Number(product.stockQuantity) : 0);

  const rawCategory = clampStr(product.category, 64).replace(/[^a-zA-Z0-9_-]/g, '_');
  const category = rawCategory || 'disposables';
  const unit =
    product.unit === 'carton' ||
    product.unit === 'sack' ||
    product.unit === 'crate' ||
    product.unit === 'pack' ||
    product.unit === 'kg'
      ? product.unit
      : 'carton';

  const rawImageUrl = typeof product.imageUrl === 'string' ? product.imageUrl.trim() : '';
  // Never truncate a data URL mid-payload; drop only if it exceeds the Firestore safe cap.
  const imageUrl =
    rawImageUrl.length <= MAX_PRODUCT_IMAGE_URL_LEN
      ? rawImageUrl
      : rawImageUrl.startsWith('data:')
        ? ''
        : rawImageUrl.slice(0, 2000);

  const barcode = clampStr(product.barcode, 64);
  const subCategory = clampStr(product.subCategory, 80);

  const publicDoc: Omit<WholesaleProduct, 'costPrice'> = {
    id,
    sku: clampStr(product.sku, 64) || id.toUpperCase().slice(0, 32),
    ...(barcode ? { barcode } : {}),
    nameAr: clampStr(product.nameAr, 160) || clampStr(product.nameEn, 160) || 'صنف',
    nameEn: clampStr(product.nameEn, 160) || clampStr(product.nameAr, 160) || 'Product',
    category,
    ...(subCategory ? { subCategory } : {}),
    unit,
    unitLabelAr: clampStr(product.unitLabelAr, 64),
    unitLabelEn: clampStr(product.unitLabelEn, 64),
    packSpecsAr: clampStr(product.packSpecsAr, 160),
    packSpecsEn: clampStr(product.packSpecsEn, 160),
    price,
    ...(salePrice !== undefined ? { salePrice } : {}),
    ...(bulkTiers.length > 0 ? { bulkTiers } : {}),
    moq,
    ...(step !== undefined ? { step } : {}),
    stockQuantity,
    inStock: typeof product.inStock === 'boolean' ? product.inStock : stockQuantity > 0,
    active: typeof product.active === 'boolean' ? product.active : true,
    ...(typeof product.featured === 'boolean' ? { featured: product.featured } : {}),
    imageUrl,
    updatedAt,
  };

  const hasValidCost =
    typeof product.costPrice === 'number' &&
    Number.isFinite(product.costPrice) &&
    product.costPrice >= 0;

  const secretDoc = hasValidCost
    ? {
        id,
        costPrice: Math.round(product.costPrice! * 100) / 100,
        updatedAt,
      }
    : null;

  return { id, publicDoc, secretDoc };
}

function sanitizeOrderItem(item: B2BOrderItem): B2BOrderItem {
  const unit =
    item.unit === 'carton' ||
    item.unit === 'sack' ||
    item.unit === 'crate' ||
    item.unit === 'pack' ||
    item.unit === 'kg'
      ? item.unit
      : 'carton';
  const rawImg = typeof item.imageUrl === 'string' ? item.imageUrl.trim() : '';
  // Keep order line-item image URLs compact so 100-item orders never approach 1 MiB.
  const imageUrl = rawImg.startsWith('data:')
    ? ''
    : rawImg.slice(0, 1000);

  return {
    productId: clampStr(item.productId, 128),
    sku: clampStr(item.sku, 64),
    nameAr: clampStr(item.nameAr, 160),
    nameEn: clampStr(item.nameEn, 160),
    category: clampStr(item.category, 64) || 'disposables',
    unit,
    unitLabelAr: clampStr(item.unitLabelAr, 64),
    unitLabelEn: clampStr(item.unitLabelEn, 64),
    packSpecsAr: clampStr(item.packSpecsAr, 160),
    unitPrice: clampNonNeg(item.unitPrice, 0),
    quantity: Math.max(0.001, Number(item.quantity) || 1),
    lineTotal: clampNonNeg(item.lineTotal, 0),
    imageUrl,
  };
}

export function sanitizeDeliveryClaim(claim?: DeliveryClaim): DeliveryClaim | undefined {
  if (!claim || typeof claim !== 'object') return undefined;
  const reason =
    claim.reason === 'missing' ||
    claim.reason === 'damaged' ||
    claim.reason === 'wrong_qty' ||
    claim.reason === 'other'
      ? claim.reason
      : 'other';
  const status = claim.status === 'resolved' ? 'resolved' : 'open';
  const note = clampStr(claim.note, 500);
  if (!note) return undefined;
  const resolutionNote = clampStr(claim.resolutionNote, 500);
  const resolvedAt = clampStr(claim.resolvedAt, 40);
  return {
    status,
    reason,
    note,
    reportedAt: sanitizeIso(claim.reportedAt),
    ...(resolvedAt ? { resolvedAt } : {}),
    ...(resolutionNote ? { resolutionNote } : {}),
  };
}

function sanitizeMediaUrl(url: unknown): string | undefined {
  if (typeof url !== 'string') return undefined;
  const trimmed = url.trim();
  if (!trimmed) return undefined;
  if (trimmed.length > MAX_ORDER_MEDIA_URL_LEN) return undefined;
  return trimmed;
}

/**
 * Strictly allowlists all canonical B2BOrder fields for /orders/{orderId}.
 */
export function sanitizeOrderForFirestore(order: B2BOrder): B2BOrder {
  const id = sanitizeDocId(order.id, 'ord');
  const trackingToken = clampStr(order.trackingToken, 64);
  const gpsUrl = clampStr(order.gpsUrl, 500);
  const deliveryNote = clampStr(order.deliveryNote, 500);
  const creditAccountId = clampStr(order.creditAccountId, 128);
  const bankSenderName = clampStr(order.bankSenderName, 140);
  const adjustmentNote = clampStr(order.adjustmentNote, 300);
  const adjustedAt = clampStr(order.adjustedAt, 40);
  const deliveryProofUrl = sanitizeMediaUrl(order.deliveryProofUrl);
  const deliveredAt = clampStr(order.deliveredAt, 40);
  const deliveryClaim = sanitizeDeliveryClaim(order.deliveryClaim);
  const bankReceiptUrl = sanitizeMediaUrl(order.bankReceiptUrl);
  const bankReceiptUploadedAt = clampStr(order.bankReceiptUploadedAt, 40);
  const discountPercent = sanitizeDiscountPercent(order.discountPercent);
  const discountAmount = clampNonNeg(order.discountAmount, 0);

  return {
    id,
    orderNumber: clampStr(order.orderNumber, 32) || generateOrderNumber(),
    ...(trackingToken ? { trackingToken } : {}),
    restaurantName: clampStr(order.restaurantName, 140),
    contactPhone: clampStr(order.contactPhone, 30),
    deliveryAddress: clampStr(order.deliveryAddress, 300),
    ...(gpsUrl ? { gpsUrl } : {}),
    ...(deliveryNote ? { deliveryNote } : {}),
    paymentMethod:
      order.paymentMethod === 'bank_transfer' || order.paymentMethod === 'monthly_tab'
        ? order.paymentMethod
        : 'cod',
    paymentStatus:
      order.paymentStatus === 'paid' || order.paymentStatus === 'on_tab'
        ? order.paymentStatus
        : 'unpaid',
    status:
      order.status === 'preparing' ||
      order.status === 'out_for_delivery' ||
      order.status === 'delivered' ||
      order.status === 'cancelled'
        ? order.status
        : 'new',
    items: (order.items || []).slice(0, 100).map(sanitizeOrderItem),
    itemsSummary: clampStr(order.itemsSummary, 1000),
    subtotal: clampNonNeg(order.subtotal, 0),
    ...(discountPercent > 0 ? { discountPercent, discountAmount } : {}),
    deliveryFee: clampNonNeg(order.deliveryFee, 0),
    vatAmount: clampNonNeg(order.vatAmount, 0),
    grandTotal: clampNonNeg(order.grandTotal, 0),
    cutoffBatchDate: clampStr(order.cutoffBatchDate, 20),
    ...(creditAccountId ? { creditAccountId } : {}),
    ...(bankSenderName ? { bankSenderName } : {}),
    ...(adjustmentNote ? { adjustmentNote } : {}),
    ...(adjustedAt ? { adjustedAt } : {}),
    ...(deliveryProofUrl ? { deliveryProofUrl } : {}),
    ...(deliveredAt ? { deliveredAt } : {}),
    ...(deliveryClaim ? { deliveryClaim } : {}),
    ...(bankReceiptUrl ? { bankReceiptUrl } : {}),
    ...(bankReceiptUploadedAt ? { bankReceiptUploadedAt } : {}),
    createdAt: sanitizeIso(order.createdAt),
    updatedAt: sanitizeIso(order.updatedAt),
  };
}

/**
 * Projects a B2BOrder into the PII-free public split collection document at /orderStatus/{trackingToken}.
 * Guarantees that contactPhone, deliveryAddress, gpsUrl, bankSenderName, and creditAccountId are NEVER written.
 */
export function buildPublicOrderStatusDoc(order: B2BOrder): PublicOrderStatusDoc {
  const clean = sanitizeOrderForFirestore(order);
  const trackingToken = clean.trackingToken || generateSecureToken('trk');
  return {
    trackingToken,
    orderId: clean.id,
    orderNumber: clean.orderNumber,
    restaurantName: clean.restaurantName,
    paymentMethod: clean.paymentMethod,
    paymentStatus: clean.paymentStatus,
    status: clean.status,
    items: clean.items,
    itemsSummary: clean.itemsSummary,
    subtotal: clean.subtotal,
    ...(clean.discountPercent && clean.discountPercent > 0
      ? {
          discountPercent: clean.discountPercent,
          discountAmount: clean.discountAmount || 0,
        }
      : {}),
    deliveryFee: clean.deliveryFee,
    vatAmount: clean.vatAmount,
    grandTotal: clean.grandTotal,
    cutoffBatchDate: clean.cutoffBatchDate,
    ...(clean.adjustmentNote ? { adjustmentNote: clean.adjustmentNote } : {}),
    ...(clean.adjustedAt ? { adjustedAt: clean.adjustedAt } : {}),
    ...(clean.deliveryProofUrl ? { deliveryProofUrl: clean.deliveryProofUrl } : {}),
    ...(clean.deliveredAt ? { deliveredAt: clean.deliveredAt } : {}),
    ...(clean.deliveryClaim ? { deliveryClaim: clean.deliveryClaim } : {}),
    ...(clean.bankReceiptUrl ? { bankReceiptUrl: clean.bankReceiptUrl } : {}),
    ...(clean.bankReceiptUploadedAt
      ? { bankReceiptUploadedAt: clean.bankReceiptUploadedAt }
      : {}),
    createdAt: clean.createdAt,
    updatedAt: clean.updatedAt,
  };
}

/**
 * Merges customer-originated updates (bankReceiptUrl, deliveryClaim) from /orderStatus
 * into an admin /orders record, while ensuring an admin-resolved claim is never reverted to open.
 */
export function mergeOrderWithPublicStatus(
  order: B2BOrder,
  publicStatus?: PublicOrderStatusDoc | null
): B2BOrder {
  if (!publicStatus) return order;
  let merged: B2BOrder = order;

  // Merge customer bank transfer receipt if newer or missing on admin order doc
  if (
    publicStatus.bankReceiptUrl &&
    (!order.bankReceiptUrl ||
      (publicStatus.bankReceiptUploadedAt || '') > (order.bankReceiptUploadedAt || ''))
  ) {
    merged = {
      ...merged,
      bankReceiptUrl: publicStatus.bankReceiptUrl,
      bankReceiptUploadedAt: publicStatus.bankReceiptUploadedAt,
    };
  }

  // Merge customer delivery claim unless admin already resolved it
  if (publicStatus.deliveryClaim) {
    const adminResolved = order.deliveryClaim?.status === 'resolved';
    if (!adminResolved && !order.deliveryClaim) {
      merged = {
        ...merged,
        deliveryClaim: publicStatus.deliveryClaim,
      };
    }
  }

  return merged;
}

/**
 * Converts a PublicOrderStatusDoc into a display-safe B2BOrder for invoice/portal rendering
 * (merging any locally known buyer contactPhone/deliveryAddress if available on the buyer's device).
 */
export function publicStatusToOrderView(
  statusDoc: PublicOrderStatusDoc,
  localFallback?: Partial<Pick<B2BOrder, 'contactPhone' | 'deliveryAddress' | 'gpsUrl' | 'deliveryNote' | 'bankSenderName'>>
): B2BOrder {
  return {
    id: statusDoc.orderId,
    orderNumber: statusDoc.orderNumber,
    trackingToken: statusDoc.trackingToken,
    restaurantName: statusDoc.restaurantName,
    contactPhone: localFallback?.contactPhone || '',
    deliveryAddress: localFallback?.deliveryAddress || '',
    ...(localFallback?.gpsUrl ? { gpsUrl: localFallback.gpsUrl } : {}),
    ...(localFallback?.deliveryNote ? { deliveryNote: localFallback.deliveryNote } : {}),
    ...(localFallback?.bankSenderName ? { bankSenderName: localFallback.bankSenderName } : {}),
    paymentMethod: statusDoc.paymentMethod,
    paymentStatus: statusDoc.paymentStatus,
    status: statusDoc.status,
    items: statusDoc.items || [],
    itemsSummary: statusDoc.itemsSummary || '',
    subtotal: statusDoc.subtotal,
    ...(statusDoc.discountPercent ? { discountPercent: statusDoc.discountPercent } : {}),
    ...(statusDoc.discountAmount ? { discountAmount: statusDoc.discountAmount } : {}),
    deliveryFee: statusDoc.deliveryFee,
    vatAmount: statusDoc.vatAmount,
    grandTotal: statusDoc.grandTotal,
    cutoffBatchDate: statusDoc.cutoffBatchDate,
    ...(statusDoc.adjustmentNote ? { adjustmentNote: statusDoc.adjustmentNote } : {}),
    ...(statusDoc.adjustedAt ? { adjustedAt: statusDoc.adjustedAt } : {}),
    ...(statusDoc.deliveryProofUrl ? { deliveryProofUrl: statusDoc.deliveryProofUrl } : {}),
    ...(statusDoc.deliveredAt ? { deliveredAt: statusDoc.deliveredAt } : {}),
    ...(statusDoc.deliveryClaim ? { deliveryClaim: statusDoc.deliveryClaim } : {}),
    ...(statusDoc.bankReceiptUrl ? { bankReceiptUrl: statusDoc.bankReceiptUrl } : {}),
    ...(statusDoc.bankReceiptUploadedAt
      ? { bankReceiptUploadedAt: statusDoc.bankReceiptUploadedAt }
      : {}),
    createdAt: statusDoc.createdAt,
    updatedAt: statusDoc.updatedAt,
  };
}

/**
 * Strictly allowlists CreditAccount fields (excluding `ledger` subcollection array).
 */
export function sanitizeCreditAccountForFirestore(
  account: CreditAccount
): Omit<CreditAccount, 'ledger'> {
  const id = sanitizeDocId(account.id, 'cred');
  const notes = clampStr(account.notes, 500);
  const vipToken = clampStr(account.vipToken, 64);
  const discountPercent = sanitizeDiscountPercent(account.discountPercent);

  return {
    id,
    restaurantName: clampStr(account.restaurantName, 140),
    contactPhone: clampStr(account.contactPhone, 30),
    normalizedPhone: normalizePhoneKey(account.normalizedPhone || account.contactPhone).slice(0, 20),
    creditLimit: clampNonNeg(account.creditLimit, 0),
    currentBalance: clampNonNeg(account.currentBalance, 0),
    ...(discountPercent > 0 ? { discountPercent } : { discountPercent: 0 }),
    active: Boolean(account.active),
    ...(vipToken ? { vipToken } : {}),
    ...(notes ? { notes } : {}),
    createdAt: sanitizeIso(account.createdAt),
    updatedAt: sanitizeIso(account.updatedAt),
  };
}

/**
 * Projects a CreditAccount into the PII-free public split doc at /vipLinks/{vipToken}.
 * Deliberately excludes contactPhone, normalizedPhone, notes, and ledger.
 */
export function buildPublicVipLinkDoc(account: CreditAccount): PublicVipLinkDoc | null {
  const vipToken = clampStr(account.vipToken, 64);
  if (!vipToken || vipToken.length < 16) return null;
  const creditLimit = clampNonNeg(account.creditLimit, 0);
  const currentBalance = clampNonNeg(account.currentBalance, 0);
  const remainingCredit = Math.max(0, Math.round((creditLimit - currentBalance) * 100) / 100);
  return {
    vipToken,
    accountId: sanitizeDocId(account.id, 'cred'),
    restaurantName: clampStr(account.restaurantName, 140),
    creditLimit,
    currentBalance,
    remainingCredit,
    discountPercent: sanitizeDiscountPercent(account.discountPercent),
    active: Boolean(account.active),
    updatedAt: sanitizeIso(account.updatedAt),
  };
}

export function sanitizeLedgerEntryForFirestore(entry: CreditLedgerEntry): CreditLedgerEntry {
  const orderId = clampStr(entry.orderId, 128);
  const note = clampStr(entry.note, 300);
  return {
    id: sanitizeDocId(entry.id, 'led'),
    accountId: sanitizeDocId(entry.accountId, 'cred'),
    type: entry.type === 'payment' ? 'payment' : 'charge',
    amount: Math.max(0.01, clampNonNeg(entry.amount, 0.01)),
    balanceAfter: clampNonNeg(entry.balanceAfter, 0),
    ...(orderId ? { orderId } : {}),
    ...(note ? { note } : {}),
    createdAt: sanitizeIso(entry.createdAt),
  };
}

export function sanitizePantryItems(items: PantryListItem[]): PantryListItem[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: PantryListItem[] = [];
  for (const item of items.slice(0, 120)) {
    const productId = clampStr(item?.productId, 128);
    if (!productId || seen.has(productId)) continue;
    seen.add(productId);
    const defaultQty = Math.max(1, Math.min(9999, Math.round(Number(item.defaultQty) || 1)));
    const rawCount = Number(item?.orderCount);
    const orderCount =
      Number.isFinite(rawCount) && rawCount > 0
        ? Math.min(99999, Math.round(rawCount))
        : undefined;
    const rawFreq = Number(item?.orderFrequencyPercent);
    const orderFrequencyPercent =
      Number.isFinite(rawFreq) && rawFreq > 0
        ? Math.min(100, Math.round(rawFreq))
        : undefined;
    out.push({
      productId,
      defaultQty,
      ...(orderCount !== undefined ? { orderCount } : {}),
      ...(orderFrequencyPercent !== undefined ? { orderFrequencyPercent } : {}),
    });
  }
  return out;
}

/**
 * Builds a PII-free private 1-tap Kitchen Reorder Sheet URL keyed by SHA-256 phone hash.
 * Works directly with /kitchenPantry/{phoneHash} Firestore rules with zero phone PII in the link.
 */
export function buildKitchenPantryShareUrl(baseUrl: string, phoneHash: string): string {
  const cleanHash = (phoneHash || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHash)) return '';
  const cleanBase = (baseUrl || '').replace(/\/+$/, '') || 'https://tawrida.sa';
  return `${cleanBase}/?pantry=${cleanHash}`;
}

/**
 * Builds a ready-to-send WhatsApp message link for the store owner to send a restaurant
 * chef their private 1-tap Daily Reorder Sheet link.
 */
export function buildKitchenPantryWhatsAppUrl(params: {
  phone: string;
  restaurantName?: string;
  storeNameAr?: string;
  storeNameEn?: string;
  shareUrl: string;
  lang: 'ar' | 'en';
}): string {
  const norm = normalizePhoneKey(params.phone);
  if (!norm || norm.length < 8 || !params.shareUrl) return '';
  const rest = (params.restaurantName || '').trim();
  const storeAr = (params.storeNameAr || 'توريدة').trim();
  const storeEn = (params.storeNameEn || 'Tawrida').trim();
  const text =
    params.lang === 'ar'
      ? `مرحباً ${rest || 'فريق المطبخ'} 👋\nرابط قائمة طلبكم اليومية الجاهزة من ${storeAr} (بضغطة زر واحدة وبدون بحث):\n${params.shareUrl}\nاحفظوا الرابط على الجوال لتعبئة طلب الفجر في ثوانٍ.`
      : `Hello ${rest || 'Kitchen Team'} 👋\nHere is your private 1-tap Daily Reorder Sheet from ${storeEn}:\n${params.shareUrl}\nOpen it once and your phone will remember your daily list every night.`;
  return `https://wa.me/${norm}?text=${encodeURIComponent(text)}`;
}

export function sanitizeKitchenListForFirestore(
  list: RestaurantKitchenList
): RestaurantKitchenList {
  return {
    normalizedPhone: normalizePhoneKey(list.normalizedPhone).slice(0, 20),
    restaurantName: clampStr(list.restaurantName, 140),
    items: sanitizePantryItems(list.items),
    updatedAt: sanitizeIso(list.updatedAt),
  };
}

export function buildPublicKitchenPantryDoc(
  items: PantryListItem[],
  updatedAt?: string
): PublicKitchenPantryDoc {
  return {
    items: sanitizePantryItems(items),
    updatedAt: sanitizeIso(updatedAt),
  };
}

/**
 * Projects an order into a scoped DriverStopDoc for /driverRuns/{runKey}/stops/{orderId}.
 * Excludes confidential fields (creditAccountId, bankSenderName, bankReceiptUrl, deliveryClaim).
 */
export function buildDriverStopDoc(order: B2BOrder): DriverStopDoc {
  const clean = sanitizeOrderForFirestore(order);
  return {
    id: clean.id,
    orderNumber: clean.orderNumber,
    restaurantName: clean.restaurantName,
    contactPhone: clean.contactPhone,
    deliveryAddress: clean.deliveryAddress,
    ...(clean.gpsUrl ? { gpsUrl: clean.gpsUrl } : {}),
    ...(clean.deliveryNote ? { deliveryNote: clean.deliveryNote } : {}),
    ...(clean.adjustmentNote ? { adjustmentNote: clean.adjustmentNote } : {}),
    paymentMethod: clean.paymentMethod,
    paymentStatus: clean.paymentStatus,
    status: clean.status,
    items: clean.items,
    grandTotal: clean.grandTotal,
    cutoffBatchDate: clean.cutoffBatchDate,
    ...(clean.deliveryProofUrl ? { deliveryProofUrl: clean.deliveryProofUrl } : {}),
    ...(clean.deliveredAt ? { deliveredAt: clean.deliveredAt } : {}),
    createdAt: clean.createdAt,
    updatedAt: clean.updatedAt,
  };
}

/**
 * Converts a DriverStopDoc to a B2BOrder shape for reuse in DriverPortalPage UI & summary helpers.
 */
export function driverStopToOrderView(stop: DriverStopDoc): B2BOrder {
  return {
    id: stop.id,
    orderNumber: stop.orderNumber,
    restaurantName: stop.restaurantName,
    contactPhone: stop.contactPhone,
    deliveryAddress: stop.deliveryAddress,
    ...(stop.gpsUrl ? { gpsUrl: stop.gpsUrl } : {}),
    ...(stop.deliveryNote ? { deliveryNote: stop.deliveryNote } : {}),
    ...(stop.adjustmentNote ? { adjustmentNote: stop.adjustmentNote } : {}),
    paymentMethod: stop.paymentMethod,
    paymentStatus: stop.paymentStatus,
    status: stop.status,
    items: stop.items || [],
    itemsSummary: '',
    subtotal: stop.grandTotal,
    deliveryFee: 0,
    vatAmount: 0,
    grandTotal: stop.grandTotal,
    cutoffBatchDate: stop.cutoffBatchDate,
    ...(stop.deliveryProofUrl ? { deliveryProofUrl: stop.deliveryProofUrl } : {}),
    ...(stop.deliveredAt ? { deliveredAt: stop.deliveredAt } : {}),
    createdAt: stop.createdAt,
    updatedAt: stop.updatedAt,
  };
}

/**
 * Detects whether a driver stop doc contains a newer driver-initiated status, COD payment,
 * or delivery proof update that should be reconciled back into the authoritative /orders doc.
 */
export function detectDriverOrderPatch(
  order: B2BOrder,
  stop?: DriverStopDoc | null
): {
  status?: 'out_for_delivery' | 'delivered';
  paymentStatus?: 'paid';
  deliveryProofUrl?: string | null;
  deliveredAt?: string;
} | null {
  if (!stop || order.status === 'cancelled') return null;

  const patch: {
    status?: 'out_for_delivery' | 'delivered';
    paymentStatus?: 'paid';
    deliveryProofUrl?: string | null;
    deliveredAt?: string;
  } = {};

  const statusRank: Record<string, number> = {
    new: 0,
    preparing: 1,
    out_for_delivery: 2,
    delivered: 3,
  };

  if (
    (stop.status === 'out_for_delivery' || stop.status === 'delivered') &&
    (statusRank[stop.status] ?? -1) > (statusRank[order.status] ?? -1)
  ) {
    patch.status = stop.status;
    if (stop.status === 'delivered' && stop.deliveredAt && !order.deliveredAt) {
      patch.deliveredAt = stop.deliveredAt;
    }
  }

  if (
    order.paymentMethod === 'cod' &&
    order.paymentStatus !== 'paid' &&
    stop.paymentStatus === 'paid'
  ) {
    patch.paymentStatus = 'paid';
  }

  if (
    stop.deliveryProofUrl &&
    stop.deliveryProofUrl !== order.deliveryProofUrl &&
    (stop.updatedAt || '') > (order.updatedAt || '')
  ) {
    patch.deliveryProofUrl = stop.deliveryProofUrl;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

/**
 * Atomically plans credit ledger charges for ALL uncharged non-cancelled `monthly_tab` orders,
 * grouped per account so multiple overnight orders accumulate sequentially into one accurate
 * `currentBalance` without race-condition overwrites.
 */
export function planCreditOrderReconciliations(
  orders: B2BOrder[],
  accounts: CreditAccount[],
  alreadyInFlightEntryIds: ReadonlySet<string> = new Set(),
  nowIso: string = new Date().toISOString()
): Array<{
  account: CreditAccount;
  newEntries: CreditLedgerEntry[];
}> {
  if (orders.length === 0 || accounts.length === 0) return [];

  const accountById = new Map(accounts.map((a) => [a.id, a]));
  const pendingByAccount = new Map<string, B2BOrder[]>();

  for (const order of orders) {
    if (
      order.paymentMethod !== 'monthly_tab' ||
      order.status === 'cancelled' ||
      !order.creditAccountId
    ) {
      continue;
    }
    const account = accountById.get(order.creditAccountId);
    if (!account) continue;

    const deterministicEntryId = `led_ord_${order.id}`;
    const alreadyCharged = (account.ledger || []).some(
      (e) => e.id === deterministicEntryId || e.orderId === order.id
    );
    if (alreadyCharged || alreadyInFlightEntryIds.has(deterministicEntryId)) continue;

    const list = pendingByAccount.get(account.id) || [];
    list.push(order);
    pendingByAccount.set(account.id, list);
  }

  const plans: Array<{ account: CreditAccount; newEntries: CreditLedgerEntry[] }> = [];

  for (const [accountId, pendingOrders] of pendingByAccount.entries()) {
    const account = accountById.get(accountId);
    if (!account || pendingOrders.length === 0) continue;

    // Sort oldest first so running balanceAfter reflects chronological order
    const ordered = [...pendingOrders].sort((a, b) =>
      (a.createdAt || '').localeCompare(b.createdAt || '')
    );

    let runningBalance = Math.max(0, Math.round(account.currentBalance * 100) / 100);
    const newEntries: CreditLedgerEntry[] = [];

    for (const order of ordered) {
      const amount = Math.max(0.01, Math.round(order.grandTotal * 100) / 100);
      runningBalance = Math.round((runningBalance + amount) * 100) / 100;
      newEntries.push({
        id: `led_ord_${order.id}`,
        accountId: account.id,
        type: 'charge',
        amount,
        balanceAfter: runningBalance,
        orderId: order.id,
        note: `طلب آجل #${order.orderNumber}`,
        createdAt: order.createdAt || nowIso,
      });
    }

    plans.push({
      account: {
        ...account,
        currentBalance: runningBalance,
        updatedAt: nowIso,
        ledger: [...newEntries.slice().reverse(), ...(account.ledger || [])],
      },
      newEntries,
    });
  }

  return plans;
}

/**
 * Resolves a safe storefront product image URL, replacing dead legacy `/api/media/*` paths
 * (from pre-Firestore deployments) or empty strings with a clean bundled category fallback
 * so browsers never emit 404 errors or render broken image icons.
 */
export function resolveCategoryFallbackImage(category?: string): string {
  const cat = (category || '').toLowerCase();
  if (cat.includes('produce') || cat.includes('veg')) {
    return '/images/catalog/fresh-vegetables.jpg';
  }
  if (cat.includes('clean')) {
    return '/images/catalog/cleaning-supplies.jpg';
  }
  return '/images/catalog/takeaway-packaging.jpg';
}

export function resolveSafeProductImageUrl(imageUrl?: string, category?: string): string {
  const trimmed = (imageUrl || '').trim();
  if (!trimmed || trimmed.startsWith('/api/media/')) {
    return resolveCategoryFallbackImage(category);
  }
  return trimmed;
}
