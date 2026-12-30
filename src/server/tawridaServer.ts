import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  B2BOrder,
  CartEntry,
  CatalogCategory,
  CreditAccount,
  CreditLedgerEntry,
  DriverAccessStatus,
  PantryListItem,
  PaymentMethod,
  RestaurantKitchenList,
  StoreConfig,
  WHOLESALE_UNITS,
  WholesaleProduct,
} from '../types/tawrida';
import { DEFAULT_STORE_CONFIG } from '../data/tawridaDefaults';
import {
  AdjustedOrderItemInput,
  calculateAuthoritativeOrder,
  evaluateCutoffStatus,
  isValidDriverPin,
  isValidSaudiPhone,
  normalizeArabicDigits,
  normalizePhoneKey,
  recalculateAdjustedOrder,
  sanitizeBulkTiers,
  sanitizeDiscountPercent,
  slugifyCategoryId,
} from '../utils/tawridaLogic';
import { computeRestaurantOrderHistory } from '../utils/kitchenListLogic';
import {
  bulkDeleteProductsFromCloud,
  bulkSaveProductsToCloud,
  deleteProductFromCloud,
  getAdminFirestore,
  loadDatabaseFromFirestore,
  loadProductsAndConfigFromFirestore,
  loadSessionSecretFromCloud,
  saveAdminCredentialToCloud,
  saveConfigToCloud,
  saveCreditAccountToCloud,
  saveKitchenListToCloud,
  saveOrderToCloud,
  saveProductToCloud,
  saveSessionSecretToCloud,
  type ClaimedAdminCredential,
} from './firestorePersistence';

const OWNER_ADMIN_EMAIL = 'gaberibra48@gmail.com';
const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.join(DATA_DIR, 'tawrida-db.json');
const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

interface DriverAccessCredential {
  enabled: boolean;
  token: string;
  pinSalt: string;
  pinHash: string;
  updatedAt: string;
}

interface TawridaDatabase {
  version: string;
  config: StoreConfig;
  products: WholesaleProduct[];
  orders: B2BOrder[];
  creditAccounts: CreditAccount[];
  kitchenLists: Record<string, RestaurantKitchenList>;
  adminCredential?: ClaimedAdminCredential;
  driverAccess?: DriverAccessCredential;
  sessionSecret?: string;
  updatedAt: string;
}

let sessionSigningSecret =
  (process.env.TAWRIDA_SESSION_SECRET || '').trim() ||
  crypto.randomBytes(32).toString('hex');

function getEnvAdminPasscode(): string {
  return (process.env.TAWRIDA_ADMIN_PASSCODE || process.env.ADMIN_PASSCODE || '').trim();
}

// Lightweight per-IP sliding-window rate limiter for auth & public lookup endpoints
const rateLimitBuckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(req: IncomingMessage): string {
  const fwd = req.headers['x-forwarded-for'];
  const first = Array.isArray(fwd) ? fwd[0] : fwd;
  if (first) return first.split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(key: string, maxHits: number, windowMs: number): boolean {
  const now = Date.now();
  const entry = rateLimitBuckets.get(key);
  if (!entry || now > entry.resetAt) {
    rateLimitBuckets.set(key, { count: 1, resetAt: now + windowMs });
    if (rateLimitBuckets.size > 5000) {
      for (const [k, v] of rateLimitBuckets.entries()) {
        if (now > v.resetAt) rateLimitBuckets.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= maxHits) return false;
  entry.count += 1;
  return true;
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

let memoryDb: TawridaDatabase | null = null;
let cloudHydratePromise: Promise<void> | null = null;
let lastCloudSyncAt = 0;
let cloudRefreshInFlight: Promise<void> | null = null;
const CLOUD_SYNC_TTL_MS = 15_000;
let writeQueue: Promise<void> = Promise.resolve();

function createInitialDb(): TawridaDatabase {
  return {
    version: '2.0.0',
    config: { ...DEFAULT_STORE_CONFIG },
    products: [],
    orders: [],
    creditAccounts: [],
    kitchenLists: {},
    updatedAt: new Date().toISOString(),
  };
}

async function ensureDbLoaded(): Promise<TawridaDatabase> {
  if (memoryDb) return memoryDb;
  if (getAdminFirestore()) {
    if (!cloudHydratePromise) {
      cloudHydratePromise = Promise.all([
        loadDatabaseFromFirestore(),
        process.env.TAWRIDA_SESSION_SECRET ? Promise.resolve(null) : loadSessionSecretFromCloud(),
      ])
        .then(async ([loaded, cloudSecret]) => {
          if (!process.env.TAWRIDA_SESSION_SECRET) {
            if (cloudSecret) {
              sessionSigningSecret = cloudSecret;
            } else {
              await saveSessionSecretToCloud(sessionSigningSecret);
            }
          }
          if (loaded) {
            memoryDb = {
              version: '2.0.0',
              config: loaded.config,
              products: loaded.products,
              orders: loaded.orders,
              creditAccounts: loaded.creditAccounts,
              kitchenLists: loaded.kitchenLists || {},
              adminCredential: loaded.adminCredential,
              updatedAt: new Date().toISOString(),
            };
            lastCloudSyncAt = Date.now();
          } else {
            // Allow retry on next request instead of locking empty state forever
            cloudHydratePromise = null;
          }
        })
        .catch((err) => {
          console.error('Cloud hydrate error:', err);
          cloudHydratePromise = null;
        });
    }
    await cloudHydratePromise;
    return memoryDb || createInitialDb();
  }
  return readDb();
}

async function refreshCatalogFromCloud(force = false): Promise<void> {
  if (!getAdminFirestore() || !memoryDb) return;
  if (!force && Date.now() - lastCloudSyncAt < CLOUD_SYNC_TTL_MS) return;
  if (!cloudRefreshInFlight) {
    cloudRefreshInFlight = loadProductsAndConfigFromFirestore()
      .then((fresh) => {
        if (fresh && memoryDb) {
          memoryDb.config = fresh.config;
          memoryDb.products = fresh.products;
          memoryDb.updatedAt = new Date().toISOString();
          lastCloudSyncAt = Date.now();
        }
      })
      .catch((err) => {
        console.warn('Cloud catalog refresh notice:', err);
      })
      .finally(() => {
        cloudRefreshInFlight = null;
      });
  }
  await cloudRefreshInFlight;
}

function readDb(): TawridaDatabase {
  if (memoryDb) return memoryDb;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(DB_PATH)) {
      const raw = fs.readFileSync(DB_PATH, 'utf-8');
      if (raw.trim()) {
        const parsed = JSON.parse(raw) as Partial<TawridaDatabase>;
        if (parsed && parsed.config && Array.isArray(parsed.products)) {
          if (!process.env.TAWRIDA_SESSION_SECRET && typeof parsed.sessionSecret === 'string' && parsed.sessionSecret.length >= 32) {
            sessionSigningSecret = parsed.sessionSecret;
          }
          memoryDb = {
            version: parsed.version || '1.0.0',
            config: { ...DEFAULT_STORE_CONFIG, ...parsed.config },
            products: parsed.products,
            orders: Array.isArray(parsed.orders) ? parsed.orders : [],
            creditAccounts: Array.isArray(parsed.creditAccounts)
              ? parsed.creditAccounts
              : [],
            kitchenLists:
              parsed.kitchenLists && typeof parsed.kitchenLists === 'object'
                ? parsed.kitchenLists
                : {},
            adminCredential: parsed.adminCredential,
            driverAccess:
              parsed.driverAccess &&
              typeof parsed.driverAccess === 'object' &&
              typeof parsed.driverAccess.token === 'string' &&
              typeof parsed.driverAccess.pinHash === 'string'
                ? parsed.driverAccess
                : undefined,
            sessionSecret: parsed.sessionSecret || sessionSigningSecret,
            updatedAt: parsed.updatedAt || new Date().toISOString(),
          };
          return memoryDb;
        }
      }
    }
  } catch (err) {
    console.warn('Tawrida DB read fallback:', err);
  }
  memoryDb = {
    ...createInitialDb(),
    sessionSecret: sessionSigningSecret,
  };
  persistDb(memoryDb).catch(() => {});
  return memoryDb;
}

async function persistDb(db: TawridaDatabase): Promise<void> {
  memoryDb = db;
  db.updatedAt = new Date().toISOString();
  // On Cloud Run with Firestore active, skip writing ephemeral local JSON disk files.
  if (getAdminFirestore()) return;
  writeQueue = writeQueue.then(async () => {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        await fs.promises.mkdir(DATA_DIR, { recursive: true });
      }
      const tmp = `${DB_PATH}.${process.pid}.${Date.now()}.tmp`;
      await fs.promises.writeFile(tmp, JSON.stringify(db, null, 2), 'utf-8');
      await fs.promises.rename(tmp, DB_PATH);
    } catch (err) {
      console.error('Tawrida DB persist error:', err);
    }
  });
  return writeQueue;
}

function readBody(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;
    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf-8')));
    req.on('error', reject);
  });
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown): void {
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

function hashPasscode(passcode: string, salt: string): string {
  return crypto.scryptSync(passcode, salt, 64).toString('hex');
}

function verifyScryptPasscode(passcode: string, cred: ClaimedAdminCredential): boolean {
  const derived = hashPasscode(passcode, cred.salt);
  const a = Buffer.from(derived, 'hex');
  const b = Buffer.from(cred.hash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function issueAdminBearerToken(subject: string): string {
  const payloadObj = {
    sub: subject,
    role: 'owner',
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12h
  };
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', sessionSigningSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyAdminBearerToken(req: IncomingMessage): boolean {
  const raw = req.headers['authorization'];
  const header = Array.isArray(raw) ? raw[0] : raw || '';
  if (!header.startsWith('Bearer ')) return false;
  const token = header.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', sessionSigningSecret)
    .update(payload)
    .digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      exp?: number;
    };
    return decoded.role === 'owner' && typeof decoded.exp === 'number' && decoded.exp > Date.now();
  } catch {
    return false;
  }
}

function buildDriverAccessStatus(db: TawridaDatabase): DriverAccessStatus {
  const access = db.driverAccess;
  if (!access || !access.token || !access.pinHash) {
    return { enabled: false, hasPin: false };
  }
  return {
    enabled: Boolean(access.enabled),
    hasPin: true,
    sharePath: access.enabled ? `/driver?token=${encodeURIComponent(access.token)}` : undefined,
    updatedAt: access.updatedAt,
  };
}

function issueDriverBearerToken(tokenVersion: string): string {
  const payloadObj = {
    role: 'driver',
    ver: tokenVersion,
    exp: Date.now() + 12 * 60 * 60 * 1000, // 12h shift session
  };
  const payload = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', sessionSigningSecret)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifyDriverBearerToken(req: IncomingMessage, db: TawridaDatabase): boolean {
  const access = db.driverAccess;
  if (!access || !access.enabled || !access.token) return false;
  const raw = req.headers['authorization'];
  const header = Array.isArray(raw) ? raw[0] : raw || '';
  if (!header.startsWith('Bearer ')) return false;
  const token = header.slice(7).trim();
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', sessionSigningSecret)
    .update(payload)
    .digest('base64url');
  if (!timingSafeStringEqual(sig, expectedSig)) return false;
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as {
      role?: string;
      ver?: string;
      exp?: number;
    };
    return (
      decoded.role === 'driver' &&
      typeof decoded.ver === 'string' &&
      timingSafeStringEqual(decoded.ver, access.token) &&
      typeof decoded.exp === 'number' &&
      decoded.exp > Date.now()
    );
  } catch {
    return false;
  }
}

const ALLOWED_UPLOAD_IMAGE_MIME: Record<string, string> = {
  jpeg: 'jpg',
  jpg: 'jpg',
  png: 'png',
  webp: 'webp',
};

function saveDataUrlToUploads(dataUrl: string, prefix: 'receipt' | 'proof'): string | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const trimmed = dataUrl.trim();
  const match = trimmed.match(/^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i);
  if (!match) return null;

  const subtype = match[1].toLowerCase();
  const ext = ALLOWED_UPLOAD_IMAGE_MIME[subtype];
  if (!ext) return null;

  const cleanBase64 = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(cleanBase64, 'base64');
  // Strict cap: 2 MB decoded image
  if (buffer.length === 0 || buffer.length > 2 * 1024 * 1024) {
    return null;
  }

  const safePrefix = prefix === 'receipt' ? 'receipt' : 'proof';
  const randName = `${safePrefix}_${Date.now().toString(36)}_${crypto.randomBytes(8).toString('hex')}.${ext}`;
  try {
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    const resolved = path.resolve(UPLOADS_DIR, randName);
    const boundary = UPLOADS_DIR.endsWith(path.sep) ? UPLOADS_DIR : `${UPLOADS_DIR}${path.sep}`;
    if (!resolved.startsWith(boundary)) return null;
    fs.writeFileSync(resolved, buffer);
    return `/uploads/${randName}`;
  } catch (err) {
    console.warn('Upload disk write error:', err);
    return null;
  }
}

function sanitizeImageUrlOrSave(
  raw: string,
  prefix: 'receipt' | 'proof'
): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('data:image/')) {
    return saveDataUrlToUploads(trimmed, prefix);
  }
  if (trimmed.startsWith('/uploads/') && !trimmed.includes('..')) {
    return trimmed.slice(0, 300);
  }
  return sanitizeSafeUrl(trimmed) || null;
}

function buildPublicDriverConfig(config: StoreConfig) {
  return {
    storeNameAr: config.storeNameAr,
    storeNameEn: config.storeNameEn,
    cityAr: config.cityAr,
    cityEn: config.cityEn,
    deliveryTime: config.deliveryTime,
    whatsappNumber: config.whatsappNumber,
    supportPhone: config.supportPhone,
  };
}

/**
 * Verifies a Firebase ID token against Google's Identity Toolkit accounts:lookup endpoint
 * so Google Sign-In works even without IAM service-account credentials.
 */
async function verifyFirebaseOwnerIdToken(idToken: string): Promise<boolean> {
  if (!idToken || idToken.length < 40) return false;
  try {
    const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return false;
    const cfg = JSON.parse(fs.readFileSync(configPath, 'utf-8')) as { apiKey?: string };
    if (!cfg.apiKey) return false;

    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(cfg.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return false;
    const data = (await resp.json()) as {
      users?: Array<{ email?: string; emailVerified?: boolean }>;
    };
    const user = data.users?.[0];
    return Boolean(
      user?.email &&
        user.emailVerified === true &&
        user.email.toLowerCase() === OWNER_ADMIN_EMAIL.toLowerCase()
    );
  } catch {
    return false;
  }
}

function generateOrderNumber(): string {
  const now = new Date();
  const yy = String(now.getFullYear()).slice(-2);
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const rnd = String(100 + (crypto.randomBytes(2).readUInt16BE(0) % 900));
  return `TW-${yy}${mm}${dd}-${rnd}`;
}

function sanitizeSafeUrl(raw?: string): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim().slice(0, 400);
  if (!trimmed) return undefined;
  try {
    const u = new URL(trimmed);
    if (u.protocol === 'https:' || u.protocol === 'http:') return trimmed;
  } catch {}
  return undefined;
}

export async function handleTawridaApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  const rawUrl = req.url || '';
  if (!rawUrl.startsWith('/api/tawrida')) return false;

  const parsedUrl = new URL(rawUrl, 'http://localhost');
  const pathname = parsedUrl.pathname;
  const method = (req.method || 'GET').toUpperCase();
  const clientIp = getClientIp(req);

  await ensureDbLoaded();

  // Rate limit public customer lookup endpoints (30 requests / minute per IP)
  if (
    method === 'GET' &&
    (pathname === '/api/tawrida/customer-portal' ||
      pathname === '/api/tawrida/last-order' ||
      pathname === '/api/tawrida/kitchen-list' ||
      pathname === '/api/tawrida/credit-eligibility' ||
      pathname === '/api/tawrida/invoice')
  ) {
    if (!checkRateLimit(`lookup:${clientIp}`, 30, 60_000)) {
      sendJson(res, 429, {
        success: false,
        error: 'تم تجاوز الحد المسموح للطلبات. يرجى المحاولة بعد دقيقة.',
      });
      return true;
    }
  }

  // 1. GET /api/tawrida/bootstrap (Public storefront data only — strips admin-only costPrice, NO orders or ledgers)
  if (pathname === '/api/tawrida/bootstrap' && method === 'GET') {
    await refreshCatalogFromCloud(false);
    const db = readDb();
    const publicProducts = db.products
      .filter((p) => p.active)
      .map(({ costPrice: _hiddenCost, ...rest }) => rest);
    sendJson(res, 200, {
      config: db.config,
      products: publicProducts,
      lastSyncedAt: db.updatedAt,
    });
    return true;
  }

  // 1b. GET /api/tawrida/customer-portal?phone=... (Scoped strictly to matching phone: live orders, invoices, & monthly tab balance)
  if (pathname === '/api/tawrida/customer-portal' && method === 'GET') {
    const phone = parsedUrl.searchParams.get('phone') || '';
    const norm = normalizePhoneKey(phone);
    if (!norm || norm.length < 9) {
      sendJson(res, 200, {
        found: false,
        normalizedPhone: norm,
        orders: [],
        creditAccount: null,
      });
      return true;
    }
    const db = readDb();
    const matchingOrders = db.orders
      .filter((o) => normalizePhoneKey(o.contactPhone) === norm)
      .slice(0, 25);
    const matchingAccount = db.creditAccounts.find(
      (a) => normalizePhoneKey(a.contactPhone) === norm
    );

    sendJson(res, 200, {
      found: matchingOrders.length > 0 || Boolean(matchingAccount),
      normalizedPhone: norm,
      orders: matchingOrders,
      creditAccount: matchingAccount
        ? {
            id: matchingAccount.id,
            restaurantName: matchingAccount.restaurantName,
            creditLimit: matchingAccount.creditLimit,
            currentBalance: matchingAccount.currentBalance,
            remainingCredit: Math.max(
              0,
              Math.round((matchingAccount.creditLimit - matchingAccount.currentBalance) * 100) / 100
            ),
            discountPercent: sanitizeDiscountPercent(matchingAccount.discountPercent),
            active: matchingAccount.active,
            ledger: (matchingAccount.ledger || []).slice(0, 20),
          }
        : null,
    });
    return true;
  }

  // 1c. POST /api/tawrida/customer-claim (Buyer reports missing/damaged/wrong-qty item on a matching phone + orderNumber)
  if (pathname === '/api/tawrida/customer-claim' && method === 'POST') {
    if (!checkRateLimit(`claim:${clientIp}`, 15, 60_000)) {
      sendJson(res, 429, {
        success: false,
        error: 'تم تجاوز الحد المسموح. يرجى المحاولة بعد دقيقة.',
      });
      return true;
    }
    try {
      const body = JSON.parse((await readBody(req)) || '{}') as {
        orderNumber?: string;
        contactPhone?: string;
        reason?: string;
        note?: string;
      };
      const normPhone = normalizePhoneKey(String(body.contactPhone || ''));
      const cleanOrderNumber = String(body.orderNumber || '').trim();
      if (!normPhone || normPhone.length < 9 || !cleanOrderNumber) {
        sendJson(res, 400, {
          success: false,
          error: 'بيانات الطلب أو رقم الجوال غير مكتملة.',
        });
        return true;
      }
      const db = readDb();
      const idx = db.orders.findIndex(
        (o) =>
          o.orderNumber.toLowerCase() === cleanOrderNumber.toLowerCase() &&
          normalizePhoneKey(o.contactPhone) === normPhone
      );
      if (idx < 0) {
        sendJson(res, 404, {
          success: false,
          error: 'لم يتم العثور على طلب مطابق لهذا الرقم.',
        });
        return true;
      }
      const existing = db.orders[idx];
      if (existing.status === 'cancelled') {
        sendJson(res, 400, {
          success: false,
          error: 'لا يمكن رفع بلاغ على طلب ملغي.',
        });
        return true;
      }
      const allowedReasons = ['missing', 'damaged', 'wrong_qty', 'other'] as const;
      const reason = allowedReasons.includes(body.reason as (typeof allowedReasons)[number])
        ? (body.reason as (typeof allowedReasons)[number])
        : 'missing';
      const note = String(body.note || '').trim().slice(0, 400);
      if (!note) {
        sendJson(res, 400, {
          success: false,
          error: 'يرجى كتابة وصف مختصر للنقص أو التلف.',
        });
        return true;
      }
      const nowIso = new Date().toISOString();
      const updated: B2BOrder = {
        ...existing,
        deliveryClaim: {
          status: 'open',
          reason,
          note,
          reportedAt: nowIso,
        },
        updatedAt: nowIso,
      };
      db.orders[idx] = updated;
      await persistDb(db);
      await saveOrderToCloud(updated);
      sendJson(res, 200, { success: true, order: updated });
      return true;
    } catch {
      sendJson(res, 400, { success: false, error: 'تعذر تسجيل البلاغ الآن.' });
      return true;
    }
  }

  // 1c. POST /api/tawrida/customer-receipt (Public rate-limited bank transfer receipt photo upload)
  if (pathname === '/api/tawrida/customer-receipt' && method === 'POST') {
    if (!checkRateLimit(`receipt:${clientIp}`, 15, 60_000)) {
      sendJson(res, 429, {
        success: false,
        error: 'تم تجاوز الحد المسموح. يرجى المحاولة بعد دقيقة.',
      });
      return true;
    }
    try {
      const body = JSON.parse((await readBody(req, 3.2 * 1024 * 1024)) || '{}') as {
        orderNumber?: string;
        contactPhone?: string;
        imageDataUrl?: string;
      };
      const normPhone = normalizePhoneKey(String(body.contactPhone || ''));
      const cleanOrderNumber = String(body.orderNumber || '').trim();
      const imageDataUrl = String(body.imageDataUrl || '').trim();
      if (!normPhone || normPhone.length < 9 || !cleanOrderNumber || !imageDataUrl) {
        sendJson(res, 400, {
          success: false,
          error: 'بيانات الطلب أو رقم الجوال أو صورة الإيصال غير مكتملة.',
        });
        return true;
      }
      const db = readDb();
      const idx = db.orders.findIndex(
        (o) =>
          o.orderNumber.toLowerCase() === cleanOrderNumber.toLowerCase() &&
          normalizePhoneKey(o.contactPhone) === normPhone
      );
      if (idx < 0) {
        sendJson(res, 404, {
          success: false,
          error: 'لم يتم العثور على طلب مطابق لهذا الرقم.',
        });
        return true;
      }
      const existing = db.orders[idx];
      if (existing.status === 'cancelled') {
        sendJson(res, 400, {
          success: false,
          error: 'لا يمكن رفع إيصال لطلب ملغي.',
        });
        return true;
      }
      if (existing.paymentMethod !== 'bank_transfer') {
        sendJson(res, 400, {
          success: false,
          error: 'رفع إيصال التحويل متاح فقط لطلبات التحويل البنكي.',
        });
        return true;
      }
      const savedUrl = saveDataUrlToUploads(imageDataUrl, 'receipt');
      if (!savedUrl) {
        sendJson(res, 400, {
          success: false,
          error: 'صيغة الصورة غير مدعومة أو حجمها كبير جداً (JPG / PNG / WebP حتى 2 ميجابايت).',
        });
        return true;
      }
      const nowIso = new Date().toISOString();
      const updated: B2BOrder = {
        ...existing,
        bankReceiptUrl: savedUrl,
        bankReceiptUploadedAt: nowIso,
        updatedAt: nowIso,
      };
      db.orders[idx] = updated;
      await persistDb(db);
      await saveOrderToCloud(updated);
      sendJson(res, 200, { success: true, order: updated });
      return true;
    } catch {
      sendJson(res, 400, { success: false, error: 'تعذر حفظ إيصال التحويل حالياً.' });
      return true;
    }
  }

  // =========================================================================
  // STANDALONE PIN-PROTECTED DRIVER PORTAL ROUTES (Strictly scoped to driver role)
  // =========================================================================

  // POST /api/tawrida/driver/unlock
  if (pathname === '/api/tawrida/driver/unlock' && method === 'POST') {
    if (!checkRateLimit(`driver-unlock:${clientIp}`, 10, 5 * 60_000)) {
      sendJson(res, 429, {
        success: false,
        error: 'محاولات كثيرة جداً. يرجى الانتظار 5 دقائق.',
      });
      return true;
    }
    try {
      const body = JSON.parse((await readBody(req)) || '{}') as {
        token?: string;
        pin?: string;
      };
      const db = readDb();
      const access = db.driverAccess;
      if (!access || !access.enabled || !access.token || !access.pinHash || !access.pinSalt) {
        sendJson(res, 403, {
          success: false,
          error: 'رابط المندوب غير مفعل حالياً. يرجى التواصل مع الإدارة.',
        });
        return true;
      }
      const reqToken = String(body.token || '').trim();
      const reqPin = normalizeArabicDigits(String(body.pin || '')).trim();
      if (!reqToken || !isValidDriverPin(reqPin)) {
        sendJson(res, 401, {
          success: false,
          error: 'الرابط أو رمز PIN غير صحيح.',
        });
        return true;
      }
      const tokenMatches = timingSafeStringEqual(reqToken, access.token);
      const pinMatches = verifyScryptPasscode(reqPin, {
        salt: access.pinSalt,
        hash: access.pinHash,
        claimedAt: access.updatedAt,
      });
      if (!tokenMatches || !pinMatches) {
        sendJson(res, 401, {
          success: false,
          error: 'الرابط أو رمز PIN غير صحيح.',
        });
        return true;
      }
      const sessionToken = issueDriverBearerToken(access.token);
      sendJson(res, 200, {
        success: true,
        token: sessionToken,
        config: buildPublicDriverConfig(db.config),
      });
      return true;
    } catch {
      sendJson(res, 400, { success: false, error: 'تعذر التحقق من رمز المندوب.' });
      return true;
    }
  }

  // Protected /api/tawrida/driver/* endpoints
  if (pathname.startsWith('/api/tawrida/driver/')) {
    const db = readDb();
    if (!verifyDriverBearerToken(req, db)) {
      sendJson(res, 401, {
        success: false,
        error: 'انتهت جلسة المندوب أو تم إيقاف الرابط. يرجى إعادة إدخال رمز PIN.',
      });
      return true;
    }

    // GET /api/tawrida/driver/orders
    if (pathname === '/api/tawrida/driver/orders' && method === 'GET') {
      const driverOrders = db.orders
        .filter((o) => o.status !== 'cancelled')
        .map((o) => ({
          id: o.id,
          orderNumber: o.orderNumber,
          restaurantName: o.restaurantName,
          contactPhone: o.contactPhone,
          deliveryAddress: o.deliveryAddress,
          gpsUrl: o.gpsUrl,
          deliveryNote: o.deliveryNote,
          paymentMethod: o.paymentMethod,
          paymentStatus: o.paymentStatus,
          status: o.status,
          items: o.items,
          itemsSummary: o.itemsSummary,
          subtotal: o.subtotal,
          discountPercent: o.discountPercent,
          discountAmount: o.discountAmount,
          deliveryFee: o.deliveryFee,
          vatAmount: o.vatAmount,
          grandTotal: o.grandTotal,
          cutoffBatchDate: o.cutoffBatchDate,
          adjustmentNote: o.adjustmentNote,
          adjustedAt: o.adjustedAt,
          deliveryProofUrl: o.deliveryProofUrl,
          deliveredAt: o.deliveredAt,
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
        }));
      sendJson(res, 200, {
        success: true,
        config: buildPublicDriverConfig(db.config),
        orders: driverOrders,
      });
      return true;
    }

    // POST /api/tawrida/driver/upload-proof
    if (pathname === '/api/tawrida/driver/upload-proof' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req, 3.2 * 1024 * 1024)) || '{}') as {
          imageDataUrl?: string;
        };
        const savedUrl = saveDataUrlToUploads(String(body.imageDataUrl || ''), 'proof');
        if (!savedUrl) {
          sendJson(res, 400, {
            success: false,
            error: 'صيغة الصورة غير مدعومة أو حجمها كبير جداً (JPG / PNG / WebP حتى 2 ميجابايت).',
          });
          return true;
        }
        sendJson(res, 200, { success: true, url: savedUrl });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر رفع صورة إثبات التسليم.' });
        return true;
      }
    }

    // PATCH /api/tawrida/driver/orders/:id (strict field allowlist for drivers)
    if (pathname.startsWith('/api/tawrida/driver/orders/') && method === 'PATCH') {
      try {
        const orderId = safeDecodeURIComponent(pathname.slice('/api/tawrida/driver/orders/'.length));
        if (!orderId) {
          sendJson(res, 400, { success: false, error: 'معرف الطلب غير صالح.' });
          return true;
        }
        const idx = db.orders.findIndex((o) => o.id === orderId);
        if (idx < 0) {
          sendJson(res, 404, { success: false, error: 'الطلب غير موجود.' });
          return true;
        }
        const existing = db.orders[idx];
        if (existing.status === 'cancelled') {
          sendJson(res, 400, { success: false, error: 'لا يمكن تحديث طلب ملغي.' });
          return true;
        }
        const body = JSON.parse((await readBody(req, 3.2 * 1024 * 1024)) || '{}') as {
          status?: string;
          paymentStatus?: string;
          deliveryProofUrl?: string | null;
        };

        const nowIso = new Date().toISOString();
        let nextStatus = existing.status;
        if (body.status === 'out_for_delivery' || body.status === 'delivered') {
          nextStatus = body.status;
        }

        let nextPaymentStatus = existing.paymentStatus;
        if (body.paymentStatus === 'paid' && existing.paymentMethod === 'cod') {
          nextPaymentStatus = 'paid';
        } else if (body.paymentStatus === 'on_tab' && existing.paymentMethod === 'monthly_tab') {
          nextPaymentStatus = 'on_tab';
        }

        let nextProofUrl = existing.deliveryProofUrl;
        if (body.deliveryProofUrl === null || body.deliveryProofUrl === '') {
          nextProofUrl = undefined;
        } else if (typeof body.deliveryProofUrl === 'string') {
          const validated = sanitizeImageUrlOrSave(body.deliveryProofUrl, 'proof');
          if (!validated) {
            sendJson(res, 400, { success: false, error: 'رابط صورة الإثبات غير صالح.' });
            return true;
          }
          nextProofUrl = validated;
        }

        const updated: B2BOrder = {
          ...existing,
          status: nextStatus,
          paymentStatus: nextPaymentStatus,
          ...(nextProofUrl ? { deliveryProofUrl: nextProofUrl } : { deliveryProofUrl: undefined }),
          ...(nextStatus === 'delivered'
            ? { deliveredAt: existing.deliveredAt || nowIso }
            : {}),
          updatedAt: nowIso,
        };
        if (!nextProofUrl) {
          delete updated.deliveryProofUrl;
        }
        db.orders[idx] = updated;
        await persistDb(db);
        await saveOrderToCloud(updated);
        sendJson(res, 200, { success: true, order: updated });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر تحديث حالة التوصيل.' });
        return true;
      }
    }

    sendJson(res, 404, { success: false, error: 'المسار غير موجود.' });
    return true;
  }

  // 2. GET /api/tawrida/last-order?phone=... (Scoped strictly to matching phone for 1-Tap Repeat Last Order)
  if (pathname === '/api/tawrida/last-order' && method === 'GET') {
    const phone = parsedUrl.searchParams.get('phone') || '';
    const norm = normalizePhoneKey(phone);
    if (!norm || norm.length < 9) {
      sendJson(res, 200, { found: false });
      return true;
    }
    const db = readDb();
    const match = db.orders.find(
      (o) => o.status !== 'cancelled' && normalizePhoneKey(o.contactPhone) === norm
    );
    if (!match) {
      sendJson(res, 200, { found: false });
      return true;
    }
    sendJson(res, 200, {
      found: true,
      lastOrder: {
        orderNumber: match.orderNumber,
        createdAt: match.createdAt,
        grandTotal: match.grandTotal,
        restaurantName: match.restaurantName,
        items: match.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          nameAr: i.nameAr,
          nameEn: i.nameEn,
        })),
      },
    });
    return true;
  }

  // 2b. GET /api/tawrida/kitchen-list?phone=...&vip=... (Scoped kitchen pantry list + order frequency profile)
  if (pathname === '/api/tawrida/kitchen-list' && method === 'GET') {
    const db = readDb();
    const vipToken = (parsedUrl.searchParams.get('vip') || '').trim();
    let phone = (parsedUrl.searchParams.get('phone') || '').trim();
    let restaurantName: string | undefined;

    if (vipToken && vipToken.length >= 8) {
      const acc = db.creditAccounts.find(
        (a) => a.active && Boolean(a.vipToken) && a.vipToken === vipToken
      );
      if (acc) {
        phone = acc.contactPhone;
        restaurantName = acc.restaurantName;
      }
    }

    const norm = normalizePhoneKey(phone);
    if (!norm || norm.length < 9) {
      sendJson(res, 200, {
        found: false,
        normalizedPhone: norm,
        totalOrders: 0,
        assignedList: [],
        historyItems: [],
      });
      return true;
    }

    const assignedRecord = db.kitchenLists?.[norm];
    const assignedList = Array.isArray(assignedRecord?.items) ? assignedRecord.items : [];
    const history = computeRestaurantOrderHistory(db.orders, norm);
    const resolvedName =
      restaurantName || assignedRecord?.restaurantName || history.latestRestaurantName;

    sendJson(res, 200, {
      found: assignedList.length > 0 || history.historyItems.length > 0,
      normalizedPhone: norm,
      restaurantName: resolvedName,
      totalOrders: history.totalOrders,
      assignedList,
      historyItems: history.historyItems,
    });
    return true;
  }

  // 3. GET /api/tawrida/credit-eligibility?vip=... (Validates VIP credit link token only)
  if (pathname === '/api/tawrida/credit-eligibility' && method === 'GET') {
    const vipToken = (parsedUrl.searchParams.get('vip') || '').trim();
    if (!vipToken || vipToken.length < 8) {
      sendJson(res, 200, { approved: false });
      return true;
    }
    const db = readDb();
    const acc = db.creditAccounts.find(
      (a) => a.active && Boolean(a.vipToken) && a.vipToken === vipToken
    );
    if (!acc) {
      sendJson(res, 200, { approved: false });
      return true;
    }
    sendJson(res, 200, {
      approved: true,
      vipToken: acc.vipToken,
      restaurantName: acc.restaurantName,
      contactPhone: acc.contactPhone,
      creditLimit: acc.creditLimit,
      currentBalance: acc.currentBalance,
      remainingCredit: Math.max(0, Math.round((acc.creditLimit - acc.currentBalance) * 100) / 100),
      discountPercent: sanitizeDiscountPercent(acc.discountPercent),
    });
    return true;
  }

  // 4. GET /api/tawrida/invoice?order=... (Public invoice view by exact order number)
  if (pathname === '/api/tawrida/invoice' && method === 'GET') {
    const orderNum = (parsedUrl.searchParams.get('order') || '').trim().toUpperCase();
    if (!orderNum) {
      sendJson(res, 400, { success: false, error: 'رقم الفاتورة مطلوب.' });
      return true;
    }
    const db = readDb();
    const found = db.orders.find(
      (o) => o.orderNumber.toUpperCase() === orderNum || o.id.toUpperCase() === orderNum
    );
    if (!found) {
      sendJson(res, 404, { success: false, error: 'الفاتورة غير موجودة.' });
      return true;
    }
    sendJson(res, 200, { success: true, order: found });
    return true;
  }

  // 5. POST /api/tawrida/orders (Server-Side Authoritative Validation & Order Creation)
  if (pathname === '/api/tawrida/orders' && method === 'POST') {
    try {
      const raw = await readBody(req);
      const body = JSON.parse(raw || '{}') as {
        restaurantName?: string;
        contactPhone?: string;
        deliveryAddress?: string;
        gpsUrl?: string;
        deliveryNote?: string;
        paymentMethod?: PaymentMethod;
        vipToken?: string;
        bankSenderName?: string;
        items?: CartEntry[];
      };

      const db = readDb();
      if (!db.config.isAcceptingOrders) {
        sendJson(res, 403, {
          success: false,
          error: db.config.closedMessageAr || 'استقبال الطلبات متوقف مؤقتاً.',
        });
        return true;
      }

      const restaurantName = (body.restaurantName || '').trim().slice(0, 140);
      const contactPhone = (body.contactPhone || '').trim().slice(0, 30);
      const deliveryAddress = (body.deliveryAddress || '').trim().slice(0, 300);
      const deliveryNote = (body.deliveryNote || '').trim().slice(0, 300);
      const gpsUrl = sanitizeSafeUrl(body.gpsUrl);
      const bankSenderName = (body.bankSenderName || '').trim().slice(0, 120);
      const paymentMethod = body.paymentMethod;
      const vipToken = (body.vipToken || '').trim().slice(0, 64);

      if (!restaurantName || restaurantName.length < 2) {
        sendJson(res, 400, { success: false, error: 'يرجى إدخال اسم المطعم أو المطبخ.' });
        return true;
      }
      if (!isValidSaudiPhone(contactPhone)) {
        sendJson(res, 400, { success: false, error: 'يرجى إدخال رقم جوال سعودي صحيح.' });
        return true;
      }
      if (!deliveryAddress || deliveryAddress.length < 4) {
        sendJson(res, 400, { success: false, error: 'يرجى إدخال عنوان التوصيل التفصيلي.' });
        return true;
      }
      if (!paymentMethod || !['cod', 'bank_transfer', 'monthly_tab'].includes(paymentMethod)) {
        sendJson(res, 400, { success: false, error: 'طريقة الدفع غير صالحة.' });
        return true;
      }

      // Resolve active VIP account if a valid VIP link token is provided (for discount & optional monthly_tab)
      const matchedVipAccount =
        vipToken && vipToken.length >= 8
          ? db.creditAccounts.find(
              (a) => a.active && Boolean(a.vipToken) && a.vipToken === vipToken
            )
          : undefined;
      const vipDiscountPercent = sanitizeDiscountPercent(matchedVipAccount?.discountPercent);

      // Server-side price, MOQ, stock, VIP discount, delivery fee, and ZATCA VAT calculation
      const calc = calculateAuthoritativeOrder(body.items || [], db.products, db.config, {
        discountPercent: vipDiscountPercent,
      });
      if (!calc.valid) {
        sendJson(res, 400, { success: false, error: calc.errorAr || 'بيانات الطلب غير صالحة.' });
        return true;
      }

      // Monthly tab eligibility & credit limit validation on server (requires valid VIP link token)
      let creditAccount: CreditAccount | undefined;
      if (paymentMethod === 'monthly_tab') {
        if (!vipToken || vipToken.length < 8) {
          sendJson(res, 403, {
            success: false,
            error: 'خيار الآجل متاح فقط عبر رابط VIP المعتمد للمطعم.',
          });
          return true;
        }
        creditAccount = matchedVipAccount;
        if (!creditAccount) {
          sendJson(res, 403, {
            success: false,
            error: 'رابط VIP غير صالح أو موقوف حالياً. يرجى اختيار الدفع عند الاستلام أو التحويل البنكي.',
          });
          return true;
        }
        const nextBalance = Math.round((creditAccount.currentBalance + calc.grandTotal) * 100) / 100;
        if (nextBalance > creditAccount.creditLimit) {
          const remaining = Math.max(0, creditAccount.creditLimit - creditAccount.currentBalance);
          sendJson(res, 400, {
            success: false,
            error: `الطلب يتجاوز الحد الائتماني المتاح لحسابك (${remaining.toFixed(0)} ر.س متبقي).`,
          });
          return true;
        }
      }

      const nowIso = new Date().toISOString();
      const cutoff = evaluateCutoffStatus(db.config, new Date());
      const orderId = `ord-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`;
      const orderNumber = generateOrderNumber();

      // Decrement product stock atomically
      const qtyByProduct = new Map(calc.items.map((i) => [i.productId, i.quantity]));
      const touchedProducts: WholesaleProduct[] = [];
      db.products = db.products.map((p) => {
        const orderedQty = qtyByProduct.get(p.id);
        if (!orderedQty) return p;
        const nextStock = Math.max(0, Math.round((p.stockQuantity - orderedQty) * 1000) / 1000);
        const updatedProduct: WholesaleProduct = {
          ...p,
          stockQuantity: nextStock,
          inStock: nextStock > 0 ? p.inStock : false,
          updatedAt: nowIso,
        };
        touchedProducts.push(updatedProduct);
        return updatedProduct;
      });

      // Charge credit account & append immutable ledger entry if monthly_tab
      let createdLedgerEntry: CreditLedgerEntry | undefined;
      if (creditAccount) {
        const nextBalance = Math.round((creditAccount.currentBalance + calc.grandTotal) * 100) / 100;
        createdLedgerEntry = {
          id: `led-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          accountId: creditAccount.id,
          type: 'charge',
          amount: calc.grandTotal,
          balanceAfter: nextBalance,
          orderId: orderNumber,
          note: `طلب توريد #${orderNumber}`,
          createdAt: nowIso,
        };
        creditAccount.currentBalance = nextBalance;
        creditAccount.updatedAt = nowIso;
        creditAccount.ledger = [createdLedgerEntry, ...(creditAccount.ledger || [])];
      }

      const newOrder: B2BOrder = {
        id: orderId,
        orderNumber,
        restaurantName,
        contactPhone,
        deliveryAddress,
        ...(gpsUrl ? { gpsUrl } : {}),
        ...(deliveryNote ? { deliveryNote } : {}),
        paymentMethod,
        paymentStatus: paymentMethod === 'monthly_tab' ? 'on_tab' : 'unpaid',
        status: 'new',
        items: calc.items,
        itemsSummary: calc.itemsSummary,
        subtotal: calc.subtotal,
        ...(calc.discountPercent > 0
          ? { discountPercent: calc.discountPercent, discountAmount: calc.discountAmount }
          : {}),
        deliveryFee: calc.deliveryFee,
        vatAmount: calc.vatAmount,
        grandTotal: calc.grandTotal,
        cutoffBatchDate: cutoff.targetDeliveryDate,
        ...(creditAccount ? { creditAccountId: creditAccount.id } : {}),
        ...(bankSenderName ? { bankSenderName } : {}),
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      db.orders = [newOrder, ...db.orders].slice(0, 500);
      await persistDb(db);
      await Promise.all([
        saveOrderToCloud(newOrder),
        touchedProducts.length > 0 ? bulkSaveProductsToCloud(touchedProducts) : Promise.resolve(),
        creditAccount ? saveCreditAccountToCloud(creditAccount, createdLedgerEntry) : Promise.resolve(),
      ]);

      sendJson(res, 200, { success: true, order: newOrder });
      return true;
    } catch (err) {
      sendJson(res, 400, {
        success: false,
        error: err instanceof Error ? err.message : 'تعذر تسجيل الطلب.',
      });
      return true;
    }
  }

  // =========================================================================
  // ADMIN AUTH ROUTES
  // =========================================================================

  if (pathname === '/api/tawrida/admin/auth-status' && method === 'GET') {
    const db = readDb();
    sendJson(res, 200, {
      hasEnvPasscode: Boolean(getEnvAdminPasscode()),
      hasClaimedPasscode: Boolean(db.adminCredential?.hash),
      ownerEmail: OWNER_ADMIN_EMAIL.replace(/(^.).+(@.*$)/, '$1***$2'),
    });
    return true;
  }

  if (pathname === '/api/tawrida/admin/claim-passcode' && method === 'POST') {
    if (!checkRateLimit(`admin-claim:${clientIp}`, 5, 15 * 60_000)) {
      sendJson(res, 429, { success: false, error: 'محاولات كثيرة جداً. يرجى الانتظار.' });
      return true;
    }
    try {
      const db = readDb();
      if (getEnvAdminPasscode()) {
        sendJson(res, 403, { success: false, error: 'تم تعيين كلمة مرور الإدارة عبر إعدادات الخادم.' });
        return true;
      }
      if (db.adminCredential?.hash) {
        sendJson(res, 403, { success: false, error: 'تم إعداد رمز الدخول مسبقاً. يرجى تسجيل الدخول.' });
        return true;
      }
      const body = JSON.parse((await readBody(req)) || '{}') as { passcode?: string };
      const passcode = (body.passcode || '').trim();
      if (passcode.length < 6 || passcode.length > 64) {
        sendJson(res, 400, { success: false, error: 'يجب أن يكون الرمز السري 6 أحرف أو أرقام على الأقل.' });
        return true;
      }
      const salt = crypto.randomBytes(16).toString('hex');
      db.adminCredential = {
        salt,
        hash: hashPasscode(passcode, salt),
        claimedAt: new Date().toISOString(),
      };
      await persistDb(db);
      await saveAdminCredentialToCloud(db.adminCredential);
      const token = issueAdminBearerToken('owner_passcode');
      sendJson(res, 200, { success: true, token });
      return true;
    } catch {
      sendJson(res, 400, { success: false, error: 'تعذر حفظ رمز الدخول.' });
      return true;
    }
  }

  if (pathname === '/api/tawrida/admin/login' && method === 'POST') {
    if (!checkRateLimit(`admin-login:${clientIp}`, 10, 5 * 60_000)) {
      sendJson(res, 429, {
        success: false,
        error: 'تم تجاوز عدد محاولات تسجيل الدخول. يرجى المحاولة بعد 5 دقائق.',
      });
      return true;
    }
    try {
      const body = JSON.parse((await readBody(req)) || '{}') as {
        passcode?: string;
        firebaseIdToken?: string;
      };

      // Path A: Firebase Google Auth ID Token verification
      if (body.firebaseIdToken) {
        const validOwner = await verifyFirebaseOwnerIdToken(body.firebaseIdToken);
        if (!validOwner) {
          sendJson(res, 403, {
            success: false,
            error: 'هذا الحساب غير مصرح له بالدخول. يرجى تسجيل الدخول بحساب المالك المعتمد.',
          });
          return true;
        }
        const token = issueAdminBearerToken(OWNER_ADMIN_EMAIL);
        sendJson(res, 200, { success: true, token });
        return true;
      }

      // Path B: Server-verified owner passcode (ENV overrides claimed hash)
      const passcode = (body.passcode || '').trim();
      if (!passcode) {
        sendJson(res, 400, { success: false, error: 'يرجى إدخال رمز الدخول.' });
        return true;
      }

      const envPasscode = getEnvAdminPasscode();
      if (envPasscode) {
        if (!timingSafeStringEqual(passcode, envPasscode)) {
          sendJson(res, 401, { success: false, error: 'رمز الدخول غير صحيح.' });
          return true;
        }
        sendJson(res, 200, { success: true, token: issueAdminBearerToken('env_owner') });
        return true;
      }

      const db = readDb();
      if (!db.adminCredential?.hash) {
        sendJson(res, 400, { success: false, error: 'لم يتم إعداد رمز الدخول بعد.' });
        return true;
      }

      if (!verifyScryptPasscode(passcode, db.adminCredential)) {
        sendJson(res, 401, { success: false, error: 'رمز الدخول غير صحيح.' });
        return true;
      }

      sendJson(res, 200, { success: true, token: issueAdminBearerToken('claimed_owner') });
      return true;
    } catch {
      sendJson(res, 400, { success: false, error: 'فشل التحقق من تسجيل الدخول.' });
      return true;
    }
  }

  // =========================================================================
  // PROTECTED ADMIN ENDPOINTS (Require valid Bearer token)
  // =========================================================================
  if (pathname.startsWith('/api/tawrida/admin/')) {
    if (!verifyAdminBearerToken(req)) {
      sendJson(res, 401, { success: false, error: 'غير مصرح — يرجى تسجيل الدخول كمدير.' });
      return true;
    }

    const db = readDb();

    // GET /api/tawrida/admin/state
    if (pathname === '/api/tawrida/admin/state' && method === 'GET') {
      await refreshCatalogFromCloud(true);
      let backfilled = false;
      const updatedAccounts: CreditAccount[] = [];
      for (const acc of db.creditAccounts) {
        if (!acc.vipToken) {
          acc.vipToken = `vip_${crypto.randomBytes(12).toString('hex')}`;
          backfilled = true;
          updatedAccounts.push(acc);
        }
      }
      if (backfilled) {
        await persistDb(db);
        await Promise.all(updatedAccounts.map((acc) => saveCreditAccountToCloud(acc)));
      }
      sendJson(res, 200, {
        config: db.config,
        products: db.products,
        orders: db.orders,
        creditAccounts: db.creditAccounts,
        kitchenLists: db.kitchenLists || {},
        driverAccessStatus: buildDriverAccessStatus(db),
      });
      return true;
    }

    // POST /api/tawrida/admin/driver-access (Configure, rotate, or disable PIN-protected driver link)
    if (pathname === '/api/tawrida/admin/driver-access' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as {
          action?: 'setup' | 'rotate' | 'disable';
          pin?: string;
        };
        const action = body.action;
        const nowIso = new Date().toISOString();

        if (action === 'disable') {
          if (db.driverAccess) {
            db.driverAccess = {
              ...db.driverAccess,
              enabled: false,
              updatedAt: nowIso,
            };
            await persistDb(db);
          }
          sendJson(res, 200, {
            success: true,
            driverAccessStatus: buildDriverAccessStatus(db),
          });
          return true;
        }

        if (action === 'setup' || action === 'rotate') {
          const cleanPin = normalizeArabicDigits(String(body.pin || '')).trim();
          const hasExistingPin = Boolean(db.driverAccess?.pinHash && db.driverAccess?.pinSalt);
          if (cleanPin) {
            if (!isValidDriverPin(cleanPin)) {
              sendJson(res, 400, {
                success: false,
                error: 'يجب أن يتكون رمز PIN للمندوب من 4 إلى 6 أرقام فقط.',
              });
              return true;
            }
          } else if (!hasExistingPin) {
            sendJson(res, 400, {
              success: false,
              error: 'يرجى تعيين رمز PIN للمندوب (4 إلى 6 أرقام).',
            });
            return true;
          }

          const pinSalt = cleanPin ? crypto.randomBytes(16).toString('hex') : db.driverAccess!.pinSalt;
          const pinHash = cleanPin ? hashPasscode(cleanPin, pinSalt) : db.driverAccess!.pinHash;
          const token =
            action === 'rotate' || !db.driverAccess?.token
              ? `drv_${crypto.randomBytes(12).toString('hex')}`
              : db.driverAccess.token;

          db.driverAccess = {
            enabled: true,
            token,
            pinSalt,
            pinHash,
            updatedAt: nowIso,
          };
          await persistDb(db);
          sendJson(res, 200, {
            success: true,
            driverAccessStatus: buildDriverAccessStatus(db),
          });
          return true;
        }

        sendJson(res, 400, { success: false, error: 'إجراء غير صالح.' });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر تحديث رابط المندوب.' });
        return true;
      }
    }

    // PUT /api/tawrida/admin/config
    if (pathname === '/api/tawrida/admin/config' && method === 'PUT') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as Partial<StoreConfig>;
        const cutoffTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(body.cutoffTime || '')
          ? body.cutoffTime!
          : db.config.cutoffTime;
        const deliveryTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(body.deliveryTime || '')
          ? body.deliveryTime!
          : db.config.deliveryTime;

        const nextConfig: StoreConfig = {
          ...db.config,
          storeNameAr: (body.storeNameAr || db.config.storeNameAr).trim().slice(0, 120),
          storeNameEn: (body.storeNameEn || db.config.storeNameEn).trim().slice(0, 120),
          cutoffTime,
          deliveryTime,
          bannerNoticeAr: (body.bannerNoticeAr ?? db.config.bannerNoticeAr).trim().slice(0, 240),
          bannerNoticeEn: (body.bannerNoticeEn ?? db.config.bannerNoticeEn).trim().slice(0, 240),
          whatsappNumber: (body.whatsappNumber || db.config.whatsappNumber).trim().slice(0, 24),
          supportPhone: (body.supportPhone ?? db.config.supportPhone).trim().slice(0, 24),
          cityAr: (body.cityAr ?? db.config.cityAr).trim().slice(0, 80),
          cityEn: (body.cityEn ?? db.config.cityEn).trim().slice(0, 80),
          vatNumber: (body.vatNumber ?? db.config.vatNumber).trim().slice(0, 20),
          commercialRegister: (body.commercialRegister ?? db.config.commercialRegister).trim().slice(0, 30),
          zatcaComplianceType:
            body.zatcaComplianceType === 'non_registered' ? 'non_registered' : 'phase_1',
          pricesIncludeVat: body.pricesIncludeVat ?? db.config.pricesIncludeVat,
          vatRate: typeof body.vatRate === 'number' && body.vatRate >= 0 && body.vatRate <= 1 ? body.vatRate : 0.15,
          bankName: (body.bankName ?? db.config.bankName).trim().slice(0, 100),
          bankIban: (body.bankIban ?? db.config.bankIban).trim().slice(0, 40),
          bankAccountHolder: (body.bankAccountHolder ?? db.config.bankAccountHolder).trim().slice(0, 120),
          freeDeliveryThreshold: Math.max(0, Number(body.freeDeliveryThreshold ?? db.config.freeDeliveryThreshold) || 0),
          deliveryFee: Math.max(0, Number(body.deliveryFee ?? db.config.deliveryFee) || 0),
          isAcceptingOrders:
            typeof body.isAcceptingOrders === 'boolean'
              ? body.isAcceptingOrders
              : db.config.isAcceptingOrders,
          closedMessageAr: (body.closedMessageAr ?? db.config.closedMessageAr).trim().slice(0, 240),
          closedMessageEn: (body.closedMessageEn ?? db.config.closedMessageEn).trim().slice(0, 240),
          publicStoreUrl: (() => {
            if (body.publicStoreUrl === undefined) return db.config.publicStoreUrl || '';
            const raw = String(body.publicStoreUrl || '').trim();
            if (!raw) return '';
            const withProto = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
            const safe = sanitizeSafeUrl(withProto);
            if (!safe) return db.config.publicStoreUrl || '';
            try {
              const u = new URL(safe);
              const cleanPath = u.pathname === '/' ? '' : u.pathname.replace(/\/+$/, '');
              return `${u.origin}${cleanPath}`;
            } catch {
              return db.config.publicStoreUrl || '';
            }
          })(),
          ...(Array.isArray(body.customCategories)
            ? {
                customCategories: body.customCategories
                  .slice(0, 30)
                  .map((c: Partial<CatalogCategory>) => {
                    const id = slugifyCategoryId(c.id || c.en || c.ar || '');
                    return {
                      id,
                      ar: (c.ar || c.en || id).trim().slice(0, 60),
                      en: (c.en || c.ar || id).trim().slice(0, 60),
                      ...(c.phaseAr ? { phaseAr: c.phaseAr.trim().slice(0, 60) } : {}),
                      ...(c.phaseEn ? { phaseEn: c.phaseEn.trim().slice(0, 60) } : {}),
                    };
                  })
                  .filter((c) => c.id && c.ar),
              }
            : db.config.customCategories
              ? { customCategories: db.config.customCategories }
              : {}),
          updatedAt: new Date().toISOString(),
        };

        await saveConfigToCloud(nextConfig);
        db.config = nextConfig;
        lastCloudSyncAt = Date.now();
        await persistDb(db);
        sendJson(res, 200, { success: true, config: db.config });
        return true;
      } catch (err) {
        console.error('Admin config save error:', err);
        sendJson(res, 500, { success: false, error: 'تعذر تحديث الإعدادات في قاعدة البيانات.' });
        return true;
      }
    }

    // POST /api/tawrida/admin/products (Upsert product)
    if (pathname === '/api/tawrida/admin/products' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as Partial<WholesaleProduct>;
        const nameAr = (body.nameAr || '').trim().slice(0, 160);
        const nameEn = (body.nameEn || nameAr).trim().slice(0, 160);
        const price = Number(body.price);
        if (!nameAr || !Number.isFinite(price) || price < 0) {
          sendJson(res, 400, { success: false, error: 'اسم الصنف والسعر الصحيح مطلوبان.' });
          return true;
        }
        const unit =
          body.unit && body.unit in WHOLESALE_UNITS ? body.unit : 'carton';
        const rawCategory = (body.category || 'disposables').trim();
        const category = /^[a-zA-Z0-9_\-]+$/.test(rawCategory)
          ? rawCategory.slice(0, 64)
          : slugifyCategoryId(rawCategory);
        const id =
          body.id && /^[a-zA-Z0-9_\-]+$/.test(body.id)
            ? body.id
            : `tw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const sku = (body.sku || id.toUpperCase()).trim().slice(0, 64);
        const stockQuantity = Math.max(0, Number(body.stockQuantity) || 0);
        const salePrice =
          typeof body.salePrice === 'number' && body.salePrice > 0 && body.salePrice < price
            ? body.salePrice
            : undefined;
        const costPrice =
          typeof body.costPrice === 'number' && Number.isFinite(body.costPrice) && body.costPrice >= 0
            ? Math.round(body.costPrice * 100) / 100
            : undefined;
        const bulkTiers = sanitizeBulkTiers(body.bulkTiers);

        const product: WholesaleProduct = {
          id,
          sku,
          ...(body.barcode?.trim() ? { barcode: body.barcode.trim().slice(0, 64) } : {}),
          nameAr,
          nameEn,
          category,
          subCategory: (body.subCategory || '').trim().slice(0, 80) || undefined,
          unit,
          unitLabelAr: (body.unitLabelAr || WHOLESALE_UNITS[unit].ar).trim().slice(0, 40),
          unitLabelEn: (body.unitLabelEn || WHOLESALE_UNITS[unit].en).trim().slice(0, 40),
          packSpecsAr: (body.packSpecsAr || '').trim().slice(0, 140),
          packSpecsEn: (body.packSpecsEn || '').trim().slice(0, 140),
          price: Math.round(price * 100) / 100,
          ...(salePrice !== undefined ? { salePrice: Math.round(salePrice * 100) / 100 } : {}),
          ...(costPrice !== undefined ? { costPrice } : {}),
          ...(bulkTiers.length > 0 ? { bulkTiers } : {}),
          moq: Math.max(1, Number(body.moq) || 1),
          step: Math.max(1, Number(body.step) || 1),
          stockQuantity,
          inStock: body.inStock !== undefined ? Boolean(body.inStock) && stockQuantity > 0 : stockQuantity > 0,
          active: body.active !== undefined ? Boolean(body.active) : true,
          featured: Boolean(body.featured),
          imageUrl: (body.imageUrl || '/images/catalog/takeaway-packaging.jpg').trim().slice(0, 1000),
          updatedAt: new Date().toISOString(),
        };

        await saveProductToCloud(product);
        const idx = db.products.findIndex((p) => p.id === product.id);
        if (idx >= 0) {
          db.products[idx] = product;
        } else {
          db.products = [product, ...db.products];
        }
        lastCloudSyncAt = Date.now();
        await persistDb(db);
        sendJson(res, 200, { success: true, product, products: db.products });
        return true;
      } catch (err) {
        console.error('Admin product save error:', err);
        sendJson(res, 500, { success: false, error: 'تعذر حفظ الصنف في قاعدة البيانات.' });
        return true;
      }
    }

    // POST /api/tawrida/admin/products/bulk (Bulk CSV import: merge or replace)
    if (pathname === '/api/tawrida/admin/products/bulk' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as {
          products?: WholesaleProduct[];
          mode?: 'merge' | 'replace';
        };
        const incoming = Array.isArray(body.products) ? body.products : [];
        const mode: 'merge' | 'replace' = body.mode === 'replace' ? 'replace' : 'merge';
        if (incoming.length === 0) {
          sendJson(res, 400, { success: false, error: 'لا توجد أصناف صالحة للاستيراد.' });
          return true;
        }

        const nowIso = new Date().toISOString();
        const byId = new Map(db.products.map((p) => [p.id, p]));
        const bySku = new Map(
          db.products
            .filter((p) => p.sku && p.sku.trim())
            .map((p) => [p.sku.trim().toLowerCase(), p])
        );
        const savedBatch: WholesaleProduct[] = [];
        const savedById = new Map<string, WholesaleProduct>();
        let importedCount = 0;

        for (const item of incoming.slice(0, 300)) {
          if (!item.nameAr || !Number.isFinite(Number(item.price))) continue;
          const unit = item.unit && item.unit in WHOLESALE_UNITS ? item.unit : 'carton';
          const rawCat = (item.category || 'disposables').trim();
          const category = /^[a-zA-Z0-9_\-]+$/.test(rawCat)
            ? rawCat.slice(0, 64)
            : slugifyCategoryId(rawCat);
          const cleanItemId =
            item.id && /^[a-zA-Z0-9_\-]{1,128}$/.test(item.id.trim()) ? item.id.trim() : '';
          const normSku = (item.sku || '').trim().toLowerCase();
          const existing =
            mode === 'merge'
              ? (cleanItemId ? byId.get(cleanItemId) : undefined) ||
                (normSku ? bySku.get(normSku) : undefined)
              : undefined;
          const stockQuantity = Math.max(0, Number(item.stockQuantity) || 0);
          const costPrice =
            typeof item.costPrice === 'number' && Number.isFinite(item.costPrice) && item.costPrice >= 0
              ? Math.round(item.costPrice * 100) / 100
              : existing?.costPrice;
          const bulkTiers = sanitizeBulkTiers(item.bulkTiers ?? existing?.bulkTiers);
          const resolvedId =
            existing?.id ||
            cleanItemId ||
            `tw-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
          const merged: WholesaleProduct = {
            id: resolvedId,
            sku: (item.sku || existing?.sku || `TW-${Date.now().toString().slice(-4)}`).trim().slice(0, 64),
            nameAr: item.nameAr.trim().slice(0, 160),
            nameEn: (item.nameEn || item.nameAr).trim().slice(0, 160),
            category,
            unit,
            unitLabelAr: WHOLESALE_UNITS[unit].ar,
            unitLabelEn: WHOLESALE_UNITS[unit].en,
            packSpecsAr: (item.packSpecsAr || existing?.packSpecsAr || '').trim().slice(0, 140),
            packSpecsEn: (item.packSpecsEn || existing?.packSpecsEn || '').trim().slice(0, 140),
            price: Math.max(0, Number(item.price)),
            salePrice:
              item.salePrice && item.salePrice > 0 && item.salePrice < Number(item.price)
                ? Number(item.salePrice)
                : undefined,
            ...(costPrice !== undefined ? { costPrice } : {}),
            ...(bulkTiers.length > 0 ? { bulkTiers } : {}),
            moq: Math.max(1, Number(item.moq) || 1),
            step: 1,
            stockQuantity,
            inStock: stockQuantity > 0,
            active: item.active !== false,
            featured: Boolean(item.featured),
            imageUrl:
              (item.imageUrl || existing?.imageUrl || '/images/catalog/takeaway-packaging.jpg').slice(0, 1000),
            updatedAt: nowIso,
          };
          byId.set(merged.id, merged);
          bySku.set(merged.sku.toLowerCase(), merged);
          savedById.set(merged.id, merged);
          savedBatch.push(merged);
          importedCount++;
        }

        if (savedBatch.length === 0) {
          sendJson(res, 400, { success: false, error: 'لا توجد أصناف صالحة للاستيراد.' });
          return true;
        }

        const removedIds =
          mode === 'replace'
            ? db.products.filter((p) => !savedById.has(p.id)).map((p) => p.id)
            : [];

        await bulkSaveProductsToCloud(savedBatch);
        if (removedIds.length > 0) {
          await bulkDeleteProductsFromCloud(removedIds);
        }

        db.products =
          mode === 'replace'
            ? Array.from(savedById.values())
            : Array.from(byId.values());
        lastCloudSyncAt = Date.now();
        await persistDb(db);
        sendJson(res, 200, {
          success: true,
          mode,
          importedCount,
          removedCount: removedIds.length,
          savedProducts: savedBatch,
          products: db.products,
        });
        return true;
      } catch (err) {
        console.error('Admin bulk import error:', err);
        sendJson(res, 500, { success: false, error: 'تعذر استيراد ملف الكتالوج.' });
        return true;
      }
    }

    // POST /api/tawrida/admin/products/bulk-delete
    if (pathname === '/api/tawrida/admin/products/bulk-delete' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as {
          productIds?: unknown[];
        };
        const rawIds = Array.isArray(body.productIds) ? body.productIds : [];
        const uniqueIds = Array.from(
          new Set(
            rawIds
              .filter((v): v is string => typeof v === 'string')
              .map((v) => v.trim())
              .filter((v) => /^[a-zA-Z0-9_\-]{1,128}$/.test(v))
          )
        ).slice(0, 500);

        if (uniqueIds.length === 0) {
          sendJson(res, 400, { success: false, error: 'لم يتم تحديد أصناف صالحة للحذف.' });
          return true;
        }

        await bulkDeleteProductsFromCloud(uniqueIds);
        const idSet = new Set(uniqueIds);
        db.products = db.products.filter((p) => !idSet.has(p.id));
        lastCloudSyncAt = Date.now();
        await persistDb(db);
        sendJson(res, 200, {
          success: true,
          deletedCount: uniqueIds.length,
          products: db.products,
        });
        return true;
      } catch (err) {
        console.error('Admin bulk delete error:', err);
        sendJson(res, 500, { success: false, error: 'تعذر حذف الأصناف المحددة من قاعدة البيانات.' });
        return true;
      }
    }

    // DELETE /api/tawrida/admin/products/:id
    if (pathname.startsWith('/api/tawrida/admin/products/') && method === 'DELETE') {
      const productId = safeDecodeURIComponent(pathname.slice('/api/tawrida/admin/products/'.length));
      if (!productId || !/^[a-zA-Z0-9_\-]{1,128}$/.test(productId)) {
        sendJson(res, 400, { success: false, error: 'معرف الصنف غير صالح.' });
        return true;
      }
      try {
        await deleteProductFromCloud(productId);
        db.products = db.products.filter((p) => p.id !== productId);
        lastCloudSyncAt = Date.now();
        await persistDb(db);
        sendJson(res, 200, { success: true, products: db.products });
        return true;
      } catch (err) {
        console.error('Admin product delete error:', err);
        sendJson(res, 500, { success: false, error: 'تعذر حذف الصنف من قاعدة البيانات.' });
        return true;
      }
    }

    // PATCH /api/tawrida/admin/orders/:id/items (5 AM short-ship / quantity & price adjustment + ZATCA recalculation)
    if (
      pathname.startsWith('/api/tawrida/admin/orders/') &&
      pathname.endsWith('/items') &&
      method === 'PATCH'
    ) {
      try {
        const orderId = safeDecodeURIComponent(
          pathname
            .slice('/api/tawrida/admin/orders/'.length)
            .slice(0, -'/items'.length)
        );
        if (!orderId) {
          sendJson(res, 400, { success: false, error: 'معرف الطلب غير صالح.' });
          return true;
        }
        const idx = db.orders.findIndex((o) => o.id === orderId);
        if (idx < 0) {
          sendJson(res, 404, { success: false, error: 'الطلب غير موجود.' });
          return true;
        }
        const existing = db.orders[idx];
        if (existing.status === 'cancelled') {
          sendJson(res, 400, { success: false, error: 'لا يمكن تعديل طلب ملغي.' });
          return true;
        }

        const body = JSON.parse((await readBody(req)) || '{}') as {
          items?: AdjustedOrderItemInput[];
          adjustmentNote?: string;
        };

        const recalc = recalculateAdjustedOrder(
          existing,
          body.items || [],
          db.config,
          body.adjustmentNote
        );

        if (!recalc.valid || !recalc.updatedOrder) {
          sendJson(res, 400, {
            success: false,
            error: recalc.errorAr || 'تعذر إعادة احتساب الطلب.',
          });
          return true;
        }

        const nowIso = recalc.updatedOrder.updatedAt;

        // Reconcile warehouse stock deltas
        const touchedProducts: WholesaleProduct[] = [];
        if (recalc.stockDeltas.length > 0) {
          const deltaMap = new Map(recalc.stockDeltas.map((d) => [d.productId, d.delta]));
          db.products = db.products.map((p) => {
            const delta = deltaMap.get(p.id);
            if (!delta) return p;
            const nextStock = Math.max(0, Math.round((p.stockQuantity + delta) * 1000) / 1000);
            const updatedP: WholesaleProduct = {
              ...p,
              stockQuantity: nextStock,
              inStock: nextStock > 0,
              updatedAt: nowIso,
            };
            touchedProducts.push(updatedP);
            return updatedP;
          });
        }

        // Reconcile monthly tab balance if order is on_tab and grandTotal changed
        let adjustedAccount: CreditAccount | undefined;
        let adjustedLedgerEntry: CreditLedgerEntry | undefined;
        if (existing.paymentStatus === 'on_tab' && recalc.creditDelta !== 0) {
          const acc = existing.creditAccountId
            ? db.creditAccounts.find((a) => a.id === existing.creditAccountId)
            : db.creditAccounts.find(
                (a) => normalizePhoneKey(a.contactPhone) === normalizePhoneKey(existing.contactPhone)
              );
          if (acc) {
            const nextBalance = Math.max(
              0,
              Math.round((acc.currentBalance + recalc.creditDelta) * 100) / 100
            );
            const absDiff = Math.abs(recalc.creditDelta);
            adjustedLedgerEntry = {
              id: `led-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
              accountId: acc.id,
              type: recalc.creditDelta > 0 ? 'charge' : 'payment',
              amount: absDiff,
              balanceAfter: nextBalance,
              orderId: existing.orderNumber,
              note:
                recalc.creditDelta > 0
                  ? `تعديل فاتورة الفجر #${existing.orderNumber} (زيادة)`
                  : `تسوية نقص فاتورة الفجر #${existing.orderNumber}`,
              createdAt: nowIso,
            };
            acc.currentBalance = nextBalance;
            acc.updatedAt = nowIso;
            acc.ledger = [adjustedLedgerEntry, ...(acc.ledger || [])];
            adjustedAccount = acc;
          }
        }

        db.orders[idx] = recalc.updatedOrder;
        await persistDb(db);
        await Promise.all([
          saveOrderToCloud(recalc.updatedOrder),
          touchedProducts.length > 0 ? bulkSaveProductsToCloud(touchedProducts) : Promise.resolve(),
          adjustedAccount ? saveCreditAccountToCloud(adjustedAccount, adjustedLedgerEntry) : Promise.resolve(),
        ]);
        sendJson(res, 200, {
          success: true,
          order: recalc.updatedOrder,
          products: db.products,
          creditAccounts: db.creditAccounts,
        });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر حفظ تعديل الطلب.' });
        return true;
      }
    }

    // PATCH /api/tawrida/admin/orders/:id
    if (pathname.startsWith('/api/tawrida/admin/orders/') && method === 'PATCH') {
      try {
        const orderId = safeDecodeURIComponent(pathname.slice('/api/tawrida/admin/orders/'.length));
        if (!orderId) {
          sendJson(res, 400, { success: false, error: 'معرف الطلب غير صالح.' });
          return true;
        }
        const body = JSON.parse((await readBody(req)) || '{}') as {
          status?: B2BOrder['status'];
          paymentStatus?: B2BOrder['paymentStatus'];
          deliveryNote?: string;
          deliveryProofUrl?: string | null;
          resolveClaim?: { resolutionNote?: string };
        };
        const idx = db.orders.findIndex((o) => o.id === orderId);
        if (idx < 0) {
          sendJson(res, 404, { success: false, error: 'الطلب غير موجود.' });
          return true;
        }
        const existing = db.orders[idx];
        const validStatuses = ['new', 'preparing', 'out_for_delivery', 'delivered', 'cancelled'];
        const validPay = ['unpaid', 'paid', 'on_tab'];
        const nextStatus =
          body.status && validStatuses.includes(body.status) ? body.status : existing.status;
        const nowIso = new Date().toISOString();
        const isNewlyCancelled = existing.status !== 'cancelled' && nextStatus === 'cancelled';

        // Return stock and reverse monthly_tab credit charge when an active order is cancelled
        const restoredProducts: WholesaleProduct[] = [];
        let refundedAccount: CreditAccount | undefined;
        let refundLedgerEntry: CreditLedgerEntry | undefined;

        if (isNewlyCancelled) {
          const returnByProd = new Map(existing.items.map((i) => [i.productId, i.quantity]));
          db.products = db.products.map((p) => {
            const qty = returnByProd.get(p.id);
            if (!qty) return p;
            const nextStock = Math.max(0, Math.round((p.stockQuantity + qty) * 1000) / 1000);
            const restored: WholesaleProduct = {
              ...p,
              stockQuantity: nextStock,
              inStock: nextStock > 0,
              updatedAt: nowIso,
            };
            restoredProducts.push(restored);
            return restored;
          });

          if (existing.paymentStatus === 'on_tab' && existing.grandTotal > 0) {
            const acc = existing.creditAccountId
              ? db.creditAccounts.find((a) => a.id === existing.creditAccountId)
              : db.creditAccounts.find(
                  (a) =>
                    normalizePhoneKey(a.contactPhone) === normalizePhoneKey(existing.contactPhone)
                );
            if (acc) {
              const nextBalance = Math.max(
                0,
                Math.round((acc.currentBalance - existing.grandTotal) * 100) / 100
              );
              refundLedgerEntry = {
                id: `led-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
                accountId: acc.id,
                type: 'payment',
                amount: existing.grandTotal,
                balanceAfter: nextBalance,
                orderId: existing.orderNumber,
                note: `إلغاء طلب #${existing.orderNumber} (استرداد للآجل)`,
                createdAt: nowIso,
              };
              acc.currentBalance = nextBalance;
              acc.updatedAt = nowIso;
              acc.ledger = [refundLedgerEntry, ...(acc.ledger || [])];
              refundedAccount = acc;
            }
          }
        }

        let nextProofUrl = existing.deliveryProofUrl;
        if (body.deliveryProofUrl === null || body.deliveryProofUrl === '') {
          nextProofUrl = undefined;
        } else if (typeof body.deliveryProofUrl === 'string') {
          const trimmedProof = body.deliveryProofUrl.trim();
          if (
            trimmedProof.startsWith('/uploads/') ||
            trimmedProof.startsWith('https://') ||
            trimmedProof.startsWith('http://') ||
            trimmedProof.startsWith('data:image/')
          ) {
            nextProofUrl = trimmedProof.slice(0, 600_000);
          }
        }

        const nextClaim =
          body.resolveClaim && existing.deliveryClaim
            ? {
                ...existing.deliveryClaim,
                status: 'resolved' as const,
                resolvedAt: nowIso,
                resolutionNote: String(body.resolveClaim.resolutionNote || '')
                  .trim()
                  .slice(0, 300),
              }
            : existing.deliveryClaim;

        const updated: B2BOrder = {
          ...existing,
          status: nextStatus,
          paymentStatus:
            isNewlyCancelled && existing.paymentStatus === 'on_tab'
              ? 'unpaid'
              : body.paymentStatus && validPay.includes(body.paymentStatus)
                ? body.paymentStatus
                : existing.paymentStatus,
          deliveryNote:
            body.deliveryNote !== undefined
              ? body.deliveryNote.trim().slice(0, 300)
              : existing.deliveryNote,
          ...(nextProofUrl !== undefined ? { deliveryProofUrl: nextProofUrl } : { deliveryProofUrl: undefined }),
          deliveredAt:
            nextStatus === 'delivered'
              ? existing.deliveredAt || nowIso
              : existing.deliveredAt,
          ...(nextClaim ? { deliveryClaim: nextClaim } : {}),
          updatedAt: nowIso,
        };
        if (updated.deliveryProofUrl === undefined) {
          delete updated.deliveryProofUrl;
        }
        db.orders[idx] = updated;
        await persistDb(db);
        await Promise.all([
          saveOrderToCloud(updated),
          restoredProducts.length > 0 ? bulkSaveProductsToCloud(restoredProducts) : Promise.resolve(),
          refundedAccount ? saveCreditAccountToCloud(refundedAccount, refundLedgerEntry) : Promise.resolve(),
        ]);
        sendJson(res, 200, { success: true, order: updated });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر تحديث حالة الطلب.' });
        return true;
      }
    }

    // POST /api/tawrida/admin/credit-accounts
    if (pathname === '/api/tawrida/admin/credit-accounts' && method === 'POST') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as {
          id?: string;
          restaurantName?: string;
          contactPhone?: string;
          creditLimit?: number;
          discountPercent?: number;
          active?: boolean;
          notes?: string;
          regenerateVipToken?: boolean;
        };
        const restaurantName = (body.restaurantName || '').trim().slice(0, 140);
        const contactPhone = (body.contactPhone || '').trim().slice(0, 30);
        const normalizedPhone = normalizePhoneKey(contactPhone);
        const creditLimit = Math.max(0, Number(body.creditLimit) || 0);
        const hasDiscountField = body.discountPercent !== undefined;
        const discountPercent = sanitizeDiscountPercent(body.discountPercent);

        if (!restaurantName || !isValidSaudiPhone(contactPhone)) {
          sendJson(res, 400, { success: false, error: 'اسم المطعم ورقم الجوال الصحيح مطلوبان.' });
          return true;
        }

        const nowIso = new Date().toISOString();
        const existingIdx = body.id
          ? db.creditAccounts.findIndex((a) => a.id === body.id)
          : db.creditAccounts.findIndex((a) => a.normalizedPhone === normalizedPhone);

        const nextVipToken = (existing?: CreditAccount) =>
          body.regenerateVipToken || !existing?.vipToken
            ? `vip_${crypto.randomBytes(12).toString('hex')}`
            : existing.vipToken;

        let saved: CreditAccount;
        if (existingIdx >= 0) {
          const existingAcc = db.creditAccounts[existingIdx];
          saved = {
            ...existingAcc,
            restaurantName,
            contactPhone,
            normalizedPhone,
            creditLimit,
            discountPercent: hasDiscountField
              ? discountPercent
              : sanitizeDiscountPercent(existingAcc.discountPercent),
            active: body.active !== undefined ? Boolean(body.active) : true,
            vipToken: nextVipToken(existingAcc),
            notes: (body.notes ?? existingAcc.notes ?? '').trim().slice(0, 300),
            updatedAt: nowIso,
          };
          db.creditAccounts[existingIdx] = saved;
        } else {
          saved = {
            id: `acc-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
            restaurantName,
            contactPhone,
            normalizedPhone,
            creditLimit,
            currentBalance: 0,
            discountPercent,
            active: body.active !== undefined ? Boolean(body.active) : true,
            vipToken: nextVipToken(),
            notes: (body.notes || '').trim().slice(0, 300),
            createdAt: nowIso,
            updatedAt: nowIso,
            ledger: [],
          };
          db.creditAccounts = [saved, ...db.creditAccounts];
        }

        await persistDb(db);
        await saveCreditAccountToCloud(saved);
        sendJson(res, 200, { success: true, account: saved, creditAccounts: db.creditAccounts });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر حفظ حساب الآجل.' });
        return true;
      }
    }

    // POST /api/tawrida/admin/credit-accounts/:id/payment
    if (
      pathname.startsWith('/api/tawrida/admin/credit-accounts/') &&
      pathname.endsWith('/payment') &&
      method === 'POST'
    ) {
      try {
        const accountId = safeDecodeURIComponent(
          pathname
            .slice('/api/tawrida/admin/credit-accounts/'.length)
            .slice(0, -'/payment'.length)
        );
        if (!accountId) {
          sendJson(res, 400, { success: false, error: 'معرف الحساب غير صالح.' });
          return true;
        }
        const body = JSON.parse((await readBody(req)) || '{}') as {
          amount?: number;
          note?: string;
        };
        const amount = Number(body.amount);
        if (!Number.isFinite(amount) || amount <= 0) {
          sendJson(res, 400, { success: false, error: 'مبلغ السداد يجب أن يكون أكبر من صفر.' });
          return true;
        }
        const acc = db.creditAccounts.find((a) => a.id === accountId);
        if (!acc) {
          sendJson(res, 404, { success: false, error: 'حساب المطعم غير موجود.' });
          return true;
        }

        const nowIso = new Date().toISOString();
        const nextBalance = Math.max(0, Math.round((acc.currentBalance - amount) * 100) / 100);
        const entry: CreditLedgerEntry = {
          id: `led-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          accountId: acc.id,
          type: 'payment',
          amount: Math.round(amount * 100) / 100,
          balanceAfter: nextBalance,
          note: (body.note || 'سداد دفعة من الرصيد').trim().slice(0, 300),
          createdAt: nowIso,
        };
        acc.currentBalance = nextBalance;
        acc.updatedAt = nowIso;
        acc.ledger = [entry, ...(acc.ledger || [])];

        await persistDb(db);
        await saveCreditAccountToCloud(acc, entry);
        sendJson(res, 200, { success: true, account: acc, creditAccounts: db.creditAccounts });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر تسجيل السداد.' });
        return true;
      }
    }

    // PUT /api/tawrida/admin/kitchen-list (Assign or clear a restaurant's saved quick-order pantry list)
    if (pathname === '/api/tawrida/admin/kitchen-list' && method === 'PUT') {
      try {
        const body = JSON.parse((await readBody(req)) || '{}') as {
          contactPhone?: string;
          restaurantName?: string;
          items?: PantryListItem[];
        };
        const contactPhone = (body.contactPhone || '').trim();
        const normalizedPhone = normalizePhoneKey(contactPhone);
        if (!normalizedPhone || !isValidSaudiPhone(contactPhone)) {
          sendJson(res, 400, { success: false, error: 'يرجى إدخال رقم جوال مطعم صحيح.' });
          return true;
        }
        const restaurantName = (body.restaurantName || '').trim().slice(0, 140) || contactPhone;
        const validProductIds = new Set(db.products.map((p) => p.id));
        const seen = new Set<string>();
        const cleanItems: PantryListItem[] = [];
        for (const rawItem of Array.isArray(body.items) ? body.items : []) {
          const productId = typeof rawItem?.productId === 'string' ? rawItem.productId.trim() : '';
          if (!productId || seen.has(productId) || !validProductIds.has(productId)) continue;
          seen.add(productId);
          const qtyNum = Number(rawItem.defaultQty);
          const defaultQty = Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(500, Math.round(qtyNum)) : 1;
          const countNum = Number(rawItem.orderCount);
          const freqNum = Number(rawItem.orderFrequencyPercent);
          cleanItems.push({
            productId,
            defaultQty,
            ...(Number.isFinite(countNum) && countNum >= 0
              ? { orderCount: Math.round(countNum) }
              : {}),
            ...(Number.isFinite(freqNum) && freqNum >= 0
              ? { orderFrequencyPercent: Math.min(100, Math.round(freqNum)) }
              : {}),
          });
          if (cleanItems.length >= 100) break;
        }

        const nowIso = new Date().toISOString();
        const savedList: RestaurantKitchenList = {
          normalizedPhone,
          restaurantName,
          items: cleanItems,
          updatedAt: nowIso,
        };

        if (!db.kitchenLists || typeof db.kitchenLists !== 'object') {
          db.kitchenLists = {};
        }
        if (cleanItems.length === 0) {
          delete db.kitchenLists[normalizedPhone];
        } else {
          db.kitchenLists[normalizedPhone] = savedList;
        }

        await persistDb(db);
        await saveKitchenListToCloud(savedList);
        sendJson(res, 200, {
          success: true,
          kitchenList: savedList,
          kitchenLists: db.kitchenLists,
        });
        return true;
      } catch {
        sendJson(res, 400, { success: false, error: 'تعذر حفظ قائمة المطعم السريعة.' });
        return true;
      }
    }
  }

  return false;
}
