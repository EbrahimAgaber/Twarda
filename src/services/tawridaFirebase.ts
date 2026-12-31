import { initializeApp, getApps, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as fbSignOut,
  onAuthStateChanged,
  User as FirebaseUser,
  Auth,
} from 'firebase/auth';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  deleteField,
  collection,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  writeBatch,
  Unsubscribe,
  Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type {
  B2BOrder,
  CreditAccount,
  CreditLedgerEntry,
  DeliveryClaim,
  DriverAccessConfigDoc,
  DriverRunMetaDoc,
  DriverStopDoc,
  PublicKitchenPantryDoc,
  PublicOrderStatusDoc,
  PublicVipLinkDoc,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import {
  buildDriverStopDoc,
  buildPublicKitchenPantryDoc,
  buildPublicOrderStatusDoc,
  buildPublicVipLinkDoc,
  hashPhoneForPantry,
  mergeOrderWithPublicStatus,
  sanitizeCreditAccountForFirestore,
  sanitizeDeliveryClaim,
  sanitizeKitchenListForFirestore,
  sanitizeLedgerEntryForFirestore,
  sanitizeOrderForFirestore,
  sanitizeProductForFirestore,
  sanitizeStoreConfigForFirestore,
} from '../utils/firestoreSanitizers';

export const OWNER_ADMIN_EMAIL = 'gaberibra48@gmail.com';

const app: FirebaseApp = getApps().length
  ? getApps()[0]
  : initializeApp(firebaseConfig);

export const db: Firestore = getFirestore(
  app,
  firebaseConfig.firestoreDatabaseId
);
export const auth: Auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    await getDocFromServer(doc(db, 'config', 'store'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export function isVerifiedOwnerAdmin(user: FirebaseUser | null): boolean {
  if (!user || !user.email) return false;
  return (
    user.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase() &&
    user.emailVerified === true
  );
}

function assertOwnerAdmin(path: string, operationType: OperationType): void {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    handleFirestoreError(
      new Error('Owner Google authentication is required to modify cloud store data.'),
      operationType,
      path
    );
  }
}

export function subscribeToAuth(
  callback: (user: FirebaseUser | null) => void
): () => void {
  return onAuthStateChanged(auth, callback);
}

export async function signInAdminWithGoogle(): Promise<{
  user: FirebaseUser;
  idToken: string;
}> {
  const result = await signInWithPopup(auth, googleProvider);
  if (!isVerifiedOwnerAdmin(result.user)) {
    await fbSignOut(auth).catch(() => {});
    throw new Error(
      `هذا الحساب (${result.user.email || 'غير معروف'}) غير مخوّل لإدارة المتجر. يرجى الدخول بحساب المالك المعتمد.`
    );
  }
  const idToken = await result.user.getIdToken();
  return { user: result.user, idToken };
}

export async function signOutAdmin(): Promise<void> {
  try {
    await fbSignOut(auth);
  } catch (err) {
    console.warn('Sign out notice:', err);
  }
}

// =========================================================================
// REAL-TIME FIRESTORE LISTENERS (Primary Cloud Source of Truth)
// =========================================================================

export function subscribePublicStoreConfig(
  onUpdate: (config: StoreConfig | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'config', 'store'),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const clean = sanitizeStoreConfigForFirestore(
        snap.data() as Partial<StoreConfig> & Record<string, unknown>
      );
      onUpdate(clean);
    },
    (err) => {
      console.error('Firestore config listener error:', err);
      onError?.(err);
    }
  );
}

export function subscribePublicProducts(
  onUpdate: (products: WholesaleProduct[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  const q = query(
    collection(db, 'products'),
    where('active', '==', true),
    limit(1000)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as WholesaleProduct);
      list.sort((a, b) => (a.sku || '').localeCompare(b.sku || ''));
      onUpdate(list);
    },
    (err) => {
      console.error('Firestore public products listener error:', err);
      onError?.(err);
    }
  );
}

export function subscribeAdminProducts(
  onUpdate: (products: WholesaleProduct[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    return () => {};
  }

  let latestProducts: WholesaleProduct[] | null = null;
  const secretCostMap = new Map<string, number>();

  const emitMerged = () => {
    if (!latestProducts) return;
    const merged = latestProducts.map((p) => {
      const secretCost = secretCostMap.get(p.id);
      return secretCost !== undefined ? { ...p, costPrice: secretCost } : p;
    });
    merged.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
    onUpdate(merged);
  };

  const productsQ = query(collection(db, 'products'), limit(1000));
  const secretsQ = query(collection(db, 'productSecrets'), limit(1000));

  const unsubProducts = onSnapshot(
    productsQ,
    (snap) => {
      latestProducts = snap.docs.map((d) => d.data() as WholesaleProduct);
      emitMerged();
    },
    (err) => {
      console.error('Firestore admin products listener error:', err);
      onError?.(err);
    }
  );

  const unsubSecrets = onSnapshot(
    secretsQ,
    (snap) => {
      secretCostMap.clear();
      snap.forEach((docSnap) => {
        const data = docSnap.data() as { costPrice?: unknown };
        if (typeof data.costPrice === 'number' && Number.isFinite(data.costPrice)) {
          secretCostMap.set(docSnap.id, data.costPrice);
        }
      });
      emitMerged();
    },
    (err) => {
      console.warn('Firestore productSecrets listener notice:', err);
    }
  );

  return () => {
    unsubProducts();
    unsubSecrets();
  };
}

/**
 * Live-subscribes to /orders AND /orderStatus so customer-uploaded bank receipts
 * and delivery claims appear in real time inside Owner Admin without ever exposing
 * /orders PII to public clients.
 */
export function subscribeAdminOrders(
  onUpdate: (orders: B2BOrder[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    return () => {};
  }

  let latestOrders: B2BOrder[] | null = null;
  const statusByToken = new Map<string, PublicOrderStatusDoc>();
  const statusByOrderId = new Map<string, PublicOrderStatusDoc>();

  const emitMerged = () => {
    if (!latestOrders) return;
    const merged = latestOrders.map((order) => {
      const pub =
        (order.trackingToken ? statusByToken.get(order.trackingToken) : undefined) ||
        statusByOrderId.get(order.id);
      return mergeOrderWithPublicStatus(order, pub);
    });
    onUpdate(merged);
  };

  const ordersQ = query(
    collection(db, 'orders'),
    orderBy('createdAt', 'desc'),
    limit(250)
  );
  const statusQ = query(
    collection(db, 'orderStatus'),
    orderBy('createdAt', 'desc'),
    limit(250)
  );

  const unsubOrders = onSnapshot(
    ordersQ,
    (snap) => {
      latestOrders = snap.docs.map((d) => d.data() as B2BOrder);
      emitMerged();
    },
    (err) => {
      console.error('Firestore admin orders listener error:', err);
      onError?.(err);
    }
  );

  const unsubStatus = onSnapshot(
    statusQ,
    (snap) => {
      statusByToken.clear();
      statusByOrderId.clear();
      snap.forEach((docSnap) => {
        const data = docSnap.data() as PublicOrderStatusDoc;
        if (data.trackingToken) statusByToken.set(data.trackingToken, data);
        if (data.orderId) statusByOrderId.set(data.orderId, data);
      });
      emitMerged();
    },
    (err) => {
      console.warn('Firestore admin orderStatus listener notice:', err);
    }
  );

  return () => {
    unsubOrders();
    unsubStatus();
  };
}

export function subscribeAdminCreditAccounts(
  onUpdate: (accounts: CreditAccount[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    return () => {};
  }
  const q = query(collection(db, 'creditAccounts'), limit(200));
  return onSnapshot(
    q,
    async (snap) => {
      const accounts: CreditAccount[] = [];
      for (const docSnap of snap.docs) {
        const base = docSnap.data() as CreditAccount;
        try {
          const ledgerQ = query(
            collection(db, 'creditAccounts', base.id, 'ledger'),
            orderBy('createdAt', 'desc'),
            limit(50)
          );
          const ledgerSnap = await getDocs(ledgerQ);
          accounts.push({
            ...base,
            ledger: ledgerSnap.docs.map((l) => l.data() as CreditLedgerEntry),
          });
        } catch {
          accounts.push({ ...base, ledger: [] });
        }
      }
      accounts.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      onUpdate(accounts);
    },
    (err) => {
      console.error('Firestore creditAccounts listener error:', err);
      onError?.(err);
    }
  );
}

export function subscribeAdminKitchenLists(
  onUpdate: (lists: Record<string, RestaurantKitchenList>) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    return () => {};
  }
  const q = query(collection(db, 'kitchenLists'), limit(300));
  return onSnapshot(
    q,
    (snap) => {
      const record: Record<string, RestaurantKitchenList> = {};
      snap.forEach((docSnap) => {
        const data = docSnap.data() as RestaurantKitchenList;
        const key = data.normalizedPhone || docSnap.id;
        if (key) {
          record[key] = data;
        }
      });
      onUpdate(record);
    },
    (err) => {
      console.error('Firestore kitchenLists listener error:', err);
      onError?.(err);
    }
  );
}

// =========================================================================
// ADMIN AUTHORITATIVE WRITES (Strict Sanitization + Fail Loudly)
// =========================================================================

export async function syncConfigToFirestore(config: StoreConfig): Promise<StoreConfig> {
  assertOwnerAdmin('config/store', OperationType.WRITE);
  const clean = sanitizeStoreConfigForFirestore(
    config as unknown as Partial<StoreConfig> & Record<string, unknown>
  );
  try {
    await setDoc(doc(db, 'config', 'store'), clean);
    return clean;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/store');
  }
}

export async function syncProductToFirestore(
  product: WholesaleProduct
): Promise<WholesaleProduct> {
  assertOwnerAdmin(`products/${product.id}`, OperationType.WRITE);
  const { id, publicDoc, secretDoc } = sanitizeProductForFirestore(product);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'products', id), publicDoc);
    if (secretDoc) {
      batch.set(doc(db, 'productSecrets', id), secretDoc);
    } else if (product.costPrice === undefined) {
      batch.delete(doc(db, 'productSecrets', id));
    }
    await batch.commit();
    return secretDoc ? { ...publicDoc, costPrice: secretDoc.costPrice } : publicDoc;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${id}`);
  }
}

export async function bulkSyncProductsToFirestore(
  products: WholesaleProduct[]
): Promise<WholesaleProduct[]> {
  if (products.length === 0) return [];
  assertOwnerAdmin('products/bulk', OperationType.WRITE);
  const sanitized: WholesaleProduct[] = [];
  const CHUNK_SIZE = 200;

  for (let i = 0; i < products.length; i += CHUNK_SIZE) {
    const chunk = products.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const product of chunk) {
      const { id, publicDoc, secretDoc } = sanitizeProductForFirestore(product);
      batch.set(doc(db, 'products', id), publicDoc);
      if (secretDoc) {
        batch.set(doc(db, 'productSecrets', id), secretDoc);
      }
      sanitized.push(secretDoc ? { ...publicDoc, costPrice: secretDoc.costPrice } : publicDoc);
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products/bulk');
    }
  }
  return sanitized;
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  assertOwnerAdmin(`products/${productId}`, OperationType.DELETE);
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'products', productId));
    batch.delete(doc(db, 'productSecrets', productId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function bulkDeleteProductsFromFirestore(productIds: string[]): Promise<void> {
  if (productIds.length === 0) return;
  assertOwnerAdmin('products/bulk-delete', OperationType.DELETE);
  const CHUNK_SIZE = 200;
  for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
    const chunk = productIds.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const productId of chunk) {
      batch.delete(doc(db, 'products', productId));
      batch.delete(doc(db, 'productSecrets', productId));
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, 'products/bulk-delete');
    }
  }
}

/**
 * Atomically updates /orders/{orderId} AND its PII-free /orderStatus/{trackingToken}
 * projection, plus optional stock updates or credit ledger adjustments.
 */
export async function updateOrderInFirestore(
  updatedOrder: B2BOrder,
  options?: {
    clearDeliveryProof?: boolean;
    updatedProducts?: WholesaleProduct[];
    updatedCreditAccount?: {
      account: CreditAccount;
      ledgerEntry?: CreditLedgerEntry;
    };
  }
): Promise<void> {
  assertOwnerAdmin(`orders/${updatedOrder.id}`, OperationType.UPDATE);
  const cleanOrder = sanitizeOrderForFirestore(updatedOrder);
  const orderPatch: Record<string, unknown> = {
    status: cleanOrder.status,
    paymentStatus: cleanOrder.paymentStatus,
    items: cleanOrder.items,
    itemsSummary: cleanOrder.itemsSummary,
    subtotal: cleanOrder.subtotal,
    deliveryFee: cleanOrder.deliveryFee,
    vatAmount: cleanOrder.vatAmount,
    grandTotal: cleanOrder.grandTotal,
    updatedAt: cleanOrder.updatedAt,
  };
  if (cleanOrder.deliveryNote !== undefined) orderPatch.deliveryNote = cleanOrder.deliveryNote;
  if (cleanOrder.discountPercent !== undefined) orderPatch.discountPercent = cleanOrder.discountPercent;
  if (cleanOrder.discountAmount !== undefined) orderPatch.discountAmount = cleanOrder.discountAmount;
  if (cleanOrder.adjustmentNote !== undefined) orderPatch.adjustmentNote = cleanOrder.adjustmentNote;
  if (cleanOrder.adjustedAt !== undefined) orderPatch.adjustedAt = cleanOrder.adjustedAt;
  if (cleanOrder.deliveredAt !== undefined) orderPatch.deliveredAt = cleanOrder.deliveredAt;
  if (cleanOrder.deliveryClaim !== undefined) orderPatch.deliveryClaim = cleanOrder.deliveryClaim;
  if (cleanOrder.bankReceiptUrl !== undefined) orderPatch.bankReceiptUrl = cleanOrder.bankReceiptUrl;
  if (cleanOrder.bankReceiptUploadedAt !== undefined) {
    orderPatch.bankReceiptUploadedAt = cleanOrder.bankReceiptUploadedAt;
  }
  if (options?.clearDeliveryProof) {
    orderPatch.deliveryProofUrl = deleteField();
  } else if (cleanOrder.deliveryProofUrl !== undefined) {
    orderPatch.deliveryProofUrl = cleanOrder.deliveryProofUrl;
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'orders', cleanOrder.id), orderPatch);

    if (cleanOrder.trackingToken) {
      const statusDoc = buildPublicOrderStatusDoc(cleanOrder);
      batch.set(doc(db, 'orderStatus', cleanOrder.trackingToken), statusDoc);
    }

    if (options?.updatedProducts && options.updatedProducts.length > 0) {
      for (const prod of options.updatedProducts) {
        const { id, publicDoc } = sanitizeProductForFirestore(prod);
        batch.set(doc(db, 'products', id), publicDoc);
      }
    }

    if (options?.updatedCreditAccount) {
      const { account, ledgerEntry } = options.updatedCreditAccount;
      const cleanAcc = sanitizeCreditAccountForFirestore(account);
      batch.set(doc(db, 'creditAccounts', cleanAcc.id), cleanAcc);
      if (ledgerEntry) {
        const cleanEntry = sanitizeLedgerEntryForFirestore(ledgerEntry);
        batch.set(
          doc(db, 'creditAccounts', cleanAcc.id, 'ledger', cleanEntry.id),
          cleanEntry
        );
      }
      const vipDoc = buildPublicVipLinkDoc(account);
      if (vipDoc) {
        batch.set(doc(db, 'vipLinks', vipDoc.vipToken), vipDoc);
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${cleanOrder.id}`);
  }
}

export async function syncCreditAccountToFirestore(
  account: CreditAccount,
  options?: {
    newLedgerEntry?: CreditLedgerEntry;
    newLedgerEntries?: CreditLedgerEntry[];
    previousVipToken?: string;
  }
): Promise<CreditAccount> {
  assertOwnerAdmin(`creditAccounts/${account.id}`, OperationType.WRITE);
  const cleanAcc = sanitizeCreditAccountForFirestore(account);
  const vipDoc = buildPublicVipLinkDoc(account);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'creditAccounts', cleanAcc.id), cleanAcc);

    const entriesToWrite: CreditLedgerEntry[] = [
      ...(options?.newLedgerEntry ? [options.newLedgerEntry] : []),
      ...(options?.newLedgerEntries || []),
    ];
    for (const rawEntry of entriesToWrite) {
      const cleanEntry = sanitizeLedgerEntryForFirestore(rawEntry);
      batch.set(
        doc(db, 'creditAccounts', cleanAcc.id, 'ledger', cleanEntry.id),
        cleanEntry
      );
    }

    if (vipDoc) {
      batch.set(doc(db, 'vipLinks', vipDoc.vipToken), vipDoc);
    }

    if (
      options?.previousVipToken &&
      options.previousVipToken.trim().length >= 20 &&
      options.previousVipToken !== vipDoc?.vipToken
    ) {
      batch.delete(doc(db, 'vipLinks', options.previousVipToken.trim()));
    }

    await batch.commit();
    return {
      ...cleanAcc,
      ledger: account.ledger || [],
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `creditAccounts/${cleanAcc.id}`);
  }
}

export async function syncKitchenListToFirestore(
  list: RestaurantKitchenList
): Promise<RestaurantKitchenList> {
  const cleanList = sanitizeKitchenListForFirestore(list);
  assertOwnerAdmin(`kitchenLists/${cleanList.normalizedPhone}`, OperationType.WRITE);
  const phoneHash = await hashPhoneForPantry(cleanList.normalizedPhone);
  const publicPantry = buildPublicKitchenPantryDoc(cleanList.items, cleanList.updatedAt);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'kitchenLists', cleanList.normalizedPhone), cleanList);
    if (phoneHash) {
      batch.set(doc(db, 'kitchenPantry', phoneHash), publicPantry);
    }
    await batch.commit();
    return cleanList;
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.WRITE,
      `kitchenLists/${cleanList.normalizedPhone}`
    );
  }
}

// =========================================================================
// PUBLIC BUYER FIRESTORE OPERATIONS (Strict PII-Free Split Collections)
// =========================================================================

/**
 * Atomically submits a validated customer procurement order to /orders/{orderId}
 * AND its PII-free tracking/invoice projection to /orderStatus/{trackingToken}.
 */
export async function createOrderInFirestore(order: B2BOrder): Promise<B2BOrder> {
  const cleanOrder = sanitizeOrderForFirestore(order);
  const statusDoc = buildPublicOrderStatusDoc(cleanOrder);
  const finalOrder: B2BOrder = {
    ...cleanOrder,
    trackingToken: statusDoc.trackingToken,
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'orders', finalOrder.id), finalOrder);
    batch.set(doc(db, 'orderStatus', statusDoc.trackingToken), statusDoc);
    await batch.commit();
    return finalOrder;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `orders/${finalOrder.id}`);
  }
}

export async function fetchOrderStatusByToken(
  trackingToken: string
): Promise<PublicOrderStatusDoc | null> {
  const token = (trackingToken || '').trim();
  if (token.length < 20) return null;
  try {
    const snap = await getDoc(doc(db, 'orderStatus', token));
    return snap.exists() ? (snap.data() as PublicOrderStatusDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `orderStatus/${token}`);
  }
}

export async function submitCustomerClaimInFirestore(
  trackingToken: string,
  claim: DeliveryClaim
): Promise<DeliveryClaim> {
  const token = (trackingToken || '').trim();
  const cleanClaim = sanitizeDeliveryClaim({
    ...claim,
    status: 'open',
    resolvedAt: undefined,
    resolutionNote: undefined,
  });
  if (!token || token.length < 20 || !cleanClaim) {
    throw new Error('تعذر إرسال البلاغ: بيانات الطلب غير مكتملة.');
  }
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'orderStatus', token), {
      deliveryClaim: cleanClaim,
      updatedAt: nowIso,
    });
    return cleanClaim;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orderStatus/${token}`);
  }
}

export async function uploadCustomerReceiptInFirestore(
  trackingToken: string,
  receiptUrl: string
): Promise<{ bankReceiptUrl: string; bankReceiptUploadedAt: string; updatedAt: string }> {
  const token = (trackingToken || '').trim();
  const trimmedUrl = (receiptUrl || '').trim();
  if (!token || token.length < 20 || !trimmedUrl) {
    throw new Error('تعذر رفع الإيصال: بيانات الطلب غير مكتملة.');
  }
  const nowIso = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'orderStatus', token), {
      bankReceiptUrl: trimmedUrl,
      bankReceiptUploadedAt: nowIso,
      updatedAt: nowIso,
    });
    return {
      bankReceiptUrl: trimmedUrl,
      bankReceiptUploadedAt: nowIso,
      updatedAt: nowIso,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orderStatus/${token}`);
  }
}

export async function fetchVipLinkFromFirestore(
  vipToken: string
): Promise<PublicVipLinkDoc | null> {
  const token = (vipToken || '').trim();
  if (token.length < 20) return null;
  try {
    const snap = await getDoc(doc(db, 'vipLinks', token));
    return snap.exists() ? (snap.data() as PublicVipLinkDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `vipLinks/${token}`);
  }
}

export async function fetchKitchenPantryByHash(
  phoneHash: string
): Promise<PublicKitchenPantryDoc | null> {
  const cleanHash = (phoneHash || '').trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(cleanHash)) return null;
  try {
    const snap = await getDoc(doc(db, 'kitchenPantry', cleanHash));
    return snap.exists() ? (snap.data() as PublicKitchenPantryDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `kitchenPantry/${cleanHash}`);
  }
}

export async function fetchKitchenPantryByPhone(
  rawPhone: string
): Promise<PublicKitchenPantryDoc | null> {
  const phoneHash = await hashPhoneForPantry(rawPhone);
  if (!phoneHash) return null;
  return fetchKitchenPantryByHash(phoneHash);
}

// =========================================================================
// FIRESTORE-NATIVE DRIVER PORTAL (Capability-Keyed /driverRuns/{runKey})
// =========================================================================

export function subscribeAdminDriverAccess(
  onUpdate: (docData: DriverAccessConfigDoc | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    return () => {};
  }
  return onSnapshot(
    doc(db, 'driverAccess', 'config'),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as DriverAccessConfigDoc) : null);
    },
    (err) => {
      console.warn('Firestore driverAccess listener notice:', err);
      onError?.(err);
    }
  );
}

export async function getAdminDriverAccessDoc(): Promise<DriverAccessConfigDoc | null> {
  assertOwnerAdmin('driverAccess/config', OperationType.GET);
  try {
    const snap = await getDoc(doc(db, 'driverAccess', 'config'));
    return snap.exists() ? (snap.data() as DriverAccessConfigDoc) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'driverAccess/config');
  }
}

export async function syncDriverRunStopsToFirestore(
  runKey: string,
  config: Pick<StoreConfig, 'storeNameAr' | 'storeNameEn' | 'cityAr' | 'cityEn'>,
  orders: B2BOrder[],
  enabled: boolean
): Promise<void> {
  assertOwnerAdmin(`driverRuns/${runKey}`, OperationType.WRITE);
  const nowIso = new Date().toISOString();
  const metaDoc: DriverRunMetaDoc = {
    runKey,
    enabled,
    storeNameAr: (config.storeNameAr || 'توريدة').trim().slice(0, 120),
    storeNameEn: (config.storeNameEn || 'Tawrida').trim().slice(0, 120),
    cityAr: (config.cityAr || '').trim().slice(0, 80),
    cityEn: (config.cityEn || '').trim().slice(0, 80),
    updatedAt: nowIso,
  };

  try {
    const activeStops = orders
      .filter((o) => o.status !== 'cancelled')
      .slice(0, 180)
      .map(buildDriverStopDoc);

    const existingSnap = await getDocs(collection(db, 'driverRuns', runKey, 'stops'));
    const existingIds = new Set(existingSnap.docs.map((d) => d.id));
    const nextIds = new Set(activeStops.map((s) => s.id));

    const batch = writeBatch(db);
    batch.set(doc(db, 'driverRuns', runKey), metaDoc);

    if (enabled) {
      for (const stop of activeStops) {
        batch.set(doc(db, 'driverRuns', runKey, 'stops', stop.id), stop);
      }
      for (const staleId of existingIds) {
        if (!nextIds.has(staleId)) {
          batch.delete(doc(db, 'driverRuns', runKey, 'stops', staleId));
        }
      }
    } else {
      for (const staleId of existingIds) {
        batch.delete(doc(db, 'driverRuns', runKey, 'stops', staleId));
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `driverRuns/${runKey}`);
  }
}

export async function saveDriverAccessConfigInFirestore(
  nextConfig: DriverAccessConfigDoc,
  options?: {
    previousRunKey?: string;
    storeConfig?: Pick<StoreConfig, 'storeNameAr' | 'storeNameEn' | 'cityAr' | 'cityEn'>;
    orders?: B2BOrder[];
  }
): Promise<DriverAccessConfigDoc> {
  assertOwnerAdmin('driverAccess/config', OperationType.WRITE);
  try {
    // 1. Revoke previous run immediately if rotated or disabled
    if (
      options?.previousRunKey &&
      options.previousRunKey.length === 64 &&
      options.previousRunKey !== nextConfig.runKey
    ) {
      const oldMetaRef = doc(db, 'driverRuns', options.previousRunKey);
      const oldStopsSnap = await getDocs(collection(db, 'driverRuns', options.previousRunKey, 'stops'));
      const revokeBatch = writeBatch(db);
      oldStopsSnap.docs.forEach((d) => revokeBatch.delete(d.ref));
      revokeBatch.delete(oldMetaRef);
      await revokeBatch.commit().catch(() => {});
    }

    // 2. Persist admin-only /driverAccess/config
    const cleanAccess: DriverAccessConfigDoc = {
      enabled: Boolean(nextConfig.enabled),
      hasPin: Boolean(nextConfig.hasPin),
      ...(nextConfig.shareToken ? { shareToken: nextConfig.shareToken } : {}),
      ...(nextConfig.runKey ? { runKey: nextConfig.runKey } : {}),
      updatedAt: nextConfig.updatedAt,
    };
    await setDoc(doc(db, 'driverAccess', 'config'), cleanAccess);

    // 3. Provision or revoke active run
    if (cleanAccess.enabled && cleanAccess.runKey && options?.storeConfig) {
      await syncDriverRunStopsToFirestore(
        cleanAccess.runKey,
        options.storeConfig,
        options.orders || [],
        true
      );
    } else if (!cleanAccess.enabled && options?.previousRunKey && options.previousRunKey.length === 64) {
      const oldStopsSnap = await getDocs(collection(db, 'driverRuns', options.previousRunKey, 'stops'));
      const disableBatch = writeBatch(db);
      oldStopsSnap.docs.forEach((d) => disableBatch.delete(d.ref));
      disableBatch.delete(doc(db, 'driverRuns', options.previousRunKey));
      await disableBatch.commit().catch(() => {});
    }

    return cleanAccess;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'driverAccess/config');
  }
}

export async function fetchDriverRunMetaFromFirestore(
  runKey: string
): Promise<DriverRunMetaDoc | null> {
  if (!/^[0-9a-f]{64}$/.test(runKey)) return null;
  try {
    const snap = await getDoc(doc(db, 'driverRuns', runKey));
    if (!snap.exists()) return null;
    const data = snap.data() as DriverRunMetaDoc;
    return data.enabled ? data : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `driverRuns/${runKey}`);
  }
}

export function subscribeDriverRunStops(
  runKey: string,
  onUpdate: (stops: DriverStopDoc[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!/^[0-9a-f]{64}$/.test(runKey)) {
    return () => {};
  }
  const q = query(collection(db, 'driverRuns', runKey, 'stops'), limit(200));
  return onSnapshot(
    q,
    (snap) => {
      const stops = snap.docs.map((d) => d.data() as DriverStopDoc);
      stops.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
      onUpdate(stops);
    },
    (err) => {
      console.error('Firestore driver stops listener error:', err);
      onError?.(err);
    }
  );
}

export async function updateDriverStopInFirestore(
  runKey: string,
  orderId: string,
  patch: {
    status?: 'out_for_delivery' | 'delivered';
    paymentStatus?: 'paid' | 'on_tab';
    deliveryProofUrl?: string | null;
  }
): Promise<void> {
  if (!/^[0-9a-f]{64}$/.test(runKey)) {
    throw new Error('انتهت جلسة المندوب. يرجى إعادة إدخال رمز PIN.');
  }
  const nowIso = new Date().toISOString();
  const updatePayload: Record<string, unknown> = {
    updatedAt: nowIso,
  };
  if (patch.status) {
    updatePayload.status = patch.status;
    if (patch.status === 'delivered') {
      updatePayload.deliveredAt = nowIso;
    }
  }
  if (patch.paymentStatus) {
    updatePayload.paymentStatus = patch.paymentStatus;
  }
  if (patch.deliveryProofUrl === null || patch.deliveryProofUrl === '') {
    updatePayload.deliveryProofUrl = deleteField();
  } else if (typeof patch.deliveryProofUrl === 'string') {
    updatePayload.deliveryProofUrl = patch.deliveryProofUrl;
  }

  try {
    await updateDoc(doc(db, 'driverRuns', runKey, 'stops', orderId), updatePayload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `driverRuns/${runKey}/stops/${orderId}`);
  }
}
