import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PLASTICS_AISLES } from '../types/tawrida';
import {
  BUNDLED_PLASTICS_ADMIN_PRODUCTS,
  BUNDLED_PLASTICS_PUBLIC_PRODUCTS,
  PLASTICS_CATALOG_ENTRIES,
  getUnsyncedBundledPlastics,
  mergeCatalogWithBundledPlastics,
} from '../data/plasticsCatalog';
import {
  getLocalizedCategoryLabel,
  getLocalizedPackSpec,
  getLocalizedPlasticsAisleMeta,
  getLocalizedProductName,
  getLocalizedUnitLabel,
  getMultilingualSearchTerms,
  hasArabicScript,
} from './productI18n';
import {
  classifyPlasticsAisle,
  sortCatalogProductsForKitchen,
} from './kitchenListLogic';
import {
  filterIndexedProducts,
  indexWholesaleProducts,
  normalizeProductImageUrl,
  parseCsvRow,
  parseTawridaCatalogCsv,
} from './tawridaLogic';

const CSV_PATH = path.resolve(
  process.cwd(),
  'public/assets/aistudio/tawrida_all_65_restaurant_products_with_images_fb564dba.csv'
);

test('bundled plastics catalog matches all 65 CSV rows on SKU, prices, stock, and exact Drive image IDs', () => {
  const rawCsv = fs.readFileSync(CSV_PATH, 'utf8').replace(/^\uFEFF/, '');
  const lines = rawCsv.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const dataRows = lines.slice(1).map((line) => parseCsvRow(line, ','));

  assert.equal(dataRows.length, 65, 'CSV should contain 65 product rows');
  assert.equal(PLASTICS_CATALOG_ENTRIES.length, 65, 'Catalog should contain 65 entries');
  assert.equal(BUNDLED_PLASTICS_PUBLIC_PRODUCTS.length, 65);
  assert.equal(BUNDLED_PLASTICS_ADMIN_PRODUCTS.length, 65);

  const seenIds = new Set<string>();
  const seenSkus = new Set<string>();
  const validAisles = new Set<string>(PLASTICS_AISLES.map((a) => a.id));
  const validUnits = new Set(['carton', 'sack', 'crate', 'pack', 'kg']);

  for (let i = 0; i < dataRows.length; i += 1) {
    const row = dataRows[i];
    const [
      rankStr,
      _csvCategory,
      code,
      _productName,
      _unitName,
      _packBreakdown,
      costStr,
      sellStr,
      qtyStr,
      imageUrl,
    ] = row;

    const entry = PLASTICS_CATALOG_ENTRIES[i];
    const pub = BUNDLED_PLASTICS_PUBLIC_PRODUCTS[i];
    const adm = BUNDLED_PLASTICS_ADMIN_PRODUCTS[i];

    assert.equal(entry.rank, Number(rankStr), `Rank mismatch at row ${i + 1}`);
    assert.equal(entry.sku, code.trim(), `SKU mismatch at rank ${entry.rank}`);
    assert.equal(entry.price, Number(sellStr), `Selling price mismatch for SKU ${entry.sku}`);
    assert.equal(entry.stockQuantity, Number(qtyStr), `Quantity mismatch for SKU ${entry.sku}`);

    const csvCost = Number(costStr);
    if (csvCost > 0) {
      assert.equal(entry.costPrice, csvCost, `Cost price mismatch for SKU ${entry.sku}`);
      assert.equal(adm.costPrice, csvCost, `Admin product costPrice mismatch for SKU ${entry.sku}`);
    } else {
      assert.equal(entry.costPrice, undefined);
      assert.equal(adm.costPrice, undefined);
    }

    // Public view must NEVER leak confidential costPrice
    assert.equal('costPrice' in pub, false, `Public product leaked costPrice for ${entry.sku}`);

    // Exact Google Drive image preservation (normalized to lh3.googleusercontent.com/d/<ID>=w800)
    const expectedNormalizedImage = normalizeProductImageUrl(imageUrl);
    assert.equal(
      pub.imageUrl,
      expectedNormalizedImage,
      `Image URL mismatch for SKU ${entry.sku}`
    );
    assert.ok(
      pub.imageUrl.startsWith('https://lh3.googleusercontent.com/d/') &&
        pub.imageUrl.endsWith('=w800'),
      `Unexpected Drive CDN URL format for SKU ${entry.sku}: ${pub.imageUrl}`
    );

    // Firestore schema constraints
    assert.match(pub.id, /^[a-zA-Z0-9_-]+$/);
    assert.equal(seenIds.has(pub.id), false, `Duplicate ID: ${pub.id}`);
    assert.equal(seenSkus.has(pub.sku.toLowerCase()), false, `Duplicate SKU: ${pub.sku}`);
    seenIds.add(pub.id);
    seenSkus.add(pub.sku.toLowerCase());
    assert.equal(pub.category, 'disposables');
    assert.ok(validAisles.has(pub.subCategory || ''), `Invalid subCategory: ${pub.subCategory}`);
    assert.ok(validUnits.has(pub.unit), `Invalid unit: ${pub.unit}`);
  }
});

test('all 65 plastics products, all 9 plastics sub-aisles, and plastics category translate cleanly in all 5 languages', () => {
  assert.equal(getLocalizedCategoryLabel('disposables', undefined, 'ar'), 'البلاستيكات والتغليف');
  assert.equal(getLocalizedCategoryLabel('disposables', undefined, 'en'), 'Plastics & Disposables');
  assert.equal(getLocalizedCategoryLabel('disposables', undefined, 'ur'), 'پلاسٹک اور پیکجنگ');
  assert.equal(getLocalizedCategoryLabel('disposables', undefined, 'hi'), 'प्लास्टिक और पैकेजिंग');
  assert.equal(getLocalizedCategoryLabel('disposables', undefined, 'bn'), 'প্লাস্টিক ও প্যাকেজিং');

  for (const aisle of PLASTICS_AISLES) {
    for (const lang of ['ar', 'en', 'ur', 'hi', 'bn'] as const) {
      const meta = getLocalizedPlasticsAisleMeta(aisle, lang);
      assert.ok(meta.name.length > 0, `Empty aisle name for ${aisle.id} in ${lang}`);
      assert.ok(meta.hint.length > 0, `Empty aisle hint for ${aisle.id} in ${lang}`);
      if (lang === 'en' || lang === 'hi' || lang === 'bn') {
        assert.equal(hasArabicScript(meta.name), false, `Arabic leaked in ${aisle.id} ${lang}`);
        assert.equal(hasArabicScript(meta.hint), false, `Arabic leaked in ${aisle.id} hint ${lang}`);
      }
    }
  }

  for (const product of BUNDLED_PLASTICS_PUBLIC_PRODUCTS) {
    const arName = getLocalizedProductName(product, 'ar');
    assert.ok(arName.length > 0);

    for (const lang of ['en', 'ur', 'hi', 'bn'] as const) {
      const name = getLocalizedProductName(product, lang);
      const unit = getLocalizedUnitLabel(product, lang);
      const spec = getLocalizedPackSpec(product, lang);

      assert.ok(name.length > 0, `Empty name for ${product.sku} in ${lang}`);
      assert.ok(unit.length > 0, `Empty unit for ${product.sku} in ${lang}`);
      assert.ok(spec.length > 0, `Empty pack spec for ${product.sku} in ${lang}`);

      if (lang !== 'ur') {
        assert.equal(hasArabicScript(name), false, `Leftover Arabic in name for ${product.sku} (${lang}): ${name}`);
        assert.equal(hasArabicScript(unit), false, `Leftover Arabic in unit for ${product.sku} (${lang}): ${unit}`);
        assert.equal(hasArabicScript(spec), false, `Leftover Arabic in spec for ${product.sku} (${lang}): ${spec}`);
      } else {
        assert.notEqual(name, arName, `Urdu name identical to Arabic for ${product.sku}`);
      }
    }
  }
});

test('custom owner renames on synced plastics products are honored instead of overwritten', () => {
  const renamed = {
    ...BUNDLED_PLASTICS_PUBLIC_PRODUCTS[0],
    nameAr: 'أكياس ورق خاص بالمطعم',
    nameEn: 'Custom Restaurant Paper Bags',
  };
  assert.equal(getLocalizedProductName(renamed, 'ar'), 'أكياس ورق خاص بالمطعم');
  assert.equal(getLocalizedProductName(renamed, 'en'), 'Custom Restaurant Paper Bags');
});

test('multilingual search finds plastics items across ar, en, ur, hi, bn, SKU, and legacy POS names', () => {
  const sorted = sortCatalogProductsForKitchen(BUNDLED_PLASTICS_PUBLIC_PRODUCTS);
  const indexed = indexWholesaleProducts(sorted).map((p) => ({
    ...p,
    _searchIndex: `${p._searchIndex} ${getMultilingualSearchTerms(p)}`,
  }));

  const queries = [
    { q: 'gloves', expectedSku: '9552860346763' },
    { q: 'قصدير', expectedSku: 'S' },
    { q: 'دستانے', expectedSku: '9552860346763' },
    { q: 'दस्ताने', expectedSku: '9552860346763' },
    { q: 'গ্লাভস', expectedSku: '9552860346763' },
    { q: 'Gedir', expectedSku: '7292' },
    { q: '6287012261429', expectedSku: '6287012261429' },
  ];

  for (const { q, expectedSku } of queries) {
    const matches = filterIndexedProducts(indexed, q, 'disposables');
    assert.ok(
      matches.some((m) => m.sku === expectedSku),
      `Expected query "${q}" to match SKU "${expectedSku}", got ${matches.map((m) => m.sku).join(', ')}`
    );
  }

  // Every plastics product classifies to its expected sub-aisle
  for (const p of BUNDLED_PLASTICS_PUBLIC_PRODUCTS) {
    assert.equal(classifyPlasticsAisle(p), p.subCategory);
  }
});

test('mergeCatalogWithBundledPlastics preserves Firestore overrides without duplicating items', () => {
  const produceMock = {
    ...BUNDLED_PLASTICS_PUBLIC_PRODUCTS[0],
    id: 'prod_produce_1',
    sku: 'VEG-1',
    category: 'produce',
    nameAr: 'طماطم',
    nameEn: 'Tomato',
  };
  const overriddenPlastic = {
    ...BUNDLED_PLASTICS_PUBLIC_PRODUCTS[0],
    price: 2.5,
  };

  const mergedPublic = mergeCatalogWithBundledPlastics([produceMock, overriddenPlastic], {
    includeCostPrice: false,
  });

  assert.equal(mergedPublic.length, 66);
  const foundOverride = mergedPublic.find((p) => p.id === overriddenPlastic.id);
  assert.equal(foundOverride?.price, 2.5);
  assert.equal('costPrice' in (foundOverride || {}), false);

  const unsynced = getUnsyncedBundledPlastics([produceMock, overriddenPlastic]);
  assert.equal(unsynced.length, 64);
});

test('parseTawridaCatalogCsv parses the attached 65-item plastics CSV format accurately', () => {
  const rawCsv = fs.readFileSync(CSV_PATH, 'utf8');
  const parsed = parseTawridaCatalogCsv(rawCsv, { defaultCategory: 'disposables' });
  assert.equal(parsed.length, 65);
  assert.equal(parsed[0].sku, '175');
  assert.equal(parsed[0].price, 1);
  assert.equal(parsed[0].costPrice, 0.46);
  assert.equal(
    parsed[0].imageUrl,
    'https://lh3.googleusercontent.com/d/1uCfwE9MuFULT5eukWcjvPZrD7HT8u20M=w800'
  );
});
