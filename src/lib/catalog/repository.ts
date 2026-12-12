import type { CatalogImage, CatalogProduct, CatalogResult, CatalogSnapshot, CatalogSource, Category, LocalizedText, Price, ProductVariant } from './model.ts';

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const nonempty = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const text = (value: unknown): LocalizedText | null => record(value) && nonempty(value.en) && nonempty(value.ar) ? { en: value.en, ar: value.ar } : null;
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function price(value: unknown): Price | null {
  if (!record(value)) return null;
  if (value.kind === 'demo' && integer(value.displayUnits) && value.symbol === '$') return { kind: 'demo', displayUnits: value.displayUnits, symbol: '$' };
  if (value.kind === 'money' && integer(value.minorUnits) && value.minorUnits <= 1_000_000_000_000 && typeof value.currencyCode === 'string' && /^[A-Z]{3}$/.test(value.currencyCode) && integer(value.exponent) && value.exponent <= 6) {
    return { kind: 'money', minorUnits: value.minorUnits, currencyCode: value.currencyCode, exponent: value.exponent };
  }
  return null;
}

function image(value: unknown): CatalogImage | null | undefined {
  if (value === null) return null;
  if (!record(value) || !nonempty(value.path)) return undefined;
  // Chemins locaux ou HTTPS, sans identifiants, query, fragment ni traversée.
  const local = /^\/images\/[a-zA-Z0-9._/-]+$/.test(value.path) && !value.path.split('/').includes('..');
  let remote = false;
  try {
    const url = new URL(value.path);
    remote = url.protocol === 'https:' && !url.username && !url.password && !url.search && !url.hash;
  } catch { /* chemin local */ }
  if (!local && !remote) return undefined;
  if (value.alt === undefined) return { path: value.path };
  const alt = text(value.alt);
  return alt ? { path: value.path, alt } : undefined;
}

/** Validation et projection explicite : aucune propriété supplémentaire, notamment stock exact, n'est recopiée. */
export function validateCatalog(input: unknown): CatalogResult<CatalogSnapshot> {
  const issues: string[] = [];
  if (!record(input) || !Array.isArray(input.categories) || !Array.isArray(input.products)) return { status: 'error', issues: ['Structure de catalogue invalide'] };
  const categories: Category[] = [];
  const products: CatalogProduct[] = [];
  const categoryIds = new Set<string>();
  const productIds = new Set<string>();
  const variantIds = new Set<string>();
  for (const [index, candidate] of input.categories.entries()) {
    if (!record(candidate) || !nonempty(candidate.id) || !text(candidate.name)) { issues.push(`Catégorie ${index} invalide`); continue; }
    if (categoryIds.has(candidate.id)) { issues.push(`Catégorie ${index} : identifiant dupliqué`); continue; }
    categoryIds.add(candidate.id);
    categories.push({ id: candidate.id, name: text(candidate.name)! });
  }
  for (const [index, candidate] of input.products.entries()) {
    if (!record(candidate) || !nonempty(candidate.id) || !nonempty(candidate.categoryId) || !text(candidate.name) || !text(candidate.description) || !Array.isArray(candidate.variants)) {
      issues.push(`Produit ${index} invalide`); continue;
    }
    if (productIds.has(candidate.id)) issues.push(`Produit ${index} : identifiant dupliqué`);
    productIds.add(candidate.id);
    if (!categoryIds.has(candidate.categoryId)) issues.push(`Produit ${index} : catégorie inconnue`);
    const productImage = image(candidate.image);
    if (productImage === undefined) issues.push(`Produit ${index} : image invalide`);
    const variants: ProductVariant[] = [];
    for (const [vIndex, item] of candidate.variants.entries()) {
      if (!record(item) || !nonempty(item.id) || !text(item.name) || !price(item.price)) {
        issues.push(`Produit ${index}, variante ${vIndex} invalide`); continue;
      }
      if (variantIds.has(item.id)) issues.push(`Produit ${index}, variante ${vIndex} : identifiant dupliqué`);
      variantIds.add(item.id);
      variants.push({ id: item.id, name: text(item.name)!, price: price(item.price)! });
    }
    let presentation: CatalogProduct['presentation'];
    if (candidate.presentation !== undefined) {
      const p = candidate.presentation;
      if (!record(p) || !integer(p.rating) || p.rating > 5 || !integer(p.reviews) || !integer(p.intensity) || p.intensity > 5 || !record(p.notes) || !text(p.notes.top) || !text(p.notes.heart) || !text(p.notes.base) || (p.badge !== undefined && !text(p.badge)) || (p.oldPrice !== undefined && !price(p.oldPrice))) {
        issues.push(`Produit ${index} : présentation invalide`);
      } else {
        presentation = { rating: p.rating, reviews: p.reviews, intensity: p.intensity, notes: { top: text(p.notes.top)!, heart: text(p.notes.heart)!, base: text(p.notes.base)! },
          ...(p.badge === undefined ? {} : { badge: text(p.badge)! }), ...(p.oldPrice === undefined ? {} : { oldPrice: price(p.oldPrice)! }) };
      }
    }
    if (productImage !== undefined) products.push({ id: candidate.id, categoryId: candidate.categoryId, name: text(candidate.name)!, description: text(candidate.description)!, image: productImage, variants, ...(presentation ? { presentation } : {}) });
  }
  if (issues.length) return { status: 'error', issues };
  return { status: 'ready', data: { categories, products } };
}

/** Fabrique sans réseau : refuse le jeu entier si invalide, ne supprime aucun enregistrement source. */
export function createLocalCatalogSource(input: unknown): CatalogSource {
  const snapshot = validateCatalog(input);
  function result<T>(data: T | undefined, empty: boolean): CatalogResult<T> {
    if (snapshot.status !== 'ready') return { status: 'error', issues: snapshot.status === 'error' ? [...snapshot.issues] : ['Catalogue indisponible'] };
    return empty || data === undefined ? { status: 'empty' } : { status: 'ready', data: structuredClone(data) };
  }
  return {
    async getCategories() { const values = snapshot.status === 'ready' ? snapshot.data.categories : undefined; return result(values, !values?.length); },
    async getProducts() { const values = snapshot.status === 'ready' ? snapshot.data.products : undefined; return result(values, !values?.length); },
    async getProductsByCategory(id) { const values = snapshot.status === 'ready' ? snapshot.data.products.filter(p => p.categoryId === id) : undefined; return result(values, !values?.length); },
    async getProductById(id) { const value = snapshot.status === 'ready' ? snapshot.data.products.find(p => p.id === id) : undefined; return result(value, !value); },
  };
}
