/**
 * The single source of truth for every price the suite asserts.
 *
 * When the store is repriced, only this file changes.
 */

/** A single 100ml perfume. */
export const UNIT_PRICE = 34.99;

/**
 * Whether singles show a struck compare-at price and a % badge. The
 * variants still carry a compare-at price; the theme hides it everywhere.
 */
export const SHOW_COMPARE_AT = false;

export const COMBO = 59.99;
/** Build-your-own-box with two or three bottles. */
export const BOX2 = 59.99;
export const BOX3 = 79.99;

/** "Buy 2, Get 15% off" on single perfumes; `label` is the checkout's discount title. */
export const MULTI_BUY = {
  minSingles: 2,
  percentOff: 15,
  label: 'BUY 2, GET 15% OFF',
};

/** Allowed gap between an expected and a displayed total. */
export const TOLERANCE = 0.01;

export type CartItemKind = 'single' | 'combo' | 'box2' | 'box3';

const PRICES: Record<CartItemKind, number> = {
  single: UNIT_PRICE,
  combo: COMBO,
  box2: BOX2,
  box3: BOX3,
};

/**
 * What the checkout should charge before shipping.
 *
 * Singles take the multi-buy discount once two or more are in the cart.
 * Combos and boxes never take it and do not count towards it. The store
 * takes the percentage off each unit and drops the fraction of a cent:
 * 34.99 × 15% = 5.2485 → 5.24 off, so 2 × 34.99 → 59.50.
 */
export function expectedTotal(
  items: { kind: CartItemKind; quantity: number }[],
): number {
  const cents = (value: number): number => Math.round(value * 100);

  const singleCount = items
    .filter((item) => item.kind === 'single')
    .reduce((sum, item) => sum + item.quantity, 0);
  const subtotal = items.reduce(
    (sum, item) => sum + cents(PRICES[item.kind]) * item.quantity,
    0,
  );

  const unitDiscount =
    singleCount >= MULTI_BUY.minSingles
      ? Math.floor((cents(PRICES.single) * MULTI_BUY.percentOff) / 100)
      : 0;

  return (subtotal - unitDiscount * singleCount) / 100;
}
