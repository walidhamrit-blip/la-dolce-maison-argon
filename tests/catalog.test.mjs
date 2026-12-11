import test from 'node:test';
import assert from 'node:assert/strict';
import { stat } from 'node:fs/promises';
import { PRODUCTS } from '../src/lib/data.ts';
import { catalogSource } from '../src/lib/catalog/demo-source.ts';
import { filterDemoProducts, toDemoView } from '../src/lib/catalog/demo-view.ts';
import { createLocalCatalogSource, validateCatalog } from '../src/lib/catalog/repository.ts';

const text = value => ({ en: value, ar: value });
function fixture() {
  return {
    categories: [{ id: 'category-1', name: text('Fictif') }],
    products: [{
      id: 'product-1', categoryId: 'category-1', name: text('Produit fictif'), description: text('Description fictive'),
      image: { path: '/images/product-1.jpg' },
      variants: [{ id: 'variant-1', name: text('Variante fictive'),
        price: { kind: 'money', minorUnits: 1234, currencyCode: 'LYD', exponent: 3 } }],
    }],
  };
}
function expectError(value, match) {
  const result = validateCatalog(value);
  assert.equal(result.status, 'error');
  assert.match(result.issues.join(' '), match);
}
function assertNoQuantities(value) {
  if (Array.isArray(value)) return value.forEach(assertNoQuantities);
  if (!value || typeof value !== 'object') return;
  for (const [key, nested] of Object.entries(value)) {
    assert.doesNotMatch(key, /^(stock|stock_quantity|stockQuantity|quantity|on_hand)$/i);
    assertNoQuantities(nested);
  }
}

test('source locale : catégories, produits, catégories filtrées et identifiants', async () => {
  const categories = await catalogSource.getCategories();
  assert.equal(categories.status, 'ready');
  assert.deepEqual(categories.data.map(c => c.id), ['oriental', 'floral', 'fresh', 'woody', 'musk']);
  const products = await catalogSource.getProducts();
  assert.equal(products.status, 'ready');
  assert.equal(products.data.length, 8);
  assert.deepEqual(products.data.map(p => p.id), PRODUCTS.map(p => String(p.id)));
  const floral = await catalogSource.getProductsByCategory('floral');
  assert.equal(floral.status, 'ready');
  assert.deepEqual(floral.data.map(p => p.id), ['2', '7']);
  assert.deepEqual(await catalogSource.getProductsByCategory('inexistante'), { status: 'empty' });
  assert.equal((await catalogSource.getProductById('1')).data.name.en, PRODUCTS[0].name.en);
  assert.deepEqual(await catalogSource.getProductById('absent'), { status: 'empty' });
  products.data[0].name.en = 'Mutation fictive';
  assert.equal((await catalogSource.getProductById('1')).data.name.en, PRODUCTS[0].name.en);
});

test('prix, variantes et images de démonstration : conservation des valeurs historiques sans stock inventé', async () => {
  const result = await catalogSource.getProducts();
  assert.equal(result.status, 'ready');
  for (const [index, product] of result.data.entries()) {
    const legacy = PRODUCTS[index];
    assert.equal(Object.hasOwn(product, 'availability'), false);
    assert.ok(product.variants.every(v => !Object.hasOwn(v, 'availability')));
    assert.deepEqual(product.variants.map(v => v.price), [
      { kind: 'demo', displayUnits: Math.round(legacy.price * 0.7), symbol: '$' },
      { kind: 'demo', displayUnits: legacy.price, symbol: '$' },
    ]);
    assert.equal(product.image.path, legacy.img);
    assert.equal((await stat(new URL(`../public${product.image.path}`, import.meta.url))).isFile(), true);
  }
  assertNoQuantities(result.data);
  const view = toDemoView(result.data);
  assert.equal(view.status, 'ready');
  assert.equal(view.data.length, PRODUCTS.length);
  for (const [index, item] of view.data.entries()) {
    const original = PRODUCTS[index];
    assert.deepEqual({ id: item.id, cat: item.cat, name: item.name, desc: item.desc, img: item.img, price: item.price,
      oldPrice: item.oldPrice, rating: item.rating, reviews: item.reviews, intensity: item.intensity, notes: item.notes, badge: item.badge },
    { ...original, id: String(original.id), oldPrice: original.oldPrice, badge: original.badge });
    assert.equal(item.demoPrice50, Math.round(original.price * 0.7));
  }
  assert.equal(view.data[0].demoPrice50, Math.round(PRODUCTS[0].price * 0.7));
});

test('filtre et recherche : catégorie, anglais sans casse, arabe et absence de résultat', async () => {
  const result = await catalogSource.getProducts();
  const view = toDemoView(result.data).data;
  const name = view[0].name.en;
  assert.ok(filterDemoProducts(view, 'all', name.toUpperCase()).some(p => p.id === view[0].id));
  assert.ok(filterDemoProducts(view, view[0].cat, view[0].name.ar).some(p => p.id === view[0].id));
  assert.deepEqual(filterDemoProducts(view, 'floral', '').map(p => p.id), ['2', '7']);
  assert.deepEqual(filterDemoProducts(view, 'all', 'terme-fictif-sans-resultat'), []);
  assert.deepEqual(filterDemoProducts(view, 'floral', name), []);
  assert.equal(filterDemoProducts(view, 'all', '').length, PRODUCTS.length);
});

test('recherche dans la description arabe en respectant la catégorie', async () => {
  const result = await catalogSource.getProducts();
  assert.equal(result.status, 'ready');
  const view = toDemoView(result.data);
  assert.equal(view.status, 'ready');
  assert.ok(view.data.find(p => p.id === '1').desc.ar.includes('مدخّن'));
  assert.deepEqual(filterDemoProducts(view.data, 'all', 'مدخّن').map(p => p.id), ['1', '8']);
  assert.deepEqual(filterDemoProducts(view.data, 'oriental', 'مدخّن').map(p => p.id), ['1', '8']);
  assert.deepEqual(filterDemoProducts(view.data, 'floral', 'مدخّن'), []);
  assert.ok(filterDemoProducts(view.data, 'all', 'SMOKED').some(p => p.id === '1'));
  assert.ok(filterDemoProducts(view.data, 'all', view.data[0].name.ar).some(p => p.id === '1'));
});

test('la projection ignore les anciens indicateurs de disponibilité et quantités physiques', async () => {
  const value = fixture();
  value.products[0].availability = 'unavailable';
  value.products[0].variants[0].availability = 'unavailable';
  value.products[0].variants[0].stock_quantity = 0;
  const result = await createLocalCatalogSource(value).getProducts();
  assert.equal(result.status, 'ready');
  assert.ok(Array.isArray(result.data)); // getProducts retourne directement le tableau
  assert.equal(result.data[0].id, 'product-1');
  assert.equal(Object.hasOwn(result.data[0], 'availability'), false);
  assert.equal(Object.hasOwn(result.data[0].variants[0], 'availability'), false);
  assertNoQuantities(result.data);
});

test('validation des identifiants et références : erreur explicite, jamais suppression silencieuse', async () => {
  let value = fixture();
  value.categories.push(structuredClone(value.categories[0]));
  expectError(value, /identifiant dupliqué/);
  value = fixture();
  value.products.push(structuredClone(value.products[0]));
  expectError(value, /identifiant dupliqué/);
  const source = createLocalCatalogSource(value);
  for (const result of [await source.getProducts(), await source.getCategories(), await source.getProductsByCategory('category-1'), await source.getProductById('product-1')]) {
    assert.equal(result.status, 'error');
    assert.match(result.issues.join(' '), /dupliqué/);
  }
  value = fixture();
  value.products[0].categoryId = 'non-existante';
  expectError(value, /catégorie inconnue/);
  value = fixture();
  value.products[0].variants.push(structuredClone(value.products[0].variants[0]));
  expectError(value, /variante.*dupliqué/);
  expectError(null, /Structure/);
});

test('validation des prix, images et variantes', () => {
  const value = fixture();
  assert.equal(validateCatalog(value).status, 'ready');
  for (const invalidPrice of [
    { kind: 'money', minorUnits: -1, currencyCode: 'LYD', exponent: 3 },
    { kind: 'money', minorUnits: 1.2, currencyCode: 'LYD', exponent: 3 },
    { kind: 'money', minorUnits: 1000000000001, currencyCode: 'LYD', exponent: 3 },
    { kind: 'money', minorUnits: 1, currencyCode: 'lyd', exponent: 3 },
    { kind: 'money', minorUnits: 1, currencyCode: 'LYD', exponent: 7 },
    { kind: 'demo', displayUnits: 1.5, symbol: '$' },
  ]) {
    const invalid = fixture(); invalid.products[0].variants[0].price = invalidPrice;
    expectError(invalid, /variante.*invalide/);
  }
  for (const path of ['javascript:alert(1)', '/images/../secret', 'http://example.invalid/image.jpg', 'https://user:pass@example.invalid/image.jpg']) {
    const invalid = fixture(); invalid.products[0].image.path = path;
    expectError(invalid, /image invalide/);
  }
  const absent = fixture(); absent.products[0].image = null; absent.products[0].variants = [];
  const result = validateCatalog(absent);
  assert.equal(result.status, 'ready');
  assert.equal(result.data.products[0].image, null);
  assert.deepEqual(result.data.products[0].variants, []);
  assert.equal(toDemoView(result.data.products).status, 'error');
});

test('adaptateur visuel : variantes ambiguës ou tarif non démo refusés sans omission silencieuse', async () => {
  const result = await catalogSource.getProducts();
  const duplicate = structuredClone(result.data[0]);
  duplicate.variants.push({ ...duplicate.variants[0], id: 'variant-fictive-supplementaire' });
  assert.equal(toDemoView([duplicate]).status, 'error');
  const monetary = structuredClone(result.data[0]);
  monetary.variants[1].price = { kind: 'money', minorUnits: 1000, currencyCode: 'LYD', exponent: 3 };
  assert.equal(toDemoView([monetary]).status, 'error');
  const symbol = structuredClone(result.data[0]);
  symbol.variants[0].price.symbol = '€';
  assert.equal(toDemoView([symbol]).status, 'error');
  const extra = structuredClone(result.data[0]);
  extra.variants.push({ ...structuredClone(extra.variants[0]), id: 'autre-variante', name: text('200 ml') });
  assert.equal(toDemoView([extra]).status, 'error');
  assert.equal(toDemoView([]).status, 'empty');
});

test('projection publique : propriétés supplémentaires et quantités privées écartées à tous les niveaux', async () => {
  const value = fixture();
  value.stock_quantity = 888;
  value.categories[0].quantity = 888;
  value.products[0].stock = 888;
  value.products[0].image.stock_quantity = 888;
  value.products[0].variants[0].stock_quantity = 888;
  value.products[0].variants[0].price.quantity = 888;
  const source = createLocalCatalogSource(value);
  for (const result of [await source.getCategories(), await source.getProducts(), await source.getProductsByCategory('category-1'), await source.getProductById('product-1')]) {
    assert.equal(result.status, 'ready');
    assertNoQuantities(result.data);
    assert.equal(JSON.stringify(result.data).includes('888'), false);
  }
  assert.equal(value.products[0].stock, 888); // source originale non modifiée
});

test('catalogue vide : états explicites sans faux succès', async () => {
  const source = createLocalCatalogSource({ categories: [], products: [] });
  assert.deepEqual(await source.getCategories(), { status: 'empty' });
  assert.deepEqual(await source.getProducts(), { status: 'empty' });
  assert.deepEqual(await source.getProductsByCategory('missing'), { status: 'empty' });
  assert.deepEqual(await source.getProductById('missing'), { status: 'empty' });
});
