export type Lang = 'ar' | 'en';

export type BuiltinProductCategory = 'disposables' | 'cleaning' | 'produce';
export type ProductCategory = string;

export interface CatalogCategory {
  id: string;
  ar: string;
  en: string;
  phaseAr?: string;
  phaseEn?: string;
}

export interface BulkPriceTier {
  minQty: number;
  unitPrice: number;
}

export type WholesaleUnit = 'carton' | 'sack' | 'crate' | 'pack' | 'kg';

export type PaymentMethod = 'cod' | 'bank_transfer' | 'monthly_tab';

export type PaymentStatus = 'unpaid' | 'paid' | 'on_tab';

export type OrderStatus =
  | 'new'
  | 'preparing'
  | 'out_for_delivery'
  | 'delivered'
  | 'cancelled';

export interface StoreConfig {
  storeNameAr: string;
  storeNameEn: string;
  cutoffTime: string; // HH:mm (24h), e.g. "22:00"
  deliveryTime: string; // HH:mm (24h), e.g. "07:00"
  bannerNoticeAr: string;
  bannerNoticeEn: string;
  whatsappNumber: string;
  supportPhone: string;
  cityAr: string;
  cityEn: string;
  vatNumber: string;
  commercialRegister: string;
  zatcaComplianceType: 'non_registered' | 'phase_1';
  pricesIncludeVat: boolean;
  vatRate: number; // 0.15
  bankName: string;
  bankIban: string;
  bankAccountHolder: string;
  freeDeliveryThreshold: number;
  deliveryFee: number;
  isAcceptingOrders: boolean;
  closedMessageAr: string;
  closedMessageEn: string;
  publicStoreUrl?: string;
  customCategories?: CatalogCategory[];
  updatedAt: string;
}

export interface WholesaleProduct {
  id: string;
  sku: string;
  barcode?: string;
  nameAr: string;
  nameEn: string;
  category: ProductCategory;
  subCategory?: string;
  unit: WholesaleUnit;
  unitLabelAr: string;
  unitLabelEn: string;
  packSpecsAr: string;
  packSpecsEn: string;
  price: number;
  salePrice?: number;
  costPrice?: number; // Admin-only purchase cost for profit margin tracking
  bulkTiers?: BulkPriceTier[]; // Volume discounts e.g. [{ minQty: 5, unitPrice: 88 }]
  moq: number;
  step?: number;
  stockQuantity: number;
  inStock: boolean;
  active: boolean;
  featured?: boolean;
  imageUrl: string;
  updatedAt: string;
}

export interface IndexedWholesaleProduct extends WholesaleProduct {
  _searchIndex: string;
}

export interface CartEntry {
  productId: string;
  quantity: number;
}

export interface B2BOrderItem {
  productId: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  category: ProductCategory;
  unit: WholesaleUnit;
  unitLabelAr: string;
  unitLabelEn: string;
  packSpecsAr: string;
  unitPrice: number;
  quantity: number;
  lineTotal: number;
  imageUrl: string;
}

export type DeliveryClaimReason = 'missing' | 'damaged' | 'wrong_qty' | 'other';

export interface DeliveryClaim {
  status: 'open' | 'resolved';
  reason: DeliveryClaimReason;
  note: string;
  reportedAt: string;
  resolvedAt?: string;
  resolutionNote?: string;
}

export interface B2BOrder {
  id: string;
  orderNumber: string;
  trackingToken?: string;
  restaurantName: string;
  contactPhone: string;
  deliveryAddress: string;
  gpsUrl?: string;
  deliveryNote?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  items: B2BOrderItem[];
  itemsSummary: string;
  subtotal: number;
  discountPercent?: number;
  discountAmount?: number;
  deliveryFee: number;
  vatAmount: number;
  grandTotal: number;
  cutoffBatchDate: string; // YYYY-MM-DD of target morning delivery run
  creditAccountId?: string;
  bankSenderName?: string;
  adjustmentNote?: string;
  adjustedAt?: string;
  deliveryProofUrl?: string;
  deliveredAt?: string;
  deliveryClaim?: DeliveryClaim;
  bankReceiptUrl?: string;
  bankReceiptUploadedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Public, PII-free order tracking & invoice projection stored at /orderStatus/{trackingToken}.
 * Deliberately excludes contactPhone, deliveryAddress, gpsUrl, bankSenderName, and creditAccountId.
 */
export interface PublicOrderStatusDoc {
  trackingToken: string;
  orderId: string;
  orderNumber: string;
  restaurantName: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  items: B2BOrderItem[];
  itemsSummary: string;
  subtotal: number;
  discountPercent?: number;
  discountAmount?: number;
  deliveryFee: number;
  vatAmount: number;
  grandTotal: number;
  cutoffBatchDate: string;
  adjustmentNote?: string;
  adjustedAt?: string;
  deliveryProofUrl?: string;
  deliveredAt?: string;
  deliveryClaim?: DeliveryClaim;
  bankReceiptUrl?: string;
  bankReceiptUploadedAt?: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * Public, PII-free VIP credit summary stored at /vipLinks/{vipToken}.
 * Deliberately excludes contactPhone, normalizedPhone, notes, and ledger.
 */
export interface PublicVipLinkDoc {
  vipToken: string;
  accountId: string;
  restaurantName: string;
  creditLimit: number;
  currentBalance: number;
  remainingCredit: number;
  discountPercent: number;
  active: boolean;
  updatedAt: string;
}

/**
 * Public, PII-free assigned kitchen pantry list stored at /kitchenPantry/{sha256(normalizedPhone)}.
 */
export interface PublicKitchenPantryDoc {
  items: PantryListItem[];
  updatedAt: string;
}

export interface DriverAccessStatus {
  enabled: boolean;
  hasPin: boolean;
  sharePath?: string;
  updatedAt?: string;
}

/**
 * Admin-only driver access metadata stored at /driverAccess/config.
 * Never stores plaintext PIN — only the active shareToken and derived SHA-256 runKey.
 */
export interface DriverAccessConfigDoc {
  enabled: boolean;
  hasPin: boolean;
  shareToken?: string;
  runKey?: string;
  updatedAt: string;
}

/**
 * Capability-keyed driver dispatch metadata stored at /driverRuns/{runKey}
 * where runKey = SHA-256("tawrida_driver_v1:" + shareToken + ":" + pin).
 */
export interface DriverRunMetaDoc {
  runKey: string;
  enabled: boolean;
  storeNameAr: string;
  storeNameEn: string;
  cityAr: string;
  cityEn: string;
  updatedAt: string;
}

/**
 * Scoped delivery stop projection stored at /driverRuns/{runKey}/stops/{orderId}.
 * Deliberately excludes costPrice, creditAccountId, bankSenderName, and bankReceiptUrl.
 */
export interface DriverStopDoc {
  id: string;
  orderNumber: string;
  restaurantName: string;
  contactPhone: string;
  deliveryAddress: string;
  gpsUrl?: string;
  deliveryNote?: string;
  adjustmentNote?: string;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  status: OrderStatus;
  items: B2BOrderItem[];
  grandTotal: number;
  cutoffBatchDate: string;
  deliveryProofUrl?: string;
  deliveredAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RestaurantProfile {
  restaurantName: string;
  contactPhone: string;
  deliveryAddress: string;
  gpsUrl?: string;
  deliveryNote?: string;
}

export interface CreditLedgerEntry {
  id: string;
  accountId: string;
  type: 'charge' | 'payment';
  amount: number;
  balanceAfter: number;
  orderId?: string;
  note?: string;
  createdAt: string;
}

export interface CreditAccount {
  id: string;
  restaurantName: string;
  contactPhone: string;
  normalizedPhone: string;
  creditLimit: number;
  currentBalance: number;
  discountPercent?: number;
  active: boolean;
  vipToken?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  ledger?: CreditLedgerEntry[];
}

export interface MorningBatchItem {
  productId: string;
  sku: string;
  nameAr: string;
  nameEn: string;
  category: ProductCategory;
  unit: WholesaleUnit;
  unitLabelAr: string;
  unitLabelEn: string;
  packSpecsAr: string;
  totalQuantity: number;
  orderCount: number;
  totalValue: number;
  restaurants: Array<{
    orderNumber: string;
    restaurantName: string;
    quantity: number;
  }>;
}

export interface CutoffStatus {
  isBeforeCutoff: boolean;
  cutoffTimeFormattedAr: string;
  cutoffTimeFormattedEn: string;
  deliveryTimeFormattedAr: string;
  deliveryTimeFormattedEn: string;
  targetDeliveryDate: string; // YYYY-MM-DD
  minutesUntilCutoff: number;
}

export interface CustomerPortalLookup {
  found: boolean;
  normalizedPhone: string;
  orders: B2BOrder[];
  creditAccount: {
    id: string;
    restaurantName: string;
    creditLimit: number;
    currentBalance: number;
    remainingCredit: number;
    discountPercent?: number;
    active: boolean;
    ledger: CreditLedgerEntry[];
  } | null;
}

export const WHOLESALE_UNITS: Record<
  WholesaleUnit,
  { ar: string; en: string; zatcaCode: string }
> = {
  carton: { ar: 'كرتون', en: 'Carton', zatcaCode: 'CT' },
  sack: { ar: 'كيس', en: 'Sack', zatcaCode: 'BG' },
  crate: { ar: 'صندوق', en: 'Crate', zatcaCode: 'CR' },
  pack: { ar: 'شدة', en: 'Pack', zatcaCode: 'PK' },
  kg: { ar: 'كيلو', en: 'Kg', zatcaCode: 'KGM' },
};

export const CATEGORY_META: Record<
  BuiltinProductCategory,
  { ar: string; en: string; phaseAr: string; phaseEn: string }
> = {
  disposables: {
    ar: 'البلاستيكات والتغليف',
    en: 'Plastics & Disposables',
    phaseAr: 'مستلزمات البلاستيك والمطاعم',
    phaseEn: 'Restaurant Plastics & Supplies',
  },
  cleaning: {
    ar: 'المنظفات والتعقيم',
    en: 'Cleaning & Hygiene',
    phaseAr: 'نظافة المطبخ',
    phaseEn: 'Kitchen Hygiene',
  },
  produce: {
    ar: 'الخضار والفواكه الطازجة',
    en: 'Fresh Produce',
    phaseAr: 'توريد الفجر اليومي',
    phaseEn: 'Morning Run',
  },
};

export const DEFAULT_CATEGORIES: CatalogCategory[] = [
  { id: 'disposables', ...CATEGORY_META.disposables },
  { id: 'cleaning', ...CATEGORY_META.cleaning },
  { id: 'produce', ...CATEGORY_META.produce },
];

export type ProduceAisleId =
  | 'cooking_basics'
  | 'salad_veg'
  | 'herbs_greens'
  | 'citrus_fruits'
  | 'other_produce';

export interface ProduceAisleMeta {
  id: ProduceAisleId;
  ar: string;
  en: string;
  hintAr: string;
  hintEn: string;
}

export const PRODUCE_AISLES: ProduceAisleMeta[] = [
  {
    id: 'cooking_basics',
    ar: 'أساسيات الطبخ',
    en: 'Cooking Basics',
    hintAr: 'بصل · بطاطس · ثوم · زنجبيل',
    hintEn: 'Onions · Potatoes · Garlic · Ginger',
  },
  {
    id: 'salad_veg',
    ar: 'خضار السلطات',
    en: 'Salad & Fresh Veg',
    hintAr: 'خيار · طماطم · خس · فلفل رومي · جزر',
    hintEn: 'Cucumber · Tomato · Lettuce · Peppers',
  },
  {
    id: 'herbs_greens',
    ar: 'الورقيات والأعشاب',
    en: 'Herbs & Leafy Greens',
    hintAr: 'بقدونس · كزبرة · نعناع · جرجير · شبث',
    hintEn: 'Parsley · Coriander · Mint · Arugula · Dill',
  },
  {
    id: 'citrus_fruits',
    ar: 'الحمضيات والفواكه',
    en: 'Citrus & Fruits',
    hintAr: 'ليمون · برتقال · رمان · فواكه طازجة',
    hintEn: 'Lemon · Orange · Pomegranate · Fruits',
  },
  {
    id: 'other_produce',
    ar: 'خضار متنوعة',
    en: 'Other Vegetables',
    hintAr: 'كوسة · باذنجان · مشروم · بروكلي',
    hintEn: 'Zucchini · Eggplant · Mushroom · Broccoli',
  },
];

export type PlasticsAisleId =
  | 'bags_liners'
  | 'takeaway_boxes'
  | 'plates_bowls'
  | 'foil_containers'
  | 'cups_holders'
  | 'cutlery_skewers'
  | 'tissues_rolls'
  | 'gloves_hygiene'
  | 'cleaning_pos';

export interface PlasticsAisleMeta {
  id: PlasticsAisleId;
  ar: string;
  en: string;
  hintAr: string;
  hintEn: string;
}

export const PLASTICS_AISLES: PlasticsAisleMeta[] = [
  {
    id: 'bags_liners',
    ar: 'أكياس سفري وورق ونفايات',
    en: 'Bags & Trash Liners',
    hintAr: 'أكياس ورقية · علاقي · لحوم وخضار · نفايات',
    hintEn: 'Paper bags · Carry bags · Food bags · Trash liners',
  },
  {
    id: 'takeaway_boxes',
    ar: 'علب وجبات وبروست وصوص',
    en: 'Takeaway Boxes & Sauce Cups',
    hintAr: 'علب بروست · علب إيدام · علب ثوم وشطة',
    hintEn: 'Broast boxes · Meal bowls · Garlic & chili cups',
  },
  {
    id: 'plates_bowls',
    ar: 'صحون سفري ومشاوي وبرياني',
    en: 'Plates & Bowls',
    hintAr: 'صحون مشاوي · صحون برياني · مقسمة · ذهبية',
    hintEn: 'Grill plates · Biryani plates · Compartment · Gold',
  },
  {
    id: 'foil_containers',
    ar: 'قصدير وصحون وأوعية ألمنيوم',
    en: 'Aluminum Foil & Containers',
    hintAr: 'رول قصدير · أوعية ألمنيوم · قدر مقلوبة · صحون R3',
    hintEn: 'Foil rolls · Foil containers · Maqluba pots · Trays',
  },
  {
    id: 'cups_holders',
    ar: 'أكواب وحوامل ومصاصات',
    en: 'Cups, Lids & Holders',
    hintAr: 'أكواب كرافت 9 أونص · حوامل أكواب قهوة',
    hintEn: 'Kraft 9oz cups · 2-cup coffee holders',
  },
  {
    id: 'cutlery_skewers',
    ar: 'ملاعق وشوك وأعواد',
    en: 'Cutlery & Toothpicks',
    hintAr: 'ملاعق سوداء وفضية · ملاعق خشب · أعواد أسنان',
    hintEn: 'Black & silver spoons · Wooden spoons · Toothpicks',
  },
  {
    id: 'tissues_rolls',
    ar: 'مناديل ورول ومناشف',
    en: 'Tissues, Rolls & Towels',
    hintAr: 'مناديل فاين · رولات ماكسي · انترفولد · ميكروفايبر',
    hintEn: 'Fine tissues · Maxi rolls · Interfold · Microfiber',
  },
  {
    id: 'gloves_hygiene',
    ar: 'قفازات وكمامات وغطاء رأس',
    en: 'Gloves & Hygiene Apparel',
    hintAr: 'قفازات نيتريل وسوداء وشفافة · كمامات · شبك شعر',
    hintEn: 'Nitrile, black & clear gloves · Masks · Hair nets',
  },
  {
    id: 'cleaning_pos',
    ar: 'منظفات ومطهرات وورق كاشير',
    en: 'Kitchen Cleaning & POS Rolls',
    hintAr: 'فيري · كلوركس · ديتول · صابون يد · ورق طابعة',
    hintEn: 'Fairy · Clorox · Dettol · Hand soap · Thermal rolls',
  },
];

export type KitchenItemTier = 'daily' | 'regular' | 'occasional';

export interface PantryListItem {
  productId: string;
  defaultQty: number;
  orderCount?: number;
  orderFrequencyPercent?: number;
}

export interface RestaurantKitchenList {
  normalizedPhone: string;
  restaurantName: string;
  items: PantryListItem[];
  updatedAt: string;
}

export interface KitchenHistoryItem {
  productId: string;
  orderCount: number;
  orderFrequencyPercent: number;
  typicalQty: number;
  lastQty: number;
  lastOrderedAt: string;
}

export interface KitchenListLookupResponse {
  found: boolean;
  normalizedPhone: string;
  restaurantName?: string;
  totalOrders: number;
  assignedList: PantryListItem[];
  historyItems: KitchenHistoryItem[];
}

export interface KitchenSheetEntry {
  product: WholesaleProduct;
  defaultQty: number;
  orderCount: number;
  orderFrequencyPercent: number;
  tier: KitchenItemTier;
  inAssignedList: boolean;
  inOrderHistory: boolean;
  inLocalPinned: boolean;
  lastOrderedAt?: string;
}

export type TemplateDayTag = 'any' | 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export interface WeeklyOrderTemplate {
  id: string;
  name: string;
  dayTag: TemplateDayTag;
  items: CartEntry[];
  updatedAt: string;
}

