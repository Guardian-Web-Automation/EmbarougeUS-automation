/**
 * Checkout suite — automates the EMB_CHK rows of the QA sheet.
 * 8 test cases: EMB_CHK_POS_001, 002, 003, 005, 006, 008 and
 * EMB_CHK_E2E_020, 021. E2E_020 runs again at the iPhone SE's 375×667.
 *
 * Mobile checkout folds the order summary behind a toggle; the page object
 * opens it. POS_005 reads that summary, so it runs on mobile only.
 *
 * Read only: every case stops on Shopify's checkout page. Nothing is
 * entered there, nobody signs in and no order is placed.
 *
 *   npx playwright test tests/checkout.spec.ts
 */
import { brand } from '../src/brand.config';
import { expect, skipIfSoldOut, test } from '../src/fixtures';
import { App, createPages, escapeRegExp } from '../src/pages';
import {
  BOX2,
  BOX3,
  MULTI_BUY,
  UNIT_PRICE,
  expectedTotal,
} from '../utils/pricing';

const box = brand.data.buildYourBox;
const combo = brand.data.pdp.combo;
const AMAROUGE = 'amarouge';
const BOX = ['Amarouge', 'Urban Oud', '22° North'];
const COUNTRY = { code: 'US', name: 'United States' };
const IPHONE_SE = { width: 375, height: 667 };
/** E2E_021: two singles, the combo and a box of 2. */
const MIXED = expectedTotal([
  { kind: 'single', quantity: 2 },
  { kind: 'combo', quantity: 1 },
  { kind: 'box2', quantity: 1 },
]);

const money = (value: number) => `${brand.currencySymbol}${value.toFixed(2)}`;
const singles = (quantity: number) =>
  expectedTotal([{ kind: 'single', quantity }]);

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

/** Home > Bestsellers > Amarouge > qty 2 > ADD TO CART > CHECKOUT. */
async function bestsellerToCheckout(app: App): Promise<void> {
  await test.step('Home with an empty cart', async () => {
    await app.home.open();
    expect(await app.header.cartCount()).toBe(0);
  });

  await test.step('Bestsellers: open the Amarouge card', async () => {
    await app.home.bestsellers.scrollIntoViewIfNeeded();
    const cards = await app.home.cardsIn(app.home.bestsellers);
    const handles = await Promise.all(cards.map((card) => card.handleText()));
    const card = cards[handles.indexOf(AMAROUGE)];

    if (!card) {
      throw new Error(`No ${AMAROUGE} card in Bestsellers: ${handles}`);
    }

    await card.open();
    await app.product.waitForPath(
      new RegExp(`/products/${escapeRegExp(AMAROUGE)}$`),
    );
  });

  await test.step('Qty 2 > ADD TO CART', async () => {
    const name = await app.product.productName();
    await app.product.setQuantity(2);
    await app.product.addToCart();
    await app.cartDrawer.waitUntilOpen();
    await expect(app.cartDrawer.lineFor(name)).toBeVisible();
    expect(await app.cartDrawer.lineQuantityOf(name)).toBe(2);
    await expectTotal(app, singles(2));
  });

  await test.step(`CHECKOUT: ${money(singles(2))}`, async () => {
    expect(await checkout(app)).toBeCloseTo(singles(2), 2);
  });
}

test.describe(`${brand.name} checkout`, () => {
  test(`EMB_CHK_POS_001 - Amarouge ×1 > CHECKOUT opens Shopify checkout at ${money(UNIT_PRICE)} @smoke`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE);
    await expectTotal(app, UNIT_PRICE);

    const total = await checkout(app);

    await test.step(`/checkouts/, headed "${brand.name}", total ${money(UNIT_PRICE)}`, async () => {
      await expect(page).toHaveURL(brand.selectors.checkout.url);
      await expect(app.checkout.heading).toContainText(
        new RegExp(escapeRegExp(brand.name), 'i'),
      );
      expect(total).toBeCloseTo(UNIT_PRICE, 2);
    });
  });

  test(`EMB_CHK_POS_002 - Amarouge ×2: Est. Total and the CHECKOUT button both read ${money(singles(2))} @smoke`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE, 2);

    await expectTotal(app, singles(2));
    await expect
      .poll(() => app.cartDrawer.checkoutAmount())
      .toBeCloseTo(singles(2), 2);
    await app.cartDrawer.waitUntilSettled();
  });

  test(`EMB_CHK_POS_003 - CHECKOUT on the BYOB bar takes "${box.cartLine(3)}" to Shopify at ${money(BOX3)} @e2e`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, ...BOX);
    const app = createPages(page);
    await app.buildYourBox.buildBox(BOX);

    await test.step('CHECKOUT on the bar', async () => {
      await expect(app.buildYourBox.barCheckout).toBeEnabled({
        timeout: 10_000,
      });
      await app.buildYourBox.barCheckout.click();
      await app.checkout.waitUntilOpen();
    });

    await test.step(`"${box.cartLine(3)}" at ${money(BOX3)}`, async () => {
      await expect(app.checkout.lineItem(box.cartLine(3))).toBeVisible();
      expect(await app.checkout.lineTotal(box.cartLine(3))).toBeCloseTo(
        BOX3,
        2,
      );
      await app.checkout.waitUntilSettled();
    });
  });

  test(`EMB_CHK_POS_005 - the order summary lists every cart line with its quantity, name and price @sanity @mobile-only`, async ({
    page,
  }) => {
    const picks = ['Amarouge', 'Urban Oud', 'Arabian Noir'];
    await skipIfSoldOut(page, '22-north', 'combo', ...picks);
    const app = createPages(page);

    await test.step(`22° North ×2, ${combo.name}, ${box.cartLine(3)}`, async () => {
      await app.product.addProduct('22-north', 2);
      await app.product.open();
      await app.product.addCombo();
      await app.cartDrawer.waitUntilOpen();
      await expect(app.cartDrawer.lineFor(combo.name)).toBeVisible();
      await app.buildYourBox.buildBox(picks);
      await app.header.openCart();
      await expect(app.cartDrawer.lines).toHaveCount(3);
      await expectTotal(
        app,
        expectedTotal([
          { kind: 'single', quantity: 2 },
          { kind: 'combo', quantity: 1 },
          { kind: 'box3', quantity: 1 },
        ]),
      );
    });

    const lines = await test.step('Read the cart lines', async () => {
      const result: { name: string; quantity: number; price: number }[] = [];

      for (
        let index = 0;
        index < (await app.cartDrawer.lines.count());
        index += 1
      ) {
        result.push({
          name: await app.cartDrawer.lineName(index),
          quantity: await app.cartDrawer.lineQuantity(index),
          price: await app.cartDrawer.linePrice(index),
        });
      }

      return result;
    });

    await test.step('Checkout > Order summary', async () => {
      await checkout(app);
      await expect(app.checkout.lineRows).toHaveCount(lines.length);
    });

    for (const line of lines) {
      await test.step(`${line.name}: badge ${line.quantity}, ${money(line.price)}`, async () => {
        await expect(app.checkout.lineItem(line.name)).toBeVisible();
        expect(await app.checkout.lineQuantity(line.name)).toBe(line.quantity);
        expect(await app.checkout.lineTotal(line.name)).toBeCloseTo(
          line.price,
          2,
        );
      });
    }
  });

  test(`EMB_CHK_POS_006 - Amarouge ×2 > checkout: "${MULTI_BUY.label}" and ${money(singles(2))} @smoke`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE, 2);
    await expectTotal(app, singles(2));

    const total = await checkout(app);
    await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
    expect(total).toBeCloseTo(singles(2), 2);
  });

  test(`EMB_CHK_POS_008 - checkout prices in USD and Country/Region defaults to ${COUNTRY.name} @sanity`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE);
    await checkout(app);

    await test.step('Total in USD', async () => {
      await expect(app.checkout.totals).toContainText(
        new RegExp(`USD\\s*${escapeRegExp(money(UNIT_PRICE))}`),
      );
      await expect(
        app.checkout.lineItem(brand.data.pdp.product.name),
      ).toContainText(money(UNIT_PRICE));
    });

    await test.step(`Country/Region: ${COUNTRY.name}`, async () => {
      await expect(app.checkout.country).toHaveValue(COUNTRY.code);
      expect(await app.checkout.countryName()).toBe(COUNTRY.name);
    });
  });

  test(`EMB_CHK_E2E_020 - Home > Bestseller > qty 2 > ADD TO CART > CHECKOUT at ${money(singles(2))} @e2e`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    await bestsellerToCheckout(createPages(page));
  });

  test.describe('iPhone SE', () => {
    test.use({ viewport: IPHONE_SE });

    test(`EMB_CHK_E2E_020 - iPhone SE ${IPHONE_SE.width}×${IPHONE_SE.height}: Home > Bestseller > qty 2 > ADD TO CART > CHECKOUT at ${money(singles(2))} @e2e @mobile-only`, async ({
      page,
    }) => {
      await skipIfSoldOut(page, AMAROUGE);
      await bestsellerToCheckout(createPages(page));
    });
  });

  test(`EMB_CHK_E2E_021 - 2 singles + Add Combo on Amarouge + box of 2 > CHECKOUT at ${money(MIXED)} @e2e`, async ({
    page,
  }) => {
    await skipIfSoldOut(
      page,
      AMAROUGE,
      'urban-oud',
      'combo',
      ...BOX.slice(0, 2),
    );
    const app = createPages(page);

    await test.step('Amarouge and Urban Oud', async () => {
      await app.product.addProduct(AMAROUGE);
      await app.product.addProduct('urban-oud');
    });

    await test.step(`Add Combo on the Amarouge page: ${combo.name}`, async () => {
      await app.product.open(AMAROUGE);
      await app.product.addCombo();
      await app.cartDrawer.waitUntilOpen();
      await expect(app.cartDrawer.lineFor(combo.name)).toBeVisible();
    });

    await test.step(`${box.cartLine(2)} at ${money(BOX2)}`, async () => {
      await app.buildYourBox.buildBox(BOX.slice(0, 2));
      await app.header.openCart();
      await expect(app.cartDrawer.lineFor(box.cartLine(2))).toBeVisible();
      await expect(app.cartDrawer.lines).toHaveCount(4);
    });

    const cartTotal =
      await test.step(`Cart: Est. Total ${money(MIXED)}`, async () => {
        await expectTotal(app, MIXED);
        return app.cartDrawer.totalValue();
      });

    await test.step(`Checkout: ${money(MIXED)}, as the cart`, async () => {
      const total = await checkout(app);
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      expect(total).toBeCloseTo(cartTotal, 2);
      expect(total).toBeCloseTo(MIXED, 2);
    });
  });
});
