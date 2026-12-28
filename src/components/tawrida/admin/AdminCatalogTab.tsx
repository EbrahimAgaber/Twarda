import React, { useMemo, useRef, useState } from 'react';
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
} from 'lucide-react';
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
  formatSAR,
  getAllCategories,
  getCategoryLabel,
  getEffectivePrice,
  indexWholesaleProducts,
  normalizeArabicText,
  paginateItems,
  parseBulkTiersString,
  sanitizeBulkTiers,
  slugifyCategoryId,
} from '../../../utils/tawridaLogic';
import { uploadImageToServer } from '../../../utils/imageUploader';

interface AdminCatalogTabProps {
  products: WholesaleProduct[];
  config: StoreConfig;
  lang: Lang;
  onSaveProduct: (product: WholesaleProduct) => Promise<void>;
  onBulkImport: (products: WholesaleProduct[]) => Promise<void>;
  onDeleteProduct: (productId: string) => Promise<void>;
  onSaveConfig: (nextConfig: StoreConfig) => Promise<void>;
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

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export const AdminCatalogTab: React.FC<AdminCatalogTabProps> = ({
  products,
  config,
  lang,
  onSaveProduct,
  onBulkImport,
  onDeleteProduct,
  onSaveConfig,
}) => {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ProductCategory | 'all'>('all');
  const [page, setPage] = useState(1);
  const [inlineEdits, setInlineEdits] = useState<Record<string, { price: string; stock: string }>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [editingProduct, setEditingProduct] = useState<WholesaleProduct | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [feedback, setFeedback] = useState('');

  // Custom Categories Manager panel state
  const [showCategoriesPanel, setShowCategoriesPanel] = useState(false);
  const [newCatAr, setNewCatAr] = useState('');
  const [newCatEn, setNewCatEn] = useState('');
  const [savingCategory, setSavingCategory] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const allCategories = useMemo(() => getAllCategories(config), [config]);
  const indexed = useMemo(() => indexWholesaleProducts(products), [products]);

  const filtered = useMemo(() => {
    const q = normalizeArabicText(search);
    return indexed.filter((p) => {
      if (category !== 'all' && p.category !== category) return false;
      if (!q) return true;
      return (
        p._searchIndex.includes(q) ||
        p.sku.toLowerCase().includes(q)
      );
    });
  }, [indexed, search, category]);

  const paginated = useMemo(
    () => paginateItems(filtered, page, CATALOG_PAGE_SIZE),
    [filtered, page]
  );

  const flashMessage = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(''), 3000);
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
    } finally {
      setSavingCategory(false);
    }
  };

  const handleRemoveCustomCategory = async (catId: string) => {
    if (BUILTIN_CATEGORY_IDS.has(catId)) return;
    setSavingCategory(true);
    try {
      const nextCustom = (config.customCategories || []).filter((c) => c.id !== catId);
      await onSaveConfig({ ...config, customCategories: nextCustom });
      if (category === catId) setCategory('all');
      flashMessage(lang === 'ar' ? 'تم حذف القسم المخصص' : 'Removed custom category');
    } finally {
      setSavingCategory(false);
    }
  };

  const handleQuickSave = async (product: WholesaleProduct) => {
    const draft = inlineEdits[product.id];
    if (!draft) return;
    const nextPrice = Math.max(0.5, Number(draft.price) || product.price);
    const nextStock = Math.max(0, Math.floor(Number(draft.stock) || 0));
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
    } finally {
      setSavingId(null);
    }
  };

  const handleToggleFlag = async (product: WholesaleProduct, field: 'active' | 'inStock') => {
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
    } finally {
      setSavingId(null);
    }
  };

  const triggerDownload = (content: string, filename: string) => {
    const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCsv = () => {
    triggerDownload(exportTawridaCatalogCsv(products), 'tawrida-catalog.csv');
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
    triggerDownload(template, 'tawrida-import-template.csv');
  };

  const handleImportCsv = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const lines = text
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .filter((l) => l.trim().length > 0);
      if (lines.length < 2) return;

      const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
      const col = (name: string) => headers.indexOf(name);
      const parsed: WholesaleProduct[] = [];

      for (let i = 1; i < lines.length; i++) {
        const cells = parseCsvLine(lines[i]);
        const sku = (cells[col('sku')] || `TW-SKU-${Date.now()}-${i}`).trim();
        const nameAr = (cells[col('name_ar')] || cells[col('name')] || '').trim();
        const nameEn = (cells[col('name_en')] || nameAr).trim();
        if (!nameAr) continue;

        const rawCat = (cells[col('category')] || 'disposables').trim();
        const cat = /^[a-zA-Z0-9_\-]+$/.test(rawCat) ? rawCat : slugifyCategoryId(rawCat);
        const rawUnit = (cells[col('unit')] || 'carton').trim() as WholesaleUnit;
        const unit: WholesaleUnit = rawUnit in WHOLESALE_UNITS ? rawUnit : 'carton';
        const rawPriceStr = (cells[col('price')] ?? '').trim();
        const rawPriceNum = rawPriceStr === '' ? NaN : Number(rawPriceStr);
        const price = Number.isFinite(rawPriceNum) && rawPriceNum >= 0 ? rawPriceNum : 10;
        const rawSale = Number(cells[col('sale_price')]);
        const salePrice = Number.isFinite(rawSale) && rawSale > 0 && rawSale < price ? rawSale : undefined;
        const rawCost = Number(cells[col('cost_price')]);
        const costPrice = Number.isFinite(rawCost) && rawCost >= 0 && cells[col('cost_price')] ? rawCost : undefined;
        const bulkTiers = parseBulkTiersString(cells[col('bulk_tiers')]);
        const rawStockStr = (cells[col('stock')] ?? '').trim();
        const rawStockNum = rawStockStr === '' ? NaN : Number(rawStockStr);
        const stockQuantity = Number.isFinite(rawStockNum) ? Math.max(0, Math.floor(rawStockNum)) : 50;
        const moq = Math.max(1, Math.floor(Number(cells[col('moq')]) || 1));
        const safeId = `prod_${sku.toLowerCase().replace(/[^a-z0-9_-]/g, '') || `${Date.now()}_${i}`}`;

        parsed.push({
          id: safeId,
          sku,
          nameAr,
          nameEn,
          category: cat,
          unit,
          unitLabelAr: WHOLESALE_UNITS[unit].ar,
          unitLabelEn: WHOLESALE_UNITS[unit].en,
          packSpecsAr: cells[col('pack_specs_ar')] || WHOLESALE_UNITS[unit].ar,
          packSpecsEn: cells[col('pack_specs_en')] || WHOLESALE_UNITS[unit].en,
          price,
          ...(salePrice ? { salePrice } : {}),
          ...(costPrice !== undefined ? { costPrice } : {}),
          ...(bulkTiers.length > 0 ? { bulkTiers } : {}),
          moq,
          stockQuantity,
          inStock: stockQuantity > 0,
          active: (cells[col('active')] || 'yes').toLowerCase() !== 'no',
          imageUrl:
            cells[col('image_url')] ||
            DEFAULT_IMAGE_BY_CATEGORY[cat] ||
            '/images/catalog/takeaway-packaging.jpg',
          updatedAt: new Date().toISOString(),
        });
      }

      if (parsed.length > 0) {
        await onBulkImport(parsed);
        flashMessage(
          lang === 'ar'
            ? `تم استيراد ${parsed.length} صنف وحفظها في السحابة`
            : `Imported & synced ${parsed.length} items`
        );
      }
    } finally {
      e.target.value = '';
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
    if (!editingProduct || !editingProduct.nameAr.trim()) return;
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
  };

  const modalMargin = editingProduct
    ? calculateProfitMargin(getEffectivePrice(editingProduct, 1), editingProduct.costPrice)
    : null;

  return (
    <div className="space-y-4" data-testid="admin-catalog-tab">
      {/* Hidden CSV Input */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".csv,text/csv"
        onChange={handleImportCsv}
        className="hidden"
      />

      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder={lang === 'ar' ? 'ابحث في الكتالوج...' : 'Search catalog...'}
              className="w-full ps-10 pe-4 py-2.5 rounded-xl border border-slate-300 bg-[#F8FAFC] text-sm"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={category}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2.5 rounded-xl border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] bg-[#F8FAFC]"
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
              onClick={() => setShowCategoriesPanel((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border text-xs font-bold cursor-pointer ${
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
              onClick={handleDownloadTemplate}
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#0F2942] cursor-pointer"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 text-[#0F2942]" />
              <span>{lang === 'ar' ? 'نموذج CSV' : 'CSV Template'}</span>
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#0F2942] cursor-pointer"
              data-testid="admin-import-csv-btn"
            >
              <Upload className="w-3.5 h-3.5 text-[#059669]" />
              <span>{lang === 'ar' ? 'استيراد CSV' : 'Import CSV'}</span>
            </button>

            {products.length > 0 && (
              <button
                type="button"
                onClick={handleExportCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-xs font-bold text-[#0F2942] cursor-pointer"
              >
                <Download className="w-3.5 h-3.5 text-[#059669]" />
                <span>{lang === 'ar' ? 'تصدير CSV' : 'Export CSV'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={openNewProductModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-xs sm:text-sm font-bold cursor-pointer min-h-[42px]"
              data-testid="admin-add-sku-btn"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة صنف' : 'Add SKU'}</span>
            </button>
          </div>
        </div>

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
                className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                data-testid="new-category-ar-input"
              />
              <input
                type="text"
                value={newCatEn}
                onChange={(e) => setNewCatEn(e.target.value)}
                placeholder={lang === 'ar' ? 'الاسم بالإنجليزي (مثال: Spices & Sauces)' : 'English name (e.g. Spices & Sauces)'}
                className="flex-1 min-w-[160px] px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold"
                data-testid="new-category-en-input"
              />
              <button
                type="submit"
                disabled={savingCategory}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-xl bg-[#0F2942] hover:bg-[#173A5C] text-white text-xs font-bold cursor-pointer min-h-[36px]"
                data-testid="add-category-submit-btn"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{lang === 'ar' ? 'إضافة قسم' : 'Add Category'}</span>
              </button>
            </form>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-500">
          <span className="font-semibold tabular-nums">
            {products.length === 0
              ? lang === 'ar'
                ? 'الكتالوج فارغ — جاهز لإضافة أصنافك الأولى'
                : 'Catalog is empty — ready for your first items'
              : lang === 'ar'
                ? `عرض ${paginated.startIndex + 1}–${paginated.endIndex} من ${paginated.totalItems} صنف (36 صنف/صفحة)`
                : `Showing ${paginated.startIndex + 1}–${paginated.endIndex} of ${paginated.totalItems} SKUs (36/page)`}
          </span>
          {feedback && <span className="font-bold text-[#059669]">{feedback}</span>}
        </div>
      </div>

      {/* Empty Catalog Onboarding Card OR Paginated Table */}
      {products.length === 0 ? (
        <div
          className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-4"
          data-testid="admin-catalog-empty"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#059669]/10 text-[#059669] flex items-center justify-center mx-auto">
            <PackagePlus className="w-7 h-7" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base sm:text-lg font-extrabold text-[#0F2942]">
              {lang === 'ar' ? 'ابدأ ببناء كتالوج توريدة الخاص بك' : 'Start Building Your Tawrida Catalog'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              {lang === 'ar'
                ? 'أضف أصناف الجملة يدوياً مع صورها وتكلفتها وخصومات الكميات، أو استورد جدولك بالكامل من ملف CSV دفعة واحدة.'
                : 'Add wholesale SKUs with photos, cost margins, and bulk price tiers, or bulk-import your spreadsheet via CSV.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={openNewProductModal}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-bold cursor-pointer min-h-[46px]"
            >
              <Plus className="w-4 h-4" />
              <span>{lang === 'ar' ? 'إضافة أول صنف' : 'Add First Item'}</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-sm font-bold cursor-pointer min-h-[46px]"
            >
              <Upload className="w-4 h-4 text-[#059669]" />
              <span>{lang === 'ar' ? 'استيراد ملف CSV' : 'Import CSV File'}</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="bg-[#F8FAFC] border-b border-slate-200 text-xs font-bold text-slate-600">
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
                  const dirty = Boolean(draft);
                  const margin = calculateProfitMargin(getEffectivePrice(p, 1), p.costPrice);
                  const tiers = sanitizeBulkTiers(p.bulkTiers);

                  return (
                    <tr
                      key={p.id}
                      className="border-b border-slate-100 hover:bg-slate-50/70"
                      data-testid={`admin-product-row-${p.sku}`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2.5">
                          <img
                            src={p.imageUrl}
                            alt={p.nameAr}
                            loading="lazy"
                            decoding="async"
                            className="w-10 h-10 rounded-lg object-cover bg-slate-100 shrink-0"
                          />
                          <div className="min-w-0">
                            <p className="font-bold text-[#0F172A] truncate max-w-[220px]">
                              {lang === 'ar' ? p.nameAr : p.nameEn}
                            </p>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                              <bdi dir="ltr" className="font-latin">{p.sku}</bdi>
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
                          type="number"
                          step="0.5"
                          min="0.5"
                          value={priceVal}
                          onChange={(e) =>
                            setInlineEdits((prev) => ({
                              ...prev,
                              [p.id]: { price: e.target.value, stock: stockVal },
                            }))
                          }
                          className="w-20 px-2 py-1.5 rounded-lg border border-slate-300 text-center text-xs font-bold tabular-nums"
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
                          type="number"
                          min="0"
                          value={stockVal}
                          onChange={(e) =>
                            setInlineEdits((prev) => ({
                              ...prev,
                              [p.id]: { price: priceVal, stock: e.target.value },
                            }))
                          }
                          className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 text-center text-xs font-bold tabular-nums"
                          aria-label={`Stock for ${p.sku}`}
                        />
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleFlag(p, 'inStock')}
                            disabled={savingId === p.id}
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
                            disabled={savingId === p.id}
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
                              disabled={savingId === p.id}
                              onClick={() => handleQuickSave(p)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#059669] text-white text-xs font-bold cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>{lang === 'ar' ? 'حفظ' : 'Save'}</span>
                            </button>
                          )}
                          <button
                            type="button"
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
                            <button
                              type="button"
                              onClick={async () => {
                                await onDeleteProduct(p.id);
                                setConfirmDeleteId(null);
                              }}
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              {lang === 'ar' ? 'تأكيد الحذف' : 'Confirm'}
                            </button>
                          ) : (
                            <button
                              type="button"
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
                      <div key={idx} className="flex items-center gap-2">
                        <label className="flex items-center gap-1.5 flex-1">
                          <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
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
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                            data-testid={`modal-tier-qty-${idx}`}
                          />
                        </label>
                        <label className="flex items-center gap-1.5 flex-1">
                          <span className="text-[11px] font-semibold text-slate-600 whitespace-nowrap">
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
                            className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white font-bold tabular-nums"
                            data-testid={`modal-tier-price-${idx}`}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => handleRemoveBulkTier(idx)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          aria-label="Remove tier"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 font-bold cursor-pointer"
                >
                  {lang === 'ar' ? 'إلغاء' : 'Cancel'}
                </button>
                <button
                  type="submit"
                  className="px-5 py-2.5 rounded-xl bg-[#059669] hover:bg-[#047857] text-white font-bold cursor-pointer"
                  data-testid="modal-save-sku-btn"
                >
                  {lang === 'ar' ? 'حفظ الصنف' : 'Save SKU'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
