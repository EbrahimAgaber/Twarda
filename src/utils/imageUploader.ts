/**
 * Client-side Image Compression Utility (Firestore-Safe, Zero Ephemeral Disk Dependency)
 *
 * Compresses device/camera photos into lightweight WebP/JPEG data URLs strictly bounded
 * beneath Firestore's document field size caps so product photos, delivery proofs, and
 * bank transfer receipts persist permanently across browser refreshes and container restarts.
 */

export async function compressImageFile(
  file: File,
  maxWidth: number = 720,
  maxHeightOrQuality: number = 720,
  qualityParam?: number
): Promise<string> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('يرجى اختيار ملف صورة صالح (JPG, PNG, WebP).');
  }

  let targetMaxWidth = Math.max(32, maxWidth);
  let targetMaxHeight = targetMaxWidth;
  let targetQuality = 0.8;

  if (typeof maxHeightOrQuality === 'number' && maxHeightOrQuality > 0 && maxHeightOrQuality <= 1.0) {
    targetQuality = maxHeightOrQuality;
    targetMaxHeight = targetMaxWidth;
  } else if (typeof maxHeightOrQuality === 'number' && maxHeightOrQuality > 1.0) {
    targetMaxHeight = Math.max(32, maxHeightOrQuality);
    if (typeof qualityParam === 'number' && qualityParam > 0 && qualityParam <= 1.0) {
      targetQuality = qualityParam;
    }
  }

  const isPng = file.type === 'image/png';

  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = (event) => {
      const img = new Image();
      img.onerror = () => reject(new Error('تعذر معالجة الصورة المختارة. يرجى تجربة صورة أخرى.'));
      img.onload = () => {
        try {
          let { width, height } = img;
          if (width <= 0 || height <= 0) {
            reject(new Error('أبعاد الصورة غير صالحة.'));
            return;
          }

          if (width > targetMaxWidth || height > targetMaxHeight) {
            const ratio = Math.min(targetMaxWidth / width, targetMaxHeight / height);
            width = Math.max(16, Math.round(width * ratio));
            height = Math.max(16, Math.round(height * ratio));
          }

          const canvas = document.createElement('canvas');
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            reject(new Error('تعذر تهيئة معالج الصور في المتصفح.'));
            return;
          }

          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';

          if (isPng) {
            ctx.clearRect(0, 0, width, height);
          } else {
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, width, height);
          }

          ctx.drawImage(img, 0, 0, width, height);

          let dataUrl = '';
          dataUrl = canvas.toDataURL('image/webp', targetQuality);
          if (!dataUrl.startsWith('data:image/webp')) {
            dataUrl = isPng
              ? canvas.toDataURL('image/png')
              : canvas.toDataURL('image/jpeg', targetQuality);
          }

          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      };
      img.src = event.target?.result as string;
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Iteratively compresses an image until its data URL length fits safely under `maxChars`
 * for permanent storage inside Firestore documents.
 */
async function compressWithinBudget(
  file: File,
  initialWidth: number,
  initialHeight: number,
  initialQuality: number,
  maxChars: number
): Promise<string> {
  const attempts: Array<{ w: number; h: number; q: number }> = [
    { w: initialWidth, h: initialHeight, q: initialQuality },
    { w: Math.min(initialWidth, 560), h: Math.min(initialHeight, 560), q: Math.min(initialQuality, 0.65) },
    { w: Math.min(initialWidth, 420), h: Math.min(initialHeight, 420), q: 0.55 },
    { w: Math.min(initialWidth, 320), h: Math.min(initialHeight, 320), q: 0.45 },
  ];

  let lastUrl = '';
  for (const step of attempts) {
    lastUrl = await compressImageFile(file, step.w, step.h, step.q);
    if (lastUrl.length <= maxChars) {
      return lastUrl;
    }
  }

  throw new Error('حجم الصورة كبير جداً حتى بعد الضغط. يرجى اختيار صورة أصغر أو لصق رابط صورة مباشر.');
}

/**
 * Compresses product photos and delivery proofs directly into durable Firestore-safe
 * WebP data URLs (never relying on ephemeral container `/public/uploads/` files).
 */
export async function uploadImageToServer(
  file: File,
  options?: { maxWidth?: number; maxHeight?: number; quality?: number; prefix?: string }
): Promise<string> {
  const isDeliveryProof = options?.prefix === 'proof';
  const maxWidth = options?.maxWidth ?? (isDeliveryProof ? 640 : 480);
  const maxHeight = options?.maxHeight ?? (isDeliveryProof ? 640 : 480);
  const quality = options?.quality ?? (isDeliveryProof ? 0.68 : 0.72);
  const maxChars = isDeliveryProof ? 155_000 : 100_000;

  return compressWithinBudget(file, maxWidth, maxHeight, quality, maxChars);
}

/**
 * Compresses a customer bank transfer receipt or driver delivery proof into a lightweight
 * Firestore-safe WebP/JPEG data URL strictly capped under 155,000 characters.
 */
export async function compressImageToUploadDataUrl(
  file: File,
  options?: { maxWidth?: number; maxHeight?: number; quality?: number }
): Promise<string> {
  const maxWidth = Math.min(options?.maxWidth ?? 720, 720);
  const maxHeight = Math.min(options?.maxHeight ?? 720, 720);
  const quality = Math.min(options?.quality ?? 0.68, 0.75);
  return compressWithinBudget(file, maxWidth, maxHeight, quality, 155_000);
}
