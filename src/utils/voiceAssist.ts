import type { WholesaleProduct } from '../types/tawrida';
import { getShopperLangMeta, type ShopperLang } from './shopperI18n';
import { getLocalizedProductName, getLocalizedUnitLabel } from './productI18n';

interface SpeechRecognitionResultLike {
  readonly isFinal: boolean;
  readonly [index: number]: { readonly transcript: string };
}

interface SpeechRecognitionEventLike {
  readonly results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  readonly error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance !== 'undefined'
  );
}

export function startVoiceSearch(
  lang: ShopperLang,
  callbacks: {
    onResult: (transcript: string, isFinal: boolean) => void;
    onError?: (errorCode: string) => void;
    onEnd?: () => void;
  }
): () => void {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    callbacks.onError?.('unsupported');
    callbacks.onEnd?.();
    return () => {};
  }

  let stopped = false;
  const recognition = new Ctor();
  const meta = getShopperLangMeta(lang);
  recognition.lang = meta.speechLocale;
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event: SpeechRecognitionEventLike) => {
    if (stopped) return;
    let combined = '';
    let isFinal = false;
    for (let i = 0; i < event.results.length; i += 1) {
      const result = event.results[i];
      if (result?.[0]?.transcript) {
        combined += result[0].transcript;
      }
      if (result?.isFinal) isFinal = true;
    }
    const cleaned = combined.trim();
    if (cleaned) {
      callbacks.onResult(cleaned, isFinal);
    }
  };

  recognition.onerror = (event: SpeechRecognitionErrorEventLike) => {
    if (stopped) return;
    callbacks.onError?.(event.error || 'unknown');
  };

  recognition.onend = () => {
    if (stopped) return;
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.('start_failed');
    callbacks.onEnd?.();
    return () => {};
  }

  return () => {
    stopped = true;
    try {
      recognition.abort();
    } catch {
      // ignore abort errors
    }
  };
}

export function stopSpeaking(): void {
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // ignore
  }
}

export function speakText(text: string, lang: ShopperLang): void {
  if (!isSpeechSynthesisSupported()) return;
  const clean = text.trim();
  if (!clean) return;
  try {
    const synth = window.speechSynthesis;
    const meta = getShopperLangMeta(lang);
    synth.cancel();
    const utterance = new window.SpeechSynthesisUtterance(clean);
    utterance.lang = meta.speechLocale;
    utterance.rate = 0.92;
    utterance.pitch = 1.0;

    const voices = synth.getVoices?.() || [];
    const targetLower = meta.speechLocale.toLowerCase();
    const preferred =
      voices.find((v) => v.lang.toLowerCase() === targetLower) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(meta.voicePrefix));
    if (preferred) {
      utterance.voice = preferred;
    }
    synth.speak(utterance);
  } catch {
    // ignore speech errors on restricted browsers
  }
}

function formatSpokenPrice(amount: number): string {
  if (!Number.isFinite(amount)) return '0';
  return Number.isInteger(amount) ? String(amount) : amount.toFixed(2);
}

export function formatSpokenProduct(
  product: Pick<WholesaleProduct, 'nameAr' | 'nameEn' | 'unitLabelAr' | 'unitLabelEn' | 'inStock' | 'stockQuantity'> &
    Partial<Pick<WholesaleProduct, 'unit'>>,
  effectivePrice: number,
  lang: ShopperLang
): string {
  const name = getLocalizedProductName(product, lang);
  const unit = getLocalizedUnitLabel(
    {
      unit: product.unit || 'pack',
      unitLabelAr: product.unitLabelAr,
      unitLabelEn: product.unitLabelEn,
    },
    lang
  );
  const priceText = formatSpokenPrice(effectivePrice);
  const outOfStock = !product.inStock || product.stockQuantity <= 0;

  if (lang === 'ar') {
    return outOfStock ? `${name}، غير متوفر حالياً` : `${name}، السعر ${priceText} ريال لكل ${unit}`;
  }
  if (lang === 'ur') {
    return outOfStock ? `${name}، ابھی دستیاب نہیں` : `${name}، قیمت ${priceText} ریال`;
  }
  if (lang === 'hi') {
    return outOfStock ? `${name}, अभी उपलब्ध नहीं` : `${name}, कीमत ${priceText} रियाल`;
  }
  if (lang === 'bn') {
    return outOfStock ? `${name}, এখন স্টকে নেই` : `${name}, দাম ${priceText} রিয়াল`;
  }
  return outOfStock
    ? `${name}, currently out of stock`
    : `${name}, ${priceText} riyals per ${unit}`;
}

export function formatSpokenTotal(total: number, itemCount: number, lang: ShopperLang): string {
  const priceText = formatSpokenPrice(total);
  if (lang === 'ar') {
    return itemCount > 0
      ? `في السلة ${itemCount} وحدة، الإجمالي ${priceText} ريال`
      : `الإجمالي ${priceText} ريال`;
  }
  if (lang === 'ur') {
    return itemCount > 0
      ? `ٹوکری میں ${itemCount} چیزیں، کل ${priceText} ریال`
      : `کل ${priceText} ریال`;
  }
  if (lang === 'hi') {
    return itemCount > 0
      ? `कार्ट में ${itemCount} सामान, कुल ${priceText} रियाल`
      : `कुल ${priceText} रियाल`;
  }
  if (lang === 'bn') {
    return itemCount > 0
      ? `কার্টে ${itemCount}টি পণ্য, মোট ${priceText} রিয়াল`
      : `মোট ${priceText} রিয়াল`;
  }
  return itemCount > 0
    ? `${itemCount} units in cart, total ${priceText} riyals`
    : `Total ${priceText} riyals`;
}

export function formatSpokenOrderSuccess(
  orderNumber: string,
  grandTotal: number,
  lang: ShopperLang
): string {
  const priceText = formatSpokenPrice(grandTotal);
  if (lang === 'ar') {
    return `تم استلام طلبك رقم ${orderNumber} بنجاح، الإجمالي ${priceText} ريال. اضغط الزر الأخضر لإرسال التأكيد عبر واتساب.`;
  }
  if (lang === 'ur') {
    return `آپ کا آرڈر نمبر ${orderNumber} موصول ہوا۔ کل رقم ${priceText} ریال۔`;
  }
  if (lang === 'hi') {
    return `आपका ऑर्डर नंबर ${orderNumber} पक्का हो गया। कुल रकम ${priceText} रियाल।`;
  }
  if (lang === 'bn') {
    return `আপনার অর্ডার নম্বর ${orderNumber} নিশ্চিত হয়েছে। মোট ${priceText} রিয়াল।`;
  }
  return `Order ${orderNumber} confirmed. Total is ${priceText} riyals. Tap the green button to confirm on WhatsApp.`;
}
