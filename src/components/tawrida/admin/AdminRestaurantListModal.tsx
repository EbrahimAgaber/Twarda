import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  ClipboardPaste,
  Search,
  Plus,
  Minus,
  Trash2,
  Save,
  Sparkles,
  CheckCircle2,
  Copy,
  MessageCircle,
  Link2,
} from 'lucide-react';
import type {
  Lang,
  PantryListItem,
  StoreConfig,
  WholesaleProduct,
} from '../../../types/tawrida';
import {
  formatSAR,
  getEffectivePrice,
  normalizeArabicText,
  normalizePhoneKey,
  resolvePublicBaseUrl,
} from '../../../utils/tawridaLogic';
import {
  classifyKitchenTier,
  parseAndMatchQuickList,
} from '../../../utils/kitchenListLogic';
import {
  buildKitchenPantryShareUrl,
  buildKitchenPantryWhatsAppUrl,
  hashPhoneForPantry,
} from '../../../utils/firestoreSanitizers';

export interface RestaurantListTarget {
  restaurantName: string;
  contactPhone: string;
  initialItems: PantryListItem[];
  editablePhone?: boolean;
}

interface AdminRestaurantListModalProps {
  target: RestaurantListTarget | null;
  products: WholesaleProduct[];
  config?: StoreConfig;
  lang: Lang;
  onClose: () => void;
  onSave: (payload: {
    contactPhone: string;
    restaurantName: string;
    items: PantryListItem[];
  }) => Promise<void>;
}

export const AdminRestaurantListModal: React.FC<AdminRestaurantListModalProps> = ({
  target,
  products,
  config,
  lang,
  onClose,
  onSave,
}) => {
  const [restaurantName, setRestaurantName] = useState(target?.restaurantName || '');
  const [contactPhone, setContactPhone] = useState(target?.contactPhone || '');
  const [items, setItems] = useState<PantryListItem[]>(target?.initialItems || []);
  const [pasteText, setPasteText] = useState('');
  const [pasteReport, setPasteReport] = useState<string>('');
  const [catalogSearch, setCatalogSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [pantryHash, setPantryHash] = useState('');
  const [copiedLink, setCopiedLink] = useState(false);

  useEffect(() => {
    let active = true;
    const norm = normalizePhoneKey(contactPhone);
    if (norm.length < 8) {
      setPantryHash('');
      return;
    }
    hashPhoneForPantry(contactPhone)
      .then((h) => {
        if (active) setPantryHash(h);
      })
      .catch(() => {
        if (active) setPantryHash('');
      });
    return () => {
      active = false;
    };
  }, [contactPhone]);

  const pantryShareUrl = useMemo(() => {
    if (!pantryHash) return '';
    const baseUrl = config ? resolvePublicBaseUrl(config) : window.location.origin;
    return buildKitchenPantryShareUrl(baseUrl, pantryHash);
  }, [pantryHash, config]);

  const pantryWhatsAppUrl = useMemo(() => {
    if (!pantryShareUrl) return '';
    return buildKitchenPantryWhatsAppUrl({
      phone: contactPhone,
      restaurantName: restaurantName || contactPhone,
      storeNameAr: config?.storeNameAr,
      storeNameEn: config?.storeNameEn,
      shareUrl: pantryShareUrl,
      lang,
    });
  }, [pantryShareUrl, contactPhone, restaurantName, config, lang]);

  const handleCopyPantryLink = async () => {
    if (!pantryShareUrl) return;
    try {
      await navigator.clipboard.writeText(pantryShareUrl);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore clipboard errors
    }
  };

  const activeProducts = useMemo(() => products.filter((p) => p.active), [products]);
  const productMap = useMemo(() => new Map(products.map((p) => [p.id, p])), [products]);

  const searchResults = useMemo(() => {
    const q = normalizeArabicText(catalogSearch);
    if (!q) return [];
    const tokens = q.split(/\s+/).filter(Boolean);
    const existingIds = new Set(items.map((i) => i.productId));
    return activeProducts
      .filter((p) => {
        if (existingIds.has(p.id)) return false;
        const hay = normalizeArabicText(`${p.nameAr} ${p.nameEn} ${p.sku} ${p.packSpecsAr}`);
        return tokens.every((t) => hay.includes(t));
      })
      .slice(0, 10);
  }, [activeProducts, catalogSearch, items]);

  if (!target) return null;

  const handleImportPaste = () => {
    setErrorMsg('');
    setPasteReport('');
    if (!pasteText.trim()) return;
    const res = parseAndMatchQuickList(pasteText, activeProducts);
    if (res.lines.length === 0) {
      setPasteReport(
        lang === 'ar' ? 'لم يتم العثور على سطور صالحة.' : 'No valid lines found.'
      );
      return;
    }

    const byProd = new Map(items.map((i) => [i.productId, i]));
    let added = 0;
    const unmatchedNames: string[] = [];

    for (const line of res.lines) {
      if (!line.matchedProduct) {
        unmatchedNames.push(line.queryName);
        continue;
      }
      const p = line.matchedProduct;
      const prev = byProd.get(p.id);
      byProd.set(p.id, {
        productId: p.id,
        defaultQty: Math.max(p.moq || 1, line.quantity || prev?.defaultQty || 1),
        orderCount: line.orderCount ?? prev?.orderCount,
        orderFrequencyPercent: line.orderFrequencyPercent ?? prev?.orderFrequencyPercent,
      });
      added += 1;
    }

    setItems(Array.from(byProd.values()));
    setPasteText('');
    setPasteReport(
      lang === 'ar'
        ? `تمت مطابقة وإضافة ${added} صنف.${
            unmatchedNames.length > 0
              ? ` لم تطابق: ${unmatchedNames.slice(0, 5).join('، ')}`
              : ''
          }`
        : `Matched & added ${added} items.${
            unmatchedNames.length > 0
              ? ` Unmatched: ${unmatchedNames.slice(0, 5).join(', ')}`
              : ''
          }`
    );
  };

  const handleAddProduct = (product: WholesaleProduct) => {
    setItems((prev) => {
      if (prev.some((i) => i.productId === product.id)) return prev;
      return [
        ...prev,
        {
          productId: product.id,
          defaultQty: Math.max(1, product.moq || 1),
          orderFrequencyPercent: 70,
        },
      ];
    });
    setCatalogSearch('');
  };

  const handleUpdateItem = (productId: string, patch: Partial<PantryListItem>) => {
    setItems((prev) =>
      prev.map((i) => (i.productId === productId ? { ...i, ...patch } : i))
    );
  };

  const handleRemoveItem = (productId: string) => {
    setItems((prev) => prev.filter((i) => i.productId !== productId));
  };

  const handleSaveSubmit = async () => {
    setErrorMsg('');
    if (normalizePhoneKey(contactPhone).length < 8) {
      setErrorMsg(
        lang === 'ar'
          ? 'يرجى إدخال رقم جوال صحيح للمطعم (8 أرقام على الأقل).'
          : 'Please enter a valid restaurant phone number (at least 8 digits).'
      );
      return;
    }
    setSaving(true);
    try {
      await onSave({
        contactPhone: contactPhone.trim(),
        restaurantName: restaurantName.trim() || contactPhone.trim(),
        items,
      });
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error && err.message
          ? err.message
          : lang === 'ar'
            ? 'تعذر حفظ القائمة.'
            : 'Failed to save list.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0F172A]/60 flex items-end sm:items-center justify-center p-0 sm:p-4 no-print"
      role="dialog"
      aria-modal="true"
      aria-label={lang === 'ar' ? 'إعداد قائمة التوريد السريعة للمطعم' : 'Assign Restaurant Kitchen List'}
      data-testid="admin-restaurant-list-modal"
    >
      <div className="bg-white w-full sm:max-w-3xl rounded-t-2xl sm:rounded-2xl max-h-[92dvh] flex flex-col overflow-hidden border border-slate-200">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#0F2942] text-white flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold truncate">
              {lang === 'ar'
                ? `قائمة التوريد السريعة — ${restaurantName || 'مطعم جديد'}`
                : `Quick Kitchen List — ${restaurantName || 'New Restaurant'}`}
            </h2>
            <p className="text-[11px] text-white/75 truncate">
              {lang === 'ar'
                ? 'تظهر تلقائياً للمطعم بمجرد فتح رابط VIP أو إدخال رقم جواله للطلب في 3 نقرات'
                : 'Appears immediately when this restaurant opens their VIP link or enters their phone'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-white/15 cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {target.editablePhone && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200">
              <label className="block space-y-1 text-xs">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'اسم المطعم *' : 'Restaurant Name *'}
                </span>
                <input
                  type="text"
                  value={restaurantName}
                  onChange={(e) => setRestaurantName(e.target.value)}
                  placeholder={lang === 'ar' ? 'مثال: مطعم النخيل' : 'e.g. Al Nakheel Grill'}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-bold text-slate-700">
                  {lang === 'ar' ? 'رقم جوال المطعم *' : 'Restaurant Phone *'}
                </span>
                <input
                  type="tel"
                  dir="ltr"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="05XXXXXXXX"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm tabular-nums"
                />
              </label>
            </div>
          )}

          {/* Private 1-Tap Chef Reorder Link Bar */}
          {pantryShareUrl && (
            <div
              className="p-3.5 rounded-xl bg-sky-50/70 border border-sky-200 space-y-2"
              data-testid="admin-kitchen-share-link-bar"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-extrabold text-[#0F2942]">
                  <Link2 className="w-4 h-4 text-[#059669]" />
                  <span>
                    {lang === 'ar'
                      ? 'رابط القائمة اليومية الخاص بالمطعم (يُحفظ تلقائياً على جوال الشيف)'
                      : 'Private 1-Tap Kitchen Reorder Link (auto-saved on chef phone)'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleCopyPantryLink}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-xs font-bold cursor-pointer min-h-[34px]"
                    data-testid="admin-copy-pantry-link-btn"
                  >
                    {copiedLink ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#059669]" />
                        <span className="text-[#059669]">
                          {lang === 'ar' ? 'تم النسخ' : 'Copied'}
                        </span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'نسخ الرابط' : 'Copy Link'}</span>
                      </>
                    )}
                  </button>
                  {pantryWhatsAppUrl && (
                    <a
                      href={pantryWhatsAppUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-extrabold min-h-[34px]"
                      data-testid="admin-whatsapp-pantry-link-btn"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      <span>{lang === 'ar' ? 'إرسال للشيف واتساب' : 'WhatsApp Chef'}</span>
                    </a>
                  )}
                </div>
              </div>
              <p className="text-[11px] text-slate-600">
                {lang === 'ar'
                  ? 'احفظ القائمة أولاً ثم أرسل الرابط للشيف ليفتح قائمته اليومية بضغطة واحدة بدون كتابة رقم الجوال.'
                  : 'Save the list first, then send this link so the chef opens their daily sheet in one tap without typing a phone number.'}
              </p>
            </div>
          )}

          {/* Fast Import Box (Supports WhatsApp list OR CSV with order_frequency_percent!) */}
          <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-2.5">
            <div className="flex items-center gap-2 text-xs sm:text-sm font-extrabold text-[#0F2942]">
              <ClipboardPaste className="w-4 h-4 text-[#059669]" />
              <span>
                {lang === 'ar'
                  ? 'لصق سريع من واتساب أو جدول CSV (يدعم order_frequency_percent)'
                  : 'Quick Paste from WhatsApp or CSV (supports order_frequency_percent)'}
              </span>
            </div>
            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'الصق قائمة الواتساب (بصل 2، خيار 3...) أو الصق CSV مباشرة (product_name_ar,in_your_list,in_extracted_list,order_count,order_frequency_percent)...'
                  : 'Paste WhatsApp list or CSV (product_name_ar,in_your_list,in_extracted_list,order_count,order_frequency_percent)...'
              }
              className="w-full p-3 rounded-xl border border-emerald-200 bg-white text-xs sm:text-sm font-medium text-[#0F172A]"
              data-testid="admin-list-paste-textarea"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              {pasteReport ? (
                <span className="inline-flex items-center gap-1 text-xs font-bold text-[#059669]">
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{pasteReport}</span>
                </span>
              ) : (
                <span className="text-[11px] text-slate-600">
                  {lang === 'ar'
                    ? 'يطابق الأسماء تلقائياً مع الكتالوج ويستورد نسب التكرار.'
                    : 'Automatically matches catalog SKUs and imports frequency percentages.'}
                </span>
              )}
              <button
                type="button"
                disabled={!pasteText.trim()}
                onClick={handleImportPaste}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer min-h-[38px]"
                data-testid="admin-list-import-btn"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'مطابقة وإضافة للقائمة' : 'Match & Add'}</span>
              </button>
            </div>
          </div>

          {/* Add Individual Product from Catalog */}
          <div className="space-y-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
              <input
                type="text"
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder={
                  lang === 'ar'
                    ? 'إضافة صنف يدوياً من الكتالوج (ابحث بالاسم أو SKU)...'
                    : 'Add single item from catalog (search by name or SKU)...'
                }
                className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white text-xs sm:text-sm"
              />
            </div>
            {searchResults.length > 0 && (
              <div className="max-h-40 overflow-y-auto divide-y divide-slate-100 border border-slate-200 rounded-xl bg-white">
                {searchResults.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => handleAddProduct(p)}
                    className="w-full px-3 py-2 text-start hover:bg-emerald-50 flex items-center justify-between gap-2 text-xs cursor-pointer"
                  >
                    <span className="font-bold text-[#0F172A] truncate">
                      {lang === 'ar' ? p.nameAr : p.nameEn}
                      <span className="text-slate-400 ms-1.5 font-normal">({p.sku})</span>
                    </span>
                    <span className="inline-flex items-center gap-1 font-bold text-[#059669] shrink-0">
                      <Plus className="w-3.5 h-3.5" />
                      {formatSAR(getEffectivePrice(p, 1), lang)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Assigned Items List */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-extrabold text-[#0F2942]">
              <span>
                {lang === 'ar'
                  ? `الأصناف المحفوظة للمطعم (${items.length})`
                  : `Assigned Pantry Items (${items.length})`}
              </span>
              {items.length > 0 && (
                <button
                  type="button"
                  onClick={() => setItems([])}
                  className="text-rose-600 hover:underline cursor-pointer"
                >
                  {lang === 'ar' ? 'مسح الكل' : 'Clear All'}
                </button>
              )}
            </div>

            {items.length === 0 ? (
              <div className="p-6 rounded-xl border border-dashed border-slate-300 text-center text-xs text-slate-500">
                {lang === 'ar'
                  ? 'لا توجد أصناف بعد. الصق قائمة المطعم أعلاه أو ابحث لإضافة أصناف.'
                  : 'No items yet. Paste the restaurant list above or search the catalog.'}
              </div>
            ) : (
              <div className="space-y-2 max-h-72 overflow-y-auto pe-1">
                {items.map((item) => {
                  const prod = productMap.get(item.productId);
                  if (!prod) return null;
                  const freq = item.orderFrequencyPercent ?? 0;
                  const tier = classifyKitchenTier(freq);
                  return (
                    <div
                      key={item.productId}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-white text-xs"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="font-extrabold text-[#0F172A] truncate">
                          {lang === 'ar' ? prod.nameAr : prod.nameEn}
                        </p>
                        <p className="text-[11px] text-slate-500 tabular-nums">
                          {prod.sku} · {formatSAR(getEffectivePrice(prod, item.defaultQty), lang)} /{' '}
                          {lang === 'ar' ? prod.unitLabelAr : prod.unitLabelEn}
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Frequency Tier Quick Selector */}
                        <select
                          value={freq >= 60 ? 75 : freq >= 25 ? 40 : 15}
                          onChange={(e) =>
                            handleUpdateItem(item.productId, {
                              orderFrequencyPercent: Number(e.target.value),
                            })
                          }
                          className={`px-2 py-1.5 rounded-lg border text-[11px] font-bold cursor-pointer ${
                            tier === 'daily'
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : tier === 'regular'
                                ? 'bg-sky-50 border-sky-200 text-sky-800'
                                : 'bg-slate-50 border-slate-200 text-slate-700'
                          }`}
                          aria-label={lang === 'ar' ? 'تصنيف التكرار' : 'Frequency tier'}
                        >
                          <option value={75}>
                            {lang === 'ar' ? 'يومي (أساسي)' : 'Daily Staple'}
                          </option>
                          <option value={40}>
                            {lang === 'ar' ? 'متكرر' : 'Regular'}
                          </option>
                          <option value={15}>
                            {lang === 'ar' ? 'احتياطي' : 'Occasional'}
                          </option>
                        </select>

                        {/* Default Qty Stepper */}
                        <div className="flex items-center gap-1 bg-[#F8FAFC] border border-slate-200 rounded-lg p-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateItem(item.productId, {
                                defaultQty: Math.max(prod.moq || 1, item.defaultQty - 1),
                              })
                            }
                            className="w-7 h-7 rounded bg-white border border-slate-200 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-3 h-3" />
                          </button>
                          <span className="w-7 text-center font-extrabold tabular-nums">
                            {item.defaultQty}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateItem(item.productId, {
                                defaultQty: Math.min(500, item.defaultQty + 1),
                              })
                            }
                            className="w-7 h-7 rounded bg-[#059669] text-white flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-3 h-3" />
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => handleRemoveItem(item.productId)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label="Remove"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {errorMsg && (
            <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {errorMsg}
            </p>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 bg-white border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-slate-700 hover:bg-slate-50 cursor-pointer min-h-[42px]"
          >
            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleSaveSubmit}
            className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-50 text-white text-xs sm:text-sm font-extrabold cursor-pointer min-h-[42px]"
            data-testid="admin-save-kitchen-list-btn"
          >
            <Save className="w-4 h-4" />
            <span>
              {saving
                ? lang === 'ar'
                  ? 'جاري الحفظ...'
                  : 'Saving...'
                : lang === 'ar'
                  ? 'حفظ قائمة المطعم'
                  : 'Save Kitchen List'}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};
