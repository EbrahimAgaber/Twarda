import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import {
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  PackageOpen,
  PlusCircle,
  List,
  LayoutGrid,
} from 'lucide-react';
import {
  PRODUCE_AISLES,
  type Lang,
  type ProduceAisleId,
  type ProductCategory,
  type StoreConfig,
  type WholesaleProduct,
} from '../../types/tawrida';
import {
  CATALOG_PAGE_SIZE,
  filterIndexedProducts,
  getAllCategories,
  getCategoryLabel,
  indexWholesaleProducts,
  paginateItems,
} from '../../utils/tawridaLogic';
import {
  classifyProduceAisle,
  sortCatalogProductsForKitchen,
} from '../../utils/kitchenListLogic';
import { WholesaleProductCard } from './WholesaleProductCard';
import { WholesaleCompactRow } from './WholesaleCompactRow';

interface WholesaleCatalogProps {
  products: WholesaleProduct[];
  config?: StoreConfig;
  cartMap: Record<string, number>;
  pinnedProductIds?: Set<string>;
  lang: Lang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onTogglePin?: (productId: string) => void;
  onNavigateAdmin?: () => void;
}

export const WholesaleCatalog: React.FC<WholesaleCatalogProps> = ({
  products,
  config,
  cartMap,
  pinnedProductIds,
  lang,
  onAdd,
  onChangeQty,
  onTogglePin,
  onNavigateAdmin,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'all'>('all');
  const [selectedAisle, setSelectedAisle] = useState<ProduceAisleId | 'all'>('all');
  const [userViewMode, setUserViewMode] = useState<'auto' | 'sheet' | 'cards'>('auto');
  const [currentPage, setCurrentPage] = useState(1);

  const deferredQuery = useDeferredValue(searchQuery);

  const categories = useMemo(() => {
    const known = getAllCategories(config);
    const knownIds = new Set(known.map((c) => c.id));
    const extras: Array<{ id: string; ar: string; en: string }> = [];
    for (const p of products) {
      if (p.active && p.category && !knownIds.has(p.category)) {
        knownIds.add(p.category);
        extras.push({ id: p.category, ar: p.category, en: p.category });
      }
    }
    return [...known, ...extras];
  }, [config, products]);

  // Sort logically by kitchen workflow & staple family BEFORE indexing
  const sortedProducts = useMemo(() => sortCatalogProductsForKitchen(products), [products]);
  const indexedProducts = useMemo(() => indexWholesaleProducts(sortedProducts), [sortedProducts]);

  const categoryCounts = useMemo(() => {
    const active = sortedProducts.filter((p) => p.active);
    const counts: Record<string, number> = { all: active.length };
    for (const c of categories) {
      counts[c.id] = 0;
    }
    for (const p of active) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [sortedProducts, categories]);

  const visibleCategoryIds = useMemo(() => {
    const nonEmpty = categories.filter((c) => (categoryCounts[c.id] || 0) > 0).map((c) => c.id);
    return nonEmpty.length > 0 ? nonEmpty : categories.map((c) => c.id);
  }, [categories, categoryCounts]);

  // Treat catalog as Produce-focused when user selects Produce OR when Produce is the dominant/only category
  const isViewingProduce =
    selectedCategory === 'produce' ||
    (selectedCategory === 'all' &&
      visibleCategoryIds.length === 1 &&
      visibleCategoryIds[0] === 'produce');

  // Compact Quick Order Sheet is default for Produce (and can be toggled anytime)
  const effectiveViewMode: 'sheet' | 'cards' =
    userViewMode === 'auto' ? (isViewingProduce ? 'sheet' : 'cards') : userViewMode;

  // Produce sub-aisle counts
  const produceAisleCounts = useMemo(() => {
    const counts: Record<ProduceAisleId, number> = {
      cooking_basics: 0,
      salad_veg: 0,
      herbs_greens: 0,
      citrus_fruits: 0,
      other_produce: 0,
    };
    for (const p of sortedProducts) {
      if (!p.active || p.category !== 'produce') continue;
      const aisle = classifyProduceAisle(p);
      counts[aisle] += 1;
    }
    return counts;
  }, [sortedProducts]);

  const visibleProduceAisles = useMemo(
    () => PRODUCE_AISLES.filter((a) => produceAisleCounts[a.id] > 0),
    [produceAisleCounts]
  );

  // Reset sub-aisle whenever leaving produce
  useEffect(() => {
    if (!isViewingProduce && selectedAisle !== 'all') {
      setSelectedAisle('all');
    }
  }, [isViewingProduce, selectedAisle]);

  const filteredProducts = useMemo(() => {
    const base = filterIndexedProducts(indexedProducts, deferredQuery, selectedCategory);
    if (isViewingProduce && selectedAisle !== 'all') {
      return base.filter((p) => p.category === 'produce' && classifyProduceAisle(p) === selectedAisle);
    }
    return base;
  }, [indexedProducts, deferredQuery, selectedCategory, isViewingProduce, selectedAisle]);

  // Smart Produce Sub-Aisle sections when browsing all Produce with no search query
  const produceAisleGroups = useMemo(() => {
    if (!isViewingProduce || selectedAisle !== 'all' || deferredQuery.trim() !== '') return [];
    const byAisle = new Map<ProduceAisleId, typeof filteredProducts>();
    for (const item of filteredProducts) {
      if (item.category !== 'produce') continue;
      const aisle = classifyProduceAisle(item);
      const list = byAisle.get(aisle) || [];
      list.push(item);
      byAisle.set(aisle, list);
    }
    return PRODUCE_AISLES.filter((a) => (byAisle.get(a.id)?.length || 0) > 0).map((aisle) => ({
      aisle,
      items: byAisle.get(aisle.id) || [],
    }));
  }, [isViewingProduce, selectedAisle, deferredQuery, filteredProducts]);

  const showGroupedByProduceAisle =
    isViewingProduce &&
    selectedAisle === 'all' &&
    deferredQuery.trim() === '' &&
    produceAisleGroups.length > 1;

  // Smart category groups when browsing "All Items" across multiple categories
  const categoryGroups = useMemo(() => {
    if (selectedCategory !== 'all' || deferredQuery.trim() !== '' || showGroupedByProduceAisle) {
      return [];
    }
    const byCat = new Map<string, typeof filteredProducts>();
    for (const item of filteredProducts) {
      const list = byCat.get(item.category) || [];
      list.push(item);
      byCat.set(item.category, list);
    }
    const orderedIds = [
      ...categories.map((c) => c.id).filter((id) => byCat.has(id)),
      ...Array.from(byCat.keys()).filter((id) => !categories.some((c) => c.id === id)),
    ];
    return orderedIds.map((catId) => ({
      catId,
      label: getCategoryLabel(catId, config, lang),
      items: byCat.get(catId) || [],
    }));
  }, [
    filteredProducts,
    selectedCategory,
    deferredQuery,
    showGroupedByProduceAisle,
    categories,
    config,
    lang,
  ]);

  const showGroupedByCategory =
    selectedCategory === 'all' &&
    deferredQuery.trim() === '' &&
    !showGroupedByProduceAisle &&
    categoryGroups.length > 1;

  const GROUP_PREVIEW_LIMIT = effectiveViewMode === 'sheet' ? 16 : 12;
  const AISLE_PREVIEW_LIMIT = effectiveViewMode === 'sheet' ? 20 : 12;

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredQuery, selectedCategory, selectedAisle]);

  const paginated = useMemo(
    () => paginateItems(filteredProducts, currentPage, CATALOG_PAGE_SIZE),
    [filteredProducts, currentPage]
  );

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    window.scrollTo({ top: 180, behavior: 'smooth' });
  };

  const renderProductCollection = (
    items: WholesaleProduct[],
    mode: 'sheet' | 'cards',
    categoryLabelOverride?: string
  ) => {
    if (mode === 'sheet') {
      return (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2" data-testid="catalog-sheet-list">
          {items.map((product) => (
            <WholesaleCompactRow
              key={product.id}
              product={product}
              qtyInCart={cartMap[product.id] || 0}
              isPinned={pinnedProductIds?.has(product.id) || false}
              lang={lang}
              onAdd={onAdd}
              onChangeQty={onChangeQty}
              onTogglePin={onTogglePin}
            />
          ))}
        </div>
      );
    }

    return (
      <div
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4"
        data-testid="catalog-grid"
      >
        {items.map((product) => (
          <WholesaleProductCard
            key={product.id}
            product={product}
            categoryLabel={categoryLabelOverride || getCategoryLabel(product.category, config, lang)}
            qtyInCart={cartMap[product.id] || 0}
            isPinned={pinnedProductIds?.has(product.id) || false}
            lang={lang}
            onAdd={onAdd}
            onChangeQty={onChangeQty}
            onTogglePin={onTogglePin}
          />
        ))}
      </div>
    );
  };

  return (
    <section className="space-y-4" aria-label={lang === 'ar' ? 'كتالوج الجملة' : 'Wholesale Catalog'}>
      {/* Search + Category + Produce Sub-Aisle Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
            <input
              type="text"
              inputMode="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={
                lang === 'ar'
                  ? 'ابحث باسم الصنف (طماطم، خيار، بقدونس، أكواب) أو SKU...'
                  : 'Search by Arabic/English name or SKU...'
              }
              className="w-full ps-10 pe-10 py-3 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white text-sm font-medium text-[#0F172A] min-h-[46px]"
              data-testid="catalog-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-200/70 cursor-pointer"
                aria-label={lang === 'ar' ? 'مسح البحث' : 'Clear search'}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* 1-Tap Compact Sheet vs Photo Cards View Switcher */}
          <div
            className="inline-flex items-center p-1 rounded-xl bg-[#F8FAFC] border border-slate-200 shrink-0"
            role="group"
            aria-label={lang === 'ar' ? 'طريقة العرض' : 'View mode'}
          >
            <button
              type="button"
              onClick={() => setUserViewMode('sheet')}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer min-h-[38px] ${
                effectiveViewMode === 'sheet'
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-600 hover:text-[#0F2942]'
              }`}
              title={lang === 'ar' ? 'ورقة طلب سريعة (صفوف مدمجة)' : 'Quick Order Sheet'}
              data-testid="view-mode-sheet-btn"
            >
              <List className="w-4 h-4" />
              <span className="hidden sm:inline">
                {lang === 'ar' ? 'قائمة سريعة' : 'Quick Sheet'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setUserViewMode('cards')}
              className={`inline-flex items-center gap-1 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer min-h-[38px] ${
                effectiveViewMode === 'cards'
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-600 hover:text-[#0F2942]'
              }`}
              title={lang === 'ar' ? 'بطاقات بالصور' : 'Photo Cards'}
              data-testid="view-mode-cards-btn"
            >
              <LayoutGrid className="w-4 h-4" />
              <span className="hidden sm:inline">
                {lang === 'ar' ? 'بطاقات' : 'Cards'}
              </span>
            </button>
          </div>
        </div>

        {/* Main Category Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
          {(['all', ...visibleCategoryIds] as Array<string>).map((cat) => {
            const active = selectedCategory === cat;
            const label =
              cat === 'all'
                ? lang === 'ar'
                  ? 'كل الأصناف'
                  : 'All Items'
                : getCategoryLabel(cat, config, lang);
            const count = categoryCounts[cat] || 0;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  setSelectedAisle('all');
                }}
                className={`px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer min-h-[40px] border ${
                  active
                    ? 'bg-[#0F2942] text-white border-[#0F2942]'
                    : 'bg-[#F8FAFC] text-[#0F172A] border-slate-200 hover:border-slate-300 hover:bg-slate-100'
                }`}
                data-testid={`category-tab-${cat}`}
              >
                <span>{label}</span>
                <span
                  className={`ms-1.5 text-[11px] tabular-nums ${
                    active ? 'text-[#34D399]' : 'text-slate-500'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Smart Kitchen Sub-Aisles for Fresh Produce */}
        {isViewingProduce && visibleProduceAisles.length > 1 && (
          <div
            className="pt-2 border-t border-slate-100 flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5"
            data-testid="produce-aisle-tabs"
          >
            <button
              type="button"
              onClick={() => setSelectedAisle('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer min-h-[34px] border ${
                selectedAisle === 'all'
                  ? 'bg-[#059669] text-white border-[#059669]'
                  : 'bg-emerald-50/50 text-[#0F2942] border-emerald-200 hover:bg-emerald-50'
              }`}
              data-testid="produce-aisle-all"
            >
              {lang === 'ar' ? 'كل الأقسام' : 'All Stations'}
            </button>
            {visibleProduceAisles.map((aisle) => {
              const active = selectedAisle === aisle.id;
              return (
                <button
                  key={aisle.id}
                  type="button"
                  onClick={() => setSelectedAisle(aisle.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold whitespace-nowrap transition-colors cursor-pointer min-h-[34px] border ${
                    active
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:text-[#0F2942]'
                  }`}
                  data-testid={`produce-aisle-${aisle.id}`}
                >
                  <span>{lang === 'ar' ? aisle.ar : aisle.en}</span>
                  <span
                    className={`ms-1 text-[11px] tabular-nums ${
                      active ? 'text-white/90' : 'text-slate-400'
                    }`}
                  >
                    ({produceAisleCounts[aisle.id]})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Results Count Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs sm:text-sm text-slate-600">
        <p className="font-semibold tabular-nums" data-testid="catalog-count-label">
          {categoryCounts.all === 0
            ? lang === 'ar'
              ? 'الكتالوج فارغ حالياً (0 أصناف)'
              : 'Catalog is currently empty (0 items)'
            : showGroupedByProduceAisle
              ? lang === 'ar'
                ? `${produceAisleGroups.length} أقسام مطبخ · ${filteredProducts.length} صنف مرتبة حسب الاستخدام`
                : `${produceAisleGroups.length} kitchen stations · ${filteredProducts.length} items organized by use`
              : showGroupedByCategory
                ? lang === 'ar'
                  ? `${categoryGroups.length} أقسام · إجمالي ${filteredProducts.length} صنف جملة`
                  : `${categoryGroups.length} categories · ${filteredProducts.length} wholesale items`
                : paginated.totalItems === 0
                  ? lang === 'ar'
                    ? 'لا توجد أصناف مطابقة للبحث'
                    : 'No matching wholesale items'
                  : lang === 'ar'
                    ? `عرض ${paginated.startIndex + 1}–${paginated.endIndex} من أصل ${paginated.totalItems} صنف جملة`
                    : `Showing ${paginated.startIndex + 1}–${paginated.endIndex} of ${paginated.totalItems} wholesale items`}
        </p>
        {!showGroupedByCategory && !showGroupedByProduceAisle && paginated.totalPages > 1 && (
          <span className="text-xs font-bold text-[#0F2942] tabular-nums">
            {lang === 'ar'
              ? `صفحة ${paginated.currentPage} من ${paginated.totalPages}`
              : `Page ${paginated.currentPage} of ${paginated.totalPages}`}
          </span>
        )}
      </div>

      {/* Product Display */}
      {categoryCounts.all === 0 ? (
        <div
          className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-4"
          data-testid="storefront-catalog-empty"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#0F2942]/5 text-[#0F2942] flex items-center justify-center mx-auto">
            <PackageOpen className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942]">
              {lang === 'ar'
                ? 'الكتالوج قيد التجهيز — لم تُضف أصناف بعد'
                : 'Wholesale catalog is empty'}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              {lang === 'ar'
                ? 'أضف أصناف الجملة أو استورد ملف CSV من لوحة الإدارة ليظهر المخزون والأسعار هنا فوراً للمطاعم.'
                : 'Add wholesale items or import a CSV sheet from the Admin Portal so restaurants can start ordering immediately.'}
            </p>
          </div>
          {onNavigateAdmin && (
            <div className="pt-1">
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-bold cursor-pointer min-h-[44px] transition-colors"
                data-testid="empty-storefront-open-admin"
              >
                <PlusCircle className="w-4 h-4" />
                <span>
                  {lang === 'ar' ? 'فتح لوحة الإدارة لإضافة الأصناف' : 'Open Admin Portal to Add Items'}
                </span>
              </button>
            </div>
          )}
        </div>
      ) : showGroupedByProduceAisle ? (
        <div className="space-y-6" data-testid="catalog-produce-aisle-sections">
          {produceAisleGroups.map(({ aisle, items }) => {
            const visibleItems = items.slice(0, AISLE_PREVIEW_LIMIT);
            const hasMore = items.length > AISLE_PREVIEW_LIMIT;
            return (
              <div
                key={aisle.id}
                className="space-y-2.5"
                data-testid={`produce-section-${aisle.id}`}
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-1.5 border-b border-slate-200">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <h2 className="text-sm sm:text-base font-extrabold text-[#0F2942] truncate">
                        {lang === 'ar' ? aisle.ar : aisle.en}
                      </h2>
                      <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#059669] text-xs font-extrabold tabular-nums shrink-0">
                        {items.length}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 truncate mt-0.5">
                      {lang === 'ar' ? aisle.hintAr : aisle.hintEn}
                    </p>
                  </div>
                  {hasMore && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAisle(aisle.id);
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#059669] hover:text-[#047857] cursor-pointer shrink-0"
                    >
                      <span>
                        {lang === 'ar' ? `عرض الكل (${items.length})` : `View All (${items.length})`}
                      </span>
                      {lang === 'ar' ? (
                        <ChevronLeft className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {renderProductCollection(visibleItems, effectiveViewMode)}

                {hasMore && (
                  <div className="pt-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAisle(aisle.id);
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:border-[#059669] hover:text-[#059669] text-xs font-bold text-[#0F2942] transition-colors cursor-pointer min-h-[40px]"
                    >
                      <span>
                        {lang === 'ar'
                          ? `عرض كل أصناف ${aisle.ar} (${items.length})`
                          : `Show all ${aisle.en} (${items.length})`}
                      </span>
                      {lang === 'ar' ? (
                        <ChevronLeft className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : showGroupedByCategory ? (
        <div className="space-y-6" data-testid="catalog-grouped-sections">
          {categoryGroups.map((group) => {
            // Produce defaults to Compact Sheet even inside the "All Items" grouped overview unless user forced Cards
            const groupMode: 'sheet' | 'cards' =
              userViewMode === 'auto'
                ? group.catId === 'produce'
                  ? 'sheet'
                  : 'cards'
                : userViewMode;
            const visibleItems = group.items.slice(0, GROUP_PREVIEW_LIMIT);
            const hasMore = group.items.length > GROUP_PREVIEW_LIMIT;
            return (
              <div
                key={group.catId}
                className="space-y-3"
                data-testid={`catalog-group-${group.catId}`}
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-1 border-b border-slate-200">
                  <div className="flex items-center gap-2 min-w-0">
                    <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942] truncate">
                      {group.label}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full bg-[#0F2942]/8 text-[#0F2942] text-xs font-extrabold tabular-nums shrink-0">
                      {group.items.length}
                    </span>
                  </div>
                  {hasMore && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory(group.catId);
                        setSelectedAisle('all');
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#059669] hover:text-[#047857] cursor-pointer shrink-0"
                    >
                      <span>
                        {lang === 'ar'
                          ? `تصفح حسب الأقسام (${group.items.length})`
                          : `Browse Stations (${group.items.length})`}
                      </span>
                      {lang === 'ar' ? (
                        <ChevronLeft className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronRight className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>

                {renderProductCollection(visibleItems, groupMode, group.label)}

                {hasMore && (
                  <div className="pt-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedCategory(group.catId);
                        setSelectedAisle('all');
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#059669] hover:text-[#059669] text-xs sm:text-sm font-bold text-[#0F2942] transition-colors cursor-pointer min-h-[42px]"
                    >
                      <span>
                        {lang === 'ar'
                          ? `عرض كل أصناف ${group.label} (${group.items.length})`
                          : `Browse all ${group.label} (${group.items.length})`}
                      </span>
                      {lang === 'ar' ? (
                        <ChevronLeft className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : paginated.pageItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-10 text-center space-y-3">
          <PackageOpen className="w-10 h-10 text-slate-300 mx-auto" />
          <p className="text-sm font-bold text-[#0F2942]">
            {lang === 'ar' ? 'لم نجد أصناف مطابقة' : 'No matching items found'}
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSelectedCategory('all');
              setSelectedAisle('all');
            }}
            className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold cursor-pointer"
          >
            {lang === 'ar' ? 'إظهار جميع الأصناف' : 'Show All Products'}
          </button>
        </div>
      ) : (
        renderProductCollection(paginated.pageItems, effectiveViewMode)
      )}

      {/* Explicit Pagination Controls (shown when viewing a single aisle/category or search results) */}
      {!showGroupedByCategory && !showGroupedByProduceAisle && paginated.totalPages > 1 && (
        <nav
          className="flex items-center justify-center gap-2 pt-3"
          aria-label={lang === 'ar' ? 'التنقل بين صفحات الكتالوج' : 'Catalog pagination'}
          data-testid="catalog-pagination"
        >
          <button
            type="button"
            disabled={paginated.currentPage <= 1}
            onClick={() => handlePageChange(paginated.currentPage - 1)}
            className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] disabled:opacity-40 hover:bg-slate-50 cursor-pointer min-h-[42px]"
            data-testid="pagination-prev"
          >
            {lang === 'ar' ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            <span>{lang === 'ar' ? 'السابق' : 'Prev'}</span>
          </button>

          <div className="flex items-center gap-1.5">
            {Array.from({ length: paginated.totalPages }, (_, idx) => idx + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => handlePageChange(pageNum)}
                className={`w-10 h-10 rounded-xl text-sm font-bold tabular-nums cursor-pointer transition-colors ${
                  pageNum === paginated.currentPage
                    ? 'bg-[#0F2942] text-white'
                    : 'bg-white border border-slate-300 text-[#0F172A] hover:bg-slate-50'
                }`}
                data-testid={`pagination-page-${pageNum}`}
              >
                {pageNum}
              </button>
            ))}
          </div>

          <button
            type="button"
            disabled={paginated.currentPage >= paginated.totalPages}
            onClick={() => handlePageChange(paginated.currentPage + 1)}
            className="inline-flex items-center gap-1 px-3.5 py-2.5 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] disabled:opacity-40 hover:bg-slate-50 cursor-pointer min-h-[42px]"
            data-testid="pagination-next"
          >
            <span>{lang === 'ar' ? 'التالي' : 'Next'}</span>
            {lang === 'ar' ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </nav>
      )}
    </section>
  );
};
