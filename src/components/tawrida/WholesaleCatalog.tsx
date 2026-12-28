import React, { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { Search, X, ChevronLeft, ChevronRight, PackageOpen, PlusCircle } from 'lucide-react';
import {
  type Lang,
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
import { WholesaleProductCard } from './WholesaleProductCard';

interface WholesaleCatalogProps {
  products: WholesaleProduct[];
  config?: StoreConfig;
  cartMap: Record<string, number>;
  lang: Lang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onNavigateAdmin?: () => void;
}

export const WholesaleCatalog: React.FC<WholesaleCatalogProps> = ({
  products,
  config,
  cartMap,
  lang,
  onAdd,
  onChangeQty,
  onNavigateAdmin,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'all'>('all');
  const [currentPage, setCurrentPage] = useState(1);

  const deferredQuery = useDeferredValue(searchQuery);

  const categories = useMemo(() => getAllCategories(config), [config]);
  const indexedProducts = useMemo(() => indexWholesaleProducts(products), [products]);

  const categoryCounts = useMemo(() => {
    const active = products.filter((p) => p.active);
    const counts: Record<string, number> = { all: active.length };
    for (const c of categories) {
      counts[c.id] = 0;
    }
    for (const p of active) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [products, categories]);

  const filteredProducts = useMemo(() => {
    const matches = filterIndexedProducts(indexedProducts, deferredQuery, selectedCategory);
    if (selectedCategory !== 'all' || deferredQuery.trim() !== '') {
      return matches;
    }
    // Round-robin interleave across categories so row 1 showcases variety
    const buckets = new Map<string, typeof matches>();
    for (const item of matches) {
      const list = buckets.get(item.category) || [];
      list.push(item);
      buckets.set(item.category, list);
    }
    const order = Array.from(buckets.keys());
    const interleaved: typeof matches = [];
    let added = true;
    let idx = 0;
    while (added) {
      added = false;
      for (const cat of order) {
        const list = buckets.get(cat) || [];
        if (idx < list.length) {
          interleaved.push(list[idx]);
          added = true;
        }
      }
      idx++;
    }
    return interleaved;
  }, [indexedProducts, deferredQuery, selectedCategory]);

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredQuery, selectedCategory]);

  const paginated = useMemo(
    () => paginateItems(filteredProducts, currentPage, CATALOG_PAGE_SIZE),
    [filteredProducts, currentPage]
  );

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    window.scrollTo({ top: 180, behavior: 'smooth' });
  };

  return (
    <section className="space-y-4" aria-label={lang === 'ar' ? 'كتالوج الجملة' : 'Wholesale Catalog'}>
      {/* Search + Category Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
          <input
            type="text"
            inputMode="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              lang === 'ar'
                ? 'ابحث باسم الصنف (طماطم، أكواب، كلور) أو رمز SKU...'
                : 'Search by Arabic/English name or SKU (e.g. Tomatoes, Cups, TW-DSP-001)...'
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

        {/* Functional Category Filter Tabs */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
          {(['all', ...categories.map((c) => c.id)] as Array<string>).map((cat) => {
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
                onClick={() => setSelectedCategory(cat)}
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
      </div>

      {/* Results Count Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs sm:text-sm text-slate-600">
        <p className="font-semibold tabular-nums" data-testid="catalog-count-label">
          {categoryCounts.all === 0
            ? lang === 'ar'
              ? 'الكتالوج فارغ حالياً (0 أصناف)'
              : 'Catalog is currently empty (0 items)'
            : paginated.totalItems === 0
              ? lang === 'ar'
                ? 'لا توجد أصناف مطابقة للبحث'
                : 'No matching wholesale items'
              : lang === 'ar'
                ? `عرض ${paginated.startIndex + 1}–${paginated.endIndex} من أصل ${paginated.totalItems} صنف جملة`
                : `Showing ${paginated.startIndex + 1}–${paginated.endIndex} of ${paginated.totalItems} wholesale items`}
        </p>
        {paginated.totalPages > 1 && (
          <span className="text-xs font-bold text-[#0F2942] tabular-nums">
            {lang === 'ar'
              ? `صفحة ${paginated.currentPage} من ${paginated.totalPages}`
              : `Page ${paginated.currentPage} of ${paginated.totalPages}`}
          </span>
        )}
      </div>

      {/* Strictly Paginated Product Grid (max 36 DOM cards per page) */}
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
            }}
            className="px-4 py-2 rounded-xl bg-[#0F2942] text-white text-xs font-bold cursor-pointer"
          >
            {lang === 'ar' ? 'إظهار جميع الأصناف' : 'Show All Products'}
          </button>
        </div>
      ) : (
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4"
          data-testid="catalog-grid"
        >
          {paginated.pageItems.map((product) => (
            <WholesaleProductCard
              key={product.id}
              product={product}
              categoryLabel={getCategoryLabel(product.category, config, lang)}
              qtyInCart={cartMap[product.id] || 0}
              lang={lang}
              onAdd={onAdd}
              onChangeQty={onChangeQty}
            />
          ))}
        </div>
      )}

      {/* Explicit Pagination Controls */}
      {paginated.totalPages > 1 && (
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
