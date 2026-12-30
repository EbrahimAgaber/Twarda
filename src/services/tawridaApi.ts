import {
  B2BOrder,
  CartEntry,
  CreditAccount,
  CustomerPortalLookup,
  DeliveryClaimReason,
  DriverAccessStatus,
  KitchenListLookupResponse,
  PantryListItem,
  PaymentMethod,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import type { AdjustedOrderItemInput } from '../utils/tawridaLogic';

/**
 * In-memory admin Bearer session token (never persisted to localStorage/sessionStorage).
 */
let adminBearerToken: string | null = null;

export function setAdminSessionToken(token: string | null): void {
  adminBearerToken = token;
}

export function getAdminSessionToken(): string | null {
  return adminBearerToken;
}

function adminHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (adminBearerToken) {
    headers['Authorization'] = `Bearer ${adminBearerToken}`;
  }
  return headers;
}

/**
 * In-memory driver Bearer session token (never persisted to localStorage/sessionStorage).
 */
let driverBearerToken: string | null = null;

export function setDriverSessionToken(token: string | null): void {
  driverBearerToken = token;
}

export function getDriverSessionToken(): string | null {
  return driverBearerToken;
}

function driverHeaders(): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (driverBearerToken) {
    headers['Authorization'] = `Bearer ${driverBearerToken}`;
  }
  return headers;
}

async function parseJson<T>(res: Response): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const isJson = contentType.includes('application/json');
  const rawText = await res.text().catch(() => '');

  let data: unknown = null;
  if (rawText) {
    try {
      data = JSON.parse(rawText);
    } catch {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      throw new Error('استجابة غير صالحة من الخادم (Expected JSON response).');
    }
  }

  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data && typeof (data as { error?: unknown }).error === 'string'
        ? (data as { error: string }).error
        : `HTTP ${res.status}`;
    throw new Error(errMsg);
  }

  if (!isJson && data === null) {
    throw new Error('الخادم لم يُرجع بيانات JSON صالحة.');
  }

  return (data ?? {}) as T;
}

export interface BootstrapPayload {
  config: StoreConfig;
  products: WholesaleProduct[];
  lastSyncedAt: string;
}

export async function fetchStorefrontBootstrap(): Promise<BootstrapPayload> {
  const res = await fetch('/api/tawrida/bootstrap', {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  return parseJson<BootstrapPayload>(res);
}

export interface LastOrderLookupResponse {
  found: boolean;
  lastOrder?: {
    orderNumber: string;
    createdAt: string;
    grandTotal: number;
    restaurantName: string;
    items: Array<{ productId: string; quantity: number; nameAr: string; nameEn: string }>;
  };
}

export async function fetchLastOrderByPhone(
  phone: string
): Promise<LastOrderLookupResponse> {
  const res = await fetch(
    `/api/tawrida/last-order?phone=${encodeURIComponent(phone)}`,
    { headers: { Accept: 'application/json' } }
  );
  return parseJson<LastOrderLookupResponse>(res);
}

export async function fetchKitchenList(params: {
  phone?: string;
  vip?: string | null;
}): Promise<KitchenListLookupResponse> {
  const qs = new URLSearchParams();
  if (params.phone?.trim()) qs.set('phone', params.phone.trim());
  if (params.vip?.trim()) qs.set('vip', params.vip.trim());
  const res = await fetch(`/api/tawrida/kitchen-list?${qs.toString()}`, {
    cache: 'no-store',
    headers: { Accept: 'application/json' },
  });
  return parseJson<KitchenListLookupResponse>(res);
}

export interface CreditEligibilityResponse {
  approved: boolean;
  vipToken?: string;
  restaurantName?: string;
  contactPhone?: string;
  creditLimit?: number;
  currentBalance?: number;
  remainingCredit?: number;
  discountPercent?: number;
}

export async function checkMonthlyTabEligibility(
  vipToken: string
): Promise<CreditEligibilityResponse> {
  const token = vipToken.trim();
  if (!token) return { approved: false };
  const res = await fetch(
    `/api/tawrida/credit-eligibility?vip=${encodeURIComponent(token)}`,
    { headers: { Accept: 'application/json' } }
  );
  return parseJson<CreditEligibilityResponse>(res);
}

export interface SubmitOrderPayload {
  restaurantName: string;
  contactPhone: string;
  deliveryAddress: string;
  gpsUrl?: string;
  deliveryNote?: string;
  paymentMethod: PaymentMethod;
  vipToken?: string;
  bankSenderName?: string;
  items: CartEntry[];
}

export interface SubmitOrderResponse {
  success: boolean;
  order: B2BOrder;
}

export async function submitB2BOrder(
  payload: SubmitOrderPayload
): Promise<SubmitOrderResponse> {
  const res = await fetch('/api/tawrida/orders', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<SubmitOrderResponse>(res);
}

export async function fetchOrderForInvoice(
  orderNumber: string
): Promise<{ success: boolean; order: B2BOrder }> {
  const res = await fetch(
    `/api/tawrida/invoice?order=${encodeURIComponent(orderNumber)}`,
    { headers: { Accept: 'application/json' } }
  );
  return parseJson<{ success: boolean; order: B2BOrder }>(res);
}

export async function fetchCustomerPortal(
  phone: string
): Promise<CustomerPortalLookup> {
  const res = await fetch(
    `/api/tawrida/customer-portal?phone=${encodeURIComponent(phone)}`,
    { headers: { Accept: 'application/json' } }
  );
  return parseJson<CustomerPortalLookup>(res);
}

export async function submitCustomerDeliveryClaim(payload: {
  orderNumber: string;
  contactPhone: string;
  reason: DeliveryClaimReason;
  note: string;
}): Promise<{ success: boolean; order: B2BOrder }> {
  const res = await fetch('/api/tawrida/customer-claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; order: B2BOrder }>(res);
}

export async function uploadCustomerBankReceipt(payload: {
  orderNumber: string;
  contactPhone: string;
  imageDataUrl: string;
}): Promise<{ success: boolean; order: B2BOrder }> {
  const res = await fetch('/api/tawrida/customer-receipt', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson<{ success: boolean; order: B2BOrder }>(res);
}

// =========================================================================
// STANDALONE DRIVER PORTAL API (In-memory driver Bearer token)
// =========================================================================

export interface DriverPortalConfig {
  storeNameAr: string;
  storeNameEn: string;
  cityAr: string;
  cityEn: string;
  deliveryTime: string;
  whatsappNumber: string;
  supportPhone: string;
}

export async function unlockDriverPortal(payload: {
  token: string;
  pin: string;
}): Promise<{ success: boolean; token: string; config: DriverPortalConfig }> {
  const res = await fetch('/api/tawrida/driver/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function fetchDriverOrders(): Promise<{
  success: boolean;
  config: DriverPortalConfig;
  orders: B2BOrder[];
}> {
  const res = await fetch('/api/tawrida/driver/orders', {
    cache: 'no-store',
    headers: driverHeaders(),
  });
  return parseJson(res);
}

export async function uploadDriverProofImage(
  imageDataUrl: string
): Promise<{ success: boolean; url: string }> {
  const res = await fetch('/api/tawrida/driver/upload-proof', {
    method: 'POST',
    headers: driverHeaders(),
    body: JSON.stringify({ imageDataUrl }),
  });
  return parseJson(res);
}

export async function updateDriverOrder(
  orderId: string,
  patch: {
    status?: 'out_for_delivery' | 'delivered';
    paymentStatus?: 'paid' | 'on_tab';
    deliveryProofUrl?: string | null;
  }
): Promise<{ success: boolean; order: B2BOrder }> {
  const res = await fetch(
    `/api/tawrida/driver/orders/${encodeURIComponent(orderId)}`,
    {
      method: 'PATCH',
      headers: driverHeaders(),
      body: JSON.stringify(patch),
    }
  );
  return parseJson(res);
}

// =========================================================================
// ADMIN API (Protected by Bearer token)
// =========================================================================

export interface AdminAuthStatus {
  hasEnvPasscode: boolean;
  hasClaimedPasscode: boolean;
  ownerEmail: string;
}

export async function fetchAdminAuthStatus(): Promise<AdminAuthStatus> {
  const res = await fetch('/api/tawrida/admin/auth-status', {
    headers: { Accept: 'application/json' },
  });
  return parseJson<AdminAuthStatus>(res);
}

export async function claimOwnerPasscode(
  passcode: string
): Promise<{ success: boolean; token: string }> {
  const res = await fetch('/api/tawrida/admin/claim-passcode', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ passcode }),
  });
  return parseJson<{ success: boolean; token: string }>(res);
}

export async function loginAdminWithPasscode(
  passcode: string
): Promise<{ success: boolean; token: string }> {
  const res = await fetch('/api/tawrida/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ passcode }),
  });
  return parseJson<{ success: boolean; token: string }>(res);
}

export async function loginAdminWithFirebaseToken(
  idToken: string
): Promise<{ success: boolean; token: string }> {
  const res = await fetch('/api/tawrida/admin/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ firebaseIdToken: idToken }),
  });
  return parseJson<{ success: boolean; token: string }>(res);
}

export interface AdminDashboardState {
  config: StoreConfig;
  products: WholesaleProduct[];
  orders: B2BOrder[];
  creditAccounts: CreditAccount[];
  kitchenLists?: Record<string, RestaurantKitchenList>;
  driverAccessStatus?: DriverAccessStatus;
}

export async function manageAdminDriverAccess(payload: {
  action: 'setup' | 'rotate' | 'disable';
  pin?: string;
}): Promise<{ success: boolean; driverAccessStatus: DriverAccessStatus }> {
  const res = await fetch('/api/tawrida/admin/driver-access', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function fetchAdminState(): Promise<AdminDashboardState> {
  const res = await fetch('/api/tawrida/admin/state', {
    cache: 'no-store',
    headers: adminHeaders(),
  });
  return parseJson<AdminDashboardState>(res);
}

export async function saveAdminConfig(
  config: StoreConfig
): Promise<{ success: boolean; config: StoreConfig }> {
  const res = await fetch('/api/tawrida/admin/config', {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify(config),
  });
  return parseJson<{ success: boolean; config: StoreConfig }>(res);
}

export async function upsertAdminProduct(
  product: WholesaleProduct
): Promise<{ success: boolean; product: WholesaleProduct; products: WholesaleProduct[] }> {
  const res = await fetch('/api/tawrida/admin/products', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(product),
  });
  return parseJson(res);
}

export async function bulkImportAdminProducts(
  products: WholesaleProduct[],
  mode: 'merge' | 'replace' = 'merge'
): Promise<{
  success: boolean;
  mode?: 'merge' | 'replace';
  importedCount: number;
  removedCount?: number;
  savedProducts?: WholesaleProduct[];
  products: WholesaleProduct[];
}> {
  const res = await fetch('/api/tawrida/admin/products/bulk', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ products, mode }),
  });
  return parseJson(res);
}

export async function deleteAdminProduct(
  productId: string
): Promise<{ success: boolean; products: WholesaleProduct[] }> {
  const res = await fetch(
    `/api/tawrida/admin/products/${encodeURIComponent(productId)}`,
    {
      method: 'DELETE',
      headers: adminHeaders(),
    }
  );
  return parseJson(res);
}

export async function bulkDeleteAdminProducts(
  productIds: string[]
): Promise<{ success: boolean; deletedCount: number; products: WholesaleProduct[] }> {
  const res = await fetch('/api/tawrida/admin/products/bulk-delete', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify({ productIds }),
  });
  return parseJson(res);
}

export async function updateAdminOrder(
  orderId: string,
  patch: {
    status?: B2BOrder['status'];
    paymentStatus?: B2BOrder['paymentStatus'];
    deliveryNote?: string;
    deliveryProofUrl?: string | null;
    resolveClaim?: { resolutionNote?: string };
  }
): Promise<{ success: boolean; order: B2BOrder }> {
  const res = await fetch(
    `/api/tawrida/admin/orders/${encodeURIComponent(orderId)}`,
    {
      method: 'PATCH',
      headers: adminHeaders(),
      body: JSON.stringify(patch),
    }
  );
  return parseJson(res);
}

export async function adjustAdminOrderItems(
  orderId: string,
  payload: {
    items: AdjustedOrderItemInput[];
    adjustmentNote?: string;
  }
): Promise<{
  success: boolean;
  order: B2BOrder;
  products: WholesaleProduct[];
  creditAccounts: CreditAccount[];
}> {
  const res = await fetch(
    `/api/tawrida/admin/orders/${encodeURIComponent(orderId)}/items`,
    {
      method: 'PATCH',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJson(res);
}

export async function upsertCreditAccount(account: {
  id?: string;
  restaurantName: string;
  contactPhone: string;
  creditLimit: number;
  discountPercent?: number;
  active: boolean;
  notes?: string;
  regenerateVipToken?: boolean;
}): Promise<{ success: boolean; account: CreditAccount; creditAccounts: CreditAccount[] }> {
  const res = await fetch('/api/tawrida/admin/credit-accounts', {
    method: 'POST',
    headers: adminHeaders(),
    body: JSON.stringify(account),
  });
  return parseJson(res);
}

export async function recordCreditPayment(
  accountId: string,
  payload: { amount: number; note?: string }
): Promise<{ success: boolean; account: CreditAccount; creditAccounts: CreditAccount[] }> {
  const res = await fetch(
    `/api/tawrida/admin/credit-accounts/${encodeURIComponent(accountId)}/payment`,
    {
      method: 'POST',
      headers: adminHeaders(),
      body: JSON.stringify(payload),
    }
  );
  return parseJson(res);
}

export async function saveAdminKitchenList(payload: {
  contactPhone: string;
  restaurantName: string;
  items: PantryListItem[];
}): Promise<{
  success: boolean;
  kitchenList: RestaurantKitchenList;
  kitchenLists: Record<string, RestaurantKitchenList>;
}> {
  const res = await fetch('/api/tawrida/admin/kitchen-list', {
    method: 'PUT',
    headers: adminHeaders(),
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}
