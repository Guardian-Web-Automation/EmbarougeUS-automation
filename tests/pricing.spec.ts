/**
 * Pricing & discounts suite — automates the EMB_PRICE rows of the QA sheet.
 * 16 test cases: EMB_PRICE_POS_003, 006, 009, 013, 016, 019 (one case per
 * cart), 021, 022, 023, 024, BND_025, NEG_027, 028, 029 and
 * EMB_PRICE_E2E_020, 030.
 *
 * Every expected figure comes from expectedTotal() in utils/pricing.ts:
 * "Buy 2, Get 15% off" applies to singles only; combos and boxes never take
 * it and never count towards it. The store takes 15% off each unit and
 * drops the fraction of a cent, so two singles come to $59.50, not $59.48.
 *
 * Lumiora is sold out: where the sheet names it, Urban Oud (same price)
 * takes its place and the test title says so. Any single or bottle sold
 * out on live is swapped at run time for an in-stock one at the same price
 * (a `substituted` note); only the combo still skips while sold out.
 *
 * The checkout cases stop on Shopify's checkout page: nothing is entered
 * there and no order is placed.
 *
 *   npx playwright test tests/pricing.spec.ts
 */
import { Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import { expect, inStockSingles, skipIfSoldOut, test } from '../src/fixtures';
import { App, createPages, escapeRegExp } from '../src/pages';
import {
  CartItem,
  CartItemKind,
  MULTI_BUY,
  TOLERANCE,
  UNIT_PRICE,
  expectedTotal,
} from '../utils/pricing';

const cart = brand.data.cart;
const box = brand.data.buildYourBox;
const BOX = ['Amarouge', 'Urban Oud', '22° North'];
const SWAP = '(Lumiora sold out → Urban Oud)';
const TEN_PERCENT = /\b10\s?%/;

type Cart = {
  /** Shown in the test title. */
  label: string;
  /** `price`: the single's own live price, once resolved by inStock(). */
  singles?: { handle: string; quantity?: number; price?: number }[];
  combo?: boolean;
  /** Bottles picked for a BYOB box, in order. */
  box?: string[];
};

const CARTS: Record<string, Cart> = {
  POS_003: {
    label: `Amarouge + Urban Oud ${SWAP}`,
    singles: [{ handle: 'amarouge' }, { handle: 'urban-oud' }],
  },
  POS_006: {
    label: `22° North, Urban Oud, Kama Noir, Monark ${SWAP}`,
    singles: [
      { handle: '22-north' },
      { handle: 'urban-oud' },
      { handle: 'kama-noir' },
      { handle: 'monark' },
    ],
  },
  POS_009: { label: 'combo alone', combo: true },
  POS_013_BOX2: { label: 'box of 2', box: BOX.slice(0, 2) },
  POS_013_BOX3: { label: 'box of 3', box: BOX },
  POS_016: {
    label: 'mixed: Amarouge ×2, Urban Oud and the combo',
    singles: [{ handle: 'amarouge', quantity: 2 }, { handle: 'urban-oud' }],
    combo: true,
  },
  POS_021: { label: 'Amarouge ×1', singles: [{ handle: 'amarouge' }] },
  POS_022: {
    label: 'Amarouge ×2',
    singles: [{ handle: 'amarouge', quantity: 2 }],
  },
  POS_023: {
    label: '3 singles',
    singles: [
      { handle: 'amarouge' },
      { handle: 'urban-oud' },
      { handle: '22-north' },
    ],
  },
  POS_024: {
    label: `Monark + Urban Oud ${SWAP}`,
    singles: [{ handle: 'monark' }, { handle: 'urban-oud' }],
  },
  NEG_028: {
    label: 'combo + Amarouge ×2',
    combo: true,
    singles: [{ handle: 'amarouge', quantity: 2 }],
  },
  NEG_029: {
    label: 'box of 3 + Amarouge ×2',
    box: BOX,
    singles: [{ handle: 'amarouge', quantity: 2 }],
  },
};

/** The cart as utils/pricing.ts sees it. */
function itemsOf(cart: Cart): CartItem[] {
  return [
    ...(cart.singles ?? []).map((single) => ({
      kind: 'single' as const,
      quantity: single.quantity ?? 1,
      price: single.price,
    })),
    ...(cart.combo ? [{ kind: 'combo' as const, quantity: 1 }] : []),
    ...(cart.box
      ? [{ kind: `box${cart.box.length}` as CartItemKind, quantity: 1 }]
      : []),
  ];
}

const singleCount = (cart: Cart) =>
  (cart.singles ?? []).reduce((sum, single) => sum + (single.quantity ?? 1), 0);

const money = (value: number) => `${brand.currencySymbol}${value.toFixed(2)}`;

const near = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= TOLERANCE + 1e-9;

/**
 * `cart` with sold-out singles and bottles swapped for in-stock ones, each
 * single carrying its own live price. The combo is never swapped: while it
 * is sold out the test skips.
 */
async function inStock(page: Page, cart: Cart): Promise<Cart> {
  if (cart.combo) {
    await skipIfSoldOut(page, 'combo');
  }

  const singles = await inStockSingles(
    page,
    ...(cart.singles ?? []).map((single) => single.handle),
  );
  const picks = await inStockSingles(page, ...(cart.box ?? []));

  return {
    ...cart,
    singles: cart.singles?.map((single, index) => ({
      ...single,
      handle: singles[index].handle,
      price: singles[index].price,
    })),
    box: cart.box && picks.map((pick) => pick.name),
  };
}

/** Fills a fresh cart and leaves the drawer open on it. */
async function buildCart(app: App, cart: Cart): Promise<void> {
  for (const single of cart.singles ?? []) {
    await app.product.addProduct(single.handle, single.quantity ?? 1);
  }

  if (cart.combo) {
    await app.product.open();
    await app.product.addCombo();
    await app.cartDrawer.waitUntilOpen();
    await expect(
      app.cartDrawer.lineFor(brand.data.pdp.combo.name),
    ).toBeVisible();
  }

  if (cart.box) {
    await app.buildYourBox.buildBox(cart.box);
    await app.header.openCart();
    await expect(
      app.cartDrawer.lineFor(box.cartLine(cart.box.length)),
    ).toBeVisible();
  }

  const lines =
    (cart.singles?.length ?? 0) + (cart.combo ? 1 : 0) + (cart.box ? 1 : 0);
  await expect(app.cartDrawer.lines).toHaveCount(lines);
}

/** The Est. Total once the cart has stopped repricing. */
async function settledTotal(app: App): Promise<number> {
  let previous = -1;
  await app.cartDrawer.waitUntilSettled();

  await expect
    .poll(
      async () => {
        const current = await app.cartDrawer.totalValue();
        const settled = current === previous;
        previous = current;
        return settled;
      },
      { intervals: [1_000], timeout: 30_000 },
    )
    .toBe(true);

  return previous;
}

/** Waits for the Est. Total to reach `expected`. */
async function expectTotal(app: App, expected: number): Promise<void> {
  await expect.poll(() => app.cartDrawer.totalValue()).toBeCloseTo(expected, 2);
}

/** CHECKOUT from the drawer and read what Shopify charges. */
async function checkout(app: App): Promise<number> {
  await app.cartDrawer.checkout();
  await app.checkout.waitUntilOpen();
  const total = await app.checkout.payableAmount();
  await app.checkout.waitUntilSettled();
  return total;
}

test.describe(`${brand.name} pricing and discounts`, () => {
  for (const id of ['POS_003', 'POS_006', 'POS_023', 'POS_024']) {
    const entry = CARTS[id];

    test(`EMB_PRICE_${id} - ${entry.label}: Est. Total by the pricing rules @smoke`, async ({
      page,
    }) => {
      const ready = await inStock(page, entry);
      const total = expectedTotal(itemsOf(ready));
      const app = createPages(page);
      await buildCart(app, ready);
      await expectTotal(app, total);
      await app.cartDrawer.waitUntilSettled();
    });
  }

  test(`EMB_PRICE_POS_009 - combo alone: Est. Total at the combo price @sanity`, async ({
    page,
  }) => {
    const ready = await inStock(page, CARTS.POS_009);
    const app = createPages(page);
    await buildCart(app, ready);
    await expectTotal(app, expectedTotal(itemsOf(ready)));
    await app.cartDrawer.waitUntilSettled();
  });

  test(`EMB_PRICE_POS_013 - box of 2, then box of 3: one "${box.cartLine(2)}" / "${box.cartLine(3)}" line each @sanity`, async ({
    page,
  }) => {
    const picks = (await inStock(page, CARTS.POS_013_BOX3)).box ?? [];
    const app = createPages(page);

    for (const id of ['POS_013_BOX2', 'POS_013_BOX3']) {
      const entry = {
        ...CARTS[id],
        box: picks.slice(0, CARTS[id].box?.length),
      };
      const line = box.cartLine(entry.box?.length ?? 0);
      const total = expectedTotal(itemsOf(entry));

      await test.step(`${entry.label}: one "${line}" line at ${money(total)}`, async () => {
        if (id === 'POS_013_BOX2') {
          await buildCart(app, entry);
        } else {
          await app.cartDrawer.close();
          await app.buildYourBox.pick(picks[2]);
          await app.header.openCart();
        }

        await expect(app.cartDrawer.lineFor(line)).toBeVisible();
        await expect(app.cartDrawer.lines).toHaveCount(1);
        expect(await app.cartDrawer.linePriceOf(line)).toBeCloseTo(total, 2);
        await expectTotal(app, total);
      });
    }

    await app.cartDrawer.waitUntilSettled();
  });

  test('EMB_PRICE_POS_016 - mixed cart: Subtotal − Discounts = Est. Total @sanity', async ({
    page,
  }) => {
    const ready = await inStock(page, CARTS.POS_016);
    const app = createPages(page);
    await buildCart(app, ready);

    const total = await settledTotal(app);
    const subtotal = await app.cartDrawer.summaryValue(
      cart.summaryRows.subtotal,
    );
    const discounts = await app.cartDrawer.summaryValue(
      cart.summaryRows.discounts,
    );
    expect(
      near(subtotal - discounts, total),
      `${subtotal} − ${discounts} = ${total}`,
    ).toBe(true);
    await app.cartDrawer.waitUntilSettled();
  });

  for (const [id, entry] of Object.entries(CARTS)) {
    const discounted = singleCount(entry) >= MULTI_BUY.minSingles;

    test(`EMB_PRICE_POS_019 - ${entry.label} (${id}): checkout charges the cart total @e2e`, async ({
      page,
    }) => {
      const ready = await inStock(page, entry);
      const app = createPages(page);
      await buildCart(app, ready);
      const cartTotal = await settledTotal(app);

      const charged = await checkout(app);
      expect(near(charged, cartTotal), `${charged} = ${cartTotal}`).toBe(true);

      if (discounted) {
        await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      } else {
        await expect(app.checkout.discountLine(MULTI_BUY.label)).toHaveCount(0);
      }
    });
  }

  test(`EMB_PRICE_POS_021 - Amarouge ×1: the single price and the bar asks for 1 more item @smoke`, async ({
    page,
  }) => {
    const ready = await inStock(page, CARTS.POS_021);
    const app = createPages(page);
    await buildCart(app, ready);
    await expectTotal(app, expectedTotal(itemsOf(ready)));
    await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardLocked(1));
    await app.cartDrawer.waitUntilSettled();
  });

  test(`EMB_PRICE_POS_022 - Amarouge ×2: ${MULTI_BUY.percentOff}% off each and the bar says ${MULTI_BUY.percentOff}% @smoke`, async ({
    page,
  }) => {
    const ready = await inStock(page, CARTS.POS_022);
    const app = createPages(page);
    await buildCart(app, ready);
    await expectTotal(app, expectedTotal(itemsOf(ready)));
    await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardUnlocked);
    await expect(app.cartDrawer.rewardsLabel).toContainText(
      `${MULTI_BUY.percentOff}%`,
    );
    await app.cartDrawer.waitUntilSettled();
  });

  test(`EMB_PRICE_BND_025 - Amarouge ×2 then − once: the single price and the offer is removed @sanity`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, 'amarouge');
    const app = createPages(page);
    const name = await app.product.addProduct('amarouge', 2);
    await expectTotal(app, expectedTotal(itemsOf(CARTS.POS_022)));

    await app.cartDrawer.changeQuantity(name, -1);
    await expectTotal(app, UNIT_PRICE);
    await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardLocked(1));
    await expect(
      app.cartDrawer.summaryRow(cart.summaryRows.discounts),
    ).toHaveCount(0);
    await app.cartDrawer.waitUntilSettled();
  });

  test(`EMB_PRICE_NEG_027 - 2 singles: only ${MULTI_BUY.percentOff}% off in the cart and at checkout, never 10% @sanity`, async ({
    page,
  }) => {
    const entry = CARTS.POS_003;
    const ready = await inStock(page, entry);
    const app = createPages(page);
    await buildCart(app, ready);
    const prices = (ready.singles ?? []).map(
      (single) => single.price ?? UNIT_PRICE,
    );
    const total = expectedTotal(itemsOf(ready));
    const fifteen = prices.reduce((sum, price) => sum + price, 0) - total;
    const ten =
      prices.reduce(
        (sum, price) => sum + Math.floor(Math.round(price * 100) / 10),
        0,
      ) / 100;

    await test.step(`Cart: Discounts ${money(fifteen)}, no "10%"`, async () => {
      await expectTotal(app, total);
      await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardUnlocked);
      await expect(app.cartDrawer.root).not.toContainText(TEN_PERCENT);
      const discounts = await app.cartDrawer.summaryValue(
        cart.summaryRows.discounts,
      );
      expect(discounts).toBeCloseTo(fifteen, 2);
      expect(discounts).not.toBeCloseTo(ten, 2);
    });

    await test.step(`Checkout: only "${MULTI_BUY.label}" at ${money(fifteen)}, no "10%"`, async () => {
      await checkout(app);
      const lines = app.checkout.lineItems.locator(
        brand.selectors.checkout.discount,
      );
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();

      await expect(lines).toHaveText(
        Array(await lines.count()).fill(
          new RegExp(escapeRegExp(MULTI_BUY.label)),
        ),
      );

      await expect(page.locator('body')).not.toContainText(TEN_PERCENT);
      await expect
        .poll(() => app.checkout.discountAmount(MULTI_BUY.label))
        .toBeCloseTo(fifteen, 2);
    });
  });

  for (const id of ['NEG_028', 'NEG_029']) {
    const entry = CARTS[id];
    test(`EMB_PRICE_${id} - ${entry.label}: Est. Total by the pricing rules, ${MULTI_BUY.percentOff}% off the singles only @sanity`, async ({
      page,
    }) => {
      const ready = await inStock(page, entry);
      const total = expectedTotal(itemsOf(ready));
      const app = createPages(page);
      await buildCart(app, ready);
      await expectTotal(app, total);
      await app.cartDrawer.waitUntilSettled();
    });
  }

  for (const [id, entry] of [
    [
      'E2E_020',
      {
        label: '2 singles + combo + box of 3',
        singles: [{ handle: 'amarouge' }, { handle: 'urban-oud' }],
        combo: true,
        box: BOX,
      },
    ],
    [
      'E2E_030',
      {
        label: '3 singles + combo + box of 2',
        singles: CARTS.POS_023.singles,
        combo: true,
        box: BOX.slice(0, 2),
      },
    ],
  ] as [string, Cart][]) {
    test(`EMB_PRICE_${id} - ${entry.label} > CHECKOUT at the expected total @e2e`, async ({
      page,
    }) => {
      const ready = await inStock(page, entry);
      const expected = expectedTotal(itemsOf(ready));
      const app = createPages(page);
      await buildCart(app, ready);

      await test.step(`Cart: Est. Total ${money(expected)}`, async () => {
        await expectTotal(app, expected);
      });

      await test.step(`Checkout: "${MULTI_BUY.label}" and ${money(expected)}`, async () => {
        const charged = await checkout(app);
        await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
        expect(near(charged, expected), `${charged} = ${expected}`).toBe(true);
      });
    });
  }
});
