import {
  B2BOrder,
  B2BOrderItem,
  BulkPriceTier,
  CartEntry,
  CatalogCategory,
  CutoffStatus,
  DEFAULT_CATEGORIES,
  IndexedWholesaleProduct,
  Lang,
  MorningBatchItem,
  ProductCategory,
  StoreConfig,
  WHOLESALE_UNITS,
  WholesaleProduct,
  WholesaleUnit,
} from '../types/tawrida';
import { calculateVatBreakdown } from './zatca';
import { findCuratedPlasticsEntry } from '../data/plasticsCatalog';

/**
 * Converts Eastern Arabic-Indic (٠-٩) and Persian (۰-۹) digits to Western ASCII digits (0-9).
 */
export function normalizeArabicDigits(input: string): string {
  return String(input || '')
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

/**
 * Normalizes Arabic & English text for fast, diacritic-insensitive B2B catalog search.
 */
export function normalizeArabicText(input: string): string {
  return normalizeArabicDigits(input)
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Returns default 3 categories merged with any owner-defined custom categories.
 */
export function getAllCategories(
  config?: Pick<StoreConfig, 'customCategories'> | null
): CatalogCategory[] {
  const seen = new Set<string>();
  const list: CatalogCategory[] = [];
  for (const cat of DEFAULT_CATEGORIES) {
    seen.add(cat.id);
    list.push(cat);
  }
  const custom = Array.isArray(config?.customCategories) ? config!.customCategories : [];
  for (const cat of custom) {
    if (!cat?.id || seen.has(cat.id)) continue;
    seen.add(cat.id);
    list.push({
      id: cat.id,
      ar: (cat.ar || cat.en || cat.id).trim(),
      en: (cat.en || cat.ar || cat.id).trim(),
      phaseAr: cat.phaseAr,
      phaseEn: cat.phaseEn,
    });
  }
  return list;
}

export function getCategoryLabel(
  categoryId: string,
  config?: Pick<StoreConfig, 'customCategories'> | null,
  lang: Lang = 'ar'
): string {
  const found = getAllCategories(config).find((c) => c.id === categoryId);
  if (found) return lang === 'ar' ? found.ar : found.en;
  return categoryId;
}

export function slugifyCategoryId(raw: string): string {
  const cleaned = (raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_\-\s]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .slice(0, 48);
  return cleaned || `cat_${Date.now().toString(36)}`;
}

/**
 * Normalizes and validates bulk pricing tiers sorted ascending by minQty.
 */
export function sanitizeBulkTiers(raw?: BulkPriceTier[]): BulkPriceTier[] {
  if (!Array.isArray(raw)) return [];
  const byQty = new Map<number, number>();
  for (const t of raw) {
    const minQty = Math.floor(Number(t?.minQty));
    const unitPrice = Math.round(Number(t?.unitPrice) * 100) / 100;
    if (Number.isFinite(minQty) && minQty >= 2 && Number.isFinite(unitPrice) && unitPrice > 0) {
      byQty.set(minQty, unitPrice);
    }
  }
  return Array.from(byQty.entries())
    .map(([minQty, unitPrice]) => ({ minQty, unitPrice }))
    .sort((a, b) => a.minQty - b.minQty)
    .slice(0, 10);
}

export function parseBulkTiersString(raw?: string): BulkPriceTier[] {
  if (!raw || !raw.trim()) return [];
  const parts = raw.split(/[|;]/).map((s) => s.trim()).filter(Boolean);
  const parsed: BulkPriceTier[] = [];
  for (const part of parts) {
    const [qStr, pStr] = part.split(':').map((s) => s.trim());
    const minQty = Number(qStr);
    const unitPrice = Number(pStr);
    if (Number.isFinite(minQty) && minQty >= 2 && Number.isFinite(unitPrice) && unitPrice > 0) {
      parsed.push({ minQty, unitPrice });
    }
  }
  return sanitizeBulkTiers(parsed);
}

export function formatBulkTiersString(tiers?: BulkPriceTier[]): string {
  return sanitizeBulkTiers(tiers)
    .map((t) => `${t.minQty}:${t.unitPrice}`)
    .join('|');
}

/**
 * Normalizes a Saudi phone number into canonical 9665XXXXXXXX format for matching
 * Repeat Last Order and Monthly Tab credit eligibility across devices.
 */
export function normalizePhoneKey(raw: string): string {
  const digits = normalizeArabicDigits(raw || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('00966')) return digits.slice(2);
  if (digits.startsWith('966')) return digits;
  if (digits.startsWith('05') && digits.length === 10) return `966${digits.slice(1)}`;
  if (digits.startsWith('5') && digits.length === 9) return `966${digits}`;
  return digits;
}

/**
 * Validates that a phone number looks like a usable Saudi mobile or landline number.
 */
export function isValidSaudiPhone(raw: string): boolean {
  const key = normalizePhoneKey(raw);
  return key.length >= 9 && key.length <= 15;
}

/**
 * Computes base effective unit price (respecting valid salePrice).
 */
export function getEffectivePrice(
  product: Pick<WholesaleProduct, 'price' | 'salePrice' | 'bulkTiers'>,
  quantity: number = 1
): number {
  let best =
    typeof product.salePrice === 'number' &&
    product.salePrice > 0 &&
    product.salePrice < product.price
      ? product.salePrice
      : product.price;

  if (quantity >= 2 && Array.isArray(product.bulkTiers) && product.bulkTiers.length > 0) {
    for (const tier of sanitizeBulkTiers(product.bulkTiers)) {
      if (quantity >= tier.minQty && tier.unitPrice < best) {
        best = tier.unitPrice;
      }
    }
  }
  return Math.round(best * 100) / 100;
}

/**
 * Computes per-unit profit and profit margin percentage from sell price & purchase cost.
 */
export function calculateProfitMargin(
  sellPrice: number,
  costPrice?: number
): { profit: number; marginPct: number } | null {
  if (
    typeof costPrice !== 'number' ||
    !Number.isFinite(costPrice) ||
    costPrice <= 0 ||
    !Number.isFinite(sellPrice) ||
    sellPrice <= 0
  ) {
    return null;
  }
  const profit = Math.round((sellPrice - costPrice) * 100) / 100;
  const marginPct = Math.round((profit / sellPrice) * 1000) / 10;
  return { profit, marginPct };
}

/**
 * Clamps and normalizes a VIP client custom discount percentage (0 to 50%).
 */
export function sanitizeDiscountPercent(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.min(50, Math.round(num * 10) / 10);
}

/**
 * Precomputes a single lowercase diacritic-normalized search index string per product
 * so typing in search on low-end Android phones runs in <1ms without re-normalizing on every keystroke.
 */
export function buildSearchIndex(product: WholesaleProduct): string {
  const parts = [
    product.sku,
    product.barcode || '',
    product.nameAr,
    product.nameEn,
    product.subCategory || '',
    product.category,
    product.unitLabelAr,
    product.unitLabelEn,
    product.packSpecsAr,
    product.packSpecsEn,
  ];
  return normalizeArabicText(parts.join(' '));
}

export function indexWholesaleProducts(products: WholesaleProduct[]): IndexedWholesaleProduct[] {
  return products.map((product) => ({
    ...product,
    _searchIndex: buildSearchIndex(product),
  }));
}

/**
 * Fast token-based filter using the precomputed search index.
 */
export function filterIndexedProducts(
  products: IndexedWholesaleProduct[],
  query: string,
  category: ProductCategory | 'all'
): IndexedWholesaleProduct[] {
  const normalizedQuery = normalizeArabicText(query || '');
  const tokens = normalizedQuery ? normalizedQuery.split(/\s+/).filter(Boolean) : [];

  return products.filter((p) => {
    if (!p.active) return false;
    if (category !== 'all' && p.category !== category) return false;
    if (tokens.length === 0) return true;
    return tokens.every((t) => p._searchIndex.includes(t));
  });
}

/**
 * Strict bounded pagination (36 items per page default) to keep DOM tiny on older Android devices.
 */
export function paginateItems<T>(
  items: T[],
  page: number,
  pageSize: number = 36
): {
  pageItems: T[];
  currentPage: number;
  totalPages: number;
  totalItems: number;
  startIndex: number;
  endIndex: number;
} {
  const safeSize = Math.max(1, Math.min(40, Math.floor(pageSize)));
  const totalItems = items.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const currentPage = Math.max(1, Math.min(totalPages, Math.floor(page) || 1));
  const startIndex = (currentPage - 1) * safeSize;
  const endIndex = Math.min(totalItems, startIndex + safeSize);
  return {
    pageItems: items.slice(startIndex, endIndex),
    currentPage,
    totalPages,
    totalItems,
    startIndex,
    endIndex,
  };
}

/**
 * Formats 24-hour "HH:mm" into clean Arabic and English 12-hour strings.
 */
export function formatTime12h(hhmm: string): { ar: string; en: string } {
  const match = /^(\d{1,2}):(\d{2})$/.exec((hhmm || '').trim());
  const h24 = match ? Math.min(23, Math.max(0, parseInt(match[1], 10))) : 22;
  const mins = match ? Math.min(59, Math.max(0, parseInt(match[2], 10))) : 0;
  const isPm = h24 >= 12;
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const minStr = String(mins).padStart(2, '0');
  return {
    ar: `${h12}:${minStr} ${isPm ? 'مساءً' : 'صباحاً'}`,
    en: `${h12}:${minStr} ${isPm ? 'PM' : 'AM'}`,
  };
}

/**
 * Evaluates live order cutoff status in Saudi Arabia time (Asia/Riyadh, UTC+3)
 * and calculates the target morning delivery batch date.
 */
export function evaluateCutoffStatus(config: StoreConfig, now: Date = new Date()): CutoffStatus {
  const [cutH, cutM] = (config.cutoffTime || '22:00').split(':').map((n) => parseInt(n, 10) || 0);
  const [delH, delM] = (config.deliveryTime || '07:00').split(':').map((n) => parseInt(n, 10) || 0);

  // Extract Riyadh (UTC+3) date/time parts reliably regardless of server/browser timezone
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Riyadh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);

  const getPart = (type: string) => parseInt(parts.find((p) => p.type === type)?.value || '0', 10);
  const ksaYear = getPart('year');
  const ksaMonth = getPart('month');
  const ksaDay = getPart('day');
  const ksaHour = getPart('hour') % 24;
  const ksaMinute = getPart('minute');

  const nowMinutes = ksaHour * 60 + ksaMinute;
  const cutoffMinutes = cutH * 60 + cutM;
  const deliveryMinutes = delH * 60 + delM;
  const isBeforeCutoff = nowMinutes < cutoffMinutes;

  // If cutoff is before morning delivery on the same calendar day (e.g., 01:00 cutoff for 07:00 run),
  // orders before cutoff deliver today (+0), orders after cutoff deliver tomorrow (+1).
  // Otherwise (standard evening cutoff like 22:00 for 07:00 run), before cutoff -> tomorrow (+1), after -> day after (+2).
  const isSameDayCutoff = cutoffMinutes < deliveryMinutes;
  const daysToAdd = isSameDayCutoff ? (isBeforeCutoff ? 0 : 1) : isBeforeCutoff ? 1 : 2;

  const targetUtc = new Date(Date.UTC(ksaYear, ksaMonth - 1, ksaDay + daysToAdd));
  const yyyy = targetUtc.getUTCFullYear();
  const mm = String(targetUtc.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(targetUtc.getUTCDate()).padStart(2, '0');

  const minutesUntilCutoff = isBeforeCutoff
    ? cutoffMinutes - nowMinutes
    : 24 * 60 - nowMinutes + cutoffMinutes;

  const cutFmt = formatTime12h(config.cutoffTime || '22:00');
  const delFmt = formatTime12h(config.deliveryTime || '07:00');

  return {
    isBeforeCutoff,
    cutoffTimeFormattedAr: cutFmt.ar,
    cutoffTimeFormattedEn: cutFmt.en,
    deliveryTimeFormattedAr: delFmt.ar,
    deliveryTimeFormattedEn: delFmt.en,
    targetDeliveryDate: `${yyyy}-${mm}-${dd}`,
    minutesUntilCutoff,
  };
}

export interface OrderCalculationResult {
  valid: boolean;
  errorAr?: string;
  errorEn?: string;
  items: B2BOrderItem[];
  itemsSummary: string;
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  deliveryFee: number;
  vatAmount: number;
  grandTotal: number;
}

/**
 * Shared authoritative order validation & pricing calculation.
 * Never trusts client-submitted prices or totals.
 */
export function calculateAuthoritativeOrder(
  entries: CartEntry[],
  catalog: WholesaleProduct[],
  config: StoreConfig,
  options?: { discountPercent?: number }
): OrderCalculationResult {
  const discountPercent = sanitizeDiscountPercent(options?.discountPercent);
  if (!Array.isArray(entries) || entries.length === 0) {
    return {
      valid: false,
      errorAr: 'السلة فارغة — أضف صنفاً واحداً على الأقل.',
      errorEn: 'Cart is empty — add at least one item.',
      items: [],
      itemsSummary: '',
      subtotal: 0,
      discountPercent,
      discountAmount: 0,
      deliveryFee: 0,
      vatAmount: 0,
      grandTotal: 0,
    };
  }

  if (entries.length > 100) {
    return {
      valid: false,
      errorAr: 'الحد الأقصى للطلب الواحد هو 100 صنف.',
      errorEn: 'Maximum 100 line items per order.',
      items: [],
      itemsSummary: '',
      subtotal: 0,
      discountPercent,
      discountAmount: 0,
      deliveryFee: 0,
      vatAmount: 0,
      grandTotal: 0,
    };
  }

  const productMap = new Map(catalog.map((p) => [p.id, p]));
  const mergedQty = new Map<string, number>();

  for (const entry of entries) {
    const qty = Number(entry.quantity);
    if (!entry.productId || !Number.isFinite(qty) || qty <= 0) {
      return {
        valid: false,
        errorAr: 'كمية غير صالحة في السلة.',
        errorEn: 'Invalid item quantity in cart.',
        items: [],
        itemsSummary: '',
        subtotal: 0,
        discountPercent,
        discountAmount: 0,
        deliveryFee: 0,
        vatAmount: 0,
        grandTotal: 0,
      };
    }
    mergedQty.set(entry.productId, (mergedQty.get(entry.productId) || 0) + qty);
  }

  const items: B2BOrderItem[] = [];
  let subtotal = 0;

  for (const [productId, quantity] of mergedQty.entries()) {
    const product = productMap.get(productId);
    if (!product || !product.active) {
      return {
        valid: false,
        errorAr: 'أحد الأصناف المطلوبة لم يعد متوفراً في الكتالوج.',
        errorEn: 'One of the requested items is no longer available.',
        items: [],
        itemsSummary: '',
        subtotal: 0,
        discountPercent,
        discountAmount: 0,
        deliveryFee: 0,
        vatAmount: 0,
        grandTotal: 0,
      };
    }

    if (!product.inStock || product.stockQuantity <= 0) {
      return {
        valid: false,
        errorAr: `الصنف "${product.nameAr}" نفد من المخزون حالياً.`,
        errorEn: `"${product.nameEn}" is currently out of stock.`,
        items: [],
        itemsSummary: '',
        subtotal: 0,
        discountPercent,
        discountAmount: 0,
        deliveryFee: 0,
        vatAmount: 0,
        grandTotal: 0,
      };
    }

    if (quantity < product.moq) {
      return {
        valid: false,
        errorAr: `الحد الأدنى لطلب "${product.nameAr}" هو ${product.moq} ${product.unitLabelAr}.`,
        errorEn: `Minimum order quantity for "${product.nameEn}" is ${product.moq} ${product.unitLabelEn}.`,
        items: [],
        itemsSummary: '',
        subtotal: 0,
        discountPercent,
        discountAmount: 0,
        deliveryFee: 0,
        vatAmount: 0,
        grandTotal: 0,
      };
    }

    if (quantity > product.stockQuantity) {
      return {
        valid: false,
        errorAr: `الكمية المطلوبة من "${product.nameAr}" تتجاوز المتوفر (${product.stockQuantity} ${product.unitLabelAr}).`,
        errorEn: `Requested quantity for "${product.nameEn}" exceeds available stock (${product.stockQuantity} ${product.unitLabelEn}).`,
        items: [],
        itemsSummary: '',
        subtotal: 0,
        discountPercent,
        discountAmount: 0,
        deliveryFee: 0,
        vatAmount: 0,
        grandTotal: 0,
      };
    }

    const unitPrice = getEffectivePrice(product, quantity);
    const lineTotal = Math.round(unitPrice * quantity * 100) / 100;
    subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

    items.push({
      productId: product.id,
      sku: product.sku,
      nameAr: product.nameAr,
      nameEn: product.nameEn,
      category: product.category,
      unit: product.unit,
      unitLabelAr: product.unitLabelAr,
      unitLabelEn: product.unitLabelEn,
      packSpecsAr: product.packSpecsAr,
      unitPrice,
      quantity,
      lineTotal,
      imageUrl: product.imageUrl,
    });
  }

  const discountAmount =
    discountPercent > 0 ? Math.round(subtotal * (discountPercent / 100) * 100) / 100 : 0;
  const discountedSubtotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);

  const deliveryFee =
    config.freeDeliveryThreshold > 0 && discountedSubtotal >= config.freeDeliveryThreshold
      ? 0
      : Math.max(0, Number(config.deliveryFee) || 0);

  const preVatTotal = Math.round((discountedSubtotal + deliveryFee) * 100) / 100;
  const vat = calculateVatBreakdown(
    preVatTotal,
    config.pricesIncludeVat,
    config.vatRate,
    config.zatcaComplianceType
  );

  const itemsSummary = items
    .map((item) => `${item.quantity} ${item.unitLabelAr} ${item.nameAr}`)
    .join('، ')
    .slice(0, 990);

  return {
    valid: true,
    items,
    itemsSummary,
    subtotal,
    discountPercent,
    discountAmount,
    deliveryFee,
    vatAmount: vat.vatAmount,
    grandTotal: vat.totalWithVat,
  };
}

export interface AdjustedOrderItemInput {
  productId: string;
  quantity: number;
  unitPrice?: number;
}

export interface RecalculatedOrderResult {
  valid: boolean;
  errorAr?: string;
  errorEn?: string;
  updatedOrder?: B2BOrder;
  /** Positive means stock returned to warehouse; negative means additional stock deducted */
  stockDeltas: Array<{ productId: string; delta: number }>;
  /** newGrandTotal - oldGrandTotal (positive = extra charge, negative = credit refund) */
  creditDelta: number;
}

/**
 * 5 AM Short-Ship & Market Adjustment Engine:
 * Allows admin to adjust quantities (including setting to 0 for unavailable items) or
 * unit prices on an existing order before delivery, recalculating ZATCA VAT, delivery fee,
 * stock return deltas, and monthly-tab balance delta atomically.
 */
export function recalculateAdjustedOrder(
  existing: B2BOrder,
  edits: AdjustedOrderItemInput[],
  config: StoreConfig,
  adjustmentNote?: string
): RecalculatedOrderResult {
  if (!Array.isArray(edits) || edits.length === 0) {
    return {
      valid: false,
      errorAr: 'لم يتم إرسال تعديلات للطلب.',
      errorEn: 'No item adjustments provided.',
      stockDeltas: [],
      creditDelta: 0,
    };
  }

  const editMap = new Map(edits.map((e) => [e.productId, e]));
  const updatedItems: B2BOrderItem[] = [];
  const stockDeltas: Array<{ productId: string; delta: number }> = [];
  let subtotal = 0;

  for (const orig of existing.items) {
    const edit = editMap.get(orig.productId);
    const nextQty = edit !== undefined ? Number(edit.quantity) : orig.quantity;
    if (!Number.isFinite(nextQty) || nextQty < 0) {
      return {
        valid: false,
        errorAr: `كمية غير صالحة للصنف "${orig.nameAr}".`,
        errorEn: `Invalid quantity for "${orig.nameEn}".`,
        stockDeltas: [],
        creditDelta: 0,
      };
    }

    const roundedQty = Math.round(nextQty * 1000) / 1000;
    const stockReturn = Math.round((orig.quantity - roundedQty) * 1000) / 1000;
    if (stockReturn !== 0) {
      stockDeltas.push({ productId: orig.productId, delta: stockReturn });
    }

    if (roundedQty <= 0) {
      // Dropped due to 5 AM market shortage
      continue;
    }

    const nextUnitPrice =
      edit?.unitPrice !== undefined && Number.isFinite(Number(edit.unitPrice)) && Number(edit.unitPrice) >= 0
        ? Math.round(Number(edit.unitPrice) * 100) / 100
        : orig.unitPrice;
    const lineTotal = Math.round(nextUnitPrice * roundedQty * 100) / 100;
    subtotal = Math.round((subtotal + lineTotal) * 100) / 100;

    updatedItems.push({
      ...orig,
      quantity: roundedQty,
      unitPrice: nextUnitPrice,
      lineTotal,
    });
  }

  if (updatedItems.length === 0) {
    return {
      valid: false,
      errorAr: 'يجب الإبقاء على صنف واحد على الأقل، أو إلغاء الطلب بالكامل.',
      errorEn: 'Keep at least one item, or cancel the order instead.',
      stockDeltas: [],
      creditDelta: 0,
    };
  }

  const discountPercent = sanitizeDiscountPercent(existing.discountPercent);
  const discountAmount =
    discountPercent > 0 ? Math.round(subtotal * (discountPercent / 100) * 100) / 100 : 0;
  const discountedSubtotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);

  const deliveryFee =
    config.freeDeliveryThreshold > 0 && discountedSubtotal >= config.freeDeliveryThreshold
      ? 0
      : Math.max(0, Number(config.deliveryFee) || 0);

  const preVatTotal = Math.round((discountedSubtotal + deliveryFee) * 100) / 100;
  const vat = calculateVatBreakdown(
    preVatTotal,
    config.pricesIncludeVat,
    config.vatRate,
    config.zatcaComplianceType
  );

  const itemsSummary = updatedItems
    .map((item) => `${item.quantity} ${item.unitLabelAr} ${item.nameAr}`)
    .join('، ')
    .slice(0, 990);

  const nowIso = new Date().toISOString();
  const cleanNote = (adjustmentNote ?? existing.adjustmentNote ?? '').trim().slice(0, 300);

  const updatedOrder: B2BOrder = {
    ...existing,
    items: updatedItems,
    itemsSummary,
    subtotal,
    ...(discountPercent > 0 ? { discountPercent, discountAmount } : {}),
    deliveryFee,
    vatAmount: vat.vatAmount,
    grandTotal: vat.totalWithVat,
    ...(cleanNote ? { adjustmentNote: cleanNote } : {}),
    adjustedAt: nowIso,
    updatedAt: nowIso,
  };

  const creditDelta = Math.round((updatedOrder.grandTotal - existing.grandTotal) * 100) / 100;

  return {
    valid: true,
    updatedOrder,
    stockDeltas,
    creditDelta,
  };
}

/**
 * Morning Supplier Batch Sheet Aggregator (Critical B2B Feature):
 * Aggregates all overnight/active restaurant orders into total quantities per product
 * so warehouse & produce suppliers pack one single morning run effortlessly.
 */
export function aggregateMorningBatch(
  orders: B2BOrder[],
  options?: {
    batchDate?: string;
    includeStatuses?: B2BOrder['status'][];
    categoryFilter?: ProductCategory | 'all';
  }
): MorningBatchItem[] {
  const allowedStatuses = new Set(
    options?.includeStatuses || ['new', 'preparing']
  );

  const grouped = new Map<string, MorningBatchItem>();

  for (const order of orders) {
    if (!allowedStatuses.has(order.status)) continue;
    if (options?.batchDate && options.batchDate !== 'all' && order.cutoffBatchDate !== options.batchDate) {
      continue;
    }

    for (const item of order.items || []) {
      if (
        options?.categoryFilter &&
        options.categoryFilter !== 'all' &&
        item.category !== options.categoryFilter
      ) {
        continue;
      }

      const existing = grouped.get(item.productId);
      if (existing) {
        existing.totalQuantity = Math.round((existing.totalQuantity + item.quantity) * 1000) / 1000;
        existing.orderCount += 1;
        existing.totalValue = Math.round((existing.totalValue + item.lineTotal) * 100) / 100;
        existing.restaurants.push({
          orderNumber: order.orderNumber,
          restaurantName: order.restaurantName,
          quantity: item.quantity,
        });
      } else {
        grouped.set(item.productId, {
          productId: item.productId,
          sku: item.sku,
          nameAr: item.nameAr,
          nameEn: item.nameEn,
          category: item.category,
          unit: item.unit,
          unitLabelAr: item.unitLabelAr,
          unitLabelEn: item.unitLabelEn,
          packSpecsAr: item.packSpecsAr,
          totalQuantity: item.quantity,
          orderCount: 1,
          totalValue: item.lineTotal,
          restaurants: [
            {
              orderNumber: order.orderNumber,
              restaurantName: order.restaurantName,
              quantity: item.quantity,
            },
          ],
        });
      }
    }
  }

  const categoryRank: Record<string, number> = {
    produce: 0,
    disposables: 1,
    cleaning: 2,
  };

  return Array.from(grouped.values()).sort((a, b) => {
    const rankA = categoryRank[a.category] ?? 3;
    const rankB = categoryRank[b.category] ?? 3;
    const rankDiff = rankA - rankB;
    if (rankDiff !== 0) return rankDiff;
    return b.totalQuantity - a.totalQuantity;
  });
}

export interface DriverRunSummary {
  stops: B2BOrder[];
  totalStops: number;
  deliveredStops: number;
  pendingStops: number;
  totalCodToCollect: number;
  totalCodCollected: number;
  totalOnTabValue: number;
  totalBankTransferValue: number;
  totalRunValue: number;
}

/**
 * Builds the 7 AM Driver Delivery Run Sheet with stop ordering (pending first)
 * and exact COD cash-to-collect totals vs. monthly tab and bank transfer stops.
 */
export function buildDriverDeliverySummary(
  orders: B2BOrder[],
  batchDate: string = 'all'
): DriverRunSummary {
  const filtered = orders.filter((o) => {
    if (o.status === 'cancelled') return false;
    if (batchDate !== 'all' && o.cutoffBatchDate !== batchDate) return false;
    return true;
  });

  const statusOrder: Record<B2BOrder['status'], number> = {
    out_for_delivery: 0,
    preparing: 1,
    new: 2,
    delivered: 3,
    cancelled: 4,
  };

  const stops = [...filtered].sort((a, b) => {
    const diff = statusOrder[a.status] - statusOrder[b.status];
    if (diff !== 0) return diff;
    return a.createdAt.localeCompare(b.createdAt);
  });

  let deliveredStops = 0;
  let totalCodToCollect = 0;
  let totalCodCollected = 0;
  let totalOnTabValue = 0;
  let totalBankTransferValue = 0;
  let totalRunValue = 0;

  for (const stop of stops) {
    totalRunValue = Math.round((totalRunValue + stop.grandTotal) * 100) / 100;
    if (stop.status === 'delivered') {
      deliveredStops += 1;
    }
    if (stop.paymentMethod === 'cod') {
      if (stop.paymentStatus === 'paid') {
        totalCodCollected = Math.round((totalCodCollected + stop.grandTotal) * 100) / 100;
      } else {
        totalCodToCollect = Math.round((totalCodToCollect + stop.grandTotal) * 100) / 100;
      }
    } else if (stop.paymentMethod === 'monthly_tab') {
      totalOnTabValue = Math.round((totalOnTabValue + stop.grandTotal) * 100) / 100;
    } else if (stop.paymentMethod === 'bank_transfer') {
      totalBankTransferValue = Math.round((totalBankTransferValue + stop.grandTotal) * 100) / 100;
    }
  }

  return {
    stops,
    totalStops: stops.length,
    deliveredStops,
    pendingStops: stops.length - deliveredStops,
    totalCodToCollect,
    totalCodCollected,
    totalOnTabValue,
    totalBankTransferValue,
    totalRunValue,
  };
}

/**
 * Generates a 1-tap Google Maps navigation link for the driver:
 * prefers the restaurant's saved GPS pin URL, falling back to an address + city query.
 */
export function buildGoogleMapsDirectionsUrl(
  order: Pick<B2BOrder, 'gpsUrl' | 'deliveryAddress' | 'restaurantName'>,
  config?: Pick<StoreConfig, 'cityAr'> | null
): string {
  if (order.gpsUrl && /^https?:\/\//i.test(order.gpsUrl.trim())) {
    return order.gpsUrl.trim();
  }
  const query = [order.restaurantName, order.deliveryAddress, config?.cityAr || '']
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join(' ');
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/**
 * Generates a 1-tap WhatsApp "Driver On The Way" notification to the restaurant.
 */
export function buildDriverOnTheWayWhatsAppUrl(
  order: B2BOrder,
  config: Pick<StoreConfig, 'storeNameAr' | 'storeNameEn'>,
  lang: Lang = 'ar'
): string {
  const cleanPhone = normalizePhoneKey(order.contactPhone);
  const codNoteAr =
    order.paymentMethod === 'cod' && order.paymentStatus !== 'paid'
      ? `\nالمبلغ المطلوب عند الاستلام: *${order.grandTotal.toFixed(2)} ر.س*`
      : order.paymentMethod === 'monthly_tab'
        ? '\nالدفع: مسجل على الآجل الشهري'
        : '';
  const codNoteEn =
    order.paymentMethod === 'cod' && order.paymentStatus !== 'paid'
      ? `\nCash to collect on delivery: *${order.grandTotal.toFixed(2)} SAR*`
      : order.paymentMethod === 'monthly_tab'
        ? '\nPayment: Approved Monthly Tab'
        : '';

  const text =
    lang === 'en'
      ? `Hello ${order.restaurantName}, your *${config.storeNameEn}* morning delivery (#${order.orderNumber}) is on the way now!${codNoteEn}`
      : `السلام عليكم *${order.restaurantName}*، مندوب *${config.storeNameAr}* في الطريق إليكم الآن لتسليم طلبكم رقم *#${order.orderNumber}* (${order.items.length} أصناف).${codNoteAr}`;

  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

/**
 * Exports Morning Supplier Batch Sheet to UTF-8 BOM CSV for Excel/Google Sheets.
 */
export function exportMorningBatchCsv(items: MorningBatchItem[], batchLabel: string): string {
  const headers = [
    'Batch Date',
    'SKU',
    'Product (AR)',
    'Product (EN)',
    'Category',
    'Total Quantity',
    'Unit (AR)',
    'Unit (EN)',
    'Pack Specs',
    'Orders Count',
    'Restaurant Breakdown',
    'Total Value (SAR)',
  ];

  const escape = (val: unknown) => {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = items.map((item) => [
    batchLabel,
    item.sku,
    item.nameAr,
    item.nameEn,
    item.category,
    item.totalQuantity,
    item.unitLabelAr,
    item.unitLabelEn,
    item.packSpecsAr,
    item.orderCount,
    item.restaurants.map((r) => `${r.restaurantName} (${r.quantity})`).join(' | '),
    item.totalValue.toFixed(2),
  ]);

  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
}

/**
 * Exports Tawrida catalog to CSV (with UTF-8 BOM for Arabic Excel compatibility).
 */
export function exportTawridaCatalogCsv(products: WholesaleProduct[]): string {
  const headers = [
    'sku',
    'name_ar',
    'name_en',
    'category',
    'unit',
    'pack_specs_ar',
    'pack_specs_en',
    'price',
    'sale_price',
    'cost_price',
    'bulk_tiers',
    'moq',
    'stock',
    'active',
    'image_url',
  ];

  const escape = (val: unknown) => {
    let s = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(s)) {
      s = `'${s}`;
    }
    if (s.includes(',') || s.includes('"') || s.includes('\n') || s.includes('\r')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };

  const rows = products.map((p) => [
    p.sku,
    p.nameAr,
    p.nameEn,
    p.category,
    p.unit,
    p.packSpecsAr,
    p.packSpecsEn,
    p.price,
    p.salePrice ?? '',
    p.costPrice ?? '',
    formatBulkTiersString(p.bulkTiers),
    p.moq,
    p.stockQuantity,
    p.active ? 'yes' : 'no',
    p.imageUrl,
  ]);

  return '\uFEFF' + [headers.join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
}

const DEFAULT_CSV_IMAGE_BY_CATEGORY: Record<string, string> = {
  disposables: '/images/catalog/takeaway-packaging.jpg',
  cleaning: '/images/catalog/cleaning-supplies.jpg',
  produce: '/images/catalog/fresh-vegetables.jpg',
};

/**
 * Returns a clean local category/sub-category fallback photo when an external image
 * is missing or temporarily unavailable.
 */
export function getProductFallbackImageUrl(
  product: Pick<WholesaleProduct, 'category' | 'subCategory'>
): string {
  const sub = (product.subCategory || '').toLowerCase();
  if (sub === 'bags_liners') return '/images/catalog/garbage-bags.jpg';
  if (sub === 'cutlery_skewers' || sub === 'tissues_rolls') {
    return '/images/catalog/cutlery-napkins.jpg';
  }
  if (sub === 'cleaning_pos' || sub === 'gloves_hygiene') {
    return '/images/catalog/cleaning-supplies.jpg';
  }
  return DEFAULT_CSV_IMAGE_BY_CATEGORY[product.category] || '/images/catalog/takeaway-packaging.jpg';
}

/**
 * Normalizes Google Drive share/view image URLs into direct thumbnail URLs that
 * load reliably inside <img> elements on Safari/Chrome/iOS.
 */
export function normalizeProductImageUrl(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;

  const driveUcMatch = trimmed.match(/drive\.google\.com\/uc\?[^#]*[?&]id=([a-zA-Z0-9_-]+)/i);
  if (driveUcMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveUcMatch[1]}=w800`;
  }
  const driveFileMatch = trimmed.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/i);
  if (driveFileMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveFileMatch[1]}=w800`;
  }
  const driveOpenMatch = trimmed.match(/drive\.google\.com\/open\?[^#]*[?&]id=([a-zA-Z0-9_-]+)/i);
  if (driveOpenMatch?.[1]) {
    return `https://lh3.googleusercontent.com/d/${driveOpenMatch[1]}=w800`;
  }

  return trimmed;
}

export function parseCsvRow(line: string, delimiter = ','): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function detectCsvDelimiter(headerLine: string): string {
  const commaCount = (headerLine.match(/,/g) || []).length;
  const semiCount = (headerLine.match(/;/g) || []).length;
  const tabCount = (headerLine.match(/\t/g) || []).length;
  if (semiCount > commaCount && semiCount >= tabCount) return ';';
  if (tabCount > commaCount && tabCount > semiCount) return '\t';
  return ',';
}

export function inferUnitFromCsvValue(rawUnit?: string): {
  unit: WholesaleUnit;
  packSpecsAr: string;
  packSpecsEn: string;
} {
  const cleaned = (rawUnit || '').trim();
  const lower = cleaned.toLowerCase();

  // Extract optional bilingual labels like "Foam Crate (فلين)"
  const parenMatch = cleaned.match(/^(.+?)\s*\((.+?)\)\s*$/);
  const extractedEn = parenMatch ? parenMatch[1].trim() : '';
  const extractedAr = parenMatch ? parenMatch[2].trim() : '';

  let unit: WholesaleUnit = 'carton';
  if (lower in WHOLESALE_UNITS) {
    unit = lower as WholesaleUnit;
  } else if (/carton|كرتون/.test(lower)) {
    unit = 'carton';
  } else if (/crate|فلين|صندوق/.test(lower)) {
    unit = 'crate';
  } else if (/\bkg\b|kilo|weight|كيلو|وزن|كجم/.test(lower)) {
    unit = 'kg';
  } else if (/sack|bag|كيس|شوال/.test(lower)) {
    unit = 'sack';
  } else if (/pack|piece|box|punnet|plate|tray|علبة|علبه|صحن|حبة|حبه|عبوة|عبوه|شدة|شده|ربطة|ربطه/.test(lower)) {
    unit = 'pack';
  }

  return {
    unit,
    packSpecsAr: extractedAr || WHOLESALE_UNITS[unit].ar,
    packSpecsEn: extractedEn || WHOLESALE_UNITS[unit].en,
  };
}

export function inferCategoryFromProductName(
  nameAr: string,
  nameEn: string,
  fallbackCategory = 'disposables'
): string {
  const text = normalizeArabicText(`${nameAr} ${nameEn}`);
  if (
    /(طماطم|خيار|بصل|خس|بطاط|برتقال|ليمون|موز|جزر|ثوم|فلفل|زنجبيل|قرع|ملفوف|جرجير|كزبر|رمان|تفاح|عنب|نعناع|بقدونس|كوس|باذنجان|فراول|مانجو|خضار|فواك|بامي|ملوخي|شبت|سبانخ|فجل|لفت|شمندر|يوسفي|افندي|كيوي|اناناس|بطيخ|شمام|خوخ|مشمش|كمثر|جواف|توت|تمر|ذر|فاصولي|بازل|بروكلي|زهر|قرنبيط|كرفس|كرات|فطر|مشروم|افوكاد|ورقي|tomato|cucumber|onion|lettuce|potato|orange|lemon|banana|carrot|garlic|pepper|ginger|produce|fruit|veg|herb|mint|parsley|apple|grape|mango|avocado|mushroom)/.test(
      text
    )
  ) {
    return 'produce';
  }
  if (
    /(كلور|صابون|مطهر|منظف|معقم|ممسح|مكنس|ديتول|فيري|شحوم|دهون|ملمع|غسيل|اسفنج|قفاز|bleach|soap|detergent|cleaner|sanitizer|mop|broom|hygiene)/.test(
      text
    )
  ) {
    return 'cleaning';
  }
  return fallbackCategory || 'disposables';
}

/**
 * Parses both Tawrida template CSVs and third-party POS/restaurant CSV sheets
 * (e.g., ID,Product_Name,Price,Unit_ID,Unit,Quantity,Image_URL).
 */
export function parseTawridaCatalogCsv(
  csvText: string,
  options?: { defaultCategory?: string; nowIso?: string }
): WholesaleProduct[] {
  const lines = csvText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length < 2) return [];

  const delimiter = detectCsvDelimiter(lines[0]);
  const normalizeHeader = (h: string) =>
    h
      .replace(/^\uFEFF/, '')
      .trim()
      .toLowerCase()
      .replace(/[\s\-]+/g, '_');

  const headers = parseCsvRow(lines[0], delimiter).map(normalizeHeader);
  const col = (...aliases: string[]): number => {
    for (const alias of aliases) {
      const idx = headers.indexOf(normalizeHeader(alias));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const skuIdx = col('sku', 'id', 'item_id', 'product_id', 'code', 'barcode', 'item_code', 'الرمز');
  const nameArIdx = col(
    'name_ar',
    'product_name',
    'product_name_ar',
    'name',
    'title',
    'item_name',
    'product',
    'الاسم',
    'اسم_الصنف',
    'اسم_المنتج',
    'الصنف'
  );
  const nameEnIdx = col('name_en', 'product_name_en', 'english_name', 'title_en');
  const catIdx = col('category', 'category_id', 'cat', 'section', 'department', 'القسم', 'التصنيف');
  const unitIdx = col('unit', 'uom', 'unit_name', 'packaging', 'الوحدة');
  const packArIdx = col(
    'pack_specs_ar',
    'pack_specs',
    'pack_breakdown',
    'specs_ar',
    'specs',
    'description',
    'التعبئة'
  );
  const packEnIdx = col('pack_specs_en', 'pack_breakdown', 'specs_en');
  const priceIdx = col('selling_price', 'price', 'unit_price', 'wholesale_price', 'السعر');
  const saleIdx = col('sale_price', 'discount_price', 'offer_price', 'سعر_العرض');
  const costIdx = col('cost_price', 'unit_price_(cost)', 'cost', 'purchase_price', 'التكلفة');
  const tiersIdx = col('bulk_tiers', 'tiers', 'volume_pricing');
  const moqIdx = col('moq', 'min_qty', 'min_order', 'الحد_الأدنى');
  const stockIdx = col('stock', 'stock_quantity', 'quantity', 'qty', 'inventory', 'الكمية', 'المخزون');
  const activeIdx = col('active', 'enabled', 'status', 'نشط');
  const imageIdx = col(
    'product_image_url',
    'image_url',
    'image',
    'photo',
    'photo_url',
    'img',
    'picture',
    'الصورة',
    'رابط_الصورة'
  );

  const nowIso = options?.nowIso || new Date().toISOString();
  const defaultCategory =
    options?.defaultCategory && options.defaultCategory !== 'all'
      ? options.defaultCategory
      : 'disposables';
  const parsed: WholesaleProduct[] = [];

  for (let i = 1; i < lines.length; i++) {
    const cells = parseCsvRow(lines[i], delimiter);
    const getCell = (idx: number) => (idx >= 0 ? (cells[idx] ?? '').trim() : '');

    const nameAr = getCell(nameArIdx);
    const nameEn = getCell(nameEnIdx) || nameAr;
    if (!nameAr) continue;

    const sku = getCell(skuIdx) || `TW-SKU-${Date.now()}-${i}`;
    const rawCat = getCell(catIdx);
    const cat = rawCat
      ? /^[a-zA-Z0-9_\-]+$/.test(rawCat)
        ? rawCat
        : slugifyCategoryId(rawCat)
      : inferCategoryFromProductName(nameAr, nameEn, defaultCategory);

    const inferredUnit = inferUnitFromCsvValue(getCell(unitIdx));
    const unit = inferredUnit.unit;

    const rawPriceStr = normalizeArabicDigits(getCell(priceIdx));
    const rawPriceNum = rawPriceStr === '' ? NaN : Number(rawPriceStr);
    const price = Number.isFinite(rawPriceNum) && rawPriceNum >= 0 ? rawPriceNum : 10;

    const rawSaleStr = normalizeArabicDigits(getCell(saleIdx));
    const rawSale = rawSaleStr === '' ? NaN : Number(rawSaleStr);
    const salePrice = Number.isFinite(rawSale) && rawSale > 0 && rawSale < price ? rawSale : undefined;

    const rawCostStr = normalizeArabicDigits(getCell(costIdx));
    const rawCost = rawCostStr === '' ? NaN : Number(rawCostStr);
    const costPrice = Number.isFinite(rawCost) && rawCost >= 0 ? rawCost : undefined;

    const bulkTiers = parseBulkTiersString(getCell(tiersIdx));

    const rawStockStr = normalizeArabicDigits(getCell(stockIdx));
    const rawStockNum = rawStockStr === '' ? NaN : Number(rawStockStr);
    const stockQuantity = Number.isFinite(rawStockNum) ? Math.max(0, Math.floor(rawStockNum)) : 50;

    const rawMoqStr = normalizeArabicDigits(getCell(moqIdx));
    const moq = Math.max(1, Math.floor(Number(rawMoqStr) || 1));

    const safeId = `prod_${sku.toLowerCase().replace(/[^a-z0-9_-]/g, '') || `${Date.now()}_${i}`}`;
    const activeVal = getCell(activeIdx).toLowerCase();
    const active = activeVal !== 'no' && activeVal !== 'false' && activeVal !== '0';

    const rawImage = normalizeProductImageUrl(getCell(imageIdx));
    const imageUrl =
      rawImage || DEFAULT_CSV_IMAGE_BY_CATEGORY[cat] || '/images/catalog/takeaway-packaging.jpg';

    // Rows matching the curated plastics list keep their stable id, aisle and clean names
    // so shopper grouping/translations work. Everything else comes from the CSV row itself.
    const curated = findCuratedPlasticsEntry({ sku, nameAr, nameEn });

    parsed.push({
      id: curated ? curated.id : safeId,
      sku,
      nameAr: curated ? curated.name.ar : nameAr,
      nameEn: curated ? curated.name.en : nameEn,
      ...(curated ? { subCategory: curated.subCategory } : {}),
      category: curated ? 'disposables' : cat,
      unit,
      unitLabelAr: WHOLESALE_UNITS[unit].ar,
      unitLabelEn: WHOLESALE_UNITS[unit].en,
      packSpecsAr: getCell(packArIdx) || inferredUnit.packSpecsAr,
      packSpecsEn: getCell(packEnIdx) || inferredUnit.packSpecsEn,
      price,
      ...(salePrice ? { salePrice } : {}),
      ...(costPrice !== undefined ? { costPrice } : {}),
      ...(bulkTiers.length > 0 ? { bulkTiers } : {}),
      moq,
      stockQuantity,
      inStock: stockQuantity > 0,
      active,
      imageUrl,
      updatedAt: nowIso,
    });
  }

  return parsed;
}

/**
 * Builds clean Arabic/English WhatsApp confirmation message with invoice link.
 */
export function buildTawridaWhatsAppMessage(
  order: B2BOrder,
  config: StoreConfig,
  invoiceUrl: string,
  lang: Lang = 'ar'
): string {
  const paymentLabels: Record<B2BOrder['paymentMethod'], { ar: string; en: string }> = {
    cod: { ar: 'دفع عند الاستلام', en: 'Cash on Delivery' },
    bank_transfer: { ar: 'تحويل بنكي', en: 'Bank Transfer' },
    monthly_tab: { ar: 'آجل شهري (حساب معتمد)', en: 'Approved Monthly Tab' },
  };

  const hasVat = order.vatAmount > 0;
  const lines = order.items
    .map(
      (item) =>
        `• ${item.quantity} ${lang === 'ar' ? item.unitLabelAr : item.unitLabelEn} — ${
          lang === 'ar' ? item.nameAr : item.nameEn
        } (${item.lineTotal.toFixed(2)} ${lang === 'ar' ? 'ر.س' : 'SAR'})`
    )
    .join('\n');

  if (lang === 'en') {
    const vatSuffix = hasVat ? ' (incl. VAT)' : '';
    return `Hello *${config.storeNameEn}*,\nNew wholesale order confirmation:\n\nOrder #: *${order.orderNumber}*\nRestaurant: ${order.restaurantName}\nPhone: ${order.contactPhone}\nAddress: ${order.deliveryAddress}${
      order.gpsUrl ? `\nLocation: ${order.gpsUrl}` : ''
    }${order.deliveryNote ? `\nNote: ${order.deliveryNote}` : ''}\n\nItems:\n${lines}\n\nTotal: *${order.grandTotal.toFixed(2)} SAR*${vatSuffix}\nPayment: ${paymentLabels[order.paymentMethod].en}\nDelivery Run: ${order.cutoffBatchDate} at ${config.deliveryTime}\n\nInvoice Link:\n${invoiceUrl}`;
  }

  const vatSuffixAr = hasVat ? ' (شامل الضريبة)' : '';
  return `السلام عليكم فريق *${config.storeNameAr}*،\nتأكيد طلب توريد جملة جديد:\n\nرقم الطلب: *#${order.orderNumber}*\nالمطعم: ${order.restaurantName}\nالجوال: ${order.contactPhone}\nالعنوان: ${order.deliveryAddress}${
    order.gpsUrl ? `\nالموقع (GPS): ${order.gpsUrl}` : ''
  }${order.deliveryNote ? `\nملاحظة التوصيل: ${order.deliveryNote}` : ''}\n\nالأصناف المطلوبة:\n${lines}\n\nالإجمالي: *${order.grandTotal.toFixed(2)} ر.س*${vatSuffixAr}\nطريقة الدفع: ${paymentLabels[order.paymentMethod].ar}\nدفعة التوصيل الصباحي: ${order.cutoffBatchDate} الساعة ${formatTime12h(config.deliveryTime).ar}\n\nرابط الفاتورة:\n${invoiceUrl}`;
}

export function createWhatsAppConfirmUrl(whatsappNumber: string, message: string): string {
  const cleanPhone = normalizePhoneKey(whatsappNumber);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

/**
 * Builds a shareable WhatsApp invoice summary addressed directly to the restaurant's phone.
 */
export function buildInvoiceWhatsAppMessage(
  order: B2BOrder,
  config: Pick<StoreConfig, 'storeNameAr' | 'storeNameEn' | 'vatNumber'>,
  invoiceUrl: string,
  lang: Lang = 'ar'
): string {
  const paymentLabels: Record<B2BOrder['paymentMethod'], { ar: string; en: string }> = {
    cod: { ar: 'دفع عند الاستلام', en: 'Cash on Delivery' },
    bank_transfer: { ar: 'تحويل بنكي', en: 'Bank Transfer' },
    monthly_tab: { ar: 'آجل شهري معتمد', en: 'Approved Monthly Tab' },
  };
  const lines = order.items
    .map(
      (item) =>
        `• ${item.quantity} ${lang === 'ar' ? item.unitLabelAr : item.unitLabelEn} — ${
          lang === 'ar' ? item.nameAr : item.nameEn
        }: ${item.lineTotal.toFixed(2)} ${lang === 'ar' ? 'ر.س' : 'SAR'}`
    )
    .join('\n');

  const hasDiscount = Number(order.discountAmount || 0) > 0;
  const hasVat = Number(order.vatAmount || 0) > 0;

  if (lang === 'en') {
    const discountLine = hasDiscount
      ? `\nVIP Discount (${order.discountPercent || 0}%): -${Number(order.discountAmount).toFixed(2)} SAR`
      : '';
    const deliveryLine =
      order.deliveryFee > 0 ? `\nDelivery: ${order.deliveryFee.toFixed(2)} SAR` : '';
    const vatLine = hasVat ? `\nVAT: ${order.vatAmount.toFixed(2)} SAR` : '';
    return `*${config.storeNameEn}* — Invoice #${order.orderNumber}\nRestaurant: ${order.restaurantName}\nDelivery Batch: ${order.cutoffBatchDate}\n\nItems:\n${lines}\n\nSubtotal: ${order.subtotal.toFixed(2)} SAR${discountLine}${deliveryLine}${vatLine}\n*Total Due: ${order.grandTotal.toFixed(2)} SAR*\nPayment: ${paymentLabels[order.paymentMethod].en}\n\nView & Print Invoice:\n${invoiceUrl}`;
  }

  const discountLineAr = hasDiscount
    ? `\nخصم VIP (${order.discountPercent || 0}%): -${Number(order.discountAmount).toFixed(2)} ر.س`
    : '';
  const deliveryLineAr =
    order.deliveryFee > 0 ? `\nرسوم التوصيل: ${order.deliveryFee.toFixed(2)} ر.س` : '';
  const vatLineAr = hasVat ? `\nضريبة القيمة المضافة: ${order.vatAmount.toFixed(2)} ر.س` : '';

  return `*${config.storeNameAr}* — فاتورة توريد *#${order.orderNumber}*\nالمطعم: ${order.restaurantName}\nدفعة التوصيل: ${order.cutoffBatchDate}\n\nالأصناف:\n${lines}\n\nمجموع الأصناف: ${order.subtotal.toFixed(2)} ر.س${discountLineAr}${deliveryLineAr}${vatLineAr}\n*الإجمالي المستحق: ${order.grandTotal.toFixed(2)} ر.س*\nطريقة الدفع: ${paymentLabels[order.paymentMethod].ar}\n\nعرض وطباعة الفاتورة:\n${invoiceUrl}`;
}

export const CATALOG_PAGE_SIZE = 36;

export function formatSAR(amount: number, lang: Lang = 'ar'): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = safe.toFixed(2).replace(/\.00$/, '');
  return lang === 'ar' ? `${formatted} ر.س` : `SAR ${formatted}`;
}

export interface DuplicateProductGroup {
  key: string;
  reason: 'sku' | 'name_unit';
  label: string;
  keep: WholesaleProduct;
  /** Extra duplicate copies to remove (excludes `keep`) */
  duplicates: WholesaleProduct[];
  /** All products in this duplicate group (`[keep, ...duplicates]`) */
  all: WholesaleProduct[];
}

export interface DuplicateProductsReport {
  groups: DuplicateProductGroup[];
  /** Total number of extra duplicate products that can be deleted while keeping 1 copy per group */
  extraDuplicateCount: number;
  /** IDs of all extra duplicate products (excludes the kept primary copy of each group) */
  extraDuplicateIds: string[];
  /** Set of all product IDs belonging to any duplicate group (both kept and extra) */
  allDuplicateMemberIds: Set<string>;
}

function comparePreferredProduct(a: WholesaleProduct, b: WholesaleProduct): number {
  // 1. Prefer active products
  if (a.active !== b.active) return a.active ? -1 : 1;
  // 2. Prefer in-stock products
  if (a.inStock !== b.inStock) return a.inStock ? -1 : 1;
  // 3. Prefer products with a custom/non-empty imageUrl
  const aHasImg = Boolean(a.imageUrl && a.imageUrl.trim());
  const bHasImg = Boolean(b.imageUrl && b.imageUrl.trim());
  if (aHasImg !== bHasImg) return aHasImg ? -1 : 1;
  // 4. Prefer most recently updated
  const timeCmp = (b.updatedAt || '').localeCompare(a.updatedAt || '');
  if (timeCmp !== 0) return timeCmp;
  // 5. Deterministic tie-breaker by id
  return (a.id || '').localeCompare(b.id || '');
}

/**
 * Pure duplicate-detection helper for the admin catalog.
 * Groups duplicate products that share either:
 * - the same normalized SKU, OR
 * - the same normalized Arabic name + wholesale unit.
 * Picks the best primary copy (`keep`) in each group and lists the remaining copies in `duplicates`.
 */
export function findDuplicateProducts(
  products: WholesaleProduct[]
): DuplicateProductsReport {
  if (!Array.isArray(products) || products.length < 2) {
    return {
      groups: [],
      extraDuplicateCount: 0,
      extraDuplicateIds: [],
      allDuplicateMemberIds: new Set<string>(),
    };
  }

  const n = products.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => {
    let root = x;
    while (parent[root] !== root) root = parent[root];
    let cur = x;
    while (cur !== root) {
      const next = parent[cur];
      parent[cur] = root;
      cur = next;
    }
    return root;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const skuFirstIdx = new Map<string, number>();
  const nameUnitFirstIdx = new Map<string, number>();
  const matchedBySku = new Set<number>();

  for (let i = 0; i < n; i++) {
    const p = products[i];
    const normSku = (p.sku || '').trim().toLowerCase();
    if (normSku) {
      const prev = skuFirstIdx.get(normSku);
      if (prev !== undefined) {
        union(prev, i);
        matchedBySku.add(prev);
        matchedBySku.add(i);
      } else {
        skuFirstIdx.set(normSku, i);
      }
    }

    const normName = normalizeArabicText(p.nameAr || p.nameEn || '');
    const normUnit = (p.unit || '').trim().toLowerCase();
    if (normName) {
      const nameUnitKey = `${normName}::${normUnit}`;
      const prev = nameUnitFirstIdx.get(nameUnitKey);
      if (prev !== undefined) {
        union(prev, i);
      } else {
        nameUnitFirstIdx.set(nameUnitKey, i);
      }
    }
  }

  const buckets = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    const list = buckets.get(root);
    if (list) list.push(i);
    else buckets.set(root, [i]);
  }

  const groups: DuplicateProductGroup[] = [];
  const extraDuplicateIds: string[] = [];
  const allDuplicateMemberIds = new Set<string>();

  for (const indices of buckets.values()) {
    if (indices.length < 2) continue;

    const hasSkuMatch = indices.some((idx) => matchedBySku.has(idx));
    const items = indices.map((idx) => products[idx]).sort(comparePreferredProduct);
    const keep = items[0];
    const duplicates = items.slice(1);

    const normName = normalizeArabicText(keep.nameAr || keep.nameEn || '');
    const normSku = (keep.sku || '').trim().toLowerCase();
    const key = hasSkuMatch ? `sku:${normSku || keep.id}` : `name:${normName}:${keep.unit}`;
    const label = keep.nameAr || keep.nameEn || keep.sku;

    groups.push({
      key,
      reason: hasSkuMatch ? 'sku' : 'name_unit',
      label,
      keep,
      duplicates,
      all: items,
    });

    allDuplicateMemberIds.add(keep.id);
    for (const dup of duplicates) {
      extraDuplicateIds.push(dup.id);
      allDuplicateMemberIds.add(dup.id);
    }
  }

  groups.sort((a, b) => b.duplicates.length - a.duplicates.length || a.label.localeCompare(b.label));

  return {
    groups,
    extraDuplicateCount: extraDuplicateIds.length,
    extraDuplicateIds,
    allDuplicateMemberIds,
  };
}

export type BulkPriceRounding = 'integer' | 'half' | 'decimal';

export interface BulkPriceChangePreview {
  productId: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  oldPrice: number;
  newPrice: number;
}

/**
 * Pure helper to calculate percentage price adjustments across a category or full catalog.
 * Clamps percentDelta to [-50, 100] and enforces a minimum selling price of 0.5 SAR.
 */
export function computeBulkPriceChanges(
  products: WholesaleProduct[],
  options: {
    category: string; // 'all' or category id
    percentDelta: number;
    rounding: BulkPriceRounding;
  }
): BulkPriceChangePreview[] {
  const { category, rounding } = options;
  const rawPct = Number(options.percentDelta);
  if (!Number.isFinite(rawPct) || rawPct === 0) return [];
  const clampedPct = Math.max(-50, Math.min(100, rawPct));
  const multiplier = 1 + clampedPct / 100;

  const roundValue = (val: number): number => {
    const safe = Math.max(0.5, val);
    if (rounding === 'integer') return Math.max(0.5, Math.round(safe));
    if (rounding === 'half') return Math.max(0.5, Math.round(safe * 2) / 2);
    return Math.max(0.5, Math.round(safe * 100) / 100);
  };

  const results: BulkPriceChangePreview[] = [];
  for (const p of products) {
    if (category !== 'all' && p.category !== category) continue;
    const oldPrice = Number(p.price) || 0;
    if (oldPrice <= 0) continue;
    const newPrice = roundValue(oldPrice * multiplier);
    if (Math.abs(newPrice - oldPrice) < 0.001) continue;
    results.push({
      productId: p.id,
      sku: p.sku,
      nameAr: p.nameAr,
      nameEn: p.nameEn,
      oldPrice,
      newPrice,
    });
  }
  return results;
}

export interface BatchMarketProfitSummary {
  totalMarketSpend: number;
  totalBatchRevenue: number;
  knownCostRevenue: number;
  estimatedProfit: number;
  marginPercent: number | null;
  pricedSkuCount: number;
  totalSkuCount: number;
}

/**
 * Pure helper to calculate 4 AM market purchase spend, batch revenue, estimated profit,
 * and margin % for a Morning Batch picking sheet.
 * Uses actual entered unit costs first, falling back to catalog costPrice when present.
 */
export function computeBatchMarketProfit(
  items: MorningBatchItem[],
  actualUnitCosts: Record<string, string | number | undefined>,
  catalogCostByProductId: Record<string, number | undefined> = {}
): BatchMarketProfitSummary {
  let totalMarketSpend = 0;
  let totalBatchRevenue = 0;
  let knownCostRevenue = 0;
  let pricedSkuCount = 0;

  for (const item of items) {
    const qty = Number(item.totalQuantity) || 0;
    const revenue = Number(item.totalValue) || 0;
    totalBatchRevenue = Math.round((totalBatchRevenue + revenue) * 100) / 100;

    const rawActual = actualUnitCosts[item.productId];
    let unitCost: number | undefined;
    if (rawActual !== undefined && rawActual !== null && String(rawActual).trim() !== '') {
      const parsed = Number(normalizeArabicDigits(String(rawActual)));
      if (Number.isFinite(parsed) && parsed >= 0) {
        unitCost = parsed;
      }
    }
    if (unitCost === undefined) {
      const catCost = catalogCostByProductId[item.productId];
      if (typeof catCost === 'number' && Number.isFinite(catCost) && catCost >= 0) {
        unitCost = catCost;
      }
    }

    if (unitCost !== undefined && qty > 0) {
      totalMarketSpend = Math.round((totalMarketSpend + unitCost * qty) * 100) / 100;
      knownCostRevenue = Math.round((knownCostRevenue + revenue) * 100) / 100;
      pricedSkuCount += 1;
    }
  }

  const estimatedProfit = Math.round((knownCostRevenue - totalMarketSpend) * 100) / 100;
  const marginPercent =
    pricedSkuCount > 0 && knownCostRevenue > 0
      ? Math.round((estimatedProfit / knownCostRevenue) * 1000) / 10
      : null;

  return {
    totalMarketSpend,
    totalBatchRevenue,
    knownCostRevenue,
    estimatedProfit,
    marginPercent,
    pricedSkuCount,
    totalSkuCount: items.length,
  };
}

/**
 * Validates that a driver portal PIN is strictly 4 to 6 Western digits (after Arabic digit normalization).
 */
export function isValidDriverPin(pin: string): boolean {
  const normalized = normalizeArabicDigits(String(pin ?? '')).trim();
  return /^\d{4,6}$/.test(normalized);
}

/**
 * Checks whether a URL points to a local or private AI Studio dev host
 * that external restaurant customers cannot safely scan and open.
 */
export function isDevOrLocalUrl(rawUrl?: string | null): boolean {
  const val = (rawUrl || '').trim();
  if (!val) return false;
  try {
    const u = new URL(val);
    const host = u.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      host.startsWith('ais-dev-') ||
      host.endsWith('.local')
    );
  } catch {
    return false;
  }
}

/**
 * Resolves the canonical public base URL (no trailing slash) for QR codes,
 * VIP client links, invoice share URLs, and WhatsApp reminders.
 * Prefers configured `config.publicStoreUrl` (valid http/https) over runtime origin.
 */
export function resolvePublicBaseUrl(
  config?: Pick<StoreConfig, 'publicStoreUrl'> | null,
  fallbackOrigin?: string
): string {
  const configured = (config?.publicStoreUrl || '').trim();
  if (configured) {
    try {
      const candidate = /^https?:\/\//i.test(configured) ? configured : `https://${configured}`;
      const u = new URL(candidate);
      if (u.protocol === 'https:' || u.protocol === 'http:') {
        const cleanPath = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
        return `${u.origin}${cleanPath}`;
      }
    } catch {
      // Fall through to fallback origin
    }
  }
  const runtime =
    fallbackOrigin ??
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  return runtime.replace(/\/+$/, '') || 'https://tawrida.sa';
}

export type QrTargetMode = 'storefront' | 'category' | 'vip' | 'custom';

/**
 * Builds the exact URL encoded inside a printed Tawrida QR code.
 */
export function buildStoreQrUrl(params: {
  baseUrl: string;
  mode: QrTargetMode;
  categoryId?: string;
  vipToken?: string;
  customUrl?: string;
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '') || 'https://tawrida.sa';
  if (params.mode === 'custom') {
    const raw = (params.customUrl || '').trim();
    if (!raw) return `${cleanBase}/`;
    if (/^https?:\/\//i.test(raw)) return raw;
    if (raw.startsWith('/')) return `${cleanBase}${raw}`;
    return `https://${raw}`;
  }
  if (params.mode === 'vip' && params.vipToken?.trim()) {
    return `${cleanBase}/?vip=${encodeURIComponent(params.vipToken.trim())}`;
  }
  if (params.mode === 'category' && params.categoryId?.trim()) {
    return `${cleanBase}/?category=${encodeURIComponent(params.categoryId.trim())}`;
  }
  return `${cleanBase}/`;
}

/**
 * Returns up to `maxItems` dynamic category labels from the store configuration
 * for printed A4 QR posters (so custom owner categories always stay in sync).
 */
export function getPosterCategoryLabels(
  config?: Pick<StoreConfig, 'customCategories'> | null,
  maxItems = 6
): Array<{ id: string; ar: string; en: string }> {
  return getAllCategories(config)
    .slice(0, Math.max(1, maxItems))
    .map((cat) => ({ id: cat.id, ar: cat.ar, en: cat.en }));
}

/**
 * Flags products whose image URL is empty, whitespace-only, or malformed.
 */
export function isMissingProductImageUrl(imageUrl?: string | null): boolean {
  const raw = (imageUrl || '').trim();
  if (!raw) return true;
  if (raw.startsWith('/') || raw.startsWith('data:image/')) return false;
  try {
    const u = new URL(raw);
    return u.protocol !== 'https:' && u.protocol !== 'http:';
  } catch {
    return true;
  }
}

export interface AdminOrderAttentionCounts {
  newOrders: number;
  openClaims: number;
  pendingReceipts: number;
  totalAttention: number;
}

/**
 * Computes actionable owner attention counts across orders so the Orders tab
 * badge and quick filter chips stay 100% consistent.
 */
export function getAdminOrderAttentionCounts(
  orders: B2BOrder[]
): AdminOrderAttentionCounts {
  let newOrders = 0;
  let openClaims = 0;
  let pendingReceipts = 0;
  for (const o of orders) {
    if (o.status === 'new') newOrders += 1;
    if (o.deliveryClaim?.status === 'open') openClaims += 1;
    if (
      o.status !== 'cancelled' &&
      o.paymentMethod === 'bank_transfer' &&
      o.paymentStatus === 'unpaid' &&
      Boolean(o.bankReceiptUrl)
    ) {
      pendingReceipts += 1;
    }
  }
  return {
    newOrders,
    openClaims,
    pendingReceipts,
    totalAttention: newOrders + openClaims + pendingReceipts,
  };
}

/**
 * Generates a 1-tap WhatsApp "Arriving in ~10 minutes" alert to the restaurant kitchen.
 * Returns null if the order does not have a valid phone number.
 */
export function buildDriverArrivingWhatsAppUrl(
  order: Pick<
    B2BOrder,
    'contactPhone' | 'restaurantName' | 'orderNumber' | 'paymentMethod' | 'paymentStatus' | 'grandTotal'
  >,
  config: Pick<StoreConfig, 'storeNameAr' | 'storeNameEn'>,
  lang: Lang = 'ar',
  etaMinutes: number = 10
): string | null {
  const cleanPhone = normalizePhoneKey(order.contactPhone);
  if (!cleanPhone || cleanPhone.length < 9) return null;
  const mins = Math.max(1, Math.min(120, Math.round(etaMinutes)));
  const codAr =
    order.paymentMethod === 'cod' && order.paymentStatus !== 'paid'
      ? `\nيرجى تجهيز مبلغ الدفع عند الاستلام: *${order.grandTotal.toFixed(2)} ر.س*`
      : '';
  const codEn =
    order.paymentMethod === 'cod' && order.paymentStatus !== 'paid'
      ? `\nPlease have cash/card ready: *${order.grandTotal.toFixed(2)} SAR*`
      : '';
  const text =
    lang === 'en'
      ? `Hello ${order.restaurantName}, your *${config.storeNameEn}* driver is arriving in about *${mins} minutes* with order *#${order.orderNumber}*. Please be ready at the receiving entrance.${codEn}`
      : `السلام عليكم *${order.restaurantName}*، مندوب *${config.storeNameAr}* سيصل إليكم خلال *${mins} دقائق* تقريباً لتسليم طلب رقم *#${order.orderNumber}*. يرجى التواجد عند باب الاستلام.${codAr}`;
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(text)}`;
}

export interface DailyMarketDealItem {
  product: WholesaleProduct;
  kind: 'sale' | 'bulk' | 'featured';
  discountPercent: number;
  basePrice: number;
  displayPrice: number;
  minBulkQty?: number;
}

/**
 * Selects real, in-stock daily market highlights without fabricating discounts:
 * 1) Active products with salePrice < price (ranked by highest % off)
 * 2) If none are discounted, active products with valid bulk volume tiers
 * 3) If none have bulk tiers, active featured products
 */
export function getDailyMarketDeals(
  products: WholesaleProduct[],
  maxItems: number = 10
): DailyMarketDealItem[] {
  const limit = Math.max(1, Math.floor(maxItems));
  const eligible = products.filter(
    (p) => p.active && p.inStock && p.stockQuantity > 0 && p.price > 0
  );

  const saleDeals: DailyMarketDealItem[] = [];
  const bulkDeals: DailyMarketDealItem[] = [];
  const featuredDeals: DailyMarketDealItem[] = [];

  for (const product of eligible) {
    if (
      typeof product.salePrice === 'number' &&
      product.salePrice > 0 &&
      product.salePrice < product.price
    ) {
      const pct = Math.max(
        1,
        Math.round(((product.price - product.salePrice) / product.price) * 100)
      );
      saleDeals.push({
        product,
        kind: 'sale',
        discountPercent: pct,
        basePrice: product.price,
        displayPrice: product.salePrice,
      });
      continue;
    }

    const tiers = sanitizeBulkTiers(product.bulkTiers);
    if (tiers.length > 0 && tiers[0].unitPrice < product.price) {
      const bestTier = tiers.reduce((best, t) =>
        t.unitPrice < best.unitPrice ? t : best
      );
      const pct = Math.max(
        1,
        Math.round(((product.price - bestTier.unitPrice) / product.price) * 100)
      );
      bulkDeals.push({
        product,
        kind: 'bulk',
        discountPercent: pct,
        basePrice: product.price,
        displayPrice: bestTier.unitPrice,
        minBulkQty: bestTier.minQty,
      });
      continue;
    }

    if (product.featured) {
      featuredDeals.push({
        product,
        kind: 'featured',
        discountPercent: 0,
        basePrice: product.price,
        displayPrice: product.price,
      });
    }
  }

  saleDeals.sort((a, b) => b.discountPercent - a.discountPercent);
  bulkDeals.sort((a, b) => b.discountPercent - a.discountPercent);

  const combined = [...saleDeals, ...bulkDeals, ...featuredDeals];
  return combined.slice(0, limit);
}
