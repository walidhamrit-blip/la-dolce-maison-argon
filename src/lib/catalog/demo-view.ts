import type { Product as HistoricalProduct } from '../data.ts';
import type { CatalogProduct, CatalogResult } from './model.ts';

/** Adaptateur explicite de l'interface historique ; ne représente pas une source SQL. */
export type DemoViewProduct = Omit<HistoricalProduct, 'id'> & {
  id: string;
  demoPrice50: number;
};

export function filterDemoProducts(products: readonly DemoViewProduct[], category: string, search: string): DemoViewProduct[] {
  return products.filter(p => (category === 'all' || p.cat === category) &&
    (p.name.en.toLowerCase().includes(search.toLowerCase()) || p.name.ar.includes(search) || p.desc.en.toLowerCase().includes(search.toLowerCase()) || p.desc.ar.includes(search)));
}

export function toDemoView(products: readonly CatalogProduct[]): CatalogResult<readonly DemoViewProduct[]> {
  const values: DemoViewProduct[] = [];
  const issues: string[] = [];
  const cats = ['oriental', 'floral', 'fresh', 'woody', 'musk'];
  for (const product of products) {
    const variants50 = product.variants.filter(v => v.name.en === '50 ml');
    const variants100 = product.variants.filter(v => v.name.en === '100 ml');
    const [p50] = variants50;
    const [p100] = variants100;
    const presentation = product.presentation;
    if (!cats.includes(product.categoryId) || !product.image || !presentation || product.variants.length !== 2 || variants50.length !== 1 || variants100.length !== 1 || !p50 || !p100 || p50.price.kind !== 'demo' || p100.price.kind !== 'demo' || (presentation.oldPrice && presentation.oldPrice.kind !== 'demo')) {
      issues.push(`Présentation de démonstration incomplète pour le produit ${product.id}`);
      continue;
    }
    if (p50.price.symbol !== '$' || p100.price.symbol !== '$' || (presentation.oldPrice?.kind === 'demo' && presentation.oldPrice.symbol !== '$')) {
      issues.push(`Produit ${product.id} : symbole incompatible avec l'interface de démonstration`);
      continue;
    }
    values.push({ id: product.id, cat: product.categoryId as HistoricalProduct['cat'], name: product.name, desc: product.description, img: product.image.path,
      price: p100.price.displayUnits, demoPrice50: p50.price.displayUnits, rating: presentation.rating, reviews: presentation.reviews, intensity: presentation.intensity,
      notes: presentation.notes,
      ...(presentation.badge ? { badge: presentation.badge } : {}),
      ...(presentation.oldPrice?.kind === 'demo' ? { oldPrice: presentation.oldPrice.displayUnits } : {}),
    });
  }
  if (issues.length) return { status: 'error', issues };
  return values.length ? { status: 'ready', data: values } : { status: 'empty' };
}
