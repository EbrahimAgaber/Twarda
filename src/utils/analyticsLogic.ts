import type { B2BOrder, PaymentMethod, WholesaleProduct } from '../types/tawrida';

export interface DailyAnalyticsBucket {
  dateKey: string;
  labelAr: string;
  labelEn: string;
  revenue: number;
  profit: number;
  ordersCount: number;
}

export interface PaymentBreakdownRow {
  method: PaymentMethod;
  ordersCount: number;
  revenue: number;
  sharePercent: number;
}

export interface TopProductPerformance {
  productId: string;
  nameAr: string;
  nameEn: string;
  unitLabelAr: string;
  unitLabelEn: string;
  quantitySold: number;
  revenue: number;
  estimatedProfit: number;
  marginPercent: number | null;
  hasCost: boolean;
}

export interface AdminAnalyticsSummary {
  todayDateKey: string;
  todayRevenue: number;
  todayOrdersCount: number;
  todayEstimatedProfit: number;
  todayMarginPercent: number | null;
  last7DaysRevenue: number;
  last7DaysOrdersCount: number;
  last7DaysEstimatedProfit: number;
  totalRevenue: number;
  totalOrdersCount: number;
  cancelledOrdersCount: number;
  totalEstimatedProfit: number;
  overallMarginPercent: number | null;
  averageOrderValue: number;
  costCoveragePercent: number;
  productsMissingCostCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  last7Days: DailyAnalyticsBucket[];
  paymentBreakdown: PaymentBreakdownRow[];
  topProducts: TopProductPerformance[];
}

const RIYADH_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Riyadh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const RIYADH_DAY_AR_FMT = new Intl.DateTimeFormat('ar-SA', {
  timeZone: 'Asia/Riyadh',
  weekday: 'short',
});

const RIYADH_DAY_EN_FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Riyadh',
  weekday: 'short',
});

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getRiyadhDateKey(isoOrDate: string | Date): string {
  const date = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(date.getTime())) return '';
  return RIYADH_DATE_FMT.format(date);
}

/**
 * Computes real-time revenue, estimated gross profit margins, 7-day trend buckets,
 * payment splits, and inventory/cost health from live orders and products.
 */
export function computeAdminAnalytics(
  orders: B2BOrder[],
  products: WholesaleProduct[],
  now: Date = new Date()
): AdminAnalyticsSummary {
  const productById = new Map(products.map((p) => [p.id, p]));
  const todayDateKey = getRiyadhDateKey(now);

  // Build 7 consecutive day buckets ending today (Riyadh local calendar)
  const last7Days: DailyAnalyticsBucket[] = [];
  const bucketByKey = new Map<string, DailyAnalyticsBucket>();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86_400_000);
    const key = getRiyadhDateKey(d);
    const bucket: DailyAnalyticsBucket = {
      dateKey: key,
      labelAr: i === 0 ? 'اليوم' : RIYADH_DAY_AR_FMT.format(d),
      labelEn: i === 0 ? 'Today' : RIYADH_DAY_EN_FMT.format(d),
      revenue: 0,
      profit: 0,
      ordersCount: 0,
    };
    last7Days.push(bucket);
    bucketByKey.set(key, bucket);
  }

  let todayRevenue = 0;
  let todayOrdersCount = 0;
  let todayKnownCostRevenue = 0;
  let todayEstimatedProfit = 0;

  let totalRevenue = 0;
  let totalOrdersCount = 0;
  let cancelledOrdersCount = 0;
  let totalItemRevenue = 0;
  let totalKnownCostRevenue = 0;
  let totalEstimatedProfit = 0;

  const paymentAcc: Record<PaymentMethod, { ordersCount: number; revenue: number }> = {
    cod: { ordersCount: 0, revenue: 0 },
    bank_transfer: { ordersCount: 0, revenue: 0 },
    monthly_tab: { ordersCount: 0, revenue: 0 },
  };

  const productPerfMap = new Map<
    string,
    {
      productId: string;
      nameAr: string;
      nameEn: string;
      unitLabelAr: string;
      unitLabelEn: string;
      quantitySold: number;
      revenue: number;
      knownCostRevenue: number;
      estimatedProfit: number;
      hasCost: boolean;
    }
  >();

  for (const order of orders) {
    if (order.status === 'cancelled') {
      cancelledOrdersCount += 1;
      continue;
    }

    const orderDateKey = getRiyadhDateKey(order.createdAt);
    const orderGrand = Number.isFinite(order.grandTotal) ? order.grandTotal : 0;
    const isToday = orderDateKey === todayDateKey;

    totalOrdersCount += 1;
    totalRevenue += orderGrand;

    const method: PaymentMethod =
      order.paymentMethod === 'bank_transfer' || order.paymentMethod === 'monthly_tab'
        ? order.paymentMethod
        : 'cod';
    paymentAcc[method].ordersCount += 1;
    paymentAcc[method].revenue += orderGrand;

    if (isToday) {
      todayOrdersCount += 1;
      todayRevenue += orderGrand;
    }

    const bucket = bucketByKey.get(orderDateKey);
    if (bucket) {
      bucket.ordersCount += 1;
      bucket.revenue += orderGrand;
    }

    for (const item of order.items || []) {
      const lineTotal = Number.isFinite(item.lineTotal)
        ? item.lineTotal
        : item.unitPrice * item.quantity;
      const qty = Number.isFinite(item.quantity) ? item.quantity : 0;
      const catalogProduct = productById.get(item.productId);
      const unitCost =
        typeof catalogProduct?.costPrice === 'number' &&
        Number.isFinite(catalogProduct.costPrice) &&
        catalogProduct.costPrice > 0
          ? catalogProduct.costPrice
          : null;

      totalItemRevenue += lineTotal;

      let lineProfit = 0;
      if (unitCost !== null) {
        lineProfit = lineTotal - unitCost * qty;
        totalKnownCostRevenue += lineTotal;
        totalEstimatedProfit += lineProfit;
        if (isToday) {
          todayKnownCostRevenue += lineTotal;
          todayEstimatedProfit += lineProfit;
        }
        if (bucket) {
          bucket.profit += lineProfit;
        }
      }

      const existing = productPerfMap.get(item.productId);
      if (existing) {
        existing.quantitySold += qty;
        existing.revenue += lineTotal;
        if (unitCost !== null) {
          existing.hasCost = true;
          existing.knownCostRevenue += lineTotal;
          existing.estimatedProfit += lineProfit;
        }
      } else {
        productPerfMap.set(item.productId, {
          productId: item.productId,
          nameAr: item.nameAr || catalogProduct?.nameAr || item.productId,
          nameEn: item.nameEn || catalogProduct?.nameEn || item.productId,
          unitLabelAr: item.unitLabelAr || catalogProduct?.unitLabelAr || '',
          unitLabelEn: item.unitLabelEn || catalogProduct?.unitLabelEn || '',
          quantitySold: qty,
          revenue: lineTotal,
          knownCostRevenue: unitCost !== null ? lineTotal : 0,
          estimatedProfit: unitCost !== null ? lineProfit : 0,
          hasCost: unitCost !== null,
        });
      }
    }
  }

  for (const bucket of last7Days) {
    bucket.revenue = round2(bucket.revenue);
    bucket.profit = round2(bucket.profit);
  }

  const last7DaysRevenue = round2(last7Days.reduce((sum, b) => sum + b.revenue, 0));
  const last7DaysOrdersCount = last7Days.reduce((sum, b) => sum + b.ordersCount, 0);
  const last7DaysEstimatedProfit = round2(last7Days.reduce((sum, b) => sum + b.profit, 0));

  const paymentBreakdown: PaymentBreakdownRow[] = (
    ['cod', 'bank_transfer', 'monthly_tab'] as PaymentMethod[]
  ).map((method) => ({
    method,
    ordersCount: paymentAcc[method].ordersCount,
    revenue: round2(paymentAcc[method].revenue),
    sharePercent:
      totalRevenue > 0 ? Math.round((paymentAcc[method].revenue / totalRevenue) * 100) : 0,
  }));

  const topProducts: TopProductPerformance[] = Array.from(productPerfMap.values())
    .sort((a, b) => b.revenue - a.revenue)
    .slice(0, 6)
    .map((p) => ({
      productId: p.productId,
      nameAr: p.nameAr,
      nameEn: p.nameEn,
      unitLabelAr: p.unitLabelAr,
      unitLabelEn: p.unitLabelEn,
      quantitySold: round2(p.quantitySold),
      revenue: round2(p.revenue),
      estimatedProfit: round2(p.estimatedProfit),
      marginPercent:
        p.hasCost && p.knownCostRevenue > 0
          ? round2((p.estimatedProfit / p.knownCostRevenue) * 100)
          : null,
      hasCost: p.hasCost,
    }));

  const activeProducts = products.filter((p) => p.active);
  const productsMissingCostCount = activeProducts.filter(
    (p) => !(typeof p.costPrice === 'number' && Number.isFinite(p.costPrice) && p.costPrice > 0)
  ).length;
  const outOfStockCount = activeProducts.filter((p) => !p.inStock || p.stockQuantity <= 0).length;
  const lowStockCount = activeProducts.filter(
    (p) => p.inStock && p.stockQuantity > 0 && p.stockQuantity <= 10
  ).length;

  return {
    todayDateKey,
    todayRevenue: round2(todayRevenue),
    todayOrdersCount,
    todayEstimatedProfit: round2(todayEstimatedProfit),
    todayMarginPercent:
      todayKnownCostRevenue > 0
        ? round2((todayEstimatedProfit / todayKnownCostRevenue) * 100)
        : null,
    last7DaysRevenue,
    last7DaysOrdersCount,
    last7DaysEstimatedProfit,
    totalRevenue: round2(totalRevenue),
    totalOrdersCount,
    cancelledOrdersCount,
    totalEstimatedProfit: round2(totalEstimatedProfit),
    overallMarginPercent:
      totalKnownCostRevenue > 0
        ? round2((totalEstimatedProfit / totalKnownCostRevenue) * 100)
        : null,
    averageOrderValue: totalOrdersCount > 0 ? round2(totalRevenue / totalOrdersCount) : 0,
    costCoveragePercent:
      totalItemRevenue > 0
        ? Math.round((totalKnownCostRevenue / totalItemRevenue) * 100)
        : 0,
    productsMissingCostCount,
    lowStockCount,
    outOfStockCount,
    last7Days,
    paymentBreakdown,
    topProducts,
  };
}
