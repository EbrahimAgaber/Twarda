import type { B2BOrder, CreditAccount, Lang, StoreConfig } from '../types/tawrida';
import {
  createWhatsAppConfirmUrl,
  formatTime12h,
  normalizePhoneKey,
} from './tawridaLogic';

export interface InactiveRegularRestaurant {
  normalizedPhone: string;
  contactPhone: string;
  restaurantName: string;
  isVip: boolean;
  orderCount: number;
  lastOrderDate: string; // YYYY-MM-DD
  lastGrandTotal: number;
  daysSinceLastOrder: number | null;
}

function parseBatchDateMs(dateStr: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((dateStr || '').trim());
  if (!m) return Date.now();
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

export function findInactiveRegularRestaurants(params: {
  orders: B2BOrder[];
  creditAccounts: CreditAccount[];
  targetBatchDate: string;
  maxDaysSinceLastOrder?: number;
}): InactiveRegularRestaurant[] {
  const { orders, creditAccounts, targetBatchDate, maxDaysSinceLastOrder = 45 } = params;
  const targetMs = parseBatchDateMs(targetBatchDate);

  const orderedTodayPhones = new Set<string>();
  const statsByPhone = new Map<
    string,
    {
      contactPhone: string;
      restaurantName: string;
      orderCount: number;
      lastOrderDate: string;
      lastGrandTotal: number;
      isVip: boolean;
    }
  >();

  for (const order of orders) {
    if (order.status === 'cancelled') continue;
    const phoneKey = normalizePhoneKey(order.contactPhone);
    if (!phoneKey) continue;

    if (order.cutoffBatchDate === targetBatchDate) {
      orderedTodayPhones.add(phoneKey);
    }

    const existing = statsByPhone.get(phoneKey);
    const orderDate = (order.cutoffBatchDate || order.createdAt.slice(0, 10)).slice(0, 10);
    if (!existing) {
      statsByPhone.set(phoneKey, {
        contactPhone: order.contactPhone,
        restaurantName: order.restaurantName,
        orderCount: 1,
        lastOrderDate: orderDate,
        lastGrandTotal: order.grandTotal,
        isVip: false,
      });
    } else {
      existing.orderCount += 1;
      if (orderDate >= existing.lastOrderDate) {
        existing.lastOrderDate = orderDate;
        existing.lastGrandTotal = order.grandTotal;
        existing.restaurantName = order.restaurantName || existing.restaurantName;
        existing.contactPhone = order.contactPhone || existing.contactPhone;
      }
    }
  }

  for (const acct of creditAccounts) {
    if (!acct.active) continue;
    const phoneKey = normalizePhoneKey(acct.contactPhone);
    if (!phoneKey) continue;
    const existing = statsByPhone.get(phoneKey);
    if (existing) {
      existing.isVip = true;
      existing.restaurantName = existing.restaurantName || acct.restaurantName;
    } else {
      statsByPhone.set(phoneKey, {
        contactPhone: acct.contactPhone,
        restaurantName: acct.restaurantName,
        orderCount: 0,
        lastOrderDate: '',
        lastGrandTotal: 0,
        isVip: true,
      });
    }
  }

  const inactive: InactiveRegularRestaurant[] = [];

  for (const [normalizedPhone, info] of statsByPhone.entries()) {
    if (orderedTodayPhones.has(normalizedPhone)) continue;

    let daysSinceLastOrder: number | null = null;
    if (info.lastOrderDate) {
      const diffMs = targetMs - parseBatchDateMs(info.lastOrderDate);
      daysSinceLastOrder = Math.max(0, Math.round(diffMs / 86_400_000));
      if (!info.isVip && daysSinceLastOrder > maxDaysSinceLastOrder) continue;
    } else if (!info.isVip) {
      continue;
    }

    inactive.push({
      normalizedPhone,
      contactPhone: info.contactPhone,
      restaurantName: info.restaurantName,
      isVip: info.isVip,
      orderCount: info.orderCount,
      lastOrderDate: info.lastOrderDate,
      lastGrandTotal: info.lastGrandTotal,
      daysSinceLastOrder,
    });
  }

  return inactive.sort((a, b) => {
    if (a.isVip !== b.isVip) return a.isVip ? -1 : 1;
    if (b.orderCount !== a.orderCount) return b.orderCount - a.orderCount;
    return (a.daysSinceLastOrder ?? 999) - (b.daysSinceLastOrder ?? 999);
  });
}

export function buildOrderReminderWhatsAppUrl(params: {
  phone: string;
  restaurantName: string;
  config: StoreConfig;
  storeUrl: string;
  lang: Lang;
}): string {
  const { phone, restaurantName, config, storeUrl, lang } = params;
  const cutoff = formatTime12h(config.cutoffTime);
  const delivery = formatTime12h(config.deliveryTime);

  const message =
    lang === 'ar'
      ? `السلام عليكم ${restaurantName} 🌿\nتذكير لطيف قبل إغلاق استقبال طلبات التوريد اليوم الساعة ${cutoff.ar}.\nالتوصيل الصباحي المباشر الساعة ${delivery.ar}.\n\nاطلب قائمتك بسرعة من الرابط:\n${storeUrl}`
      : `Hello ${restaurantName},\nFriendly reminder before tonight's order cutoff at ${cutoff.en}.\nDirect morning delivery is at ${delivery.en}.\n\nQuick reorder link:\n${storeUrl}`;

  return createWhatsAppConfirmUrl(phone, message);
}
