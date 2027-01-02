import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Download,
  Upload,
  Check,
  Trash2,
  Edit3,
  ChevronLeft,
  ChevronRight,
  X,
  ImagePlus,
  FileSpreadsheet,
  PackagePlus,
  Loader2,
  Tags,
  Layers,
  Copy,
  AlertTriangle,
  RotateCcw,
  Zap,
  Percent,
  ImageOff,
  CloudUpload,
} from 'lucide-react';
import { BUNDLED_PLASTICS_ADMIN_PRODUCTS } from '../../../data/plasticsCatalog';
import {
  WHOLESALE_UNITS,
  type BulkPriceTier,
  type CatalogCategory,
  type Lang,
  type ProductCategory,
  type StoreConfig,
  type WholesaleProduct,
  type WholesaleUnit,
} from '../../../types/tawrida';
import {
  CATALOG_PAGE_SIZE,
  calculateProfitMargin,
  exportTawridaCatalogCsv,
  findDuplicateProducts,
  formatSAR,
  getAllCategories,
  getCategoryLabel,
  getEffectivePrice,
  indexWholesaleProducts,
  isMissingProductImageUrl,
  normalizeArabicDigits,
  normalizeArabicText,
  paginateItems,
  parseTawridaCatalogCsv,
  sanitizeBulkTiers,
  slugifyCategoryId,
  computeBulkPriceChanges,
  type BulkPriceRounding,
} from '../../../utils/tawridaLogic';
import { uploadImageToServer } from '../../../utils/imageUploader';
import { QuickStartOnboardingCard } from './QuickStartOnboardingCard';

function parseLocalizedNumber(raw: string): number {
  const normalized = normalizeArabicDigits(raw)
    .replace(/[٫,]/g, '.')
    .replace(/[^\d.-]/g, '')
    .trim();
  if (!normalized) return Number.NaN;
  return Number(normalized);
}

interface AdminCatalogTabProps {
  products: WholesaleProduct[];
  config: StoreConfig;
  lang: Lang;
  onSaveProduct: (product: WholesaleProduct) => Promise<void>;
  onBulkImport: (products: WholesaleProduct[], mode?: 'merge' | 'replace') => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onBulkDeleteProducts?: (productIds: string[]) => Promise<void>;
  onSaveConfig: (nextConfig: StoreConfig) => Promise<void>;
  onOpenSettings?: () => void;
  onOpenQrPoster?: () => void;
}

const DEFAULT_IMAGE_BY_CATEGORY: Record<string, string> = {
  disposables: '/images/catalog/takeaway-packaging.jpg',
  cleaning: '/images/catalog/cleaning-supplies.jpg',
  produce: '/images/catalog/fresh-vegetables.jpg',
};

const QUICK_GALLERY_PRESETS = [
  { url: '/images/catalog/takeaway-packaging.jpg', ar: 'تغليف وعلب', en: 'Packaging' },
  { url: '/images/catalog/cutlery-napkins.jpg', ar: 'ملاعق ومناديل', en: 'Cutlery' },
  { url: '/images/catalog/garbage-bags.jpg', ar: 'أكياس نفايات', en: 'Garbage Bags' },
  { url: '/images/catalog/cleaning-supplies.jpg', ar: 'منظفات', en: 'Cleaning' },
  { url: '/images/catalog/fresh-vegetables.jpg', ar: 'خضار طازجة', en: 'Vegetables' },
  { url: '/images/catalog/fresh-greens-lemons.jpg', ar: 'ورقيات وليمون', en: 'Greens & Citrus' },
];

const BUILTIN_CATEGORY_IDS = new Set(['disposables', 'cleaning', 'produce']);

export const AdminCatalogTab: React.FC<AdminCatalogTabProps> = ({
  products,
  config,
  lang,
  onSaveProduct,
  onBulkImport,
  onDeleteProduct,
  onBulkDeleteProducts,
  onSaveConfig,
  onOpenSettings,
  onOpenQrPoster,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ProductCategory | 'all'>('all');
  const [onlyDuplicates, setOnlyDuplicates] = useState(false);
  const [marketMode, setMarketMode] = useState(false);
  const [marketFilter, setMarketFilter] = useState<'all' | 'out' | 'dirty'>('all');
  const [page, setPage] = useState(1);
  const [inlineEdits, setInlineEdits] = useState<Record<string, { price: string; stock: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savingAllInline, setSavingAllInline] = useState(false);
  const [savingModal, setSavingModal] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [editingProduct, setEditingProduct] = useState<WholesaleProduct | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [importingCsv, setImportingCsv] = useState(false);
  const [csvError, setCsvError] = useState('');
  const [pendingCsvImport, setPendingCsvImport] = useState<{
    fileName: string;
    items: WholesaleProduct[];
  } | null>(null);
  const [csvImportMode, setCsvImportMode] = useState<'merge' | 'replace'>('merge');
  const [syncingPlastics, setSyncingPlastics] = useState(false);
  const [actionError, setActionError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Custom Categories Manager panel state
  const [showCategoriesPanel, setShowCategoriesPanel] = useState(false);
  const [newCatAr, setNewCatAr] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);

  // Bulk percentage price updater panel state
  const [showBulkPricePanel, setShowBulkPricePanel] = useState(false);
  const [bulkPriceCategory, setBulkPriceCategory] = useState<string>('all');
  const [bulkPricePercent, setBulkPricePercent] = useState<string>('5');
  const [bulkPriceRounding, setBulkPriceRounding] = useState<BulkPriceRounding>('integer');

  // Broken & missing photo finder state
  const [showPhotoFinderPanel, setShowPhotoFinderPanel] = useState(false);
  const [brokenImageIds, setBrokenImageIds] = useState<Set<string>>(() => new Set());
  const [scanningPhotos, setScanningPhotos] = useState(false);
  const [photoScanProgress, setPhotoScanProgress] = useState<{ done: number; total: number } | null>(
    null
  );
  const [photoDraftUrls, setPhotoDraftUrls] = useState<Record<string, string>>({});
  const [photoSavingId, setPhotoSavingId] = useState<string | null>(null);
  const quickPhotoInputRef = useRef<HTMLInputElement | null>(null);
  const quickPhotoTargetRef = useRef<WholesaleProduct | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Prune stale selections when products change
  useEffect(() => {
    const validIds = new Set(products.map((p) => p.id));
    setSelectedIds((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const id of prev) {
        if (validIds.has(id)) {
          next.add(id);
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [products]);

  const allCategories = useMemo(() => getAllCategories(config), [config]);
  const indexed = useMemo(() => indexWholesaleProducts(products), [products]);

  const duplicateInfo = useMemo(() => {
    const report = findDuplicateProducts(products);
    const groupRankById = new Map<string, number>();
    let rank = 0;
    for (const group of report.groups) {
      for (const item of group.all) {
        if (!groupRankById.has(item.id)) {
          groupRankById.set(item.id, rank++);
        }
      }
    }
    return {
      duplicateProductIds: report.allDuplicateMemberIds,
      extraDuplicateIds: report.extraDuplicateIds,
      groupRankById,
      groupCount: report.groups.length,
    };
  }, [products]);

  // Reset duplicates filter automatically once all duplicates are cleaned up
  useEffect(() => {
    if (onlyDuplicates && duplicateInfo.extraDuplicateIds.length === 0) {
      setOnlyDuplicates(false);
    }
  }, [onlyDuplicates, duplicateInfo.extraDuplicateIds.length]);

  const filtered = useMemo(() => {
    const q = normalizeArabicText(search);
    const list = indexed.filter((p) => {
      if (onlyDuplicates && !duplicateInfo.duplicateProductIds.has(p.id)) return false;
      if (category !== 'all' && p.category !== category) return false;
      if (marketMode) {
        const isOut = !p.inStock || p.stockQuantity <= 0;
        if (marketFilter === 'out' && !isOut) return false;
        if (marketFilter === 'dirty') {
          const draft = inlineEdits[p.id];
          const isDirty =
            Boolean(draft) &&
            (draft.price !== String(p.price) || draft.stock !== String(p.stockQuantity));
          if (!isDirty) return false;
        }
      }
      if (!q) return true;
      return (
        p._searchIndex.includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
    if (onlyDuplicates) {
      return [...list].sort((a, b) => {
        const ra = duplicateInfo.groupRankById.get(a.id) ?? 999999;
        const rb = duplicateInfo.groupRankById.get(b.id) ?? 999999;
        return ra - rb;
      });
    }
    return list;
  }, [indexed, search, category, onlyDuplicates, duplicateInfo, marketMode, marketFilter, inlineEdits]);

  const outOfStockCount = useMemo(
    () => products.filter((p) => !p.inStock || p.stockQuantity <= 0).length,
    [products]
  );

  const photoIssueProducts = useMemo(
    () =>
      products.filter(
        (p) => isMissingProductImageUrl(p.imageUrl) || brokenImageIds.has(p.id)
      ),
    [products, brokenImageIds]
  );

  const markBrokenImage = (productId: string) => {
    setBrokenImageIds((prev) => {
      if (prev.has(productId)) return prev;
      const next = new Set(prev);
      next.add(productId);
      return next;
    });
  };

  const clearBrokenImage = (productId: string) => {
    setBrokenImageIds((prev) => {
      if (!prev.has(productId)) return prev;
      const next = new Set(prev);
      next.delete(productId);
      return next;
    });
  };

  const handleScanLivePhotos = async () => {
    const candidates = products.filter((p) => !isMissingProductImageUrl(p.imageUrl));
    setScanningPhotos(true);
    setPhotoScanProgress({ done: 0, total: candidates.length });
    const nextBroken = new Set<string>();
    const probeOne = (prod: WholesaleProduct) =>
      new Promise<void>((resolve) => {
        const img = new Image();
        let settled = false;
        const finish = (ok: boolean) => {
          if (settled) return;
          settled = true;
          window.clearTimeout(timer);
          if (!ok) nextBroken.add(prod.id);
          resolve();
        };
        const timer = window.setTimeout(() => finish(false), 6000);
        img.onload = () => finish(true);
        img.onerror = () => finish(false);
        img.src = prod.imageUrl;
      });

    let done = 0;
    const chunkSize = 8;
    for (let i = 0; i < candidates.length; i += chunkSize) {
      const slice = candidates.slice(i, i + chunkSize);
      await Promise.all(
        slice.map(async (item) => {
          await probeOne(item);
          done += 1;
          setPhotoScanProgress({ done, total: candidates.length });
        })
      );
    }
    setBrokenImageIds(nextBroken);
    setScanningPhotos(false);
    const totalIssues =
      products.filter((p) => isMissingProductImageUrl(p.imageUrl) || nextBroken.has(p.id)).length;
    flashMessage(
      totalIssues === 0
        ? lang === 'ar'
          ? 'جميع صور الكتالوج تعمل بنجاح.'
          : 'All catalog photos loaded successfully.'
        : lang === 'ar'
          ? `تم العثور على ${totalIssues} منتج بصورة مفقودة أو معطلة.`
          : `Found ${totalIssues} product(s) with missing or broken photos.`
    );
  };

  const handleQuickReplacePhoto = async (product: WholesaleProduct, nextUrl: string) => {
    const cleanUrl = nextUrl.trim();
    if (!cleanUrl) return;
    setPhotoSavingId(product.id);
    setActionError('');
    try {
      await onSaveProduct({
        ...product,
        imageUrl: cleanUrl,
        updatedAt: new Date().toISOString(),
      });
      clearBrokenImage(product.id);
      setPhotoDraftUrls((prev) => {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      flashMessage(
        lang === 'ar'
          ? `تم تحديث صورة "${product.nameAr}"`
          : `Updated photo for "${product.nameEn || product.nameAr}"`
      );
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر تحديث الصورة.'
            : 'Could not update photo.'
      );
    } finally {
      setPhotoSavingId(null);
    }
  };

  const handleQuickPhotoUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    const target = quickPhotoTargetRef.current;
    if (!file || !target) return;
    setPhotoSavingId(target.id);
    setActionError('');
    try {
      const uploadedUrl = await uploadImageToServer(file, {
        prefix: target.sku || target.id,
      });
      await handleQuickReplacePhoto(target, uploadedUrl);
    } catch (err) {
      setActionError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر رفع الصورة الجديدة.'
            : 'Failed to upload replacement photo.'
      );
      setPhotoSavingId(null);
    } finally {
      quickPhotoTargetRef.current = null;
    }
  };

  const paginated = useMemo(
    () => paginateItems(filtered, page, marketMode ? 60 : CATALOG_PAGE_SIZE),
    [filtered, page, marketMode]
  );

  // Keep page clamped when items are deleted
  useEffect(() => {
    if (page > paginated.totalPages) {
      setPage(Math.max(1, paginated.totalPages));
    }
  }, [page, paginated.totalPages]);

  const flashMessage = (msg: string) => {
    setFeedback(msg);
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback('');
      feedbackTimerRef.current = null;
    }, 3200);
  };

  const formatErrorMessage = (err: unknown, fallbackAr: string, fallbackEn: string) => {
    if (err instanceof Error && err.message.trim()) return err.message;
    return lang === 'ar' ? fallbackAr : fallbackEn;
  };

  const isProductDirty = (product: WholesaleProduct): boolean => {
    const draft = inlineEdits[product.id];
    if (!draft) return false;
    return (
      draft.price !== String(product.price) ||
      draft.stock !== String(product.stockQuantity)
    );
  };

  const dirtyProducts = useMemo(
    () => products.filter((p) => isProductDirty(p)),
    [products, inlineEdits]
  );

  const bulkPriceChanges = useMemo(() => {
    const pct = parseLocalizedNumber(bulkPricePercent);
    if (!Number.isFinite(pct) || pct === 0) return [];
    return computeBulkPriceChanges(products, {
      category: bulkPriceCategory,
      percentDelta: pct,
      rounding: bulkPriceRounding,
    });
  }, [products, bulkPriceCategory, bulkPricePercent, bulkPriceRounding]);

  const handleApplyBulkPriceDraft = () => {
    if (bulkPriceChanges.length === 0) return;
    const prodById = new Map(products.map((p) => [p.id, p]));
    setInlineEdits((prev) => {
      const next = { ...prev };
      for (const change of bulkPriceChanges) {
        const prod = prodById.get(change.productId);
        if (!prod) continue;
        next[change.productId] = {
          price: String(change.newPrice),
          stock: prev[change.productId]?.stock ?? String(prod.stockQuantity),
        };
      }
      return next;
    });
    setShowBulkPricePanel(false);
    setCategory(bulkPriceCategory);
    setPage(1);
    flashMessage(
      lang === 'ar'
        ? `تم تطبيق التعديل على ${bulkPriceChanges.length} صنف كمسودة — اضغط "حفظ كل التعديلات" للاعتماد`
        : `Applied to ${bulkPriceChanges.length} SKU(s) as draft — tap "Save All" to publish`
    );
  };

  const toggleSelectProduct = (productId: string) => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) {
        next.delete(productId);
      } else {
        next.add(productId);
      }
      return next;
    });
  };

  const allPageSelected =
    paginated.pageItems.length > 0 &&
    paginated.pageItems.every((p) => selectedIds.has(p.id));

  const toggleSelectPage = () => {
    setConfirmBulkDelete(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const p of paginated.pageItems) next.delete(p.id);
      } else {
        for (const p of paginated.pageItems) next.add(p.id);
      }
      return next;
    });
  };

  const handleSelectExtraDuplicates = () => {
    if (duplicateInfo.extraDuplicateIds.length === 0) return;
    setSelectedIds(new Set(duplicateInfo.extraDuplicateIds));
    setOnlyDuplicates(true);
    setCategory('all');
    setSearch('');
    setPage(1);
    setConfirmBulkDelete(false);
    flashMessage(
      lang === 'ar'
        ? `تم تحديد ${duplicateInfo.extraDuplicateIds.length} نسخة مكررة (مع الإبقاء على نسخة واحدة من كل صنف)`
        : `Selected ${duplicateInfo.extraDuplicateIds.length} extra duplicate(s), keeping 1 copy of each`
    );
  };

  const handleBulkDeleteConfirmed = async () => {
    const ids = Array.from(selectedIds);
    if (ids.length === 0) return;
    setActionError('');
    setBulkDeleting(true);
    try {
      if (onBulkDeleteProducts) {
        await onBulkDeleteProducts(ids);
      } else {
        for (const id of ids) {
          await onDeleteProduct(id);
        }
      }
      setSelectedIds(new Set());
      setConfirmBulkDelete(false);
      setInlineEdits((prev) => {
        const copy = { ...prev };
        for (const id of ids) delete copy[id];
        return copy;
      });
      flashMessage(
        lang === 'ar'
          ? `تم حذف ${ids.length} صنف بنجاح`
          : `Deleted ${ids.length} item(s)`
      );
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر حذف الأصناف المحددة. يرجى التحقق من الاتصال والمحاولة مجدداً.',
          'Failed to delete selected items. Please check your connection and try again.'
        )
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  const handleSingleDelete = async (product: WholesaleProduct) => {
    setActionError('');
    setDeletingId(product.id);
    try {
      await onDeleteProduct(product.id);
      setConfirmDeleteId(null);
      setInlineEdits((prev) => {
        if (!prev[product.id]) return prev;
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      flashMessage(
        lang === 'ar' ? `تم حذف ${product.nameAr}` : `Deleted ${product.nameEn}`
      );
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر حذف الصنف. يرجى المحاولة مجدداً.',
          'Failed to delete product. Please try again.'
        )
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleAddCustomCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    const ar = newCatAr.trim();
    const en = (newCatEn.trim() || ar).trim();
    if (!ar) return;
    const id = slugifyCategoryId(en || ar);
    if (allCategories.some((c) => c.id === id)) {
      flashMessage(lang === 'ar' ? 'هذا القسم موجود بالفعل' : 'Category already exists');
      return;
    }
    setActionError('');
    setSavingCategory(true);
    try {
      const nextCustom: CatalogCategory[] = [
        ...(config.customCategories || []),
        { id, ar, en },
      ];
      await onSaveConfig({ ...config, customCategories: nextCustom });
      setNewCatAr('');
      setNewCatEn('');
      flashMessage(
        lang === 'ar' ? `تمت إضافة قسم "${ar}" بنجاح` : `Added category "${en}"`
      );
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر حفظ القسم الجديد.',
          'Failed to add custom category.'
        )
      );
    } finally {
      setSavingCategory(false);
    }
  };

  const handleRemoveCustomCategory = async (catId: string) => {
    if (BUILTIN_CATEGORY_IDS.has(catId)) return;
    setActionError('');
    setSavingCategory(true);
    try {
      const nextCustom = (config.customCategories || []).filter((c) => c.id !== catId);
      await onSaveConfig({ ...config, customCategories: nextCustom });
      if (category === catId) setCategory('all');
      flashMessage(lang === 'ar' ? 'تم حذف القسم المخصص' : 'Removed custom category');
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر حذف القسم المخصص.',
          'Failed to remove custom category.'
        )
      );
    } finally {
      setSavingCategory(false);
    }
  };

  const handleQuickSave = async (product: WholesaleProduct) => {
    const draft = inlineEdits[product.id];
    if (!draft) return;
    const parsedPrice = parseLocalizedNumber(draft.price);
    const nextPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0.5 ? Math.round(parsedPrice * 100) / 100 : product.price;
    const parsedStock = parseLocalizedNumber(draft.stock);
    const nextStock = Number.isFinite(parsedStock) && parsedStock >= 0 ? Math.floor(parsedStock) : product.stockQuantity;
    setActionError('');
    setSavingId(product.id);
    try {
      await onSaveProduct({
        ...product,
        price: nextPrice,
        stockQuantity: nextStock,
        inStock: nextStock > 0,
        updatedAt: new Date().toISOString(),
      });
      setInlineEdits((prev) => {
        const copy = { ...prev };
        delete copy[product.id];
        return copy;
      });
      flashMessage(lang === 'ar' ? `تم تحديث ${product.nameAr}` : `Updated ${product.nameEn}`);
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          `تعذر حفظ التعديل على "${product.nameAr}".`,
          `Failed to save changes for "${product.nameEn}".`
        )
      );
    } finally {
      setSavingId(null);
    }
  };

  const handleSaveAllInline = async () => {
    if (dirtyProducts.length === 0) return;
    setActionError('');
    setSavingAllInline(true);
    let savedCount = 0;
    try {
      for (const product of dirtyProducts) {
        const draft = inlineEdits[product.id];
        if (!draft) continue;
        const parsedPrice = parseLocalizedNumber(draft.price);
        const nextPrice = Number.isFinite(parsedPrice) && parsedPrice >= 0.5 ? Math.round(parsedPrice * 100) / 100 : product.price;
        const parsedStock = parseLocalizedNumber(draft.stock);
        const nextStock = Number.isFinite(parsedStock) && parsedStock >= 0 ? Math.floor(parsedStock) : product.stockQuantity;
        await onSaveProduct({
          ...product,
          price: nextPrice,
          stockQuantity: nextStock,
          inStock: nextStock > 0,
          updatedAt: new Date().toISOString(),
        });
        savedCount += 1;
        setInlineEdits((prev) => {
          const copy = { ...prev };
          delete copy[product.id];
          return copy;
        });
      }
      flashMessage(
        lang === 'ar'
          ? `تم حفظ ${savedCount} تعديلات بنجاح`
          : `Saved ${savedCount} item(s)`
      );
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر حفظ بعض التعديلات. يرجى المحاولة مجدداً.',
          'Failed to save some changes. Please try again.'
        )
      );
    } finally {
      setSavingAllInline(false);
    }
  };

  const handleDiscardInline = (productId: string) => {
    setInlineEdits((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const handleToggleFlag = async (product: WholesaleProduct, field: 'active' | 'inStock') => {
    setActionError('');
    setSavingId(product.id);
    try {
      const nextVal = !product[field];
      const nextStock =
        field === 'inStock' && nextVal && product.stockQuantity <= 0
          ? Math.max(1, product.moq || 1)
          : product.stockQuantity;
      await onSaveProduct({
        ...product,
        [field]: nextVal,
        stockQuantity: nextStock,
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر تحديث حالة الصنف.',
          'Failed to update product status.'
        )
      );
    } finally {
      setSavingId(null);
    }
  };

  const triggerDownload = async (content: string, filename: string) => {
    setCsvError('');
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });

    // On iOS Safari / standalone PWA, native share sheet lets the user immediately Save to Files / AirDrop / WhatsApp
    try {
      const isTouchDevice =
        typeof navigator !== 'undefined' &&
        (/iPad|iPhone|iPod/i.test(navigator.userAgent) ||
          (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
      if (isTouchDevice && typeof File !== 'undefined' && typeof navigator.share === 'function') {
        const file = new File([blob], filename, { type: 'text/csv;charset=utf-8' });
        if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: filename });
          flashMessage(
            lang === 'ar' ? `تم تجهيز الملف ${filename}` : `Shared ${filename}`
          );
          return;
        }
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      // Fall through to standard anchor download
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    // Delay revocation so Safari / mobile WebKit can start the download
    window.setTimeout(() => URL.revokeObjectURL(url), 15_000);
    flashMessage(
      lang === 'ar' ? `تم تحميل ${filename}` : `Downloaded ${filename}`
    );
  };

  const handleExportCsv = () => {
    void triggerDownload(exportTawridaCatalogCsv(products), 'tawrida-catalog.csv');
  };

  const handleDownloadTemplate = () => {
    const template =
      '\uFEFF' +
      [
        'sku,name_ar,name_en,category,unit,pack_specs_ar,pack_specs_en,price,sale_price,cost_price,bulk_tiers,moq,stock,active,image_url',
        'TW-DSP-001,علب وجبات كرافت وسط,Kraft Takeaway Boxes Medium,disposables,carton,300 علبة / كرتون,300 pcs / carton,165,148,120,5:140|10:132,1,50,yes,/images/catalog/takeaway-packaging.jpg',
        'TW-CLN-001,صابون صحون مركز 4×5 لتر,Dish Soap 4x5L,cleaning,carton,4 جوالين × 5 لتر,4 x 5L jugs,80,,58,5:74,1,40,yes,/images/catalog/cleaning-supplies.jpg',
        'TW-PRD-001,طماطم بلدي طازج صندوق 7 كجم,Fresh Local Tomatoes 7kg,produce,crate,صندوق 7 كجم,7kg crate,32,,24,,1,60,yes,/images/catalog/fresh-vegetables.jpg',
      ].join('\r\n');
    void triggerDownload(template, 'tawrida-import-template.csv');
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvError('');
    try {
      const text = await file.text();
      const parsed = parseTawridaCatalogCsv(text, {
        defaultCategory: category !== 'all' ? category : 'disposables',
      });

      if (parsed.length === 0) {
        setCsvError(
          lang === 'ar'
            ? 'تعذر قراءة أي أصناف صالحة من ملف CSV. تأكد أن الصف الأول يحتوي على عناوين الأعمدة مثل (Product_Name / name_ar) و(Price).'
            : 'No valid products found in CSV. Ensure the header row includes name columns (Product_Name / name_ar) and Price.'
        );
        return;
      }

      setCsvImportMode('merge');
      setPendingCsvImport({ fileName: file.name, items: parsed });
    } catch (err) {
      setCsvError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'حدث خطأ أثناء قراءة ملف CSV. يرجى المحاولة مجدداً.'
            : 'Failed to read CSV file. Please try again.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleConfirmCsvImport = async () => {
    if (!pendingCsvImport) return;
    setCsvError('');
    setImportingCsv(true);
    try {
      const { items } = pendingCsvImport;
      await onBulkImport(items, csvImportMode);
      setPendingCsvImport(null);
      setSelectedIds(new Set());
      setPage(1);
      flashMessage(
        csvImportMode === 'replace'
          ? lang === 'ar'
            ? `تم استبدال الكتالوج بالكامل بـ ${items.length} صنف جديد`
            : `Replaced catalog with ${items.length} items`
          : lang === 'ar'
            ? `تم دمج ${items.length} صنف مع الكتالوج وحفظها بنجاح`
            : `Merged & synced ${items.length} items`
      );
    } catch (err) {
      setCsvError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'حدث خطأ أثناء استيراد ملف CSV. يرجى المحاولة مجدداً.'
            : 'Failed to import CSV file. Please try again.'
      );
    } finally {
      setImportingCsv(false);
    }
  };

  const handleSyncPlasticsCatalog = async () => {
    setActionError('');
    setSyncingPlastics(true);
    try {
      await onBulkImport(BUNDLED_PLASTICS_ADMIN_PRODUCTS, 'merge');
      flashMessage(
        lang === 'ar'
          ? `تم حفظ ومزامنة ${BUNDLED_PLASTICS_ADMIN_PRODUCTS.length} صنف من البلاستيكات في قاعدة البيانات بنجاح`
          : `Synced all ${BUNDLED_PLASTICS_ADMIN_PRODUCTS.length} plastics products to Cloud DB`
      );
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر مزامنة أصناف البلاستيكات مع قاعدة البيانات.',
          'Failed to sync plastics catalog to Cloud DB.'
        )
      );
    } finally {
      setSyncingPlastics(false);
    }
  };

  const openNewProductModal = () => {
    setUploadError('');
    setEditingProduct({
      id: `prod_${Date.now()}`,
      sku: `TW-${String(products.length + 1).padStart(3, '0')}`,
      nameAr: '',
      nameEn: '',
      category: category !== 'all' ? category : 'disposables',
      unit: 'carton',
      unitLabelAr: WHOLESALE_UNITS.carton.ar,
      unitLabelEn: WHOLESALE_UNITS.carton.en,
      packSpecsAr: '',
      packSpecsEn: '',
      price: 0,
      bulkTiers: [],
      moq: 1,
      stockQuantity: 50,
      inStock: true,
      active: true,
      imageUrl: DEFAULT_IMAGE_BY_CATEGORY.disposables,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editingProduct) return;
    setUploadError('');
    setUploadingImage(true);
    try {
      const uploadedUrl = await uploadImageToServer(file, {
        maxWidth: 720,
        maxHeight: 720,
        quality: 0.84,
        prefix: 'tawrida',
      });
      setEditingProduct((prev) => (prev ? { ...prev, imageUrl: uploadedUrl } : prev));
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : lang === 'ar'
            ? 'تعذر رفع الصورة.'
            : 'Could not upload image.'
      );
    } finally {
      setUploadingImage(false);
      e.target.value = '';
    }
  };

  const handleAddBulkTierRow = () => {
    if (!editingProduct) return;
    const existing = editingProduct.bulkTiers || [];
    if (existing.length >= 5) return;
    const lastMin = existing.length > 0 ? existing[existing.length - 1].minQty : 0;
    const basePrice = editingProduct.salePrice || editingProduct.price || 100;
    const suggestedQty = lastMin > 0 ? lastMin * 2 : 5;
    const suggestedPrice = Math.max(1, Math.round(basePrice * 0.92 * 100) / 100);
    setEditingProduct({
      ...editingProduct,
      bulkTiers: [...existing, { minQty: suggestedQty, unitPrice: suggestedPrice }],
    });
  };

  const handleUpdateBulkTier = (idx: number, patch: Partial<BulkPriceTier>) => {
    if (!editingProduct) return;
    const next = (editingProduct.bulkTiers || []).map((tier, i) =>
      i === idx ? { ...tier, ...patch } : tier
    );
    setEditingProduct({ ...editingProduct, bulkTiers: next });
  };

  const handleRemoveBulkTier = (idx: number) => {
    if (!editingProduct) return;
    setEditingProduct({
      ...editingProduct,
      bulkTiers: (editingProduct.bulkTiers || []).filter((_, i) => i !== idx),
    });
  };

  const handleModalSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct || !editingProduct.nameAr.trim() || savingModal) return;
    const unitMeta = WHOLESALE_UNITS[editingProduct.unit];
    const cleanPrice = Math.max(0.5, Number(editingProduct.price) || 0.5);
    const cleanSale =
      editingProduct.salePrice &&
      editingProduct.salePrice > 0 &&
      editingProduct.salePrice < cleanPrice
        ? editingProduct.salePrice
        : undefined;
    const cleanCost =
      typeof editingProduct.costPrice === 'number' &&
      Number.isFinite(editingProduct.costPrice) &&
      editingProduct.costPrice >= 0
        ? editingProduct.costPrice
        : undefined;
    const cleanTiers = sanitizeBulkTiers(editingProduct.bulkTiers).filter(
      (t) => t.unitPrice < (cleanSale ?? cleanPrice)
    );

    setActionError('');
    setSavingModal(true);
    try {
      await onSaveProduct({
        ...editingProduct,
        id: editingProduct.id.replace(/[^a-zA-Z0-9_-]/g, '_') || `prod_${Date.now()}`,
        sku: editingProduct.sku.trim() || `TW-${Date.now().toString().slice(-4)}`,
        nameAr: editingProduct.nameAr.trim(),
        nameEn: editingProduct.nameEn.trim() || editingProduct.nameAr.trim(),
        unitLabelAr: unitMeta.ar,
        unitLabelEn: unitMeta.en,
        packSpecsAr: editingProduct.packSpecsAr.trim() || unitMeta.ar,
        packSpecsEn: editingProduct.packSpecsEn.trim() || unitMeta.en,
        price: cleanPrice,
        salePrice: cleanSale,
        costPrice: cleanCost,
        bulkTiers: cleanTiers.length > 0 ? cleanTiers : undefined,
        inStock: editingProduct.stockQuantity > 0 && editingProduct.inStock,
        imageUrl:
          editingProduct.imageUrl?.trim() ||
          DEFAULT_IMAGE_BY_CATEGORY[editingProduct.category] ||
          '/images/catalog/takeaway-packaging.jpg',
        updatedAt: new Date().toISOString(),
      });
      flashMessage(
        lang === 'ar'
          ? `تم حفظ "${editingProduct.nameAr.trim()}" بنجاح`
          : `Saved "${editingProduct.nameEn.trim() || editingProduct.nameAr.trim()}"`
      );
      setEditingProduct(null);
    } catch (err) {
      setActionError(
        formatErrorMessage(
          err,
          'تعذر حفظ بيانات الصنف. يرجى التحقق من الاتصال والمحاولة مجدداً.',
          'Failed to save product. Please check your connection and try again.'
        )
      );
    } finally {
      setSavingModal(false);
    }
  };

  const modalMargin = editingProduct
    ? calculateProfitMargin(getEffectivePrice(editingProduct, 1), editingProduct.costPrice)
    : null;

  return (
    <div className="space-y-4" data-testid="admin-catalog-tab">
      {/* Hidden CSV Input (broad accept for iOS Files app compatibility) */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv,text/plain,application/csv,application/vnd.ms-excel"
        onChange={handleImportCsv}
        className="hidden"
      />

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3 sm:p-4 space-y-3">
        {actionError && (
          <div
            role="alert"
            className="flex items-start justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold"
            data-testid="admin-catalog-action-error"
          >
            <div className="flex items-start gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="break-words">{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError('')}
              className="p-1 rounded-lg hover:bg-rose-100 cursor-pointer shrink-0"
              aria-label="Dismiss error"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {csvError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold"
          >
            <span className="break-words">{csvError}</span>
            <button
              type="button"
              onClick={() => setCsvError('')}
              className="p-1 rounded-lg hover:bg-rose-100 cursor-pointer shrink-0"
              aria-label="Dismiss"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Row 1: Search + Primary Add SKU button */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={lang === 'ar' ? 'ابحث بالاسم أو SKU...' : 'Search name or SKU...'}
              className="w-full ps-9 pe-3 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] text-base sm:text-sm"
            />
          </div>

          <button
            type="button"
            onClick={openNewProductModal}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[44px] shrink-0"
            data-testid="admin-add-sku-btn"
          >
            <Plus className="w-4 h-4" />
            <span>{lang === 'ar' ? 'إضافة صنف' : 'Add SKU'}</span>
          </button>
        </div>

        {/* Row 2: Category filter + Secondary tools (cleanly wrapped on mobile) */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="flex-1 sm:flex-none min-w-[140px] px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] bg-[#F8FAFC] min-h-[40px]"
            data-testid="admin-category-filter"
          >
            <option value="all">{lang === 'ar' ? 'كل الأقسام' : 'All Categories'}</option>
            {allCategories.map((c) => (
              <option key={c.id} value={c.id}>
                {lang === 'ar' ? c.ar : c.en}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => {
              setMarketMode((v) => !v);
              setMarketFilter('all');
              setPage(1);
            }}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-extrabold cursor-pointer min-h-[40px] ${
              marketMode
                ? 'bg-[#F59E0B] text-[#0F2942] border-amber-500'
                : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-900'
            }`}
            data-testid="admin-market-mode-btn"
          >
            <Zap className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'وضع السوق السريع' : 'Market Mode'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBulkPriceCategory(category);
              setShowBulkPricePanel((v) => !v);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-extrabold cursor-pointer min-h-[40px] ${
              showBulkPricePanel
                ? 'bg-[#0F2942] text-white border-[#0F2942]'
                : 'bg-emerald-50 hover:bg-emerald-100 border-emerald-300 text-[#047857]'
            }`}
            data-testid="admin-bulk-price-btn"
          >
            <Percent className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'تعديل الأسعار %' : 'Bulk % Price'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowCategoriesPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer min-h-[40px] ${
              showCategoriesPanel
                ? 'bg-[#0F2942] text-white border-[#0F2942]'
                : 'bg-white hover:bg-slate-50 border-slate-300 text-[#0F2942]'
            }`}
            data-testid="admin-manage-categories-btn"
          >
            <Tags className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'الأقسام' : 'Categories'}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowPhotoFinderPanel((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold cursor-pointer min-h-[40px] ${
              showPhotoFinderPanel
                ? 'bg-rose-600 text-white border-rose-600'
                : photoIssueProducts.length > 0
                  ? 'bg-rose-50 hover:bg-rose-100 border-rose-300 text-rose-800'
                  : 'bg-white hover:bg-slate-50 border-slate-300 text-[#0F2942]'
            }`}
            data-testid="admin-photo-finder-btn"
          >
            <ImageOff className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'فحص الصور' : 'Photo Check'}</span>
            {photoIssueProducts.length > 0 && (
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-extrabold tabular-nums ${
                  showPhotoFinderPanel
                    ? 'bg-white/25 text-white'
                    : 'bg-rose-600 text-white'
                }`}
              >
                {photoIssueProducts.length}
              </span>
            )}
          </button>

          <button
            type="button"
            disabled={importingCsv}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 disabled:opacity-50 border border-slate-300 text-xs font-bold text-[#0F2942] cursor-pointer min-h-[40px]"
            data-testid="admin-import-csv-btn"
          >
            <Upload className="w-3.5 h-3.5 text-[#059669]" />
            <span>
              {importingCsv
                ? lang === 'ar'
                  ? 'جاري الاستيراد...'
                  : 'Importing...'
                : lang === 'ar'
                  ? 'استيراد CSV'
                  : 'Import CSV'}
            </span>
          </button>

          {products.length > 0 && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#0F2942] cursor-pointer min-h-[40px]"
            >
              <Download className="w-3.5 h-3.5 text-[#059669]" />
              <span>{lang === 'ar' ? 'تصدير CSV' : 'Export'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#0F2942] cursor-pointer min-h-[40px]"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F2942]" />
            <span>{lang === 'ar' ? 'نموذج CSV' : 'Template'}</span>
          </button>

          <button
            type="button"
            disabled={syncingPlastics}
            onClick={() => void handleSyncPlasticsCatalog()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 disabled:opacity-50 border border-amber-300 text-xs font-bold text-amber-900 cursor-pointer min-h-[40px]"
            data-testid="admin-sync-plastics-btn"
          >
            {syncingPlastics ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <CloudUpload className="w-3.5 h-3.5 text-amber-700" />
            )}
            <span>
              {syncingPlastics
                ? lang === 'ar'
                  ? 'جاري مزامنة البلاستيكات...'
                  : 'Syncing Plastics...'
                : lang === 'ar'
                  ? `حفظ البلاستيكات (${BUNDLED_PLASTICS_ADMIN_PRODUCTS.length})`
                  : `Sync Plastics (${BUNDLED_PLASTICS_ADMIN_PRODUCTS.length})`}
            </span>
          </button>
        </div>

        {/* Duplicates Alert & 1-Tap Cleanup Strip */}
        {duplicateInfo.extraDuplicateIds.length > 0 && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:p-3 rounded-xl bg-amber-50 border border-amber-200"
            data-testid="admin-duplicates-bar"
          >
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => {
                  setOnlyDuplicates((v) => !v);
                  setPage(1);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-extrabold cursor-pointer border min-h-[36px] ${
                  onlyDuplicates
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-white text-amber-900 border-amber-300 hover:bg-amber-100'
                }`}
                data-testid="admin-duplicates-filter-btn"
              >
                <Copy className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? `المكررات (${duplicateInfo.extraDuplicateIds.length})`
                    : `Duplicates (${duplicateInfo.extraDuplicateIds.length})`}
                </span>
              </button>
              <span className="text-[11px] font-semibold text-amber-900">
                {lang === 'ar'
                  ? `تم العثور على ${duplicateInfo.groupCount} أصناف مكررة`
                  : `${duplicateInfo.groupCount} duplicated item group(s) found`}
              </span>
            </div>

            <button
              type="button"
              onClick={handleSelectExtraDuplicates}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer min-h-[36px]"
              data-testid="admin-select-extra-duplicates-btn"
            >
              <Check className="w-3.5 h-3.5 text-[#34D399]" />
              <span>
                {lang === 'ar'
                  ? `تحديد النسخ المكررة (${duplicateInfo.extraDuplicateIds.length})`
                  : `Select Extra Duplicates (${duplicateInfo.extraDuplicateIds.length})`}
              </span>
            </button>
          </div>
        )}

        {/* Hidden file input for 1-tap photo replacement */}
        <input
          ref={quickPhotoInputRef}
          type="file"
          accept="image/*"
          onChange={handleQuickPhotoUploadChange}
          className="hidden"
        />

        {/* Broken & Missing Photo Finder Panel */}
        {showPhotoFinderPanel && (
          <div
            className="bg-rose-50/50 border border-rose-200 rounded-2xl p-3.5 sm:p-4 space-y-3"
            data-testid="admin-photo-finder-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="space-y-0.5">
                <h3 className="text-sm font-extrabold text-[#0F2942] flex items-center gap-1.5">
                  <ImageOff className="w-4 h-4 text-rose-600" />
                  <span>
                    {lang === 'ar'
                      ? 'باحث الصور المفقودة والمعطلة (استبدال سريع)'
                      : 'Missing & Broken Photo Finder (Quick Replace)'}
                  </span>
                </h3>
                <p className="text-xs text-slate-600">
                  {lang === 'ar'
                    ? 'افحص جميع روابط صور الأصناف لاكتشاف الصور التي تعطي 404 أو لا تفتح، واستبدلها بضغطة زر.'
                    : 'Scan all product image URLs to catch 404 or broken links and swap them in one tap.'}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={scanningPhotos || products.length === 0}
                  onClick={handleScanLivePhotos}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-50 text-white text-xs font-bold cursor-pointer min-h-[38px]"
                  data-testid="admin-scan-photos-btn"
                >
                  {scanningPhotos ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Search className="w-3.5 h-3.5 text-[#34D399]" />
                  )}
                  <span>
                    {scanningPhotos && photoScanProgress
                      ? `${photoScanProgress.done}/${photoScanProgress.total}`
                      : lang === 'ar'
                        ? 'فحص كل الصور الآن'
                        : 'Scan All Live Photos'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowPhotoFinderPanel(false)}
                  className="p-2 rounded-lg text-slate-500 hover:bg-white cursor-pointer"
                  aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {photoIssueProducts.length === 0 ? (
              <div className="bg-white border border-emerald-200 rounded-xl p-4 text-center text-xs font-bold text-emerald-800">
                {lang === 'ar'
                  ? 'لا توجد صور مفقودة أو معطلة مكتشفة حالياً. اضغط "فحص كل الصور الآن" للتحقق من روابط الصور على الخادم.'
                  : 'No missing or broken photos detected yet. Click "Scan All Live Photos" to verify every product URL.'}
              </div>
            ) : (
              <div className="space-y-2.5 max-h-[380px] overflow-y-auto pe-1">
                {photoIssueProducts.map((prod) => {
                  const isMissing = isMissingProductImageUrl(prod.imageUrl);
                  const isBusy = photoSavingId === prod.id;
                  const draftUrl = photoDraftUrls[prod.id] ?? '';
                  return (
                    <div
                      key={prod.id}
                      className="bg-white border border-rose-200 rounded-xl p-3 space-y-2.5"
                      data-testid={`photo-issue-row-${prod.id}`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-[#0F172A]">
                              {lang === 'ar' ? prod.nameAr : prod.nameEn || prod.nameAr}
                            </span>
                            <span className="text-[11px] font-latin text-slate-500" dir="ltr">
                              #{prod.sku}
                            </span>
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[10px] font-extrabold">
                              {isMissing
                                ? lang === 'ar'
                                  ? 'بدون صورة'
                                  : 'Missing URL'
                                : lang === 'ar'
                                  ? 'رابط معطل / 404'
                                  : 'Broken / 404'}
                            </span>
                          </div>
                          {!isMissing && (
                            <p
                              className="text-[11px] text-slate-400 font-latin truncate max-w-[440px]"
                              dir="ltr"
                            >
                              {prod.imageUrl}
                            </p>
                          )}
                        </div>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => {
                            quickPhotoTargetRef.current = prod;
                            quickPhotoInputRef.current?.click();
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                        >
                          {isBusy ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <ImagePlus className="w-3.5 h-3.5" />
                          )}
                          <span>{lang === 'ar' ? 'رفع صورة' : 'Upload'}</span>
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {QUICK_GALLERY_PRESETS.map((preset) => (
                          <button
                            key={preset.url}
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleQuickReplacePhoto(prod, preset.url)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-50 hover:bg-emerald-50 border border-slate-200 hover:border-emerald-300 text-[11px] font-bold text-[#0F2942] cursor-pointer"
                          >
                            <img
                              src={preset.url}
                              alt=""
                              className="w-4 h-4 rounded object-cover"
                            />
                            <span>{lang === 'ar' ? preset.ar : preset.en}</span>
                          </button>
                        ))}
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="url"
                          dir="ltr"
                          value={draftUrl}
                          onChange={(e) =>
                            setPhotoDraftUrls((prev) => ({
                              ...prev,
                              [prod.id]: e.target.value,
                            }))
                          }
                          placeholder="https://..."
                          className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-latin"
                        />
                        <button
                          type="button"
                          disabled={isBusy || !draftUrl.trim()}
                          onClick={() => handleQuickReplacePhoto(prod, draftUrl)}
                          className="px-3 py-1.5 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                        >
                          {lang === 'ar' ? 'حفظ الرابط' : 'Save URL'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Bulk Unsaved Price/Stock Changes Bar */}
        {dirtyProducts.length > 1 && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 p-2.5 sm:p-3 rounded-xl bg-emerald-50 border border-emerald-200"
            data-testid="admin-bulk-save-bar"
          >
            <span className="text-xs font-extrabold text-[#047857]">
              {lang === 'ar'
                ? `لديك ${dirtyProducts.length} تعديلات أسعار/مخزون غير محفوظة`
                : `You have ${dirtyProducts.length} unsaved price/stock edits`}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={savingAllInline}
                onClick={() => setInlineEdits({})}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer min-h-[36px]"
              >
                {lang === 'ar' ? 'تراجع عن الكل' : 'Discard All'}
              </button>
              <button
                type="button"
                disabled={savingAllInline}
                onClick={handleSaveAllInline}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer min-h-[36px]"
                data-testid="admin-save-all-inline-btn"
              >
                {savingAllInline ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>
                  {lang === 'ar'
                    ? `حفظ كل التعديلات (${dirtyProducts.length})`
                    : `Save All (${dirtyProducts.length})`}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Bulk Percentage Price Adjuster Panel */}
        {showBulkPricePanel && (
          <div
            className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-3"
            data-testid="admin-bulk-price-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-xs sm:text-sm font-extrabold text-[#0F2942]">
                  {lang === 'ar'
                    ? 'تعديل الأسعار بنسبة مئوية حسب القسم'
                    : 'Bulk Percentage Price Update by Category'}
                </p>
                <p className="text-[11px] text-slate-600">
                  {lang === 'ar'
                    ? 'تُحمّل الأسعار الجديدة كمسودة للمراجعة قبل الضغط على "حفظ كل التعديلات"'
                    : 'Loads updated prices into draft edits so you can review before saving'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowBulkPricePanel(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-white cursor-pointer"
                aria-label={lang === 'ar' ? 'إغلاق' : 'Close'}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">
                  {lang === 'ar' ? 'القسم المستهدف' : 'Target Category'}
                </label>
                <select
                  value={bulkPriceCategory}
                  onChange={(e) => setBulkPriceCategory(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-[#0F2942] min-h-[38px]"
                  data-testid="admin-bulk-price-category"
                >
                  <option value="all">{lang === 'ar' ? 'كل الأقسام' : 'All Categories'}</option>
                  {allCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {lang === 'ar' ? c.ar : c.en}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">
                  {lang === 'ar' ? 'النسبة المئوية (%)' : 'Percentage (%)'}
                </label>
                <input
                  type="number"
                  step="1"
                  min={-50}
                  max={100}
                  value={bulkPricePercent}
                  onChange={(e) => setBulkPricePercent(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-extrabold text-[#0F2942] tabular-nums min-h-[38px]"
                  data-testid="admin-bulk-price-percent-input"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-700">
                  {lang === 'ar' ? 'التقريب' : 'Rounding'}
                </label>
                <select
                  value={bulkPriceRounding}
                  onChange={(e) => setBulkPriceRounding(e.target.value as BulkPriceRounding)}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-bold text-[#0F2942] min-h-[38px]"
                  data-testid="admin-bulk-price-rounding"
                >
                  <option value="integer">
                    {lang === 'ar' ? 'أقرب 1 ريال' : 'Nearest 1 SAR'}
                  </option>
                  <option value="half">
                    {lang === 'ar' ? 'أقرب 0.50 ريال' : 'Nearest 0.50 SAR'}
                  </option>
                  <option value="decimal">
                    {lang === 'ar' ? 'دقيق (هللات)' : 'Exact (2 decimals)'}
                  </option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[-10, -5, 5, 10, 15].map((preset) => {
                const label = preset > 0 ? `+${preset}%` : `${preset}%`;
                const active = Number(bulkPricePercent) === preset;
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setBulkPricePercent(String(preset))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-extrabold border tabular-nums cursor-pointer min-h-[34px] ${
                      active
                        ? 'bg-[#059669] text-white border-[#059669]'
                        : preset < 0
                          ? 'bg-white text-rose-700 border-rose-200 hover:bg-rose-50'
                          : 'bg-white text-[#047857] border-emerald-200 hover:bg-emerald-100'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {/* Live Preview */}
            <div className="p-2.5 rounded-xl bg-white border border-emerald-200 space-y-1.5">
              <div className="flex items-center justify-between text-xs font-bold text-[#0F2942]">
                <span>
                  {lang === 'ar'
                    ? `معاينة (${bulkPriceChanges.length} صنف سيتغير)`
                    : `Preview (${bulkPriceChanges.length} SKU(s) affected)`}
                </span>
              </div>
              {bulkPriceChanges.length === 0 ? (
                <p className="text-[11px] text-slate-500">
                  {lang === 'ar'
                    ? 'لا توجد تغييرات سعرية بهذه القيمة'
                    : 'No price changes for the selected filter and percentage'}
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {bulkPriceChanges.slice(0, 4).map((item) => (
                    <div
                      key={item.productId}
                      className="py-1 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="truncate font-semibold text-slate-700">
                        {lang === 'ar' ? item.nameAr : item.nameEn}
                      </span>
                      <span className="shrink-0 font-extrabold tabular-nums text-[#0F2942]">
                        <span className="line-through text-slate-400 font-semibold me-1.5">
                          {formatSAR(item.oldPrice, lang)}
                        </span>
                        <span className={item.newPrice > item.oldPrice ? 'text-[#059669]' : 'text-rose-700'}>
                          {formatSAR(item.newPrice, lang)}
                        </span>
                      </span>
                    </div>
                  ))}
                  {bulkPriceChanges.length > 4 && (
                    <p className="pt-1 text-[11px] font-semibold text-slate-500">
                      {lang === 'ar'
                        ? `+ ${bulkPriceChanges.length - 4} أصناف أخرى`
                        : `+ ${bulkPriceChanges.length - 4} more item(s)`}
                    </p>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBulkPricePanel(false)}
                className="px-3.5 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer min-h-[38px]"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="button"
                disabled={bulkPriceChanges.length === 0}
                onClick={handleApplyBulkPriceDraft}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-40 text-white text-xs font-extrabold cursor-pointer min-h-[38px]"
                data-testid="admin-bulk-price-apply-btn"
              >
                <Check className="w-3.5 h-3.5" />
                <span>
                  {lang === 'ar'
                    ? `تطبيق كمسودة (${bulkPriceChanges.length})`
                    : `Apply to Draft (${bulkPriceChanges.length})`}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* Custom Categories Manager Drawer */}
        {showCategoriesPanel && (
          <div
            className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-3"
            data-testid="custom-categories-panel"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-extrabold text-[#0F2942]">
                {lang === 'ar'
                  ? 'أقسام الكتالوج (الأقسام الأساسية + المخصصة)'
                  : 'Catalog Categories (Default + Custom)'}
              </p>
              <span className="text-[11px] text-slate-500">
                {lang === 'ar'
                  ? 'تظهر فوراً كأزرار تصفية في واجهة المطاعم'
                  : 'Appears immediately as filter tabs on the storefront'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {allCategories.map((c) => {
                const isBuiltin = BUILTIN_CATEGORY_IDS.has(c.id);
                return (
                  <div
                    key={c.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-bold text-[#0F2942]"
                    data-testid={`custom-cat-chip-${c.id}`}
                  >
                    <span>{lang === 'ar' ? c.ar : c.en}</span>
                    {!isBuiltin && (
                      <button
                        type="button"
                        disabled={savingCategory}
                        onClick={() => handleRemoveCustomCategory(c.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        aria-label={`Remove ${c.en}`}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleAddCustomCategory} className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                required
                value={newCatAr}
                onChange={(e) => setNewCatAr(e.target.value)}
                placeholder={lang === 'ar' ? 'اسم القسم بالعربي (مثال: بهارات وصلصات)' : 'Arabic category name'}
                className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm sm:text-xs font-semibold"
                data-testid="new-category-ar-input"
              />
              <input
                type="text"
                value={newCatEn}
                onChange={(e) => setNewCatEn(e.target.value)}
                placeholder={lang === 'ar' ? 'الاسم بالإنجليزي (مثال: Spices & Sauces)' : 'English name (e.g. Spices & Sauces)'}
                className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm sm:text-xs font-semibold"
                data-testid="new-category-en-input"
              />
              <button
                type="submit"
                disabled={savingCategory}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer min-h-[38px]"
                data-testid="add-category-submit-btn"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إضافة قسم' : 'Add Category'}</span>
              </button>
            </form>
          </div>
        )}

        {/* Count + Mobile Select Page toggle */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span className="font-semibold tabular-nums">
            {products.length === 0
              ? lang === 'ar'
                ? 'الكتالوج فارغ — جاهز لإضافة أصنافك الأولى'
                : 'Catalog is empty — ready for your first items'
              : paginated.totalItems === 0
                ? lang === 'ar'
                  ? 'لا توجد أصناف مطابقة للبحث أو التصفية'
                  : 'No matching items found'
                : lang === 'ar'
                  ? `عرض ${paginated.startIndex + 1}–${paginated.endIndex} من ${paginated.totalItems} صنف`
                  : `Showing ${paginated.startIndex + 1}–${paginated.endIndex} of ${paginated.totalItems} SKUs`}
          </span>

          {paginated.pageItems.length > 0 && (
            <button
              type="button"
              onClick={toggleSelectPage}
              className="md:hidden text-xs font-bold text-[#0F2942] underline underline-offset-2 cursor-pointer"
            >
              {allPageSelected
                ? lang === 'ar'
                  ? 'إلغاء تحديد الصفحة'
                  : 'Unselect Page'
                : lang === 'ar'
                  ? 'تحديد الصفحة'
                  : 'Select Page'}
            </button>
          )}
        </div>
      </div>

      {/* Sticky Bulk Selection & 2-Step Delete Bar */}
      {selectedIds.size > 0 && (
        <div
          className="sticky top-[calc(var(--header-height)+var(--safe-area-inset-top)+0.5rem)] z-30 bg-[#0F2942] text-white rounded-2xl p-3 sm:px-4 shadow-lg border border-white/10 space-y-2"
          data-testid="admin-bulk-delete-bar"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-white/15 text-xs font-extrabold tabular-nums">
                {selectedIds.size}
              </span>
              <span className="text-xs sm:text-sm font-bold">
                {confirmBulkDelete
                  ? lang === 'ar'
                    ? `هل أنت متأكد من حذف ${selectedIds.size} صنف نهائياً؟`
                    : `Permanently delete ${selectedIds.size} item(s)?`
                  : lang === 'ar'
                    ? `تم تحديد ${selectedIds.size} صنف`
                    : `${selectedIds.size} item(s) selected`}
              </span>
            </div>

            <div className="flex items-center gap-2">
              {confirmBulkDelete ? (
                <>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={() => setConfirmBulkDelete(false)}
                    className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer min-h-[38px]"
                  >
                    {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                  </button>
                  <button
                    type="button"
                    disabled={bulkDeleting}
                    onClick={handleBulkDeleteConfirmed}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer min-h-[38px]"
                    data-testid="admin-bulk-delete-confirm-btn"
                  >
                    {bulkDeleting ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Trash2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {lang === 'ar'
                        ? `نعم، احذف (${selectedIds.size})`
                        : `Yes, Delete (${selectedIds.size})`}
                    </span>
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedIds(new Set());
                      setConfirmBulkDelete(false);
                    }}
                    className="px-3 py-2 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-bold cursor-pointer min-h-[38px]"
                  >
                    {lang === 'ar' ? 'إلغاء التحديد' : 'Clear'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmBulkDelete(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer min-h-[38px]"
                    data-testid="admin-bulk-delete-btn"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {lang === 'ar'
                        ? `حذف المحدد (${selectedIds.size})`
                        : `Delete Selected (${selectedIds.size})`}
                    </span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Empty Catalog Onboarding Card OR Paginated Table */}
      {products.length === 0 ? (
        <QuickStartOnboardingCard
          config={config}
          products={products}
          lang={lang}
          onAddFirstProduct={openNewProductModal}
          onImportCsv={() => fileInputRef.current?.click()}
          onOpenSettings={() => onOpenSettings?.()}
          onOpenQrPoster={() => onOpenQrPoster?.()}
        />
      ) : paginated.pageItems.length === 0 ? (
        <div
          className="bg-white border border-slate-200 rounded-2xl p-8 text-center space-y-3"
          data-testid="admin-catalog-no-matches"
        >
          <p className="text-sm font-extrabold text-[#0F2942]">
            {lang === 'ar'
              ? 'لا توجد أصناف مطابقة لخيارات البحث الحالية'
              : 'No products match the current search or filter'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategory('all');
              setOnlyDuplicates(false);
              setPage(1);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer min-h-[40px]"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'ar' ? 'إعادة ضبط البحث' : 'Reset Filters'}</span>
          </button>
        </div>
      ) : marketMode ? (
        <div className="space-y-3" data-testid="admin-market-quick-list">
          {/* Quick Sub-Filters for 4 AM Wholesale Market Walk */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-amber-50 border border-amber-200 rounded-2xl p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all' as const, ar: 'الكل', en: 'All', count: products.length },
                  { id: 'out' as const, ar: 'نفد المخزون', en: 'Out of Stock', count: outOfStockCount },
                  { id: 'dirty' as const, ar: 'معدّل', en: 'Modified', count: dirtyProducts.length },
                ] as const
              ).map((tab) => {
                const active = marketFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setMarketFilter(tab.id);
                      setPage(1);
                    }}
                    className={`px-3 py-2 rounded-xl text-xs font-extrabold border cursor-pointer min-h-[40px] ${
                      active
                        ? 'bg-[#0F2942] text-white border-[#0F2942]'
                        : 'bg-white text-[#0F2942] border-amber-200 hover:bg-amber-100/60'
                    }`}
                    data-testid={`market-filter-${tab.id}`}
                  >
                    <span>{lang === 'ar' ? tab.ar : tab.en}</span>
                    <span className={`ms-1 tabular-nums ${active ? 'text-[#34D399]' : 'text-slate-500'}`}>
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] font-bold text-amber-900">
              {lang === 'ar'
                ? 'تحكم بيد واحدة: إغلاق الصنف أو تحديث السعر فوراً'
                : 'One-handed market mode: toggle stock or update price instantly'}
            </span>
          </div>

          <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
            {paginated.pageItems.map((p) => {
              const draft = inlineEdits[p.id];
              const priceVal = draft ? draft.price : String(p.price);
              const dirty = isProductDirty(p);
              const isBusy = savingId === p.id || savingAllInline;
              const isOut = !p.inStock || p.stockQuantity <= 0;

              return (
                <div
                  key={p.id}
                  className={`px-3 py-2.5 flex items-center gap-2.5 ${
                    isOut ? 'bg-rose-50/60' : dirty ? 'bg-emerald-50/50' : 'bg-white'
                  }`}
                  data-testid={`market-row-${p.sku}`}
                >
                  <img
                    src={
                      p.imageUrl ||
                      DEFAULT_IMAGE_BY_CATEGORY[p.category] ||
                      '/images/catalog/takeaway-packaging.jpg'
                    }
                    alt={lang === 'ar' ? p.nameAr : p.nameEn}
                    loading="lazy"
                    width={44}
                    height={44}
                    onError={(e) => {
                      markBrokenImage(p.id);
                      const img = e.currentTarget;
                      if (!img.dataset.fallbackApplied) {
                        img.dataset.fallbackApplied = '1';
                        img.src =
                          DEFAULT_IMAGE_BY_CATEGORY[p.category] ||
                          '/images/catalog/takeaway-packaging.jpg';
                      }
                    }}
                    className={`w-11 h-11 rounded-xl object-cover shrink-0 border border-slate-200 ${
                      isOut ? 'grayscale opacity-70' : ''
                    }`}
                  />

                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-xs sm:text-sm font-extrabold truncate ${
                        isOut ? 'text-rose-900 line-through' : 'text-[#0F2942]'
                      }`}
                    >
                      {lang === 'ar' ? p.nameAr : p.nameEn}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-500 truncate">
                      {lang === 'ar' ? p.unitLabelAr : p.unitLabelEn}
                      {p.packSpecsAr ? ` · ${lang === 'ar' ? p.packSpecsAr : p.packSpecsEn}` : ''}
                    </p>
                  </div>

                  {/* Direct Price Input */}
                  <div className="flex items-center gap-1 shrink-0">
                    <input
                      type="text"
                      inputMode="decimal"
                      dir="ltr"
                      value={priceVal}
                      aria-label={lang === 'ar' ? `سعر ${p.nameAr}` : `Price ${p.nameEn}`}
                      onChange={(e) =>
                        setInlineEdits((prev) => ({
                          ...prev,
                          [p.id]: {
                            price: e.target.value,
                            stock: prev[p.id]?.stock ?? String(p.stockQuantity),
                          },
                        }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && dirty) {
                          void handleQuickSave(p);
                        }
                      }}
                      className={`w-18 sm:w-20 px-2 py-2 rounded-xl border text-center text-sm font-extrabold tabular-nums min-h-[44px] ${
                        dirty
                          ? 'border-[#059669] bg-white text-[#047857]'
                          : 'border-slate-300 bg-[#F8FAFC] text-[#0F2942]'
                      }`}
                      data-testid={`market-price-${p.sku}`}
                    />
                    {dirty && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleQuickSave(p)}
                        className="w-11 h-11 rounded-xl bg-[#059669] hover:bg-[#047857] text-white flex items-center justify-center cursor-pointer shrink-0"
                        aria-label={lang === 'ar' ? 'حفظ السعر' : 'Save price'}
                        data-testid={`market-save-${p.sku}`}
                      >
                        {savingId === p.id ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Check className="w-5 h-5" />
                        )}
                      </button>
                    )}
                  </div>

                  {/* Big 1-Tap In Stock / OUT Toggle */}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleFlag(p, 'inStock')}
                    className={`px-3 py-2 rounded-xl text-xs font-extrabold cursor-pointer min-h-[44px] min-w-[74px] sm:min-w-[86px] shrink-0 transition-colors border ${
                      isOut
                        ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700'
                        : 'bg-[#059669] hover:bg-[#047857] text-white border-emerald-700'
                    }`}
                    data-testid={`market-stock-toggle-${p.sku}`}
                  >
                    {isOut
                      ? lang === 'ar'
                        ? 'نفد'
                        : 'OUT'
                      : lang === 'ar'
                        ? 'متوفر'
                        : 'IN'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <>
          {/* Mobile Card List (< md): zero horizontal scrolling, thumb-friendly price/stock editing */}
          <div className="md:hidden space-y-3" data-testid="admin-catalog-mobile-list">
            {paginated.pageItems.map((p) => {
              const draft = inlineEdits[p.id];
              const priceVal = draft ? draft.price : String(p.price);
              const stockVal = draft ? draft.stock : String(p.stockQuantity);
              const dirty = isProductDirty(p);
              const isSelected = selectedIds.has(p.id);
              const isDuplicate = duplicateInfo.duplicateProductIds.has(p.id);
              const parsedDraftPrice = parseLocalizedNumber(priceVal);
              const previewPrice =
                Number.isFinite(parsedDraftPrice) && parsedDraftPrice >= 0.5
                  ? parsedDraftPrice
                  : getEffectivePrice(p, 1);
              const margin = calculateProfitMargin(previewPrice, p.costPrice);
              const tiers = sanitizeBulkTiers(p.bulkTiers);
              const isBusy = savingId === p.id || deletingId === p.id || savingAllInline || bulkDeleting;

              return (
                <div
                  key={p.id}
                  className={`bg-white border rounded-2xl p-3.5 space-y-3 overflow-hidden transition-colors ${
                    isSelected
                      ? 'border-rose-300 bg-rose-50/20'
                      : dirty
                        ? 'border-[#059669] ring-1 ring-[#059669]/20'
                        : 'border-slate-200'
                  }`}
                  data-testid={`admin-product-card-${p.sku}`}
                >
                  {/* Card Header: Checkbox + Thumbnail + Name + Meta */}
                  <div className="flex items-start gap-2.5 min-w-0">
                    <label className="pt-1 -ms-1 ps-1 pe-0.5 cursor-pointer shrink-0 flex items-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleSelectProduct(p.id)}
                        className="w-5 h-5 rounded accent-[#0F2942] cursor-pointer"
                        aria-label={`Select ${p.nameEn || p.nameAr}`}
                      />
                    </label>

                    <img
                      src={p.imageUrl}
                      alt={p.nameAr}
                      loading="lazy"
                      decoding="async"
                      onError={() => markBrokenImage(p.id)}
                      className="w-12 h-12 rounded-xl object-cover bg-slate-100 border border-slate-100 shrink-0"
                    />

                    <div className="flex-1 min-w-0 space-y-1">
                      <p className="font-extrabold text-sm text-[#0F172A] leading-snug line-clamp-2 break-words">
                        {lang === 'ar' ? p.nameAr : p.nameEn}
                      </p>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <bdi dir="ltr" className="font-latin font-semibold text-slate-600">
                          {p.sku}
                        </bdi>
                        <span className="text-slate-300">·</span>
                        <span className="font-bold text-[#0F2942]">
                          {getCategoryLabel(p.category, config, lang)}
                        </span>
                        <span className="text-slate-300">·</span>
                        <span>{lang === 'ar' ? p.unitLabelAr : p.unitLabelEn}</span>
                        {isDuplicate && (
                          <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                            {lang === 'ar' ? 'مكرر' : 'Duplicate'}
                          </span>
                        )}
                      </div>
                      {tiers.length > 0 && (
                        <p className="text-[11px] text-[#059669] font-bold tabular-nums">
                          {lang === 'ar'
                            ? `خصم جملة: ${tiers[0].minQty}+ بسعر ${tiers[0].unitPrice} ر.س`
                            : `Bulk: ${tiers[0].minQty}+ @ ${tiers[0].unitPrice} SAR`}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Inline Price & Stock Side-by-Side + 1-Tap Save */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block space-y-1 min-w-0">
                      <div className="flex items-center justify-between gap-1 text-[11px]">
                        <span className="font-bold text-slate-600">
                          {lang === 'ar' ? 'السعر (ر.س)' : 'Price (SAR)'}
                        </span>
                        {margin && p.costPrice !== undefined && (
                          <span
                            className={`font-extrabold tabular-nums ${
                              margin.marginPct >= 15
                                ? 'text-[#059669]'
                                : margin.marginPct > 0
                                  ? 'text-[#B45309]'
                                  : 'text-rose-600'
                            }`}
                          >
                            {margin.marginPct}%
                          </span>
                        )}
                      </div>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={priceVal}
                        onChange={(e) =>
                          setInlineEdits((prev) => ({
                            ...prev,
                            [p.id]: { price: e.target.value, stock: stockVal },
                          }))
                        }
                        className={`w-full px-3 py-2 rounded-xl border text-base font-extrabold tabular-nums text-[#0F172A] ${
                          dirty
                            ? 'border-[#059669] bg-emerald-50/40'
                            : 'border-slate-300 bg-[#F8FAFC]'
                        }`}
                        aria-label={`Price for ${p.sku}`}
                      />
                    </label>

                    <label className="block space-y-1 min-w-0">
                      <span className="block text-[11px] font-bold text-slate-600">
                        {lang === 'ar' ? 'المخزون' : 'Stock'}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        value={stockVal}
                        onChange={(e) =>
                          setInlineEdits((prev) => ({
                            ...prev,
                            [p.id]: { price: priceVal, stock: e.target.value },
                          }))
                        }
                        className={`w-full px-3 py-2 rounded-xl border text-base font-extrabold tabular-nums text-[#0F172A] ${
                          dirty
                            ? 'border-[#059669] bg-emerald-50/40'
                            : 'border-slate-300 bg-[#F8FAFC]'
                        }`}
                        aria-label={`Stock for ${p.sku}`}
                      />
                    </label>
                  </div>

                  {/* 1-Tap Save Row (enabled & bright emerald when modified) */}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!dirty || isBusy}
                      onClick={() => handleQuickSave(p)}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold min-h-[42px] transition-colors ${
                        dirty
                          ? 'bg-[#059669] hover:bg-[#047857] text-white cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                      data-testid={`admin-mobile-save-${p.sku}`}
                    >
                      {savingId === p.id ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Check className="w-4 h-4" />
                      )}
                      <span>
                        {savingId === p.id
                          ? lang === 'ar'
                            ? 'جاري الحفظ...'
                            : 'Saving...'
                          : lang === 'ar'
                            ? 'حفظ السعر والمخزون'
                            : 'Save Price & Stock'}
                      </span>
                    </button>
                    {dirty && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleDiscardInline(p.id)}
                        className="p-2.5 rounded-xl border border-slate-300 text-slate-500 hover:bg-slate-100 cursor-pointer min-h-[42px] min-w-[42px] flex items-center justify-center"
                        aria-label={lang === 'ar' ? 'تراجع عن التعديل' : 'Discard edit'}
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {/* Footer Row: Status toggles + Edit + 2-Step Delete */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleToggleFlag(p, 'inStock')}
                        disabled={isBusy}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border min-h-[36px] ${
                          p.inStock && p.stockQuantity > 0
                            ? 'border-[#059669] text-[#059669] bg-emerald-50'
                            : 'border-rose-300 text-rose-700 bg-rose-50'
                        }`}
                      >
                        {p.inStock && p.stockQuantity > 0
                          ? lang === 'ar'
                            ? 'متوفر'
                            : 'In Stock'
                          : lang === 'ar'
                            ? 'نفد'
                            : 'Out'}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleFlag(p, 'active')}
                        disabled={isBusy}
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold cursor-pointer border min-h-[36px] ${
                          p.active
                            ? 'border-slate-300 text-[#0F2942] bg-white'
                            : 'border-slate-200 text-slate-400 bg-slate-50'
                        }`}
                      >
                        {p.active
                          ? lang === 'ar'
                            ? 'ظاهر'
                            : 'Active'
                          : lang === 'ar'
                            ? 'مخفي'
                            : 'Hidden'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setUploadError('');
                          setEditingProduct({ ...p, bulkTiers: sanitizeBulkTiers(p.bulkTiers) });
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[#0F2942] text-xs font-bold cursor-pointer min-h-[36px]"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        <span>{lang === 'ar' ? 'تعديل' : 'Edit'}</span>
                      </button>

                      {confirmDeleteId === p.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2.5 py-1.5 rounded-xl border border-slate-300 text-slate-600 text-[11px] font-bold cursor-pointer min-h-[36px]"
                          >
                            {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleSingleDelete(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer min-h-[36px]"
                          >
                            {deletingId === p.id && <Loader2 className="w-3 h-3 animate-spin" />}
                            <span>{lang === 'ar' ? 'تأكيد' : 'Confirm'}</span>
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(p.id)}
                          className="p-2 rounded-xl border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 hover:bg-rose-50 cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                          aria-label="Delete"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Data Table (>= md) */}
          <div className="hidden md:block bg-white border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm border-collapse">
                <thead>
                  <tr className="bg-[#F8FAFC] border-b border-slate-200 text-xs font-bold text-slate-600">
                    <th className="py-3 ps-3 pe-1 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allPageSelected}
                        onChange={toggleSelectPage}
                        className="w-4 h-4 rounded accent-[#0F2942] cursor-pointer"
                        aria-label={lang === 'ar' ? 'تحديد كل أصناف الصفحة' : 'Select all on page'}
                      />
                    </th>
                    <th className="py-3 px-3 text-start">{lang === 'ar' ? 'الصنف' : 'Product'}</th>
                    <th className="py-3 px-3 text-start">{lang === 'ar' ? 'القسم / الوحدة' : 'Category / Unit'}</th>
                    <th className="py-3 px-3 text-center">{lang === 'ar' ? 'السعر (ر.س)' : 'Price (SAR)'}</th>
                    <th className="py-3 px-3 text-center">{lang === 'ar' ? 'التكلفة والهامش' : 'Cost & Margin'}</th>
                    <th className="py-3 px-3 text-center">{lang === 'ar' ? 'المخزون' : 'Stock'}</th>
                    <th className="py-3 px-3 text-center">{lang === 'ar' ? 'الحالة' : 'Status'}</th>
                    <th className="py-3 px-3 text-end">{lang === 'ar' ? 'إجراءات' : 'Actions'}</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.pageItems.map((p) => {
                    const draft = inlineEdits[p.id];
                    const priceVal = draft ? draft.price : String(p.price);
                    const stockVal = draft ? draft.stock : String(p.stockQuantity);
                    const dirty = isProductDirty(p);
                    const isSelected = selectedIds.has(p.id);
                    const isDuplicate = duplicateInfo.duplicateProductIds.has(p.id);
                    const parsedDraftPrice = parseLocalizedNumber(priceVal);
                    const previewPrice =
                      Number.isFinite(parsedDraftPrice) && parsedDraftPrice >= 0.5
                        ? parsedDraftPrice
                        : getEffectivePrice(p, 1);
                    const margin = calculateProfitMargin(previewPrice, p.costPrice);
                    const tiers = sanitizeBulkTiers(p.bulkTiers);
                    const isBusy = savingId === p.id || deletingId === p.id || savingAllInline || bulkDeleting;

                    return (
                      <tr
                        key={p.id}
                        className={`border-b border-slate-100 hover:bg-slate-50/70 ${
                          isSelected ? 'bg-rose-50/35' : ''
                        }`}
                        data-testid={`admin-product-row-${p.sku}`}
                      >
                        <td className="py-2.5 ps-3 pe-1 text-center">
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelectProduct(p.id)}
                            className="w-4 h-4 rounded accent-[#0F2942] cursor-pointer"
                            aria-label={`Select ${p.nameEn || p.nameAr}`}
                          />
                        </td>

                        <td className="py-2.5 px-3">
                          <div className="flex items-center gap-2.5">
                            <img
                              src={p.imageUrl}
                              alt={p.nameAr}
                              loading="lazy"
                              decoding="async"
                              onError={() => markBrokenImage(p.id)}
                              className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0"
                            />
                            <div className="min-w-0">
                              <p className="font-bold text-[#0F172A] truncate max-w-[220px]">
                                {lang === 'ar' ? p.nameAr : p.nameEn}
                              </p>
                              <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                <bdi dir="ltr" className="font-latin">{p.sku}</bdi>
                                {isDuplicate && (
                                  <span className="px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 text-[10px] font-extrabold">
                                    {lang === 'ar' ? 'مكرر' : 'Duplicate'}
                                  </span>
                                )}
                                {tiers.length > 0 && (
                                  <span className="text-[#059669] font-bold tabular-nums">
                                    · {tiers[0].minQty}+ @ {tiers[0].unitPrice}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-xs">
                          <p className="font-bold text-[#0F2942]">
                            {getCategoryLabel(p.category, config, lang)}
                          </p>
                          <p className="text-slate-500">
                            {lang === 'ar' ? p.unitLabelAr : p.unitLabelEn}
                          </p>
                        </td>

                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="text"
                            inputMode="decimal"
                            value={priceVal}
                            onChange={(e) =>
                              setInlineEdits((prev) => ({
                                ...prev,
                                [p.id]: { price: e.target.value, stock: stockVal },
                              }))
                            }
                            className={`w-20 px-2 py-1.5 rounded-lg border text-center text-xs font-bold tabular-nums ${
                              dirty ? 'border-[#059669] bg-emerald-50/40' : 'border-slate-300'
                            }`}
                            aria-label={`Price for ${p.sku}`}
                          />
                        </td>

                        <td className="py-2.5 px-3 text-center text-xs tabular-nums">
                          {margin && p.costPrice !== undefined ? (
                            <div className="space-y-0.5">
                              <p className="text-slate-600 font-semibold">
                                {formatSAR(p.costPrice, lang)}
                              </p>
                              <p
                                className={`text-[11px] font-extrabold ${
                                  margin.marginPct >= 15
                                    ? 'text-[#059669]'
                                    : margin.marginPct > 0
                                      ? 'text-[#B45309]'
                                      : 'text-rose-600'
                                }`}
                              >
                                {margin.profit >= 0 ? '+' : ''}
                                {margin.marginPct}% ({margin.profit})
                              </p>
                            </div>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>

                        <td className="py-2.5 px-3 text-center">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={stockVal}
                            onChange={(e) =>
                              setInlineEdits((prev) => ({
                                ...prev,
                                [p.id]: { price: priceVal, stock: e.target.value },
                              }))
                            }
                            className={`w-16 px-2 py-1.5 rounded-lg border text-center text-xs font-bold tabular-nums ${
                              dirty ? 'border-[#059669] bg-emerald-50/40' : 'border-slate-300'
                            }`}
                            aria-label={`Stock for ${p.sku}`}
                          />
                        </td>

                        <td className="py-2.5 px-3 text-center">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleToggleFlag(p, 'inStock')}
                              disabled={isBusy}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                                p.inStock && p.stockQuantity > 0
                                  ? 'border-[#059669] text-[#059669] bg-emerald-50'
                                  : 'border-rose-300 text-rose-700 bg-rose-50'
                              }`}
                            >
                              {p.inStock && p.stockQuantity > 0
                                ? lang === 'ar'
                                  ? 'متوفر'
                                  : 'In Stock'
                                : lang === 'ar'
                                  ? 'نفد'
                                  : 'Out'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleFlag(p, 'active')}
                              disabled={isBusy}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer border ${
                                p.active
                                  ? 'border-slate-300 text-[#0F2942] bg-white'
                                  : 'border-slate-200 text-slate-400 bg-slate-50'
                              }`}
                            >
                              {p.active
                                ? lang === 'ar'
                                  ? 'ظاهر'
                                  : 'Active'
                                : lang === 'ar'
                                  ? 'مخفي'
                                  : 'Hidden'}
                            </button>
                          </div>
                        </td>

                        <td className="py-2.5 px-3 text-end">
                          <div className="inline-flex items-center gap-1.5">
                            {dirty && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleQuickSave(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#059669] hover:bg-[#047857] text-white text-xs font-bold cursor-pointer"
                              >
                                {savingId === p.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Check className="w-3.5 h-3.5" />
                                )}
                                <span>{lang === 'ar' ? 'حفظ' : 'Save'}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => {
                                setUploadError('');
                                setEditingProduct({ ...p, bulkTiers: sanitizeBulkTiers(p.bulkTiers) });
                              }}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-[#0F2942] hover:bg-slate-100 cursor-pointer"
                              aria-label="Edit"
                            >
                              <Edit3 className="w-4 h-4" />
                            </button>
                            {confirmDeleteId === p.id ? (
                              <div className="inline-flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="px-2 py-1 rounded-lg border border-slate-300 text-slate-600 text-[11px] font-bold cursor-pointer"
                                >
                                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => handleSingleDelete(p)}
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
                                >
                                  {deletingId === p.id && <Loader2 className="w-3 h-3 animate-spin" />}
                                  <span>{lang === 'ar' ? 'تأكيد الحذف' : 'Confirm'}</span>
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(p.id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                                aria-label="Delete"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Pagination */}
      {paginated.totalPages > 1 && (
        <div className="flex items-center justify-center gap-2">
          <button
            type="button"
            disabled={paginated.currentPage <= 1}
            onClick={() => setPage(paginated.currentPage - 1)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            {lang === 'ar' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            <span>{lang === 'ar' ? 'السابق' : 'Prev'}</span>
          </button>
          <span className="text-xs font-bold text-[#0F2942] tabular-nums px-2">
            {paginated.currentPage} / {paginated.totalPages}
          </span>
          <button
            type="button"
            disabled={paginated.currentPage >= paginated.totalPages}
            onClick={() => setPage(paginated.currentPage + 1)}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-white border border-slate-300 text-xs font-bold disabled:opacity-40 cursor-pointer"
          >
            <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
            {lang === 'ar' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </div>
      )}

      {/* Add/Edit Modal with Image Uploader, Purchase Cost Margin, & Bulk Volume Tiers */}
      {editingProduct && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4"
          onClick={() => setEditingProduct(null)}
        >
          <form
            onSubmit={handleModalSave}
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-2xl max-w-xl w-full border border-slate-200 shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            data-testid="admin-product-modal"
          >
            <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between shrink-0">
              <h3 className="font-bold text-base">
                {lang === 'ar' ? 'بيانات صنف الجملة' : 'Wholesale SKU Details'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              {/* Image Preview + Direct Photo Upload */}
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-3">
                  <img
                    src={
                      editingProduct.imageUrl ||
                      DEFAULT_IMAGE_BY_CATEGORY[editingProduct.category] ||
                      '/images/catalog/takeaway-packaging.jpg'
                    }
                    alt="Preview"
                    className="w-16 h-16 rounded-xl object-cover bg-slate-200 border border-slate-200 shrink-0"
                  />
                  <div className="flex-1 space-y-1.5 min-w-0">
                    <input
                      ref={imageInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleImageUpload}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={uploadingImage}
                      onClick={() => imageInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer"
                    >
                      {uploadingImage ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ImagePlus className="w-3.5 h-3.5 text-[#34D399]" />
                      )}
                      <span>
                        {uploadingImage
                          ? lang === 'ar'
                            ? 'جاري ضغط ورفع الصورة...'
                            : 'Uploading...'
                          : lang === 'ar'
                            ? 'رفع صورة من الجهاز / الكاميرا'
                            : 'Upload Photo from Device'}
                      </span>
                    </button>
                    <input
                      type="text"
                      dir="ltr"
                      value={editingProduct.imageUrl}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, imageUrl: e.target.value })
                      }
                      placeholder="/images/catalog/... or https://..."
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-latin"
                    />
                  </div>
                </div>
                {uploadError && <p className="text-rose-600 font-bold">{uploadError}</p>}
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pt-0.5">
                  {QUICK_GALLERY_PRESETS.map((preset) => (
                    <button
                      key={preset.url}
                      type="button"
                      onClick={() =>
                        setEditingProduct({ ...editingProduct, imageUrl: preset.url })
                      }
                      className={`px-2 py-1 rounded-lg border text-[11px] font-semibold whitespace-nowrap cursor-pointer ${
                        editingProduct.imageUrl === preset.url
                          ? 'border-[#059669] bg-emerald-50 text-[#047857]'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                      }`}
                    >
                      {lang === 'ar' ? preset.ar : preset.en}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">SKU *</span>
                  <input
                    type="text"
                    required
                    value={editingProduct.sku}
                    onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 font-latin"
                    data-testid="modal-sku-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'القسم' : 'Category'}</span>
                  <select
                    value={editingProduct.category}
                    onChange={(e) => {
                      const nextCat = e.target.value;
                      setEditingProduct({
                        ...editingProduct,
                        category: nextCat,
                        imageUrl:
                          editingProduct.imageUrl ||
                          DEFAULT_IMAGE_BY_CATEGORY[nextCat] ||
                          '/images/catalog/takeaway-packaging.jpg',
                      });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    data-testid="modal-category-select"
                  >
                    {allCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {lang === 'ar' ? c.ar : c.en}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'الاسم بالعربي *' : 'Arabic Name *'}</span>
                  <input
                    type="text"
                    required
                    value={editingProduct.nameAr}
                    onChange={(e) => setEditingProduct({ ...editingProduct, nameAr: e.target.value })}
                    placeholder={lang === 'ar' ? 'مثال: طماطم بلدي صندوق 7 كجم' : ''}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    data-testid="modal-name-ar-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'الاسم بالإنجليزي' : 'English Name'}</span>
                  <input
                    type="text"
                    value={editingProduct.nameEn}
                    onChange={(e) => setEditingProduct({ ...editingProduct, nameEn: e.target.value })}
                    placeholder="e.g. Fresh Tomatoes 7kg Crate"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                    data-testid="modal-name-en-input"
                  />
                </label>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'الوحدة' : 'Unit'}</span>
                  <select
                    value={editingProduct.unit}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, unit: e.target.value as WholesaleUnit })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300"
                  >
                    {(Object.keys(WHOLESALE_UNITS) as WholesaleUnit[]).map((u) => (
                      <option key={u} value={u}>
                        {WHOLESALE_UNITS[u].ar}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'سعر البيع *' : 'Sell Price *'}</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0.5"
                    required
                    value={editingProduct.price || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, price: Number(e.target.value) || 0 })
                    }
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 tabular-nums"
                    data-testid="modal-price-input"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'سعر العرض' : 'Sale Price'}</span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editingProduct.salePrice ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        salePrice: e.target.value ? Number(e.target.value) : undefined,
                      })
                    }
                    placeholder="—"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">
                    {lang === 'ar' ? 'تكلفة الشراء (خاص)' : 'Cost (Private)'}
                  </span>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    value={editingProduct.costPrice ?? ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        costPrice: e.target.value !== '' ? Number(e.target.value) : undefined,
                      })
                    }
                    placeholder="—"
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-300 tabular-nums"
                    data-testid="modal-cost-input"
                  />
                </label>
              </div>

              {modalMargin && (
                <div
                  className={`px-3 py-2 rounded-xl border text-xs font-bold flex items-center justify-between tabular-nums ${
                    modalMargin.marginPct >= 15
                      ? 'bg-emerald-50 border-emerald-200 text-[#047857]'
                      : modalMargin.marginPct > 0
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-rose-50 border-rose-200 text-rose-800'
                  }`}
                  data-testid="modal-margin-preview"
                >
                  <span>
                    {lang === 'ar'
                      ? 'هامش الربح المتوقع لكل وحدة (سري للمالك فقط):'
                      : 'Estimated Profit Margin per Unit (Admin-Only):'}
                  </span>
                  <span>
                    {modalMargin.profit >= 0 ? '+' : ''}
                    {formatSAR(modalMargin.profit, lang)} ({modalMargin.marginPct}%)
                  </span>
                </div>
              )}

              {/* Bulk Volume Price Tiers Editor */}
              <div className="p-3 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-bold text-[#0F2942]">
                    <Layers className="w-3.5 h-3.5 text-[#059669]" />
                    <span>
                      {lang === 'ar' ? 'شرائح خصم الكميات (اختياري)' : 'Bulk Volume Price Tiers (Optional)'}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={handleAddBulkTierRow}
                    disabled={(editingProduct.bulkTiers || []).length >= 5}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-[11px] font-bold text-[#0F2942] hover:bg-slate-100 cursor-pointer disabled:opacity-40"
                    data-testid="modal-add-tier-btn"
                  >
                    <Plus className="w-3 h-3 text-[#059669]" />
                    <span>{lang === 'ar' ? 'إضافة شريحة' : 'Add Tier'}</span>
                  </button>
                </div>

                {(editingProduct.bulkTiers || []).length === 0 ? (
                  <p className="text-[11px] text-slate-500">
                    {lang === 'ar'
                      ? 'مثال: عند طلب 5 كراتين فأكثر يصبح السعر 88 ر.س بدلاً من 95 ر.س.'
                      : 'Example: Order 5+ cartons for 88 SAR instead of 95 SAR.'}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {(editingProduct.bulkTiers || []).map((tier, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                        <label className="block space-y-1 min-w-0">
                          <span className="block text-[11px] font-semibold text-slate-600">
                            {lang === 'ar' ? 'من كمية' : 'Min Qty'}
                          </span>
                          <input
                            type="number"
                            min="2"
                            value={tier.minQty}
                            onChange={(e) =>
                              handleUpdateBulkTier(idx, {
                                minQty: Math.max(2, Math.floor(Number(e.target.value) || 2)),
                              })
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                            data-testid={`modal-tier-qty-${idx}`}
                          />
                        </label>
                        <label className="block space-y-1 min-w-0">
                          <span className="block text-[11px] font-semibold text-slate-600">
                            {lang === 'ar' ? 'سعر الوحدة' : 'Unit Price'}
                          </span>
                          <input
                            type="number"
                            step="0.5"
                            min="0.5"
                            value={tier.unitPrice}
                            onChange={(e) =>
                              handleUpdateBulkTier(idx, {
                                unitPrice: Math.max(0.5, Number(e.target.value) || 0.5),
                              })
                            }
                            className="w-full px-2.5 py-2 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                            data-testid={`modal-tier-price-${idx}`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemoveBulkTier(idx)}
                          className="p-2 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer min-h-[36px] min-w-[36px] flex items-center justify-center"
                          aria-label="Remove tier"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block space-y-1 sm:col-span-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'أدنى طلب (MOQ)' : 'MOQ'}</span>
                  <input
                    type="number"
                    min="1"
                    required
                    value={editingProduct.moq}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, moq: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'مواصفات العبوة' : 'Pack Specs'}</span>
                  <input
                    type="text"
                    value={editingProduct.packSpecsAr}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, packSpecsAr: e.target.value })
                    }
                    placeholder={lang === 'ar' ? 'مثال: 500 كوب / كرتون' : 'e.g. 500 pcs / carton'}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="font-bold text-slate-700">{lang === 'ar' ? 'المخزون الحالي' : 'Stock Qty'}</span>
                  <input
                    type="number"
                    min="0"
                    value={editingProduct.stockQuantity}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        stockQuantity: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 tabular-nums"
                  />
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={savingModal}
                onClick={() => setEditingProduct(null)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
              >
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={savingModal}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] disabled:opacity-60 text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
                data-testid="modal-save-sku-btn"
              >
                {savingModal && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>
                  {savingModal
                    ? lang === 'ar'
                      ? 'جاري الحفظ...'
                      : 'Saving...'
                    : lang === 'ar'
                      ? 'حفظ الصنف'
                      : 'Save SKU'}
                </span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* CSV Import Review Modal (Merge vs Replace + Smart Category Preview) */}
      {pendingCsvImport && (() => {
        const catBreakdown = Array.from(
          pendingCsvImport.items
            .reduce((map, item) => {
              map.set(item.category, (map.get(item.category) || 0) + 1);
              return map;
            }, new Map<string, number>())
            .entries()
        ).sort((a, b) => b[1] - a[1]);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
            onClick={() => !importingCsv && setPendingCsvImport(null)}
            data-testid="csv-import-review-modal"
          >
            <div
              className="bg-white rounded-2xl w-full max-w-lg border border-slate-200 shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-5 py-4 bg-[#0F2942] text-white flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold truncate">
                    {lang === 'ar' ? 'تأكيد استيراد ملف CSV' : 'Confirm CSV Catalog Import'}
                  </h3>
                  <p className="text-xs text-white/75 truncate" dir="ltr">
                    {pendingCsvImport.fileName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={importingCsv}
                  onClick={() => setPendingCsvImport(null)}
                  className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer disabled:opacity-40"
                  aria-label="Close"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="overflow-y-auto p-5 space-y-4">
                {/* Summary & Smart Category Breakdown */}
                <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between text-xs sm:text-sm">
                    <span className="font-bold text-slate-600">
                      {lang === 'ar' ? 'الأصناف المقروءة من الملف:' : 'Items detected in file:'}
                    </span>
                    <span className="font-extrabold text-[#0F2942] tabular-nums">
                      {pendingCsvImport.items.length}{' '}
                      {lang === 'ar' ? 'صنف' : 'items'}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {catBreakdown.map(([catId, count]) => (
                      <span
                        key={catId}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-bold text-[#0F2942]"
                      >
                        <span>{getCategoryLabel(catId, config, lang)}</span>
                        <span className="text-[#059669] tabular-nums">({count})</span>
                      </span>
                    ))}
                  </div>
                </div>

                {/* Merge vs Replace Mode Selector */}
                <div className="space-y-2.5">
                  <p className="text-xs font-extrabold text-[#0F2942]">
                    {lang === 'ar'
                      ? 'كيف تريد استيراد هذا الملف؟'
                      : 'How should this file be imported?'}
                  </p>

                  <label
                    className={`block p-3.5 rounded-xl border cursor-pointer transition-colors ${
                      csvImportMode === 'merge'
                        ? 'border-[#059669] bg-emerald-50/50'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                    data-testid="csv-mode-merge"
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name="csvImportMode"
                        value="merge"
                        checked={csvImportMode === 'merge'}
                        onChange={() => setCsvImportMode('merge')}
                        className="mt-1 accent-[#059669]"
                      />
                      <div className="space-y-0.5">
                        <span className="block text-sm font-extrabold text-[#0F2942]">
                          {lang === 'ar'
                            ? 'الاحتفاظ بالأصناف القديمة ودمج الملف (آمن)'
                            : 'Keep old items & merge this file (Safe)'}
                        </span>
                        <span className="block text-xs text-slate-600">
                          {lang === 'ar'
                            ? `يُبقي على أصنافك الحالية (${products.length} صنف)، يحدّث الأصناف المتطابقة، ويضيف الأصناف الجديدة فقط.`
                            : `Keeps your current ${products.length} items, updates matching SKUs, and adds new items.`}
                        </span>
                      </div>
                    </div>
                  </label>

                  <label
                    className={`block p-3.5 rounded-xl border cursor-pointer transition-colors ${
                      csvImportMode === 'replace'
                        ? 'border-rose-500 bg-rose-50/60'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                    data-testid="csv-mode-replace"
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="radio"
                        name="csvImportMode"
                        value="replace"
                        checked={csvImportMode === 'replace'}
                        onChange={() => setCsvImportMode('replace')}
                        className="mt-1 accent-rose-600"
                      />
                      <div className="space-y-0.5">
                        <span className="block text-sm font-extrabold text-rose-800">
                          {lang === 'ar'
                            ? 'استبدال جميع الأصناف القديمة بهذا الملف'
                            : 'Replace all old items with this file'}
                        </span>
                        <span className="block text-xs text-rose-700/90">
                          {lang === 'ar'
                            ? `سيتم حذف جميع الأصناف القديمة (${products.length} صنف) من المتجر نهائياً وعرض أصناف هذا الملف فقط.`
                            : `Permanently deletes all ${products.length} existing items and replaces the catalog with this file only.`}
                        </span>
                      </div>
                    </div>
                  </label>
                </div>

                {/* Sample Preview */}
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold text-slate-500">
                    {lang === 'ar' ? 'معاينة أول 5 أصناف:' : 'Preview (first 5 items):'}
                  </span>
                  <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden text-xs">
                    {pendingCsvImport.items.slice(0, 5).map((item) => (
                      <div
                        key={item.id}
                        className="px-3 py-2 flex items-center justify-between gap-2 bg-white"
                      >
                        <div className="min-w-0">
                          <p className="font-bold text-[#0F172A] truncate">{item.nameAr}</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {getCategoryLabel(item.category, config, lang)} · {item.packSpecsAr}
                          </p>
                        </div>
                        <span className="font-extrabold text-[#059669] tabular-nums shrink-0">
                          {formatSAR(item.price, lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  disabled={importingCsv}
                  onClick={() => setPendingCsvImport(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-xs sm:text-sm font-bold text-slate-700 cursor-pointer disabled:opacity-50"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={importingCsv}
                  onClick={handleConfirmCsvImport}
                  className={`inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl text-white text-xs sm:text-sm font-bold cursor-pointer disabled:opacity-50 min-h-[42px] ${
                    csvImportMode === 'replace'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-[#059669] hover:bg-[#047857]'
                  }`}
                  data-testid="csv-confirm-import-btn"
                >
                  {importingCsv && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {importingCsv
                      ? lang === 'ar'
                        ? 'جاري الاستيراد...'
                        : 'Importing...'
                      : csvImportMode === 'replace'
                        ? lang === 'ar'
                          ? `استبدال الكتالوج (${pendingCsvImport.items.length})`
                          : `Replace Catalog (${pendingCsvImport.items.length})`
                        : lang === 'ar'
                          ? `دمج واستيراد (${pendingCsvImport.items.length})`
                          : `Merge & Import (${pendingCsvImport.items.length})`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Floating Feedback Toast (visible even when scrolled down on mobile) */}
      {feedback && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-4 inset-x-4 z-50 flex justify-center pointer-events-none pb-safe"
          data-testid="admin-catalog-toast"
        >
          <div className="pointer-events-auto inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2942] text-white text-xs sm:text-sm font-bold shadow-xl border border-white/10 max-w-full">
            <Check className="w-4 h-4 text-[#34D399] shrink-0" />
            <span className="truncate">{feedback}</span>
          </div>
        </div>
      )}
    </div>
  );
};
