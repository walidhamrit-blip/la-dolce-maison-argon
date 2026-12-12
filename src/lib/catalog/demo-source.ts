import { PRODUCTS, T } from '../data.ts';
import { createLocalCatalogSource } from './repository.ts';
import type { CatalogSnapshot } from './model.ts';

// Reproduit uniquement les valeurs d'affichage historiques, sans stock ni prix validés.
// Les deux formats et le calcul 70 % proviennent de l'interface préexistante ;
// ils ne constituent pas des variantes ou tarifs confirmés pour la vente.
const categoryIds = ['oriental', 'floral', 'fresh', 'woody', 'musk'] as const;
const demoSnapshot: CatalogSnapshot = {
  categories: categoryIds.map(id => ({ id, name: T[id] })),
  products: PRODUCTS.map(p => ({
    id: String(p.id), categoryId: p.cat, name: p.name, description: p.desc,
    image: { path: p.img },
    variants: [
      { id: `demo:${p.id}:50`, name: { en: '50 ml', ar: '٥٠ مل' }, price: { kind: 'demo', displayUnits: Math.round(p.price * 0.7), symbol: '$' } },
      { id: `demo:${p.id}:100`, name: { en: '100 ml', ar: '١٠٠ مل' }, price: { kind: 'demo', displayUnits: p.price, symbol: '$' } },
    ],
    presentation: {
      rating: p.rating, reviews: p.reviews, intensity: p.intensity, notes: p.notes,
      ...(p.badge === undefined ? {} : { badge: p.badge }),
      ...(p.oldPrice === undefined ? {} : { oldPrice: { kind: 'demo', displayUnits: p.oldPrice, symbol: '$' } }),
    },
  })),
};

export const catalogSource = createLocalCatalogSource(demoSnapshot);
