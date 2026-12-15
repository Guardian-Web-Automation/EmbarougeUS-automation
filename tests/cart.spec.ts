/**
 * Cart drawer suite — automates the EMB_CART rows of the QA sheet.
 * 19 test cases: EMB_CART_POS_001, 002, 003, 005, 007, 008, 010, 011, 016,
 * 018, 019, 023, 026, 037, 038 and EMB_CART_E2E_034, 035, 036. POS_002's
 * overlay tap is a case of its own.
 *
 * Below 768px the drawer fills the viewport, leaving no overlay beside it
 * to tap, so that case runs on desktop only.
 *
 * Singles are in-stock ones: a stand-in sold out on live is swapped at run
 * time for an in-stock single at the same price (a `substituted` note).
 *
 * Prices are held to utils/pricing.ts. The journeys stop on Shopify's
 * checkout page: nothing is entered there and no order is placed.
 *
 *   npx playwright test tests/cart.spec.ts
 */
import { Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import {
  boxContents,
  expect,
  expectBoxSizes,
  inStockSingles,
  isSoldOut,
  singlePrice,
  skipAsSoldOut,
  skipIfSoldOut,
  test,
} from '../src/fixtures';
import { App, createPages } from '../src/pages';
import {
  BOX3,
  COMBO,
  MULTI_BUY,
  SHOW_COMPARE_AT,
  UNIT_PRICE,
  expectedTotal,
  singlesTotal,
} from '../utils/pricing';

const cart = brand.data.cart;
const combo = brand.data.pdp.combo;
const box = brand.data.buildYourBox;
const sel = brand.selectors.cartDrawer;
const SINGLES = new Set(brand.data.pdp.handles);

const AMAROUGE = 'amarouge';
const URBAN_OUD = 'urban-oud';
const NORTH = '22-north';
const UPSELL = 'Luxeria';
const TEN_PERCENT = /\b10\s?%/;

const money = (value: number) => `${brand.currencySymbol}${value.toFixed(2)}`;
const singles = (quantity: number) =>
  expectedTotal([{ kind: 'single', quantity }]);

async function expectTotal(app: App, expected: number): Promise<void> {
  await expect.poll(() => app.cartDrawer.totalValue()).toBeCloseTo(expected, 2);
}

async function expectReward(app: App, singlesIn: number): Promise<void> {
  await expect(app.cartDrawer.rewardsLabel).toHaveText(
    singlesIn >= MULTI_BUY.minSingles
      ? cart.rewardUnlocked
      : cart.rewardLocked(MULTI_BUY.minSingles - singlesIn),
  );
  await expect(app.cartDrawer.rewardsBar).toHaveAttribute(
    'aria-valuenow',
    String(Math.min(singlesIn, MULTI_BUY.minSingles)),
  );
  await expect(app.cartDrawer.rewardsBar).toHaveAttribute(
    'aria-valuemax',
    String(MULTI_BUY.minSingles),
  );
}

/**
 * The first recommended single that is in stock on live and that the
 * drawer lets you add. Skips the test when every one offered is sold out.
 */
async function recommendedSingle(
  app: App,
  page: Page,
  prefer?: string,
): Promise<string> {
  const offered = (await app.cartDrawer.suggestions()).filter(
    (item) =>
      SINGLES.has(item.handle) && !brand.data.comboPattern.test(item.handle),
  );

  for (const item of [
    ...offered.filter((item) => item.name === prefer),
    ...offered,
  ]) {
    if (
      !(await isSoldOut(page, item.handle)) &&
      (await app.cartDrawer.root
        .locator(`${sel.suggestionAdd}[aria-label="Add ${item.name} to bag"]`)
        .isEnabled())
    ) {
      return item.name;
    }
  }

  if (offered.length) {
    skipAsSoldOut(offered.map((item) => item.name).join(', '));
  }

  throw new Error('No single perfume is recommended');
}

/** CHECKOUT from the drawer and read what Shopify charges. */
async function checkout(app: App): Promise<number> {
  await app.cartDrawer.checkout();
  await app.checkout.waitUntilOpen();
  const total = await app.checkout.payableAmount();
  await app.checkout.waitUntilSettled();
  return total;
}

test.describe(`${brand.name} cart drawer`, () => {
  test('EMB_CART_POS_001 - the cart icon opens the drawer from the right @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    await test.step('Tap Cart', async () => {
      await app.header.openCart();
    });

    await test.step('The drawer sits on the right with its title and back arrow', async () => {
      // The drawer slides in, so its edge is read once it has settled.
      const viewportWidth = page.viewportSize()?.width ?? 0;
      await expect
        .poll(async () => {
          const panel = await app.cartDrawer.panel.boundingBox();
          return panel ? Math.round(panel.x + panel.width) : -1;
        })
        .toBe(viewportWidth);
      await expect(app.cartDrawer.title).toHaveText(cart.title);
      await expect(app.cartDrawer.closeButton).toBeVisible();
    });
  });

  test('EMB_CART_POS_002 - the back arrow and Esc close the drawer @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    await test.step('Back arrow', async () => {
      await app.header.openCart();
      await app.cartDrawer.close();
    });

    await test.step('Esc', async () => {
      await app.header.openCart();
      await app.cartDrawer.closeByEscape();
    });
  });

  test('EMB_CART_POS_002 - tapping the overlay closes the drawer @sanity @desktop-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openCart();

    expect(await app.cartDrawer.hasBackdrop()).toBe(true);
    await app.cartDrawer.closeByBackdrop();
  });

  test('EMB_CART_POS_003 - the empty cart invites the shopper back @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openCart();

    await expect(app.cartDrawer.lines).toHaveCount(0);
    await expect(
      app.cartDrawer.root.getByText(cart.emptyTitle, { exact: true }),
    ).toBeVisible();
    await expect(app.cartDrawer.shopAllLink).toBeVisible();
    await expect(app.cartDrawer.shopAllLink).toHaveText(
      new RegExp(`^\\s*${cart.shopAllLabel}\\s*$`, 'i'),
    );
    await expect(app.cartDrawer.section(cart.bestsellersHeading)).toBeVisible();
    expect(
      (await app.cartDrawer.suggestions(cart.bestsellersHeading)).length,
    ).toBeGreaterThan(0);
  });

  test(`EMB_CART_POS_005 - a single line shows image, name, variant, price and controls @smoke`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    const name = await app.product.addProduct(AMAROUGE);
    const line = app.cartDrawer.lineFor(name);

    await expect(line.locator(sel.lineImage).first()).toBeVisible();
    await expect(line.locator(sel.lineName).first()).toHaveText(name);
    expect((await app.cartDrawer.lineDetails(name))[0]).toBe(
      cart.variants[name],
    );
    expect(await app.cartDrawer.linePriceOf(name)).toBe(UNIT_PRICE);
    await expect(line.locator(sel.lineComparePrice)).toHaveCount(
      Number(SHOW_COMPARE_AT),
    );
    await expect(line.locator(sel.decreaseButton)).toBeVisible();
    await expect(line.locator(sel.increaseButton)).toBeVisible();
    expect(await app.cartDrawer.lineQuantityOf(name)).toBe(1);
    await expect(line.locator(sel.removeButton)).toBeVisible();
  });

  test(`EMB_CART_POS_007 - a combo line lists its contents at the combo price and links nowhere @sanity`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, 'combo');
    const app = createPages(page);
    await app.product.open();
    await app.product.addCombo();
    await app.cartDrawer.waitUntilOpen();
    const line = app.cartDrawer.lineFor(combo.name);
    await expect(line).toBeVisible();

    await test.step(`"${combo.contents}" at ${money(COMBO)}`, async () => {
      expect(await app.cartDrawer.lineDetails(combo.name)).toContain(
        combo.contents,
      );
      expect(await app.cartDrawer.linePriceOf(combo.name)).toBe(COMBO);
    });

    await test.step(`Tap ${combo.name}: no page opens`, async () => {
      const url = page.url();
      await expect(line.locator('a')).toHaveCount(0);
      await line.getByText(combo.name, { exact: true }).click();
      expect(page.url()).toBe(url);
      await app.cartDrawer.waitUntilOpen();
    });
  });

  test(`EMB_CART_POS_008 - a "${box.cartLine(3)}" line lists its bottles at the box-of-3 price and links nowhere @sanity`, async ({
    page,
  }) => {
    const names = (
      await inStockSingles(page, 'Amarouge', 'Urban Oud', '22° North')
    ).map((single) => single.name);
    const app = createPages(page);
    const name = box.cartLine(3);
    await app.buildYourBox.buildBox(names);
    await app.header.openCart();
    const line = app.cartDrawer.lineFor(name);

    const details =
      await test.step(`"${name}": ${names.join(', ')} at ${money(BOX3)}`, async () => {
        await expect(line).toBeVisible({ timeout: 10_000 });
        const lineDetails = await app.cartDrawer.lineDetails(name);
        expect(lineDetails).toContainEqual(
          expect.stringMatching(boxContents(names)),
        );
        expect(await app.cartDrawer.linePriceOf(name)).toBe(BOX3);
        return lineDetails;
      });

    await test.step('Tap the line: no page opens', async () => {
      const url = page.url();
      await expect(line.locator('a')).toHaveCount(0);
      await line.getByText(name, { exact: true }).click();
      expect(page.url()).toBe(url);
      await app.cartDrawer.waitUntilOpen();
    });

    await expectBoxSizes(details, names);
  });

  test(`EMB_CART_POS_010 - + raises the quantity to 2 and unlocks 15% off @smoke`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    const name = await app.product.addProduct(AMAROUGE);

    await test.step(`Tap "Increase quantity of ${name}"`, async () => {
      await app.cartDrawer.changeQuantity(name, 1);
    });

    await test.step(`Qty 2 at ${money(singles(2))} struck ${money(2 * UNIT_PRICE)}; total ${money(singles(2))}`, async () => {
      expect(await app.cartDrawer.lineQuantityOf(name)).toBe(2);
      await expect
        .poll(() => app.cartDrawer.linePriceOf(name))
        .toBeCloseTo(singles(2), 2);
      expect(await app.cartDrawer.lineComparePriceOf(name)).toBeCloseTo(
        2 * UNIT_PRICE,
        2,
      );
      await expectReward(app, 2);
      await expectTotal(app, singles(2));
    });
  });

  test(`EMB_CART_POS_011 - − lowers the quantity to 1 and locks 15% off again @sanity`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    const name = await app.product.addProduct(AMAROUGE, 2);
    await expectTotal(app, singles(2));

    await test.step(`Tap "Decrease quantity of ${name}"`, async () => {
      await app.cartDrawer.changeQuantity(name, -1);
    });

    await test.step(`Qty 1, total ${money(UNIT_PRICE)}, "${cart.rewardLocked(1)}"`, async () => {
      expect(await app.cartDrawer.lineQuantityOf(name)).toBe(1);
      await expectTotal(app, UNIT_PRICE);
      await expectReward(app, 1);
    });
  });

  test('EMB_CART_POS_016 - X removes the line and updates totals and badge @sanity', async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(page, AMAROUGE, URBAN_OUD);
    const app = createPages(page);
    const kept = await app.product.addProduct(first.handle);
    const removed = await app.product.addProduct(second.handle);
    await expectTotal(app, singlesTotal(first, second));
    await expect(app.header.cartBadge).toHaveText('2');

    await test.step(`Tap "Remove ${removed}"`, async () => {
      await app.cartDrawer.remove(removed);
    });

    await test.step('One line left, totals and badge follow', async () => {
      expect(await app.cartDrawer.lineNames()).toEqual([kept]);
      await expectTotal(app, singlesTotal(first));
      await expect(app.header.cartBadge).toHaveText('1');
    });
  });

  test('EMB_CART_POS_018 - every "Recommended for you" card has a name and price and can be added @sanity', async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE);

    const offered = await app.cartDrawer.suggestions();
    expect(offered.length).toBeGreaterThan(0);

    for (const item of offered) {
      expect(item.name, 'name').not.toBe('');
      expect(item.price, `${item.name} price`).toBeGreaterThan(0);
      await expect(
        app.cartDrawer.root.locator(
          `${sel.suggestionAdd}[aria-label="Add ${item.name} to bag"]`,
        ),
      ).toBeVisible();
    }
  });

  test(`EMB_CART_POS_019 - "Add to bag" on a recommendation (${UPSELL}, else the first in-stock single) adds it and refreshes the list @sanity`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE);
    const pick = await recommendedSingle(app, page, UPSELL);

    if (pick !== UPSELL) {
      test.info().annotations.push({
        type: 'note',
        description: `${UPSELL} is not offered; added ${pick} instead`,
      });
    }

    await test.step(`Tap "Add ${pick} to bag"`, async () => {
      await app.cartDrawer.addSuggestion(pick);
    });

    await test.step('Added, and no longer recommended', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(2);
      await expect
        .poll(async () =>
          (await app.cartDrawer.suggestions()).map((item) => item.name),
        )
        .not.toContain(pick);
    });
  });

  test('EMB_CART_POS_023 - Subtotal − Discounts = Est. Total @sanity', async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(page, AMAROUGE, URBAN_OUD);
    const app = createPages(page);
    await app.product.addProduct(first.handle, 2);
    await app.product.addProduct(second.handle);
    await expectTotal(app, singlesTotal({ ...first, quantity: 2 }, second));

    const subtotal = await app.cartDrawer.summaryValue(
      cart.summaryRows.subtotal,
    );
    const discounts = await app.cartDrawer.summaryValue(
      cart.summaryRows.discounts,
    );
    expect(subtotal - discounts).toBeCloseTo(
      await app.cartDrawer.totalValue(),
      2,
    );
  });

  test('EMB_CART_POS_026 - the cart survives a reload @sanity', async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(page, AMAROUGE, URBAN_OUD);
    const app = createPages(page);
    await app.product.addProduct(first.handle);
    await app.product.addProduct(second.handle);
    await expectTotal(app, singlesTotal(first, second));
    const names = (await app.cartDrawer.lineNames()).sort();

    await test.step('Reload and reopen the cart', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await page.waitForFunction((flag) => flag in window, brand.readySignal);
      await app.header.openCart();
    });

    await test.step('Same lines and totals', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(names.length);
      expect((await app.cartDrawer.lineNames()).sort()).toEqual(names);
      await expectTotal(app, singlesTotal(first, second));
    });
  });

  test('EMB_CART_E2E_034 - add 3, +1, −1, remove one, then CHECKOUT @e2e', async ({
    page,
  }) => {
    const picks = await inStockSingles(page, AMAROUGE, URBAN_OUD, NORTH);
    const [first, second, third] = picks;
    const app = createPages(page);
    const added: string[] = [];
    const three = singlesTotal(first, second, third);
    const four = singlesTotal({ ...first, quantity: 2 }, second, third);
    const two = singlesTotal(first, second);

    await test.step(`Add three singles: ${money(three)}`, async () => {
      for (const { handle } of picks) {
        added.push(await app.product.addProduct(handle));
      }

      await expectTotal(app, three);
    });

    await test.step(`+1: ${money(four)}`, async () => {
      await app.cartDrawer.changeQuantity(added[0], 1);
      await expectTotal(app, four);
    });

    await test.step(`−1: ${money(three)}`, async () => {
      await app.cartDrawer.changeQuantity(added[0], -1);
      await expectTotal(app, three);
    });

    await test.step(`Remove ${added[2]}: ${money(two)}`, async () => {
      await app.cartDrawer.remove(added[2]);
      await expectTotal(app, two);
    });

    await test.step(`CHECKOUT: ${money(two)} with "${MULTI_BUY.label}"`, async () => {
      expect(await checkout(app)).toBeCloseTo(two, 2);
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
    });
  });

  test(`EMB_CART_E2E_035 - empty cart > SHOP ALL FRAGRANCES > add 2 singles > CHECKOUT at the 2-single total @e2e`, async ({
    page,
  }) => {
    const singles = await inStockSingles(page, 'Amarouge', 'Urban Oud');
    const names = singles.map((single) => single.name);
    const total = singlesTotal(...singles);
    const app = createPages(page);
    await app.home.open();
    await app.header.openCart();

    await test.step('SHOP ALL FRAGRANCES', async () => {
      await app.cartDrawer.shopAllLink.click();
      await app.collection.waitForPath(
        new RegExp(`${brand.paths.allProducts}$`),
      );
      await app.cartDrawer.waitUntilClosed();
      await expect(app.collection.productCards.first()).toBeVisible();
    });

    await test.step(`Add ${names.join(' and ')}`, async () => {
      await app.collection.loadAllProducts();

      for (const [index, name] of names.entries()) {
        await app.collection.cardByName(name).addToCart();
        await app.cartDrawer.waitUntilOpen();
        await expect(app.cartDrawer.lineFor(name)).toBeVisible();
        await expect(app.cartDrawer.lines).toHaveCount(index + 1);

        if (index === 0) {
          await app.cartDrawer.close();
        }
      }

      await expectTotal(app, total);
    });

    await test.step(`CHECKOUT: ${money(total)}`, async () => {
      expect(await checkout(app)).toBeCloseTo(total, 2);
    });
  });

  test(`EMB_CART_E2E_036 - add a recommended single > 15% unlocked > CHECKOUT at the 2-single total @e2e`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    await app.product.addProduct(AMAROUGE);

    const total = await test.step('Add a recommended single', async () => {
      const pick = await recommendedSingle(app, page);
      await app.cartDrawer.addSuggestion(pick);
      const sum = singlesTotal(
        { price: UNIT_PRICE },
        { price: await singlePrice(page, pick) },
      );
      await expectReward(app, 2);
      await expectTotal(app, sum);
      return sum;
    });

    await test.step(`CHECKOUT: ${money(total)}`, async () => {
      expect(await checkout(app)).toBeCloseTo(total, 2);
    });
  });

  test('EMB_CART_POS_037 - the 15% bar tracks 0, 1 and 2 singles @smoke', async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(page, AMAROUGE, URBAN_OUD);
    const app = createPages(page);

    await test.step(`Empty: "${cart.rewardLocked(2)}", 0/2`, async () => {
      await app.home.open();
      await app.header.openCart();
      await expectReward(app, 0);
    });

    await test.step(`Add one: "${cart.rewardLocked(1)}", 1/2`, async () => {
      await app.product.addProduct(first.handle);
      await expectReward(app, 1);
    });

    await test.step(`Add one more: "${cart.rewardUnlocked}", 2/2`, async () => {
      await app.product.addProduct(second.handle);
      await expectReward(app, 2);
    });
  });

  test('EMB_CART_POS_038 - only 15% off is mentioned: no "10%" in the cart, PDP, home or checkout @sanity', async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE);
    const app = createPages(page);
    const body = page.locator('body');

    await test.step('Home', async () => {
      await app.home.open();
      await expect(body).not.toContainText(TEN_PERCENT);
    });

    await test.step('Empty cart', async () => {
      await app.header.openCart();
      await expect(app.cartDrawer.root).toContainText(
        `${MULTI_BUY.percentOff}%`,
      );
      await expect(app.cartDrawer.root).not.toContainText(TEN_PERCENT);
    });

    await test.step('PDP and the cart with one single', async () => {
      await app.product.addProduct(AMAROUGE);
      await expect(body).not.toContainText(TEN_PERCENT);
      await expect(app.cartDrawer.root).toContainText(
        `${MULTI_BUY.percentOff}%`,
      );
    });

    await test.step('Cart with two singles', async () => {
      await app.cartDrawer.changeQuantity('Amarouge', 1);
      await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardUnlocked);
      await expect(app.cartDrawer.root).not.toContainText(TEN_PERCENT);
    });

    await test.step(`Checkout: "${MULTI_BUY.label}", no 10%`, async () => {
      await checkout(app);
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      await expect(body).not.toContainText(TEN_PERCENT);
    });
  });
});
