/** Catalogue public : les sources réelles doivent ne retourner que des éléments publiés. */
export type CatalogId = string;
export type LocalizedText = Readonly<{ en: string; ar: string }>;
export type Price =
  | Readonly<{ kind: 'money'; minorUnits: number; currencyCode: string; exponent: number }>
  | Readonly<{ kind: 'demo'; displayUnits: number; symbol: '$' }>;
export interface CatalogImage { readonly path: string; readonly alt?: LocalizedText }
export interface Category { readonly id: CatalogId; readonly name: LocalizedText }
export interface ProductVariant {
  readonly id: CatalogId;
  readonly name: LocalizedText;
  readonly price: Price;
}
export interface CatalogProduct {
  readonly id: CatalogId;
  readonly categoryId: CatalogId;
  readonly name: LocalizedText;
  readonly description: LocalizedText;
  readonly image: CatalogImage | null;
  readonly variants: readonly ProductVariant[];
  /** Présentation historique facultative, sans valeur commerciale validée. */
  readonly presentation?: Readonly<{
    badge?: LocalizedText;
    rating: number;
    reviews: number;
    intensity: number;
    notes: Readonly<{ top: LocalizedText; heart: LocalizedText; base: LocalizedText }>;
    oldPrice?: Price;
  }>;
}
export interface CatalogSnapshot {
  readonly categories: readonly Category[];
  readonly products: readonly CatalogProduct[];
}

export type CatalogResult<T> =
  | Readonly<{ status: 'ready'; data: T }>
  | Readonly<{ status: 'empty' }>
  | Readonly<{ status: 'error'; issues: readonly string[] }>;
export type CatalogLoadState<T> = Readonly<{ status: 'loading' }> | CatalogResult<T>;
export interface CatalogSource {
  getCategories(): Promise<CatalogResult<readonly Category[]>>;
  getProducts(): Promise<CatalogResult<readonly CatalogProduct[]>>;
  getProductsByCategory(categoryId: CatalogId): Promise<CatalogResult<readonly CatalogProduct[]>>;
  getProductById(productId: CatalogId): Promise<CatalogResult<CatalogProduct>>;
}
