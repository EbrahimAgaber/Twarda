import fs from 'fs';
import path from 'path';
import { initializeApp, getApps, type App } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';
import type {
  B2BOrder,
  CreditAccount,
  CreditLedgerEntry,
  RestaurantKitchenList,
  StoreConfig,
  WholesaleProduct,
} from '../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';

export interface ClaimedAdminCredential {
  salt: string;
  hash: string;
  claimedAt: string;
}

export interface CloudLoadedDatabase {
  config: StoreConfig;
  products: WholesaleProduct[];
  orders: B2BOrder[];
  creditAccounts: CreditAccount[];
  kitchenLists: Record<string, RestaurantKitchenList>;
  adminCredential?: ClaimedAdminCredential;
}

let cachedDb: Firestore | null = null;
let initAttempted = false;
let cloudAvailable = false;

function stripUndefined<T extends Record<string, unknown>>(obj: T): T {
  const cleaned: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      cleaned[k] = v;
    }
  }
  return cleaned as T;
}

function readFirebaseAppletConfig(): { projectId?: string; firestoreDatabaseId?: string } {
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (fs.existsSync(configPath)) {
      return JSON.parse(fs.readFileSync(configPath, 'utf-8')) as {
        projectId?: string;
        firestoreDatabaseId?: string;
      };
    }
  } catch (err) {
    console.warn('Could not read firebase-applet-config.json:', err);
  }
  return {};
}

export function getAdminFirestore(): Firestore | null {
  if (initAttempted) return cloudAvailable ? cachedDb : null;
  initAttempted = true;

  // Enable Firestore Admin SDK on Cloud Run (K_SERVICE) or when explicit GCP credentials are set
  const hasCloudEnv = Boolean(
    process.env.K_SERVICE ||
      process.env.GOOGLE_APPLICATION_CREDENTIALS ||
      process.env.TAWRIDA_USE_FIRESTORE === 'true'
  );
  if (!hasCloudEnv) {
    cloudAvailable = false;
    return null;
  }

  try {
    const cfg = readFirebaseAppletConfig();
    const projectId = process.env.GOOGLE_CLOUD_PROJECT || cfg.projectId;
    const databaseId = process.env.FIRESTORE_DATABASE_ID || cfg.firestoreDatabaseId || '(default)';
    const app: App = getApps().length
      ? getApps()[0]
      : initializeApp(projectId ? { projectId } : undefined);
    cachedDb = databaseId === '(default)' ? getFirestore(app) : getFirestore(app, databaseId);
    cloudAvailable = true;
    return cachedDb;
  } catch (err) {
    console.error('Failed to initialize Firebase Admin Firestore:', err);
    cloudAvailable = false;
    return null;
  }
}

export async function loadDatabaseFromFirestore(): Promise<CloudLoadedDatabase | null> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return null;

  try {
    const [cfgSnap, productsSnap, secretsSnap, ordersSnap, creditsSnap, credSnap, kitchenListsSnap] =
      await Promise.all([
        fsDb.collection('config').doc('store').get(),
        fsDb.collection('products').limit(1000).get(),
        fsDb.collection('productSecrets').limit(1000).get(),
        fsDb.collection('orders').orderBy('createdAt', 'desc').limit(500).get(),
        fsDb.collection('creditAccounts').limit(500).get(),
        fsDb.collection('adminMeta').doc('credential').get(),
        fsDb.collection('kitchenLists').limit(500).get(),
      ]);

    const config: StoreConfig = cfgSnap.exists
      ? { ...DEFAULT_STORE_CONFIG, ...(cfgSnap.data() as Partial<StoreConfig>) }
      : { ...DEFAULT_STORE_CONFIG };

    const secretCostMap = new Map<string, number>();
    secretsSnap.forEach((docSnap) => {
      const data = docSnap.data() as { costPrice?: unknown };
      if (typeof data.costPrice === 'number' && Number.isFinite(data.costPrice)) {
        secretCostMap.set(docSnap.id, data.costPrice);
      }
    });

    const products: WholesaleProduct[] = productsSnap.docs.map((d) => {
      const base = d.data() as WholesaleProduct;
      const secretCost = secretCostMap.get(d.id);
      if (secretCost !== undefined) {
        return { ...base, costPrice: secretCost };
      }
      return base;
    });
    products.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    const orders: B2BOrder[] = ordersSnap.docs.map((d) => d.data() as B2BOrder);

    const creditAccounts: CreditAccount[] = await Promise.all(
      creditsSnap.docs.map(async (d) => {
        const base = d.data() as CreditAccount;
        try {
          const ledgerSnap = await fsDb
            .collection('creditAccounts')
            .doc(d.id)
            .collection('ledger')
            .orderBy('createdAt', 'desc')
            .limit(50)
            .get();
          return {
            ...base,
            ledger: ledgerSnap.docs.map((l) => l.data() as CreditLedgerEntry),
          };
        } catch {
          return { ...base, ledger: [] };
        }
      })
    );

    const kitchenLists: Record<string, RestaurantKitchenList> = {};
    kitchenListsSnap.forEach((docSnap) => {
      const data = docSnap.data() as RestaurantKitchenList;
      if (data && data.normalizedPhone && Array.isArray(data.items)) {
        kitchenLists[data.normalizedPhone] = data;
      }
    });

    const adminCredential = credSnap.exists
      ? (credSnap.data() as ClaimedAdminCredential)
      : undefined;

    return { config, products, orders, creditAccounts, kitchenLists, adminCredential };
  } catch (err) {
    console.error('Firestore initial load failed:', err);
    return null;
  }
}

export async function saveConfigToCloud(config: StoreConfig): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  await fsDb
    .collection('config')
    .doc('store')
    .set(stripUndefined(config as unknown as Record<string, unknown>));
}

export async function saveProductToCloud(product: WholesaleProduct): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  const { costPrice, ...publicProduct } = product;
  const publicPayload = stripUndefined({
    ...publicProduct,
    imageUrl: (publicProduct.imageUrl || '').slice(0, 1000),
  } as unknown as Record<string, unknown>);

  const batch = fsDb.batch();
  batch.set(fsDb.collection('products').doc(product.id), publicPayload);
  const secretRef = fsDb.collection('productSecrets').doc(product.id);
  if (typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0) {
    batch.set(secretRef, {
      id: product.id,
      costPrice,
      updatedAt: product.updatedAt || new Date().toISOString(),
    });
  } else {
    batch.delete(secretRef);
  }
  await batch.commit();
}

export async function bulkSaveProductsToCloud(products: WholesaleProduct[]): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb || products.length === 0) return;

  // Each product may write 2 docs (products + productSecrets), keep batches <= 200 products (400 ops)
  const CHUNK_SIZE = 200;
  for (let i = 0; i < products.length; i += CHUNK_SIZE) {
    const chunk = products.slice(i, i + CHUNK_SIZE);
    const batch = fsDb.batch();
    for (const product of chunk) {
      const { costPrice, ...publicProduct } = product;
      const publicPayload = stripUndefined({
        ...publicProduct,
        imageUrl: (publicProduct.imageUrl || '').slice(0, 1000),
      } as unknown as Record<string, unknown>);
      batch.set(fsDb.collection('products').doc(product.id), publicPayload);

      const secretRef = fsDb.collection('productSecrets').doc(product.id);
      if (typeof costPrice === 'number' && Number.isFinite(costPrice) && costPrice >= 0) {
        batch.set(secretRef, {
          id: product.id,
          costPrice,
          updatedAt: product.updatedAt || new Date().toISOString(),
        });
      }
    }
    await batch.commit();
  }
}

export async function deleteProductFromCloud(productId: string): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  const batch = fsDb.batch();
  batch.delete(fsDb.collection('products').doc(productId));
  batch.delete(fsDb.collection('productSecrets').doc(productId));
  await batch.commit();
}

export async function bulkDeleteProductsFromCloud(productIds: string[]): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb || productIds.length === 0) return;

  // Each product deletes 2 docs (products + productSecrets), keep batches <= 200 products (400 ops)
  const CHUNK_SIZE = 200;
  for (let i = 0; i < productIds.length; i += CHUNK_SIZE) {
    const chunk = productIds.slice(i, i + CHUNK_SIZE);
    const batch = fsDb.batch();
    for (const productId of chunk) {
      batch.delete(fsDb.collection('products').doc(productId));
      batch.delete(fsDb.collection('productSecrets').doc(productId));
    }
    await batch.commit();
  }
}

export async function loadProductsAndConfigFromFirestore(): Promise<{
  config: StoreConfig;
  products: WholesaleProduct[];
} | null> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return null;

  try {
    const [cfgSnap, productsSnap, secretsSnap] = await Promise.all([
      fsDb.collection('config').doc('store').get(),
      fsDb.collection('products').limit(1000).get(),
      fsDb.collection('productSecrets').limit(1000).get(),
    ]);

    const config: StoreConfig = cfgSnap.exists
      ? { ...DEFAULT_STORE_CONFIG, ...(cfgSnap.data() as Partial<StoreConfig>) }
      : { ...DEFAULT_STORE_CONFIG };

    const secretCostMap = new Map<string, number>();
    secretsSnap.forEach((docSnap) => {
      const data = docSnap.data() as { costPrice?: unknown };
      if (typeof data.costPrice === 'number' && Number.isFinite(data.costPrice)) {
        secretCostMap.set(docSnap.id, data.costPrice);
      }
    });

    const products: WholesaleProduct[] = productsSnap.docs.map((d) => {
      const base = d.data() as WholesaleProduct;
      const secretCost = secretCostMap.get(d.id);
      if (secretCost !== undefined) {
        return { ...base, costPrice: secretCost };
      }
      return base;
    });
    products.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));

    return { config, products };
  } catch (err) {
    console.error('Firestore catalog refresh failed:', err);
    return null;
  }
}

export async function loadSessionSecretFromCloud(): Promise<string | null> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return null;
  try {
    const snap = await fsDb.collection('adminMeta').doc('session').get();
    if (!snap.exists) return null;
    const data = snap.data() as { secret?: unknown };
    return typeof data.secret === 'string' && data.secret.length >= 32 ? data.secret : null;
  } catch {
    return null;
  }
}

export async function saveSessionSecretToCloud(secret: string): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  try {
    await fsDb.collection('adminMeta').doc('session').set({
      secret,
      updatedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.warn('Could not persist session secret to Firestore:', err);
  }
}

export async function saveOrderToCloud(order: B2BOrder): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  await fsDb
    .collection('orders')
    .doc(order.id)
    .set(stripUndefined(order as unknown as Record<string, unknown>));
}

export async function saveCreditAccountToCloud(
  account: CreditAccount,
  newLedgerEntry?: CreditLedgerEntry
): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  const { ledger: _omit, ...docPayload } = account;
  const batch = fsDb.batch();
  batch.set(
    fsDb.collection('creditAccounts').doc(account.id),
    stripUndefined(docPayload as unknown as Record<string, unknown>)
  );
  if (newLedgerEntry) {
    batch.set(
      fsDb
        .collection('creditAccounts')
        .doc(account.id)
        .collection('ledger')
        .doc(newLedgerEntry.id),
      stripUndefined(newLedgerEntry as unknown as Record<string, unknown>)
    );
  }
  await batch.commit();
}

export async function saveAdminCredentialToCloud(cred: ClaimedAdminCredential): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  await fsDb.collection('adminMeta').doc('credential').set(cred);
}

export async function saveMediaToCloud(
  mediaId: string,
  mimeType: string,
  base64Data: string
): Promise<boolean> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return false;
  await fsDb.collection('media').doc(mediaId).set({
    id: mediaId,
    mimeType,
    data: base64Data,
    createdAt: new Date().toISOString(),
  });
  return true;
}

export async function getMediaFromCloud(
  mediaId: string
): Promise<{ mimeType: string; buffer: Buffer } | null> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return null;
  const snap = await fsDb.collection('media').doc(mediaId).get();
  if (!snap.exists) return null;
  const docData = snap.data() as { mimeType?: string; data?: string };
  if (!docData.mimeType || !docData.data) return null;
  return {
    mimeType: docData.mimeType,
    buffer: Buffer.from(docData.data, 'base64'),
  };
}

export async function saveKitchenListToCloud(list: RestaurantKitchenList): Promise<void> {
  const fsDb = getAdminFirestore();
  if (!fsDb) return;
  const ref = fsDb.collection('kitchenLists').doc(list.normalizedPhone);
  if (!list.items || list.items.length === 0) {
    await ref.delete().catch(() => {});
    return;
  }
  await ref.set(
    stripUndefined({
      normalizedPhone: list.normalizedPhone,
      restaurantName: list.restaurantName,
      items: list.items.map((item) => stripUndefined(item as unknown as Record<string, unknown>)),
      updatedAt: list.updatedAt,
    })
  );
}


