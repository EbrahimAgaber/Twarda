import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import {
  handleTawridaApiRequest,
  verifyAdminBearerToken,
} from './src/server/tawridaServer';
import {
  getAdminFirestore,
  getMediaFromCloud,
  saveMediaToCloud,
} from './src/server/firestorePersistence';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

const ALLOWED_IMAGE_MIME: Record<string, { ext: string; mime: string }> = {
  webp: { ext: 'webp', mime: 'image/webp' },
  png: { ext: 'png', mime: 'image/png' },
  jpeg: { ext: 'jpg', mime: 'image/jpeg' },
  jpg: { ext: 'jpg', mime: 'image/jpeg' },
  gif: { ext: 'gif', mime: 'image/gif' },
};

export function ensureStorageDirectories(): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
  } catch (err) {
    console.warn('Notice ensuring Tawrida storage directories:', err);
  }
}

function readRequestBody(req: IncomingMessage, maxBytes = 2 * 1024 * 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    req.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxBytes) {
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

async function persistUploadedImage(dataUrl: string, prefix = 'prod'): Promise<string | null> {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return null;
  }

  // Strictly disallow SVG to prevent Stored XSS
  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) return null;

  const rawSubtype = match[1].toLowerCase();
  const allowed = ALLOWED_IMAGE_MIME[rawSubtype];
  if (!allowed) return null;

  const base64Payload = match[2];
  const buffer = Buffer.from(base64Payload, 'base64');
  // Limit individual uploaded image to 700 KB (well under Firestore 1 MiB doc limit)
  if (buffer.length === 0 || buffer.length > 700 * 1024) {
    return null;
  }

  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'img';
  const mediaId = `${safePrefix}_${hash}`;

  // On Cloud Run with Firestore active, store in /media/{id} so uploads survive container restarts
  if (getAdminFirestore()) {
    const saved = await saveMediaToCloud(mediaId, allowed.mime, base64Payload);
    if (saved) {
      return `/api/media/${mediaId}`;
    }
  }

  ensureStorageDirectories();
  const filename = `${mediaId}.${allowed.ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, buffer);
  }
  return `/uploads/${filename}`;
}

/**
 * Standalone Tawrida HTTP middleware for Vite dev/preview server & Cloud Run production server.
 * Handles /api/tawrida/*, /api/upload/image (admin-only), /api/media/*, and /uploads/*.
 */
export async function handleLocalStoreApiRequest(
  req: IncomingMessage,
  res: ServerResponse
): Promise<boolean> {
  if (await handleTawridaApiRequest(req, res)) {
    return true;
  }

  const parsedUrl = new URL(req.url || '/', 'http://localhost');
  const pathname = parsedUrl.pathname;

  // Serve Firestore-persisted uploaded product images from /api/media/:id
  if (pathname.startsWith('/api/media/') && (req.method === 'GET' || req.method === 'HEAD')) {
    const mediaId = pathname.slice('/api/media/'.length).replace(/[^a-zA-Z0-9_-]/g, '');
    if (!mediaId) {
      res.writeHead(404);
      res.end('Not Found');
      return true;
    }
    const media = await getMediaFromCloud(mediaId).catch(() => null);
    if (!media) {
      res.writeHead(404);
      res.end('Not Found');
      return true;
    }
    res.writeHead(200, {
      'Content-Type': media.mimeType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') {
      res.end();
    } else {
      res.end(media.buffer);
    }
    return true;
  }

  // Serve locally uploaded product images statically from /public/uploads/* (never SVG)
  if (pathname.startsWith('/uploads/') && (req.method === 'GET' || req.method === 'HEAD')) {
    ensureStorageDirectories();
    const relPath = pathname.replace(/^\/uploads\/+/, '').replace(/\.\./g, '');
    const filePath = path.resolve(UPLOADS_DIR, relPath);
    const uploadsBoundary = UPLOADS_DIR.endsWith(path.sep) ? UPLOADS_DIR : `${UPLOADS_DIR}${path.sep}`;
    if (
      filePath.startsWith(uploadsBoundary) &&
      fs.existsSync(filePath) &&
      fs.statSync(filePath).isFile()
    ) {
      const ext = path.extname(filePath).toLowerCase();
      const mimeMap: Record<string, string> = {
        '.webp': 'image/webp',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
      };
      const mime = mimeMap[ext];
      if (!mime) {
        res.writeHead(403);
        res.end('Forbidden');
        return true;
      }
      res.writeHead(200, {
        'Content-Type': mime,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      });
      if (req.method === 'HEAD') {
        res.end();
      } else {
        fs.createReadStream(filePath).pipe(res);
      }
      return true;
    }
  }

  // Handle compressed product photo uploads from Owner Admin Catalog Manager (Admin-only)
  if (pathname === '/api/upload/image' && req.method === 'POST') {
    if (!verifyAdminBearerToken(req)) {
      sendJson(res, 401, { success: false, error: 'غير مصرح — يرجى تسجيل الدخول كمدير لرفع الصور.' });
      return true;
    }
    try {
      const rawBody = await readRequestBody(req);
      const parsed = JSON.parse(rawBody || '{}');
      const imageData: string = parsed.image || parsed.dataUrl || parsed.base64 || '';
      const prefix: string = parsed.prefix || 'prod';

      if (!imageData || typeof imageData !== 'string') {
        sendJson(res, 400, { success: false, error: 'لم يتم إرسال بيانات الصورة.' });
        return true;
      }

      const normalizedDataUrl = imageData.startsWith('data:image/')
        ? imageData
        : `data:image/webp;base64,${imageData}`;

      const assetUrl = await persistUploadedImage(normalizedDataUrl, prefix);
      if (!assetUrl) {
        sendJson(res, 400, {
          success: false,
          error: 'صيغة الصورة غير مدعومة أو حجمها كبير جداً (الحد الأقصى 700 كيلوبايت، الصيغ: WebP/PNG/JPG).',
        });
        return true;
      }

      sendJson(res, 200, {
        success: true,
        url: assetUrl,
        imageUrl: assetUrl,
      });
      return true;
    } catch {
      sendJson(res, 400, { success: false, error: 'تعذر حفظ الصورة.' });
      return true;
    }
  }

  return false;
}
