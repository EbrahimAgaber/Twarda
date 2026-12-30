import test from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCE_AISLES } from '../types/tawrida';
import {
  getLocalizedAisleMeta,
  getLocalizedCategoryLabel,
  getLocalizedPackSpec,
  getLocalizedProductName,
  getLocalizedUnitLabel,
  getMultilingualSearchTerms,
  hasArabicScript,
} from './productI18n';
import { formatSpokenProduct } from './voiceAssist';

const REAL_CATALOG_NAMES = [
  'شبت',
  'بصل',
  'بصل ابيض',
  'بصل اخظر',
  'بصل بيبي',
  'بصل صحن مصفى',
  'بصل صغير',
  'بصل كبير مصفى',
  'بصل مكرمل كبير',
  'بصل يمني صغير',
  'بصل يمني كبير',
  'بطاطس صغير',
  'بطاطس كبير',
  'ثوم ربطه',
  'ثوم كرتون',
  'ثوم كيس',
  'ثوم مقشرشربتلي',
  'ثوم مقشركبير',
  'زنجبيل',
  'زنجبيل صحن',
  'زنجبيل كرتون',
  'خيار',
  'صحن خيار',
  'فلين خيار',
  'خيار فلين وسط',
  'خيار كرتون',
  'فلين خيار وسط',
  'طماطم',
  'صحن طماطم',
  'فلين طماطم',
  'طماطم شري',
  'طماطم شيري',
  'طماطم كرتون',
  'طماطم كرزي',
  'فلين طماطم وسط',
  'خس امركي مدور',
  'خس بوستن امريكي',
  'خس بوستن امريكي كرتون',
  'خس حبه',
  'خس علبه',
  'بقدونس',
  'كزبره',
  'جرجير',
  'بصل اخضر',
  'نعناع مغربي',
  'ليمون ابو زهير',
  'ليمون زهيري ربطة',
  'ليمون زهيري صحن',
  'ليمون شعيري',
  'كرتون ليمون شعيري',
  'ليمون شعيري بلدي',
  'ليمون شعيري كيلو',
  'ليمون صحن شعيري',
  'ورق ليمون',
  'برتقال',
  'برتقال ابوصره مصري',
  'برتقال سره',
  'برتقال صحن ابوصره',
  'برتقال عصير',
  'برتقال فلين',
  'برتقال كيلو',
  'صندوق برتقال مصري ابوصره مفتوش',
  'برتقال.ملكي',
  'فلفل حار',
  'فلفل حار كرتون',
  'فلفل حار هندي',
  'فلفل حارصحن',
  'قرع',
  'فلين قرع',
  'قرع امريكي',
  'قرع.صحن',
  'قرع.فلين.وسط',
  'فلفل احمر طويل',
  'فلفل اللوان',
  'فلفل اللوان صحن',
  'فلفل اللوان هلبينو',
  'فلفل الوان',
  'فلفل شقره',
  'فلفل طرشي',
  'فلفله',
  'فلفله ملون صحن',
  'فلفله.وسط',
  'خس لولو علبه',
  'خس مدوربوكس 5كيلو',
  'خس وطني',
  'خس وطني حبه',
  'فلفل رومي فلين',
  'ملفوف احمر',
  'ملفوف  اخضر',
  'ملفوف محشي',
  'جزر',
  'صحن جزر',
  'جزر ببي',
  'جزر بيبي مستورد',
  'جزر صحن',
  'جزر كيس',
  'فلين جزر وسط',
  'جزرشربتلي',
  'رمان',
  'رمان يمني سله',
  'ليمون حلو',
  'صحن برتقال سكري',
  'برتقال عصير كبير كرتون',
  'موز',
  'كرتون موز',
  'كرتون موز صغير شربتلي',
  'موز كرتون صغير عادي',
  'صحن فلفل كرزي',
];

test('every real live catalog item translates completely without leftover Arabic in en/ur/hi/bn', () => {
  for (const nameAr of REAL_CATALOG_NAMES) {
    const product = { nameAr, nameEn: nameAr }; // simulate Arabic POS CSV import where nameEn == nameAr

    assert.equal(getLocalizedProductName(product, 'ar'), nameAr);

    for (const lang of ['en', 'ur', 'hi', 'bn'] as const) {
      const translated = getLocalizedProductName(product, lang);
      assert.ok(translated.length > 0, `Empty translation for "${nameAr}" in ${lang}`);
      if (lang !== 'ur') {
        // Urdu uses Arabic-derived script, so verify no exact raw Arabic product name leaked unchanged
        assert.equal(
          hasArabicScript(translated),
          false,
          `Leftover Arabic script for "${nameAr}" in ${lang}: "${translated}"`
        );
      } else {
        assert.notEqual(
          translated,
          nameAr,
          `Urdu output identical to raw Arabic for "${nameAr}"`
        );
      }
    }
  }
});

test('specific multi-word, fused, and dotted product names translate accurately', () => {
  assert.equal(getLocalizedProductName({ nameAr: 'طماطم كرزي', nameEn: '' }, 'en'), 'Cherry Tomato');
  assert.equal(getLocalizedProductName({ nameAr: 'طماطم كرزي', nameEn: '' }, 'ur'), 'چیری ٹماٹر');
  assert.equal(getLocalizedProductName({ nameAr: 'طماطم كرزي', nameEn: '' }, 'hi'), 'चेरी टमाटर');
  assert.equal(getLocalizedProductName({ nameAr: 'طماطم كرزي', nameEn: '' }, 'bn'), 'চেরি টমেটো');

  assert.equal(
    getLocalizedProductName({ nameAr: 'ثوم مقشرشربتلي', nameEn: '' }, 'en'),
    'Peeled Garlic Sharbatly'
  );
  assert.equal(
    getLocalizedProductName({ nameAr: 'برتقال.ملكي', nameEn: '' }, 'en'),
    'Royal Orange'
  );
  assert.equal(
    getLocalizedProductName({ nameAr: 'بصل اخظر', nameEn: '' }, 'en'),
    'Green Onion'
  );
  assert.equal(
    getLocalizedProductName({ nameAr: 'خس مدوربوكس 5كيلو', nameEn: '' }, 'en'),
    'Round Lettuce Box 5 Kg'
  );
});

test('preserves curated English nameEn when lang is en and translates for ur/hi/bn', () => {
  const prod = { nameAr: 'طماطم كرزي', nameEn: 'Premium Organic Cherry Tomatoes' };
  assert.equal(getLocalizedProductName(prod, 'en'), 'Premium Organic Cherry Tomatoes');
  assert.equal(getLocalizedProductName(prod, 'ur'), 'چیری ٹماٹر');
  assert.equal(getLocalizedProductName(prod, 'hi'), 'चेरी टमाटर');
  assert.equal(getLocalizedProductName(prod, 'bn'), 'চেরি টমেটো');
});

test('localizes unit labels and pack specs in all 5 languages', () => {
  const prod = {
    unit: 'pack' as const,
    unitLabelAr: 'شدة',
    unitLabelEn: 'Pack',
    packSpecsAr: 'حبة / عبوة',
    packSpecsEn: 'حبة / عبوة',
  };
  assert.equal(getLocalizedUnitLabel(prod, 'ar'), 'شدة');
  assert.equal(getLocalizedUnitLabel(prod, 'en'), 'Pack');
  assert.equal(getLocalizedUnitLabel(prod, 'ur'), 'پیک');
  assert.equal(getLocalizedUnitLabel(prod, 'hi'), 'पैक');
  assert.equal(getLocalizedUnitLabel(prod, 'bn'), 'প্যাক');

  assert.equal(getLocalizedPackSpec(prod, 'ar'), 'حبة / عبوة');
  assert.equal(getLocalizedPackSpec(prod, 'en'), 'Unit / Pack');
  assert.equal(getLocalizedPackSpec(prod, 'ur'), 'عدد / پیک');
  assert.equal(getLocalizedPackSpec(prod, 'hi'), 'पीस / पैक');
  assert.equal(getLocalizedPackSpec(prod, 'bn'), 'পিস / প্যাক');
});

test('localizes categories and all 5 produce aisles', () => {
  assert.equal(getLocalizedCategoryLabel('produce', undefined, 'ar'), 'الخضار والفواكه الطازجة');
  assert.equal(getLocalizedCategoryLabel('produce', undefined, 'en'), 'Fresh Produce');
  assert.equal(getLocalizedCategoryLabel('produce', undefined, 'ur'), 'تازہ سبزیاں اور پھل');
  assert.equal(getLocalizedCategoryLabel('produce', undefined, 'hi'), 'ताज़ी सब्ज़ियाँ और फल');
  assert.equal(getLocalizedCategoryLabel('produce', undefined, 'bn'), 'তাজা সবজি ও ফল');

  for (const aisle of PRODUCE_AISLES) {
    for (const lang of ['ar', 'en', 'ur', 'hi', 'bn'] as const) {
      const meta = getLocalizedAisleMeta(aisle, lang);
      assert.ok(meta.name.length > 0);
      assert.ok(meta.hint.length > 0);
    }
  }
});

test('multilingual search terms include all languages for instant search', () => {
  const terms = getMultilingualSearchTerms({
    nameAr: 'طماطم',
    nameEn: 'طماطم',
    unit: 'carton',
    unitLabelAr: 'كرتون',
    unitLabelEn: 'Carton',
  });
  assert.ok(terms.includes('tomato'));
  assert.ok(terms.includes('ٹماٹر'));
  assert.ok(terms.includes('टमाटर'));
  assert.ok(terms.includes('টমেটো'));
});

test('formatSpokenProduct speaks localized product names for ur, hi, bn, en, and ar', () => {
  const prod = {
    nameAr: 'خيار',
    nameEn: 'خيار',
    unit: 'carton' as const,
    unitLabelAr: 'كرتون',
    unitLabelEn: 'كرتون',
    inStock: true,
    stockQuantity: 10,
  };
  assert.ok(formatSpokenProduct(prod, 25, 'ar').includes('خيار'));
  assert.ok(formatSpokenProduct(prod, 25, 'en').includes('Cucumber'));
  assert.ok(formatSpokenProduct(prod, 25, 'ur').includes('کھیرا'));
  assert.ok(formatSpokenProduct(prod, 25, 'hi').includes('खीरा'));
  assert.ok(formatSpokenProduct(prod, 25, 'bn').includes('শসা'));
});
