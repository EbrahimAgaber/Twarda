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
import {
  B2BOrder,
  CreditAccount,
  CreditLedgerEntry,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';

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

/**
 * Strips undefined keys so Firestore strict schema rules never reject optional fields.
 */
function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      cleaned[k] = v;
    }
  }
  return cleaned as T;
}

// =========================================================================
// REAL-TIME FIRESTORE LISTENERS (Quick E-Commerce onSnapshot Pattern)
// =========================================================================

export function subscribePublicStoreConfig(
  onUpdate: (config: StoreConfig | null) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'config', 'store'),
    (snap) => {
      onUpdate(snap.exists() ? (snap.data() as StoreConfig) : null);
    },
    (err) => {
      console.warn('Firestore config listener notice:', err);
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
      console.warn('Firestore public products listener notice:', err);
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
      console.warn('Firestore admin products listener notice:', err);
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

export function subscribeAdminOrders(
  onUpdate: (orders: B2BOrder[]) => void,
  onError?: (err: unknown) => void
): Unsubscribe {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) {
    return () => {};
  }
  const q = query(
    collection(db, 'orders'),
    orderBy('createdAt', 'desc'),
    limit(250)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) => d.data() as B2BOrder);
      onUpdate(list);
    },
    (err) => {
      console.warn('Firestore admin orders listener notice:', err);
      onError?.(err);
    }
  );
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
      onUpdate(accounts);
    },
    (err) => {
      console.warn('Firestore creditAccounts listener notice:', err);
      onError?.(err);
    }
  );
}

// =========================================================================
// ONE-SHOT READS & WRITES
// =========================================================================

export async function fetchPublicStoreFromFirestore(): Promise<{
  config: StoreConfig | null;
  products: WholesaleProduct[];
}> {
  let config: StoreConfig | null = null;
  const products: WholesaleProduct[] = [];

  try {
    const cfgSnap = await getDoc(doc(db, 'config', 'store'));
    if (cfgSnap.exists()) {
      config = cfgSnap.data() as StoreConfig;
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, 'config/store');
  }

  try {
    const q = query(
      collection(db, 'products'),
      where('active', '==', true),
      limit(500)
    );
    const snap = await getDocs(q);
    snap.forEach((d) => products.push(d.data() as WholesaleProduct));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'products');
  }

  return { config, products };
}

export async function syncConfigToFirestore(config: StoreConfig): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) return;
  try {
    await setDoc(doc(db, 'config', 'store'), stripUndefined(config as unknown as Record<string, unknown>));
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'config/store');
  }
}

export async function syncProductToFirestore(product: WholesaleProduct): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) return;
  const { costPrice, ...publicProduct } = product;
  try {
    const payload = stripUndefined({
      ...publicProduct,
      imageUrl: (publicProduct.imageUrl || '').slice(0, 1000),
    } as unknown as Record<string, unknown>);
    await setDoc(doc(db, 'products', product.id), payload);
    if (typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0) {
      await setDoc(doc(db, 'productSecrets', product.id), {
        id: product.id,
        costPrice,
        updatedAt: product.updatedAt || new Date().toISOString(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `products/${product.id}`);
  }
}

/**
 * Chunked batch write (200 products / 400 docs per batch) for fast bulk CSV imports.
 * Stores costPrice in admin-only /productSecrets so it is never exposed on public /products.
 */
export async function bulkSyncProductsToFirestore(products: WholesaleProduct[]): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser) || products.length === 0) return;
  const CHUNK_SIZE = 200;
  for (let i = 0; i < products.length; i += CHUNK_SIZE) {
    const chunk = products.slice(i, i + CHUNK_SIZE);
    const batch = writeBatch(db);
    for (const product of chunk) {
      const { costPrice, ...publicProduct } = product;
      const payload = stripUndefined({
        ...publicProduct,
        imageUrl: (publicProduct.imageUrl || '').slice(0, 1000),
      } as unknown as Record<string, unknown>);
      batch.set(doc(db, 'products', product.id), payload);
      if (typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0) {
        batch.set(doc(db, 'productSecrets', product.id), {
          id: product.id,
          costPrice,
          updatedAt: product.updatedAt || new Date().toISOString(),
        });
      }
    }
    try {
      await batch.commit();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products/bulk');
    }
  }
}

export async function deleteProductFromFirestore(productId: string): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) return;
  try {
    await deleteDoc(doc(db, 'products', productId));
    await deleteDoc(doc(db, 'productSecrets', productId)).catch(() => {});
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `products/${productId}`);
  }
}

export async function bulkDeleteProductsFromFirestore(productIds: string[]): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser) || productIds.length === 0) return;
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

export async function syncOrderToFirestore(_order: B2BOrder): Promise<void> {
  // Orders are persisted authoritatively server-side via Firebase Admin SDK in POST /api/tawrida/orders.
  // Direct unauthenticated client writes to /orders are blocked by Firestore security rules.
}

export async function updateOrderInFirestore(
  orderId: string,
  patch: Partial<
    Pick<
      B2BOrder,
      | 'status'
      | 'paymentStatus'
      | 'deliveryNote'
      | 'items'
      | 'itemsSummary'
      | 'subtotal'
      | 'deliveryFee'
      | 'vatAmount'
      | 'grandTotal'
      | 'adjustmentNote'
      | 'adjustedAt'
      | 'updatedAt'
    >
  >
): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) return;
  try {
    await updateDoc(
      doc(db, 'orders', orderId),
      stripUndefined(patch as unknown as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `orders/${orderId}`);
  }
}

export async function syncCreditAccountToFirestore(
  account: CreditAccount,
  newLedgerEntry?: CreditLedgerEntry
): Promise<void> {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) return;
  const { ledger: _omit, ...docPayload } = account;
  try {
    await setDoc(
      doc(db, 'creditAccounts', account.id),
      stripUndefined(docPayload as unknown as Record<string, unknown>)
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `creditAccounts/${account.id}`);
  }
  if (newLedgerEntry) {
    try {
      await setDoc(
        doc(db, 'creditAccounts', account.id, 'ledger', newLedgerEntry.id),
        stripUndefined(newLedgerEntry as unknown as Record<string, unknown>)
      );
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.CREATE,
        `creditAccounts/${account.id}/ledger/${newLedgerEntry.id}`
      );
    }
  }
}

export async function fetchAdminOrdersFromFirestore(): Promise<B2BOrder[]> {
  if (!isVerifiedOwnerAdmin(auth.currentUser)) return [];
  try {
    const q = query(
      collection(db, 'orders'),
      orderBy('createdAt', 'desc'),
      limit(250)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as B2BOrder);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'orders');
  }
}
