import type {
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
import {
  auth,
  checkVipLinkInFirestore,
  createOrderInFirestore,
  fetchCustomerPortalFromFirestore,
  fetchDriverAccessMetaFromFirestore,
  fetchDriverStopsFromFirestore,
  fetchKitchenListFromFirestore,
  fetchLastOrderFromFirestore,
  fetchOrderInvoiceFromFirestore,
  fetchPublicStoreFromFirestore,
  isVerifiedOwnerAdmin,
  manageDriverAccessInFirestore,
  submitDeliveryClaimInFirestore,
  unlockDriverChannelInFirestore,
  updateDriverStopInFirestore,
  uploadBankReceiptInFirestore,
} from './tawridaFirebase';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';

/**
 * In-memory admin session marker (real authorization is enforced by Firebase Auth + Firestore rules).
 */
let adminBearerToken: string | null = null;

export function setAdminSessionToken(token: string | null): void {
  adminBearerToken = token;
}

export function getAdminSessionToken(): string | null {
  if (isVerifiedOwnerAdmin(auth.currentUser)) {
    return adminBearerToken || 'firebase-owner';
  }
  return adminBearerToken;
}

/**
 * In-memory driver channel key (derived via SHA-256 of URL token + PIN, never persisted).
 */
let driverBearerToken: string | null = null;

export function setDriverSessionToken(token: string | null): void {
  driverBearerToken = token;
}

export function getDriverSessionToken(): string | null {
  return driverBearerToken;
}

export interface BootstrapPayload {
  config: StoreConfig;
  products: WholesaleProduct[];
  lastSyncedAt: string;
}

export async function fetchStorefrontBootstrap(): Promise<BootstrapPayload> {
  const { config, products } = await fetchPublicStoreFromFirestore();
  return {
    config,
    products,
    lastSyncedAt: new Date().toISOString(),
  };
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
  return fetchLastOrderFromFirestore(phone);
}

export async function fetchKitchenList(params: {
  phone?: string;
  vip?: string | null;
}): Promise<KitchenListLookupResponse> {
  return fetchKitchenListFromFirestore(params);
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
  return checkVipLinkInFirestore(vipToken);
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
  return createOrderInFirestore(payload);
}

export async function fetchOrderForInvoice(
  orderNumber: string
): Promise<{ success: boolean; order: B2BOrder }> {
  return fetchOrderInvoiceFromFirestore(orderNumber);
}

export async function fetchCustomerPortal(
  phone: string
): Promise<CustomerPortalLookup> {
  return fetchCustomerPortalFromFirestore(phone);
}

export async function submitCustomerDeliveryClaim(payload: {
  orderNumber: string;
  contactPhone: string;
  reason: DeliveryClaimReason;
  note: string;
}): Promise<{ success: boolean; order: B2BOrder }> {
  return submitDeliveryClaimInFirestore(payload);
}

export async function uploadCustomerBankReceipt(payload: {
  orderNumber: string;
  contactPhone: string;
  imageDataUrl: string;
}): Promise<{ success: boolean; order: B2BOrder }> {
  return uploadBankReceiptInFirestore(payload);
}

// =========================================================================
// STANDALONE DRIVER PORTAL API (Serverless Firestore Channel)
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
  return unlockDriverChannelInFirestore(payload);
}

export async function fetchDriverOrders(): Promise<{
  success: boolean;
  config: DriverPortalConfig;
  orders: B2BOrder[];
}> {
  return fetchDriverStopsFromFirestore(driverBearerToken || '');
}

export async function uploadDriverProofImage(
  imageDataUrl: string
): Promise<{ success: boolean; url: string }> {
  const trimmed = (imageDataUrl || '').trim();
  if (!trimmed.startsWith('data:image/') || trimmed.length > 300000) {
    throw new Error('حجم صورة إثبات التوصيل كبير جداً أو غير صالح.');
  }
  return { success: true, url: trimmed };
}

export async function updateDriverOrder(
  orderId: string,
  patch: {
    status?: 'out_for_delivery' | 'delivered';
    paymentStatus?: 'paid' | 'on_tab';
    deliveryProofUrl?: string | null;
  }
): Promise<{ success: boolean; order: B2BOrder }> {
  return updateDriverStopInFirestore(driverBearerToken || '', orderId, patch);
}

// =========================================================================
// ADMIN HELPERS (Direct Firebase Auth + Firestore)
// =========================================================================

export interface AdminDashboardState {
  config: StoreConfig;
  products: WholesaleProduct[];
  orders: B2BOrder[];
  creditAccounts: CreditAccount[];
  kitchenLists?: Record<string, RestaurantKitchenList>;
  driverAccessStatus?: DriverAccessStatus;
}

export async function fetchAdminDriverAccessStatus(): Promise<{
  driverAccessStatus: DriverAccessStatus;
  driverKey?: string;
}> {
  const meta = await fetchDriverAccessMetaFromFirestore();
  return {
    driverAccessStatus: meta.status,
    driverKey: meta.driverKey,
  };
}

export async function manageAdminDriverAccess(
  payload: {
    action: 'setup' | 'rotate' | 'disable';
    pin?: string;
  },
  config: StoreConfig = DEFAULT_STORE_CONFIG,
  orders: B2BOrder[] = []
): Promise<{ success: boolean; driverAccessStatus: DriverAccessStatus; driverKey?: string }> {
  return manageDriverAccessInFirestore(payload, config, orders);
}

export type { PantryListItem };
