import React, { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  X,
  ChevronLeft,
  ChevronRight,
  PackageOpen,
  PlusCircle,
  List,
  LayoutGrid,
  Mic,
  MicOff,
  Image as ImageIcon,
  Carrot,
  Package,
  Sparkles,
  Tag,
  Flame,
  Salad,
  Sprout,
  Citrus,
  ShoppingBasket,
  Phone,
  MessageCircle,
  CheckCircle2,
  ShoppingBag,
  Box,
  Layers,
  Coffee,
  Utensils,
  ScrollText,
  ShieldCheck,
} from 'lucide-react';
import {
  PLASTICS_AISLES,
  PRODUCE_AISLES,
  type Lang,
  type PlasticsAisleId,
  type ProduceAisleId,
  type ProductCategory,
  type StoreConfig,
  type WholesaleProduct,
} from '../../types/tawrida';
import {
  CATALOG_PAGE_SIZE,
  filterIndexedProducts,
  getAllCategories,
  indexWholesaleProducts,
  paginateItems,
} from '../../utils/tawridaLogic';
import {
  classifyPlasticsAisle,
  classifyProduceAisle,
  sortCatalogProductsForKitchen,
} from '../../utils/kitchenListLogic';
import {
  isSpeechRecognitionSupported,
  startVoiceSearch,
} from '../../utils/voiceAssist';
import { getShopperCopy, type ShopperLang } from '../../utils/shopperI18n';
import {
  getLocalizedAisleMeta,
  getLocalizedCategoryLabel,
  getLocalizedPlasticsAisleMeta,
  getMultilingualSearchTerms,
} from '../../utils/productI18n';
import { WholesaleProductCard } from './WholesaleProductCard';
import { WholesaleCompactRow } from './WholesaleCompactRow';

type CatalogViewMode = 'auto' | 'easy' | 'sheet' | 'cards';

const STORAGE_VIEW_MODE_KEY = 'tawrida_view_mode_v1';

function readInitialViewMode(): CatalogViewMode {
  try {
    const saved = localStorage.getItem(STORAGE_VIEW_MODE_KEY);
    if (saved === 'easy' || saved === 'sheet' || saved === 'cards' || saved === 'auto') {
      return saved;
    }
    if (typeof window !== 'undefined' && window.innerWidth < 640) {
      return 'easy';
    }
  } catch {
    // ignore storage errors
  }
  return 'auto';
}

function getCategoryVisualMeta(catId: string): {
  icon: React.ComponentType<{ className?: string }>;
  badgeBg: string;
  badgeText: string;
} {
  const normalized = catId.toLowerCase();
  if (normalized === 'all') {
    return { icon: LayoutGrid, badgeBg: 'bg-slate-100', badgeText: 'text-[#0F2942]' };
  }
  if (normalized.includes('produce') || normalized.includes('veg') || normalized.includes('خضار')) {
    return { icon: Carrot, badgeBg: 'bg-emerald-100', badgeText: 'text-[#059669]' };
  }
  if (normalized.includes('dispos') || normalized.includes('pack') || normalized.includes('تغليف')) {
    return { icon: Package, badgeBg: 'bg-amber-100', badgeText: 'text-amber-700' };
  }
  if (normalized.includes('clean') || normalized.includes('منظف')) {
    return { icon: Sparkles, badgeBg: 'bg-sky-100', badgeText: 'text-sky-700' };
  }
  return { icon: Tag, badgeBg: 'bg-slate-100', badgeText: 'text-slate-700' };
}

function getAisleIcon(aisleId: ProduceAisleId): React.ComponentType<{ className?: string }> {
  switch (aisleId) {
    case 'cooking_basics':
      return Flame;
    case 'salad_veg':
      return Salad;
    case 'herbs_greens':
      return Sprout;
    case 'citrus_fruits':
      return Citrus;
    default:
      return ShoppingBasket;
  }
}

function getPlasticsAisleIcon(
  aisleId: PlasticsAisleId
): React.ComponentType<{ className?: string }> {
  switch (aisleId) {
    case 'bags_liners':
      return ShoppingBag;
    case 'takeaway_boxes':
      return Box;
    case 'plates_bowls':
      return Layers;
    case 'foil_containers':
      return Flame;
    case 'cups_holders':
      return Coffee;
    case 'cutlery_skewers':
      return Utensils;
    case 'tissues_rolls':
      return ScrollText;
    case 'gloves_hygiene':
      return ShieldCheck;
    case 'cleaning_pos':
      return Sparkles;
    default:
      return Package;
  }
}

interface WholesaleCatalogProps {
  products: WholesaleProduct[];
  isLoading?: boolean;
  config?: StoreConfig;
  cartMap: Record<string, number>;
  pinnedProductIds?: Set<string>;
  lang: Lang;
  shopperLang?: ShopperLang;
  onAdd: (productId: string) => void;
  onChangeQty: (productId: string, nextQty: number) => void;
  onTogglePin?: (productId: string) => void;
  onNavigateAdmin?: () => void;
}

export const WholesaleCatalog: React.FC<WholesaleCatalogProps> = ({
  products,
  isLoading = false,
  config,
  cartMap,
  pinnedProductIds,
  lang,
  shopperLang,
  onAdd,
  onChangeQty,
  onTogglePin,
  onNavigateAdmin,
}) => {
  const activeLang: ShopperLang = shopperLang || lang;
  const copy = getShopperCopy(activeLang);
  const isRtl = activeLang === 'ar' || activeLang === 'ur';

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory | 'all'>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get('category')?.trim();
      if (param && param !== 'all') return param;
    } catch {
      // ignore
    }
    return 'all';
  });
  const [selectedAisle, setSelectedAisle] = useState<ProduceAisleId | 'all'>('all');
  const [selectedPlasticsAisle, setSelectedPlasticsAisle] = useState<PlasticsAisleId | 'all'>('all');
  const [userViewMode, setUserViewMode] = useState<CatalogViewMode>(() => readInitialViewMode());
  const [currentPage, setCurrentPage] = useState(1);

  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const stopVoiceRef = useRef<(() => void) | null>(null);
  const canVoiceSearch = useMemo(() => isSpeechRecognitionSupported(), []);

  useEffect(() => {
    return () => {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
    };
  }, []);

  const deferredQuery = useDeferredValue(searchQuery);

  const handleSelectViewMode = (mode: CatalogViewMode) => {
    setUserViewMode(mode);
    try {
      localStorage.setItem(STORAGE_VIEW_MODE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const handleToggleVoiceSearch = () => {
    setVoiceError('');
    if (listening) {
      stopVoiceRef.current?.();
      stopVoiceRef.current = null;
      setListening(false);
      return;
    }

    setListening(true);
    stopVoiceRef.current = startVoiceSearch(activeLang, {
      onResult: (transcript, isFinal) => {
        setSearchQuery(transcript);
        if (isFinal) {
          setListening(false);
          stopVoiceRef.current = null;
        }
      },
      onError: (code) => {
        setListening(false);
        stopVoiceRef.current = null;
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setVoiceError(copy.voiceDenied);
        } else if (code !== 'aborted' && code !== 'no-speech') {
          setVoiceError(copy.voiceUnclear);
        }
      },
      onEnd: () => {
        setListening(false);
        stopVoiceRef.current = null;
      },
    });
  };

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
  const indexedProducts = useMemo(
    () =>
      indexWholesaleProducts(sortedProducts).map((p) => ({
        ...p,
        _searchIndex: `${p._searchIndex} ${getMultilingualSearchTerms(p)}`,
      })),
    [sortedProducts]
  );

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

  const isViewingPlastics =
    selectedCategory === 'disposables' ||
    (selectedCategory === 'all' &&
      visibleCategoryIds.length === 1 &&
      visibleCategoryIds[0] === 'disposables');

  const effectiveViewMode: 'easy' | 'sheet' | 'cards' =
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

  // Plastics & Disposables sub-aisle counts
  const plasticsAisleCounts = useMemo(() => {
    const counts: Record<PlasticsAisleId, number> = {
      bags_liners: 0,
      takeaway_boxes: 0,
      plates_bowls: 0,
      foil_containers: 0,
      cups_holders: 0,
      cutlery_skewers: 0,
      tissues_rolls: 0,
      gloves_hygiene: 0,
      cleaning_pos: 0,
    };
    for (const p of sortedProducts) {
      if (!p.active || p.category !== 'disposables') continue;
      const aisle = classifyPlasticsAisle(p);
      counts[aisle] += 1;
    }
    return counts;
  }, [sortedProducts]);

  const visiblePlasticsAisles = useMemo(
    () => PLASTICS_AISLES.filter((a) => plasticsAisleCounts[a.id] > 0),
    [plasticsAisleCounts]
  );

  useEffect(() => {
    if (!isViewingProduce && selectedAisle !== 'all') {
      setSelectedAisle('all');
    }
  }, [isViewingProduce, selectedAisle]);

  useEffect(() => {
    if (!isViewingPlastics && selectedPlasticsAisle !== 'all') {
      setSelectedPlasticsAisle('all');
    }
  }, [isViewingPlastics, selectedPlasticsAisle]);

  const filteredProducts = useMemo(() => {
    const base = filterIndexedProducts(indexedProducts, deferredQuery, selectedCategory);
    if (isViewingProduce && selectedAisle !== 'all') {
      return base.filter((p) => p.category === 'produce' && classifyProduceAisle(p) === selectedAisle);
    }
    if (isViewingPlastics && selectedPlasticsAisle !== 'all') {
      return base.filter(
        (p) => p.category === 'disposables' && classifyPlasticsAisle(p) === selectedPlasticsAisle
      );
    }
    return base;
  }, [
    indexedProducts,
    deferredQuery,
    selectedCategory,
    isViewingProduce,
    selectedAisle,
    isViewingPlastics,
    selectedPlasticsAisle,
  ]);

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

  const plasticsAisleGroups = useMemo(() => {
    if (!isViewingPlastics || selectedPlasticsAisle !== 'all' || deferredQuery.trim() !== '') {
      return [];
    }
    const byAisle = new Map<PlasticsAisleId, typeof filteredProducts>();
    for (const item of filteredProducts) {
      if (item.category !== 'disposables') continue;
      const aisle = classifyPlasticsAisle(item);
      const list = byAisle.get(aisle) || [];
      list.push(item);
      byAisle.set(aisle, list);
    }
    return PLASTICS_AISLES.filter((a) => (byAisle.get(a.id)?.length || 0) > 0).map((aisle) => ({
      aisle,
      items: byAisle.get(aisle.id) || [],
    }));
  }, [isViewingPlastics, selectedPlasticsAisle, deferredQuery, filteredProducts]);

  const showGroupedByPlasticsAisle =
    isViewingPlastics &&
    selectedPlasticsAisle === 'all' &&
    deferredQuery.trim() === '' &&
    plasticsAisleGroups.length > 1;

  const categoryGroups = useMemo(() => {
    if (
      selectedCategory !== 'all' ||
      deferredQuery.trim() !== '' ||
      showGroupedByProduceAisle ||
      showGroupedByPlasticsAisle
    ) {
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
      label: getLocalizedCategoryLabel(catId, config, activeLang),
      items: byCat.get(catId) || [],
    }));
  }, [
    filteredProducts,
    selectedCategory,
    deferredQuery,
    showGroupedByProduceAisle,
    showGroupedByPlasticsAisle,
    categories,
    config,
    activeLang,
  ]);

  const showGroupedByCategory =
    selectedCategory === 'all' &&
    deferredQuery.trim() === '' &&
    !showGroupedByProduceAisle &&
    !showGroupedByPlasticsAisle &&
    categoryGroups.length > 1;

  const GROUP_PREVIEW_LIMIT = effectiveViewMode === 'sheet' ? 16 : 12;
  const AISLE_PREVIEW_LIMIT = effectiveViewMode === 'sheet' ? 20 : 12;

  useEffect(() => {
    setCurrentPage(1);
  }, [deferredQuery, selectedCategory, selectedAisle, selectedPlasticsAisle]);

  const paginated = useMemo(
    () => paginateItems(filteredProducts, currentPage, CATALOG_PAGE_SIZE),
    [filteredProducts, currentPage]
  );

  const selectedSkuCount = useMemo(
    () => Object.values(cartMap).filter((qty) => qty > 0).length,
    [cartMap]
  );

  const handlePageChange = (nextPage: number) => {
    setCurrentPage(nextPage);
    window.scrollTo({ top: 180, behavior: 'smooth' });
  };

  const renderProductCollection = (
    items: WholesaleProduct[],
    mode: 'easy' | 'sheet' | 'cards',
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
              shopperLang={activeLang}
              onAdd={onAdd}
              onChangeQty={onChangeQty}
              onTogglePin={onTogglePin}
            />
          ))}
        </div>
      );
    }

    const isEasy = mode === 'easy';

    return (
      <div
        className={
          isEasy
            ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
            : 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4'
        }
        data-testid={isEasy ? 'catalog-easy-grid' : 'catalog-grid'}
      >
        {items.map((product) => (
          <WholesaleProductCard
            key={product.id}
            product={product}
            categoryLabel={
              categoryLabelOverride || getLocalizedCategoryLabel(product.category, config, activeLang)
            }
            qtyInCart={cartMap[product.id] || 0}
            isPinned={pinnedProductIds?.has(product.id) || false}
            easyMode={isEasy}
            lang={lang}
            shopperLang={activeLang}
            onAdd={onAdd}
            onChangeQty={onChangeQty}
            onTogglePin={onTogglePin}
          />
        ))}
      </div>
    );
  };

  const whatsappDigits = (config?.whatsappNumber || '').replace(/\D/g, '');
  const hasWhatsapp = whatsappDigits.length >= 9;

  return (
    <section className="space-y-4" aria-label={lang === 'ar' ? 'كتالوج الجملة' : 'Wholesale Catalog'}>
      {/* Search + Voice Mic + View Switcher + Visual Category Icons */}
      <div className="bg-white border border-slate-200 rounded-2xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-5 h-5 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3.5 pointer-events-none" />
            <input
              type="text"
              inputMode="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={copy.searchPlaceholder}
              className="w-full ps-11 pe-10 py-3 rounded-xl border border-slate-300 bg-[#F8FAFC] focus:bg-white text-sm sm:text-base font-semibold text-[#0F172A] min-h-[50px]"
              data-testid="catalog-search-input"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute top-1/2 -translate-y-1/2 end-2.5 p-2 rounded-lg text-slate-500 hover:text-slate-800 hover:bg-slate-200/80 cursor-pointer"
                aria-label={copy.clearSearchAria}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Big Voice Search Button (when browser supports Web Speech API) */}
          {canVoiceSearch && (
            <button
              type="button"
              onClick={handleToggleVoiceSearch}
              className={`inline-flex items-center justify-center gap-1.5 px-3.5 rounded-xl font-extrabold text-xs sm:text-sm min-h-[50px] shrink-0 transition-colors cursor-pointer border ${
                listening
                  ? 'bg-rose-600 text-white border-rose-700'
                  : 'bg-emerald-50 hover:bg-emerald-100 text-[#059669] border-emerald-300'
              }`}
              title={copy.voiceLabel}
              aria-label={listening ? copy.voiceStop : copy.voiceLabel}
              data-testid="voice-search-btn"
            >
              {listening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
              <span className="hidden sm:inline">{listening ? copy.voiceStop : copy.voiceLabel}</span>
            </button>
          )}

          {/* 3-Way View Switcher: Visual Photos (Easy) | Detailed Cards | Quick Sheet */}
          <div
            className="inline-flex items-center p-1 rounded-xl bg-[#F8FAFC] border border-slate-200 shrink-0 w-full sm:w-auto justify-between sm:justify-start"
            role="group"
            aria-label={copy.viewModeAria}
          >
            <button
              type="button"
              onClick={() => handleSelectViewMode('easy')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer min-h-[40px] ${
                effectiveViewMode === 'easy'
                  ? 'bg-[#059669] text-white'
                  : 'text-slate-600 hover:text-[#0F2942]'
              }`}
              title={copy.viewEasy}
              data-testid="view-mode-easy-btn"
            >
              <ImageIcon className="w-4 h-4 shrink-0" />
              <span>{copy.viewEasy}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectViewMode('sheet')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer min-h-[40px] ${
                effectiveViewMode === 'sheet'
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-600 hover:text-[#0F2942]'
              }`}
              title={copy.viewSheet}
              data-testid="view-mode-sheet-btn"
            >
              <List className="w-4 h-4 shrink-0" />
              <span>{copy.viewSheet}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectViewMode('cards')}
              className={`flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-bold transition-colors cursor-pointer min-h-[40px] ${
                effectiveViewMode === 'cards'
                  ? 'bg-[#0F2942] text-white'
                  : 'text-slate-600 hover:text-[#0F2942]'
              }`}
              title={copy.viewCards}
              data-testid="view-mode-cards-btn"
            >
              <LayoutGrid className="w-4 h-4 shrink-0" />
              <span>{copy.viewCards}</span>
            </button>
          </div>
        </div>

        {/* Active Voice Listening Banner */}
        {listening && (
          <div
            className="flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-extrabold"
            data-testid="voice-listening-banner"
          >
            <span className="inline-flex items-center gap-2">
              <Mic className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{copy.voiceListening}</span>
            </span>
            <button
              type="button"
              onClick={handleToggleVoiceSearch}
              className="px-2.5 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
            >
              {copy.voiceStop}
            </button>
          </div>
        )}

        {voiceError && (
          <p className="text-xs font-bold text-rose-700 px-1">{voiceError}</p>
        )}

        {/* Main Category Filter Tabs with Color-Coded Icons */}
        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5">
          {(['all', ...visibleCategoryIds] as Array<string>).map((cat) => {
            const active = selectedCategory === cat;
            const label =
              cat === 'all'
                ? copy.allTab
                : getLocalizedCategoryLabel(cat, config, activeLang);
            const count = categoryCounts[cat] || 0;
            const meta = getCategoryVisualMeta(cat);
            const CatIcon = meta.icon;

            return (
              <button
                key={cat}
                type="button"
                onClick={() => {
                  setSelectedCategory(cat);
                  setSelectedAisle('all');
                  setSelectedPlasticsAisle('all');
                }}
                className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-extrabold whitespace-nowrap transition-colors cursor-pointer min-h-[48px] border shrink-0 ${
                  active
                    ? 'bg-[#0F2942] text-white border-[#0F2942]'
                    : 'bg-[#F8FAFC] text-[#0F172A] border-slate-200 hover:border-slate-300 hover:bg-slate-100'
                }`}
                data-testid={`category-tab-${cat}`}
              >
                <span
                  className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    active ? 'bg-white/15 text-[#34D399]' : `${meta.badgeBg} ${meta.badgeText}`
                  }`}
                >
                  <CatIcon className="w-4 h-4" />
                </span>
                <span>{label}</span>
                <span
                  className={`text-[11px] tabular-nums ${
                    active ? 'text-[#34D399]' : 'text-slate-500'
                  }`}
                >
                  ({count})
                </span>
              </button>
            );
          })}
        </div>

        {/* Smart Kitchen Sub-Aisles for Fresh Produce with Visual Icons */}
        {isViewingProduce && visibleProduceAisles.length > 1 && (
          <div
            className="pt-2 border-t border-slate-100 flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5"
            data-testid="produce-aisle-tabs"
          >
            <button
              type="button"
              onClick={() => setSelectedAisle('all')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer min-h-[40px] border shrink-0 ${
                selectedAisle === 'all'
                  ? 'bg-[#059669] text-white border-[#059669]'
                  : 'bg-emerald-50/50 text-[#0F2942] border-emerald-200 hover:bg-emerald-50'
              }`}
              data-testid="produce-aisle-all"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{copy.allStations}</span>
            </button>
            {visibleProduceAisles.map((aisle) => {
              const active = selectedAisle === aisle.id;
              const AisleIcon = getAisleIcon(aisle.id);
              const localizedAisle = getLocalizedAisleMeta(aisle, activeLang);
              return (
                <button
                  key={aisle.id}
                  type="button"
                  onClick={() => setSelectedAisle(aisle.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer min-h-[40px] border shrink-0 ${
                    active
                      ? 'bg-[#059669] text-white border-[#059669]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-emerald-300 hover:text-[#0F2942]'
                  }`}
                  data-testid={`produce-aisle-${aisle.id}`}
                >
                  <AisleIcon className={`w-4 h-4 ${active ? 'text-white' : 'text-[#059669]'}`} />
                  <span>{localizedAisle.name}</span>
                  <span
                    className={`text-[11px] tabular-nums ${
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
        {/* Smart Sub-Aisles for Plastics & Disposables with Visual Icons */}
        {isViewingPlastics && visiblePlasticsAisles.length > 1 && (
          <div
            className="pt-2 border-t border-slate-100 flex items-center gap-2 overflow-x-auto scrollbar-none pb-0.5"
            data-testid="plastics-aisle-tabs"
          >
            <button
              type="button"
              onClick={() => setSelectedPlasticsAisle('all')}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors cursor-pointer min-h-[40px] border shrink-0 ${
                selectedPlasticsAisle === 'all'
                  ? 'bg-[#0F2942] text-white border-[#0F2942]'
                  : 'bg-amber-50/70 text-[#0F2942] border-amber-200 hover:bg-amber-50'
              }`}
              data-testid="plastics-aisle-all"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span>{copy.allStations}</span>
            </button>
            {visiblePlasticsAisles.map((aisle) => {
              const active = selectedPlasticsAisle === aisle.id;
              const AisleIcon = getPlasticsAisleIcon(aisle.id);
              const localizedAisle = getLocalizedPlasticsAisleMeta(aisle, activeLang);
              return (
                <button
                  key={aisle.id}
                  type="button"
                  onClick={() => setSelectedPlasticsAisle(aisle.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-colors cursor-pointer min-h-[40px] border shrink-0 ${
                    active
                      ? 'bg-[#0F2942] text-white border-[#0F2942]'
                      : 'bg-white text-slate-700 border-slate-200 hover:border-amber-300 hover:text-[#0F2942]'
                  }`}
                  data-testid={`plastics-aisle-${aisle.id}`}
                >
                  <AisleIcon className={`w-4 h-4 ${active ? 'text-[#34D399]' : 'text-amber-700'}`} />
                  <span>{localizedAisle.name}</span>
                  <span
                    className={`text-[11px] tabular-nums ${
                      active ? 'text-white/90' : 'text-slate-400'
                    }`}
                  >
                    ({plasticsAisleCounts[aisle.id]})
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
          {isLoading && categoryCounts.all === 0
            ? lang === 'ar'
              ? 'جاري تحميل قائمة الأصناف والأسعار...'
              : 'Loading wholesale catalog...'
            : categoryCounts.all === 0
            ? copy.catalogEmptyCount
            : showGroupedByProduceAisle
              ? copy.stationsAndItems(produceAisleGroups.length, filteredProducts.length)
              : showGroupedByPlasticsAisle
                ? copy.stationsAndItems(plasticsAisleGroups.length, filteredProducts.length)
                : showGroupedByCategory
                  ? copy.categoriesAndItems(categoryGroups.length, filteredProducts.length)
                  : paginated.totalItems === 0
                    ? copy.noMatchingWholesale
                    : copy.showingRange(
                        paginated.startIndex + 1,
                        paginated.endIndex,
                        paginated.totalItems
                      )}
        </p>
        {!showGroupedByCategory &&
          !showGroupedByProduceAisle &&
          !showGroupedByPlasticsAisle &&
          paginated.totalPages > 1 && (
            <span className="text-xs font-bold text-[#0F2942] tabular-nums">
              {copy.pageOf(paginated.currentPage, paginated.totalPages)}
            </span>
          )}
      </div>

      {/* Mode-Specific Simple Visual Tip */}
      {categoryCounts.all > 0 && effectiveViewMode === 'easy' && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200 text-xs sm:text-sm text-[#0F2942]"
          data-testid="easy-mode-tip"
        >
          <span className="font-bold">{copy.easyTip}</span>
          {selectedSkuCount > 0 && (
            <span className="inline-flex items-center gap-1 font-extrabold text-[#059669] tabular-nums shrink-0">
              <CheckCircle2 className="w-4 h-4" />
              <span>
                {selectedSkuCount} {copy.inCartSuffix}
              </span>
            </span>
          )}
        </div>
      )}

      {categoryCounts.all > 0 && effectiveViewMode === 'sheet' && (
        <div
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-[11px] sm:text-xs text-[#0F2942]"
          data-testid="sheet-bulk-entry-tip"
        >
          <span className="font-bold">{copy.bulkEntryTip}</span>
          {selectedSkuCount > 0 && (
            <span className="font-extrabold text-[#059669] tabular-nums shrink-0">
              {copy.skusSelected(selectedSkuCount)}
            </span>
          )}
        </div>
      )}

      {/* Product Display */}
      {isLoading && categoryCounts.all === 0 ? (
        <div
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3 sm:gap-4"
          data-testid="storefront-catalog-loading"
          aria-busy="true"
        >
          {Array.from({ length: 8 }).map((_, idx) => (
            <div
              key={idx}
              className="bg-white border border-slate-200 rounded-xl overflow-hidden animate-pulse"
            >
              <div className="aspect-[4/3] bg-slate-200/80" />
              <div className="p-3 space-y-2.5">
                <div className="h-4 bg-slate-200 rounded-md w-3/4" />
                <div className="h-3 bg-slate-100 rounded-md w-1/2" />
                <div className="h-9 bg-slate-200/80 rounded-xl w-full mt-2" />
              </div>
            </div>
          ))}
        </div>
      ) : categoryCounts.all === 0 ? (
        <div
          className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-12 text-center space-y-4"
          data-testid="storefront-catalog-empty"
        >
          <div className="w-14 h-14 rounded-2xl bg-[#0F2942]/5 text-[#0F2942] flex items-center justify-center mx-auto">
            <PackageOpen className="w-7 h-7" />
          </div>
          <div className="space-y-1.5 max-w-md mx-auto">
            <h2 className="text-base sm:text-lg font-extrabold text-[#0F2942]">
              {copy.catalogEmptyTitle}
            </h2>
            <p className="text-xs sm:text-sm text-slate-500 leading-relaxed">
              {copy.catalogEmptyDesc}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {onNavigateAdmin && (
              <button
                type="button"
                onClick={onNavigateAdmin}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-bold cursor-pointer min-h-[48px] transition-colors"
                data-testid="empty-storefront-open-admin"
              >
                <PlusCircle className="w-4 h-4" />
                <span>{copy.openAdminAdd}</span>
              </button>
            )}
            {hasWhatsapp && (
              <a
                href={`https://wa.me/${whatsappDigits}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white hover:bg-slate-50 border border-slate-300 text-[#0F2942] text-sm font-bold min-h-[48px] transition-colors"
              >
                <MessageCircle className="w-4 h-4 text-[#059669]" />
                <span>{copy.whatsappHelp}</span>
              </a>
            )}
          </div>
        </div>
      ) : showGroupedByProduceAisle ? (
        <div className="space-y-6" data-testid="catalog-produce-aisle-sections">
          {produceAisleGroups.map(({ aisle, items }) => {
            const visibleItems = items.slice(0, AISLE_PREVIEW_LIMIT);
            const hasMore = items.length > AISLE_PREVIEW_LIMIT;
            const AisleIcon = getAisleIcon(aisle.id);
            const localizedAisle = getLocalizedAisleMeta(aisle, activeLang);
            return (
              <div
                key={aisle.id}
                className="space-y-2.5"
                data-testid={`produce-section-${aisle.id}`}
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-1.5 border-b border-slate-200">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-emerald-50 border border-emerald-200 text-[#059669] flex items-center justify-center shrink-0">
                      <AisleIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm sm:text-base font-extrabold text-[#0F2942] truncate">
                          {localizedAisle.name}
                        </h2>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-[#059669] text-xs font-extrabold tabular-nums shrink-0">
                          {items.length}
                        </span>
                      </div>
                      {effectiveViewMode !== 'easy' && (
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {localizedAisle.hint}
                        </p>
                      )}
                    </div>
                  </div>
                  {hasMore && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedAisle(aisle.id);
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#059669] hover:text-[#047857] cursor-pointer shrink-0 min-h-[36px]"
                    >
                      <span>{copy.allCount(items.length)}</span>
                      {isRtl ? (
                        <ChevronLeft className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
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
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#059669] hover:text-[#059669] text-xs sm:text-sm font-bold text-[#0F2942] transition-colors cursor-pointer min-h-[44px]"
                    >
                      <span>{copy.browseAllLabel(localizedAisle.name, items.length)}</span>
                      {isRtl ? (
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
      ) : showGroupedByPlasticsAisle ? (
        <div className="space-y-6" data-testid="catalog-plastics-aisle-sections">
          {plasticsAisleGroups.map(({ aisle, items }) => {
            const visibleItems = items.slice(0, AISLE_PREVIEW_LIMIT);
            const hasMore = items.length > AISLE_PREVIEW_LIMIT;
            const AisleIcon = getPlasticsAisleIcon(aisle.id);
            const localizedAisle = getLocalizedPlasticsAisleMeta(aisle, activeLang);
            return (
              <div
                key={aisle.id}
                className="space-y-2.5"
                data-testid={`plastics-section-${aisle.id}`}
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-1.5 border-b border-slate-200">
                  <div className="min-w-0 flex items-center gap-2.5">
                    <span className="w-8 h-8 rounded-lg bg-amber-50 border border-amber-200 text-amber-700 flex items-center justify-center shrink-0">
                      <AisleIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h2 className="text-sm sm:text-base font-extrabold text-[#0F2942] truncate">
                          {localizedAisle.name}
                        </h2>
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-xs font-extrabold tabular-nums shrink-0">
                          {items.length}
                        </span>
                      </div>
                      {effectiveViewMode !== 'easy' && (
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {localizedAisle.hint}
                        </p>
                      )}
                    </div>
                  </div>
                  {hasMore && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlasticsAisle(aisle.id);
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#059669] hover:text-[#047857] cursor-pointer shrink-0 min-h-[36px]"
                    >
                      <span>{copy.allCount(items.length)}</span>
                      {isRtl ? (
                        <ChevronLeft className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
                      )}
                    </button>
                  )}
                </div>

                {renderProductCollection(visibleItems, effectiveViewMode, localizedAisle.name)}

                {hasMore && (
                  <div className="pt-1 flex justify-center">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPlasticsAisle(aisle.id);
                        window.scrollTo({ top: 140, behavior: 'smooth' });
                      }}
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#059669] hover:text-[#059669] text-xs sm:text-sm font-bold text-[#0F2942] transition-colors cursor-pointer min-h-[44px]"
                    >
                      <span>{copy.browseAllLabel(localizedAisle.name, items.length)}</span>
                      {isRtl ? (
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
            const groupMode: 'easy' | 'sheet' | 'cards' =
              userViewMode === 'auto'
                ? group.catId === 'produce'
                  ? 'sheet'
                  : 'cards'
                : userViewMode;
            const visibleItems = group.items.slice(0, GROUP_PREVIEW_LIMIT);
            const hasMore = group.items.length > GROUP_PREVIEW_LIMIT;
            const meta = getCategoryVisualMeta(group.catId);
            const CatIcon = meta.icon;
            return (
              <div
                key={group.catId}
                className="space-y-3"
                data-testid={`catalog-group-${group.catId}`}
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-1.5 border-b border-slate-200">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.badgeBg} ${meta.badgeText}`}
                    >
                      <CatIcon className="w-4 h-4" />
                    </span>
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
                      className="inline-flex items-center gap-1 text-xs font-extrabold text-[#059669] hover:text-[#047857] cursor-pointer shrink-0 min-h-[36px]"
                    >
                      <span>{copy.allCount(group.items.length)}</span>
                      {isRtl ? (
                        <ChevronLeft className="w-4 h-4" />
                      ) : (
                        <ChevronRight className="w-4 h-4" />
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
                      className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-white border border-slate-300 hover:border-[#059669] hover:text-[#059669] text-xs sm:text-sm font-bold text-[#0F2942] transition-colors cursor-pointer min-h-[44px]"
                    >
                      <span>{copy.browseAllLabel(group.label, group.items.length)}</span>
                      {isRtl ? (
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
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-4">
          <PackageOpen className="w-12 h-12 text-slate-300 mx-auto" />
          <p className="text-base font-extrabold text-[#0F2942]">
            {copy.noMatches}
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setSelectedCategory('all');
                setSelectedAisle('all');
                setSelectedPlasticsAisle('all');
              }}
              className="px-5 py-3 rounded-xl bg-[#0F2942] text-white text-sm font-bold cursor-pointer min-h-[48px]"
            >
              {copy.showAll}
            </button>
            {hasWhatsapp && (
              <a
                href={`https://wa.me/${whatsappDigits}?text=${encodeURIComponent(
                  lang === 'ar'
                    ? `مرحباً، أبحث عن: ${searchQuery}`
                    : `Hello, I am looking for: ${searchQuery}`
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#059669] hover:bg-[#047857] text-white text-sm font-bold min-h-[48px]"
              >
                <MessageCircle className="w-4 h-4" />
                <span>{copy.askWhatsapp}</span>
              </a>
            )}
            {config?.supportPhone && (
              <a
                href={`tel:${config.supportPhone}`}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 text-[#0F2942] text-sm font-bold min-h-[48px]"
              >
                <Phone className="w-4 h-4 text-[#059669]" />
                <span>{copy.callUs}</span>
              </a>
            )}
          </div>
        </div>
      ) : (
        renderProductCollection(paginated.pageItems, effectiveViewMode)
      )}

      {/* Explicit Pagination Controls */}
      {!showGroupedByCategory &&
        !showGroupedByProduceAisle &&
        !showGroupedByPlasticsAisle &&
        paginated.totalPages > 1 && (
        <nav
          className="flex items-center justify-center gap-2 pt-3"
          aria-label={lang === 'ar' ? 'التنقل بين صفحات الكتالوج' : 'Catalog pagination'}
          data-testid="catalog-pagination"
        >
          <button
            type="button"
            disabled={paginated.currentPage <= 1}
            onClick={() => handlePageChange(paginated.currentPage - 1)}
            className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] disabled:opacity-40 hover:bg-slate-50 cursor-pointer min-h-[46px]"
            data-testid="pagination-prev"
          >
            {isRtl ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            <span>{copy.prev}</span>
          </button>

          <div className="flex items-center gap-1.5">
            {Array.from({ length: paginated.totalPages }, (_, idx) => idx + 1).map((pageNum) => (
              <button
                key={pageNum}
                type="button"
                onClick={() => handlePageChange(pageNum)}
                className={`w-11 h-11 rounded-xl text-sm font-bold tabular-nums cursor-pointer transition-colors ${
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
            className="inline-flex items-center gap-1 px-4 py-2.5 rounded-xl bg-white border border-slate-300 text-xs sm:text-sm font-bold text-[#0F2942] disabled:opacity-40 hover:bg-slate-50 cursor-pointer min-h-[46px]"
            data-testid="pagination-next"
          >
            <span>{copy.next}</span>
            {isRtl ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        </nav>
      )}
    </section>
  );
};
