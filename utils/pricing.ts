/**
 * The pricing rules every expected figure comes from.
 *
 * Prices are read from the live store (see livePrices and singlePrice in
 * src/fixtures.ts), so a repricing never fails a test: the rules below
 * still have to hold. Each single is held to its own live price. BASELINE
 * is the last known price list (one price for every single); a live price
 * that differs from it is noted on the test as `price-changed`. The
 * multi-buy offer itself is a business rule, not a price, and stays fixed.
 */

export type CartItemKind = 'single' | 'combo' | 'box2' | 'box3';
export type Prices = Record<CartItemKind, number>;

export const BASELINE: Prices = {
  /** Any single 100ml perfume. */
  single: 34.99,
  combo: 59.99,
  /** Build-your-own-box with two or three bottles. */
  box2: 59.99,
  box3: 79.99,
};

/**
 * The live prices in force for the running test. UNIT_PRICE is the
 * reference single's (Amarouge's); any other single comes from
 * singlePrice().
 */
export let UNIT_PRICE = BASELINE.single;
export let COMBO = BASELINE.combo;
export let BOX2 = BASELINE.box2;
export let BOX3 = BASELINE.box3;

/** Sets the live prices the expected figures are worked out from. */
export function usePrices(prices: Prices): void {
  UNIT_PRICE = prices.single;
  COMBO = prices.combo;
  BOX2 = prices.box2;
  BOX3 = prices.box3;
}

/**
 * Whether singles show a struck compare-at price and a % badge. The
 * variants still carry a compare-at price; the theme hides it everywhere.
 */
export const SHOW_COMPARE_AT = false;

/** "Buy 2, Get 15% off" on single perfumes; `label` is the checkout's discount title. */
export const MULTI_BUY = {
  minSingles: 2,
  percentOff: 15,
  label: 'BUY 2, GET 15% OFF',
};

/** Allowed gap between an expected and a displayed total. */
export const TOLERANCE = 0.01;

/**
 * A cart line: `price` is the line's own live unit price; without it the
 * live price for its kind (a single: the reference perfume's) applies.
 */
export type CartItem = { kind: CartItemKind; quantity: number; price?: number };

/**
 * What the checkout should charge before shipping.
 *
 * Singles take the multi-buy discount once two or more are in the cart.
 * Combos and boxes never take it and do not count towards it. The store
 * takes the percentage off each unit, at that unit's own price, and drops
 * the fraction of a cent: 34.99 × 15% = 5.2485 → 5.24 off, so
 * 2 × 34.99 → 59.50.
 */
export function expectedTotal(items: CartItem[]): number {
  const cents = (value: number): number => Math.round(value * 100);
  const prices: Prices = {
    single: UNIT_PRICE,
    combo: COMBO,
    box2: BOX2,
    box3: BOX3,
  };

  const singleCount = items
    .filter((item) => item.kind === 'single')
    .reduce((sum, item) => sum + item.quantity, 0);
  const unit = (item: CartItem) => cents(item.price ?? prices[item.kind]);
  const subtotal = items.reduce(
    (sum, item) => sum + unit(item) * item.quantity,
    0,
  );
  const discount =
    singleCount >= MULTI_BUY.minSingles
      ? items
          .filter((item) => item.kind === 'single')
          .reduce(
            (sum, item) =>
              sum +
              Math.floor((unit(item) * MULTI_BUY.percentOff) / 100) *
                item.quantity,
            0,
          )
      : 0;

  return (subtotal - discount) / 100;
}

/** The total for these singles, each at its own live price. */
export function singlesTotal(
  ...lines: { price: number; quantity?: number }[]
): number {
  return expectedTotal(
    lines.map(({ price, quantity = 1 }) => ({
      kind: 'single',
      quantity,
      price,
    })),
  );
}
