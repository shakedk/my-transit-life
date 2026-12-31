// The products and their prices: the only place a price is set. The owner sets the real prices
// before launch (docs/v2/SHOP.md, question 3); these are placeholders.

import type { Product, ProductId } from '@/shop/order';

export const PRODUCTS: readonly Product[] = [
  {
    id: 'print-a4-matte',
    label: 'A4 matte poster (21 × 30 cm)',
    paper: 'A4',
    dpi: 300,
    price: { amount: 2900, currency: 'USD' },
  },
  {
    id: 'print-a2-matte',
    label: 'A2 matte poster (42 × 59.4 cm)',
    paper: 'A2',
    dpi: 300,
    price: { amount: 4500, currency: 'USD' },
  },
  {
    id: 'print-a1-matte',
    label: 'A1 matte poster (59.4 × 84.1 cm)',
    paper: 'A1',
    dpi: 300,
    price: { amount: 5900, currency: 'USD' },
  },
];

export function productById(id: ProductId): Product {
  const product = PRODUCTS.find((p) => p.id === id);
  if (!product) throw new Error(`No product ${id}`);
  return product;
}
