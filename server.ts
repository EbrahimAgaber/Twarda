import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { IncomingMessage, ServerResponse } from 'http';
import { handleTawridaApiRequest } from './src/server/tawridaServer';

export const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.resolve(process.cwd(), 'public', 'uploads');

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

function readRequestBody(req: IncomingMessage, maxBytes = 15 * 1024 * 1024): Promise<string> {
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

function persistBase64ImageToDisk(dataUrl: string, prefix = 'prod'): string {
  if (!dataUrl || typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }

  ensureStorageDirectories();

  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    return dataUrl;
  }

  const rawMimeSubtype = match[1].toLowerCase();
  const base64Payload = match[2];
  const buffer = Buffer.from(base64Payload, 'base64');

  let ext = 'webp';
  if (rawMimeSubtype.includes('png')) ext = 'png';
  else if (rawMimeSubtype.includes('jpeg') || rawMimeSubtype.includes('jpg')) ext = 'jpg';
  else if (rawMimeSubtype.includes('gif')) ext = 'gif';
  else if (rawMimeSubtype.includes('svg')) ext = 'svg';
  else if (rawMimeSubtype.includes('webp')) ext = 'webp';

  const hash = crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16);
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '') || 'img';
  const filename = `${safePrefix}_${hash}.${ext}`;
  const fullPath = path.join(UPLOADS_DIR, filename);

  if (!fs.existsSync(fullPath)) {
    fs.writeFileSync(fullPath, buffer);
  }

  return `/uploads/${filename}`;
}

/**
 * Standalone Tawrida HTTP middleware for Vite dev/preview server.
 * Handles /api/tawrida/*, /api/upload/image, and static /uploads/* product images.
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

  // Serve uploaded product images statically from /public/uploads/*
  if (pathname.startsWith('/uploads/') && (req.method === 'GET' || req.method === 'HEAD')) {
    ensureStorageDirectories();
    const relPath = pathname.replace(/^\/uploads\/+/, '').replace(/\.\./g, '');
    const filePath = path.resolve(UPLOADS_DIR, relPath);
    if (
      filePath.startsWith(UPLOADS_DIR) &&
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
        '.svg': 'image/svg+xml',
      };
      res.writeHead(200, {
        'Content-Type': mimeMap[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      fs.createReadStream(filePath).pipe(res);
      return true;
    }
  }

  // Handle compressed product photo uploads from Owner Admin Catalog Manager
  if (pathname === '/api/upload/image' && req.method === 'POST') {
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

      const assetUrl = persistBase64ImageToDisk(normalizedDataUrl, prefix);
      sendJson(res, 200, {
        success: true,
        url: assetUrl,
        imageUrl: assetUrl,
      });
      return true;
    } catch (err) {
      sendJson(res, 400, {
        success: false,
        error: err instanceof Error ? err.message : 'تعذر حفظ الصورة على الخادم.',
      });
      return true;
    }
  }

  return false;
}
