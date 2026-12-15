/**
 * Collection / PLP suite — automates the EMB_PLP rows of the QA sheet.
 * 19 test cases: EMB_PLP_POS_001, 002, 003, 005, 007, 008, 013, 017, 020,
 * 021, 026, 038, 039, 047, 049, 050 and EMB_PLP_E2E_036, 037, 053, plus a
 * filter-count check for every option.
 *
 * Shop all lists the singles and the bundles. POS_049, 050 and E2E_053 run
 * at 1440px on desktop only. UI_044, 045 and 046 are manual.
 *
 * Prices are held to utils/pricing.ts. The journeys stop on Shopify's
 * checkout page: nothing is entered there and no order is placed.
 *
 *   npx playwright test tests/collection.plp.spec.ts --project=desktop-chrome
 */
import { Locator, Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import {
  expect,
  knownIssue,
  singlePrice,
  skipAsSoldOut,
  skipIfSoldOut,
  test,
} from '../src/fixtures';
import { App, ProductCard, createPages } from '../src/pages';
import {
  MULTI_BUY,
  SHOW_COMPARE_AT,
  TOLERANCE,
  UNIT_PRICE,
  singlesTotal,
} from '../utils/pricing';

const plp = brand.data.collection;
const all = brand.paths.allProducts;
const SINGLES = new Set(brand.data.pdp.handles);

const DESKTOP = { width: 1440, height: 900 };
const CONCURRENCY = 4;

const near = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= TOLERANCE + 1e-9;

const tabPath = (label: string): string => {
  const found = plp.tabs.find((tab) => tab.label === label);

  if (!found) {
    throw new Error(`No collection tab "${label}"`);
  }

  return found.path;
};

/**
 * The first `count` single cards in the grid whose ADD TO CART is enabled.
 * Skips the test when sold-out singles leave too few, unless `orFewer`,
 * which returns what there is.
 */
async function addableSingles(
  app: App,
  scope: Locator,
  count: number,
  orFewer = false,
): Promise<ProductCard[]> {
  const found: ProductCard[] = [];
  const soldOut: string[] = [];

  for (const card of await app.collection.cardsIn(scope)) {
    const handle = await card.handleText();

    if (SINGLES.has(handle)) {
      if (await card.isSoldOut()) {
        soldOut.push(handle);
      } else {
        found.push(card);
      }
    }

    if (found.length === count) {
      return found;
    }
  }

  if (orFewer) {
    return found;
  }

  if (soldOut.length) {
    skipAsSoldOut(soldOut.join(', '));
  }

  throw new Error(`Fewer than ${count} single perfumes can be added`);
}

/**
 * Filters Shop all by `preferred`, or, when sold-out singles leave fewer
 * than `count` of its singles to add, by the next filter option (scent
 * family, then intensity) that has them, noted as `substituted`. Returns
 * the filter used and its cards.
 */
async function filterWithSingles(
  app: App,
  page: Page,
  preferred: string,
  count: number,
): Promise<{ label: string; cards: ProductCard[] }> {
  await app.collection.open(all);
  await app.collection.openFilters();
  const labels: string[] = [];

  for (const group of [
    plp.filterGroups.scentFamily,
    plp.filterGroups.intensity,
  ]) {
    for (const option of await app.collection.filterOptions(group)) {
      labels.push(option.label);
    }
  }

  for (const label of [
    preferred,
    ...labels.filter((other) => other !== preferred),
  ]) {
    await app.collection.open(all);
    expect(await app.collection.applyFilter(label)).toBeGreaterThan(0);
    const cards = await addableSingles(app, page.locator('main'), count, true);

    if (cards.length >= count) {
      if (label !== preferred) {
        test.info().annotations.push({
          type: 'substituted',
          description: `${preferred} → ${label} (fewer than ${count} of its singles in stock)`,
        });
      }

      return { label, cards: cards.slice(0, count) };
    }
  }

  skipAsSoldOut(`singles in every filter option (fewer than ${count} each)`);
  throw new Error('unreachable');
}

/**
 * Known issue: Shop all orders by stock and loads in batches, so a stock
 * change mid-scroll shifts the batches and one product shows twice while
 * another never shows. Only that pattern is excused: the grid holds exactly
 * the count the collection announces and every product missing from it is
 * matched by a repeat. A product the collection truly lacks lowers the
 * announced count or leaves no repeat to account for it, and still fails.
 */
function paginationShift(
  handles: string[],
  announced: number,
  missing: string[],
): boolean {
  const repeats = handles.filter(
    (handle, index) => handles.indexOf(handle) !== index,
  ).length;

  return (
    repeats > 0 &&
    handles.length === announced &&
    new Set(handles).size === announced - repeats &&
    missing.length <= repeats
  );
}

const PAGINATION_ISSUE =
  'Shop all repeats one product and drops another when stock changes mid-scroll (pagination shift)';

/** Colour, fill, border and weight: how a tab or button is drawn. */
async function shownStyle(element: Locator): Promise<string> {
  return element.evaluate((node) => {
    const style = getComputedStyle(node);
    return [
      style.color,
      style.backgroundColor,
      style.borderBottomColor,
      style.borderBottomWidth,
      style.boxShadow,
      style.fontWeight,
      style.textDecorationLine,
    ].join('|');
  });
}

/** Options whose advertised count differs from the products SHOW N RESULTS lists. */
async function filterCountMismatches(
  app: App,
  labels: { label: string; count: number }[],
): Promise<string[]> {
  const mismatches: string[] = [];
  await app.collection.open(all);

  for (const [index, { label, count }] of labels.entries()) {
    await test.step(`${label}: advertises ${count}`, async () => {
      await app.collection.openFilters();

      if (index > 0) {
        await app.collection.clearAll();
      }

      await app.collection.tickFilter(label);
      const shown = await app.collection.showResults();

      if (shown !== count) {
        mismatches.push(`${label}: option says ${count}, ${shown} shown`);
      }
    });
  }

  return mismatches;
}

async function allFilterOptions(
  app: App,
): Promise<{ label: string; count: number }[]> {
  await app.collection.open(all);
  await app.collection.openFilters();

  return [
    ...(await app.collection.filterOptions(plp.filterGroups.intensity)),
    ...(await app.collection.filterOptions(plp.filterGroups.scentFamily)),
  ];
}

test.describe(`${brand.name} collection page`, () => {
  test('EMB_PLP_POS_001 - Shop all loads with tabs, heading, count, grid and filter @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);

    for (const tab of plp.tabs) {
      await expect(app.collection.tab(tab.label)).toBeVisible();
    }

    await expect(app.collection.title).toHaveText(/Shop all/i);
    await expect(app.collection.productCountLabel).toHaveText(
      /^\s*\d+ products\s*$/,
    );
    expect(await app.collection.announcedCount()).toBeGreaterThan(0);
    await expect(app.collection.productCards.first()).toBeVisible();
    await expect(app.collection.filterButton).toBeVisible();
  });

  test('EMB_PLP_POS_002 - Shop all lists all 12 single perfumes @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    const announced = await app.collection.announcedCount();
    await app.collection.loadAllProducts();

    const handles = await app.collection.handles();
    const missing = [...SINGLES].filter((handle) => !handles.includes(handle));

    if (missing.length && paginationShift(handles, announced, missing)) {
      knownIssue(PAGINATION_ISSUE, 'TBD');
    }

    expect(missing).toEqual([]);
  });

  test('EMB_PLP_POS_003 - Women, Men, Unisex and Bestsellers load their own products @sanity', async ({
    page,
  }) => {
    const app = createPages(page);

    for (const listing of plp.listings) {
      await test.step(`${listing.path}: announced count matches the cards`, async () => {
        await app.collection.open(listing.path);
        await expect(page).toHaveURL(new RegExp(`${listing.path}$`));
        const announced = await app.collection.announcedCount();
        expect(announced).toBeGreaterThan(0);
        expect(await app.collection.loadAllProducts()).toBe(announced);
      });
    }
  });

  test('EMB_PLP_POS_005 - tabs switch the collection and highlight @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    let previous = await app.collection.announcedCount();

    for (const tab of plp.tabs) {
      await test.step(`Tap ${tab.label}`, async () => {
        await app.collection.openTab(tab.label, tab.path);
      });

      await test.step(`${tab.label} is active and the count is its own`, async () => {
        await expect(app.collection.activeCategory).toHaveText(tab.label);
        const active = await shownStyle(app.collection.tab(tab.label));

        for (const other of plp.tabs.filter((entry) => entry !== tab)) {
          const otherTab = app.collection.tab(other.label);
          await expect(otherTab).not.toHaveAttribute('aria-current', 'page');
          expect(await shownStyle(otherTab), other.label).not.toBe(active);
        }

        const announced = await app.collection.announcedCount();
        expect(announced).not.toBe(previous);
        previous = announced;
      });
    }
  });

  test('EMB_PLP_POS_007 - product card content @smoke', async ({ page }) => {
    const app = createPages(page);
    await app.collection.open(all);
    const card = app.collection.card(0);

    await expect(card.image).toBeVisible();
    expect(await card.nameText()).not.toBe('');
    expect(await card.notesText()).not.toBe('');

    const handle = await card.handleText();

    if (SINGLES.has(handle)) {
      expect(await card.priceValue()).toBe(await singlePrice(page, handle));
    }

    await expect(card.comparePrice).toHaveCount(Number(SHOW_COMPARE_AT));
    await expect(card.discount).toHaveCount(Number(SHOW_COMPARE_AT));
    expect(await card.addButtonText()).toMatch(/add to cart/i);

    const badge = await card.badgeText();

    if (badge) {
      expect(plp.badges.map((entry) => entry.toLowerCase())).toContain(
        badge.toLowerCase(),
      );
    }
  });

  test('EMB_PLP_POS_008 - card image opens its product page @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    const card = app.collection.card(0);
    const handle = await card.handleText();
    const name = await card.nameText();

    await card.image.click();
    await app.product.waitForPath(new RegExp(`/products/${handle}(\\?|$)`));
    await expect(app.product.title).toHaveText(name);
  });

  test('EMB_PLP_POS_013 - ADD TO CART adds the product and opens the drawer @smoke', async ({
    page,
  }) => {
    await skipIfSoldOut(page, 'Amarouge');
    const app = createPages(page);
    await app.collection.open(all);

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step('ADD TO CART on Amarouge', async () => {
      await app.collection.cardByName('Amarouge').addToCart();
      await app.cartDrawer.waitUntilOpen();
    });

    await test.step('The drawer holds Amarouge at the unit price', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(1);
      expect(await app.cartDrawer.lineName(0)).toBe('Amarouge');
      expect(await app.cartDrawer.linePrice(0)).toBe(UNIT_PRICE);
    });
  });

  test('EMB_PLP_POS_017 - filter panel structure @sanity', async ({ page }) => {
    const app = createPages(page);
    await app.collection.open(all);

    await test.step('Tap Filter products', async () => {
      await app.collection.openFilters();
    });

    await test.step('Intensity offers Light, Moderate and Intense with counts', async () => {
      const options = await app.collection.filterOptions(
        plp.filterGroups.intensity,
      );
      expect(options.map((option) => option.label)).toEqual(
        plp.intensityOptions,
      );

      for (const option of options) {
        expect(option.count, option.label).toBeGreaterThan(0);
      }
    });

    await test.step('Scent family offers options with counts', async () => {
      const options = await app.collection.filterOptions(
        plp.filterGroups.scentFamily,
      );
      expect(options.length).toBeGreaterThan(0);

      for (const option of options) {
        expect(option.label).not.toBe('');
        expect(option.count, option.label).toBeGreaterThan(0);
      }
    });

    await test.step('Clear all and SHOW N RESULTS are shown', async () => {
      await expect(app.collection.clearAllButton).toBeVisible();
      await expect(app.collection.showResultsButton).toHaveText(
        /show \d+ results/i,
      );
    });
  });

  test('EMB_PLP_POS_017 - every filter option returns the count it advertises @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    const options = await allFilterOptions(app);

    expect(await filterCountMismatches(app, options)).toEqual([]);
  });

  test('EMB_PLP_POS_020 - Light filter: grid matches SHOW N RESULTS and the URL carries the filter @sanity', async ({
    page,
  }) => {
    // Adapted: cards do not show their intensity, so "every product is
    // Light" is checked through the filtered count and the URL filter.
    const app = createPages(page);
    await app.collection.open(all);
    const total = await app.collection.announcedCount();

    await app.collection.openFilters();
    await app.collection.tickFilter('Light');
    const expected = await app.collection.resultsToShow();
    const shown = await test.step('Tick Light and SHOW N RESULTS', async () =>
      app.collection.showResults());

    await test.step('The grid shows N and the URL carries Light', async () => {
      expect(shown).toBe(expected);
      expect(shown).toBeGreaterThan(0);
      expect(shown).toBeLessThan(total);
      expect(app.collection.appliedFilters().join()).toMatch(/intensity/);
      expect(app.collection.appliedFilters().join()).toMatch(/"Light"/);
    });
  });

  test('EMB_PLP_POS_021 - Woody filter shows only Woody products @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);

    await app.collection.openFilters();
    await app.collection.tickFilter('Woody');
    const expected = await app.collection.resultsToShow();
    const shown = await test.step('Tick Woody and SHOW N RESULTS', async () =>
      app.collection.showResults());

    await test.step('The grid shows N products, every one Woody', async () => {
      expect(shown).toBe(expected);
      expect(shown).toBeGreaterThan(0);

      for (const card of await app.collection.cardsIn(page.locator('main'))) {
        expect(await card.notesText(), await card.nameText()).toMatch(/woody/i);
      }
    });
  });

  test('EMB_PLP_POS_026 - Clear all restores the full list and drops the URL filter @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    const total = await app.collection.announcedCount();
    await app.collection.applyFilter('Woody');
    expect(app.collection.appliedFilters()).not.toEqual([]);

    await test.step('Open the filter and tap Clear all', async () => {
      await app.collection.openFilters();
      await app.collection.clearAll();
      await expect(
        await app.collection.filterCheckbox('Woody'),
      ).not.toBeChecked();
    });

    await test.step('Show the results: full list back, no filter in the URL', async () => {
      expect(await app.collection.showResults()).toBe(total);
      expect(app.collection.appliedFilters()).toEqual([]);
    });
  });

  test('EMB_PLP_E2E_036 - filter the listing > add 2 > checkout @e2e', async ({
    page,
  }) => {
    const app = createPages(page);
    const added: string[] = [];
    const prices: { price: number }[] = [];

    await app.collection.open(all);

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    // Woody, or a filter with two singles in stock in its place.
    const { cards } = await test.step('Filter the listing', () =>
      filterWithSingles(app, page, 'Woody', 2));

    for (const [index, card] of cards.entries()) {
      await test.step(`Add card ${index + 1}`, async () => {
        added.push(await card.nameText());
        const price = await singlePrice(page, await card.handleText());
        expect(await card.priceValue()).toBe(price);
        prices.push({ price });
        await card.addToCart();
        await app.cartDrawer.waitUntilOpen();

        if (index === 0) {
          await app.cartDrawer.close();
        }
      });
    }

    const total = singlesTotal(...prices);

    await test.step('Cart holds both singles at the expected total', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(2);
      expect((await app.cartDrawer.lineNames()).sort()).toEqual(added.sort());
      expect(near(await app.cartDrawer.totalValue(), total)).toBe(true);
    });

    await test.step('Tap CHECKOUT', async () => {
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step('Checkout shows the multi-buy discount and the same total', async () => {
      for (const name of added) {
        await expect(app.checkout.lineItem(name)).toBeVisible();
      }

      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      expect(near(await app.checkout.payableAmount(), total)).toBe(true);
    });
  });

  test('EMB_PLP_E2E_037 - tab sweep loads every collection and product with no errors @e2e', async ({
    page,
    consoleErrors,
  }) => {
    const app = createPages(page);

    for (const tab of plp.tabs) {
      await test.step(`${tab.label}: load the grid and open a card`, async () => {
        await app.collection.open(all);

        if (tab.path !== all) {
          await app.collection.openTab(tab.label, tab.path);
        }

        const announced = await app.collection.announcedCount();
        expect(await app.collection.loadAllProducts()).toBe(announced);

        const card = app.collection.card(0);
        const handle = await card.handleText();
        await card.open();
        await app.product.waitForPath(new RegExp(`/products/${handle}(\\?|$)`));
        await expect(app.product.title).toBeVisible();
      });
    }

    expect(consoleErrors).toEqual([]);
  });

  test('EMB_PLP_POS_038 - scrolling to the bottom loads the next batch of products without a click @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    const announced = await app.collection.announcedCount();
    await expect(app.collection.productCards.first()).toBeVisible();
    const before = await app.collection.productCount();

    expect(
      before,
      `cannot be verified: all ${announced} products rendered at once`,
    ).toBeLessThan(announced);

    await test.step('Scroll to the bottom', async () => {
      await page.evaluate(() =>
        window.scrollTo(0, document.documentElement.scrollHeight),
      );
    });

    await test.step('The next products load without a click', async () => {
      await expect
        .poll(() => app.collection.productCount())
        .toBeGreaterThan(before);
      await app.collection.waitUntilSettled();
    });
  });

  test('EMB_PLP_POS_039 - scrolling to the end lists every product once @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    const announced = await app.collection.announcedCount();

    const total = await app.collection.loadAllProducts();
    const handles = await app.collection.handles();

    expect(total).toBe(announced);
    const repeats = handles.filter(
      (handle, index) => handles.indexOf(handle) !== index,
    );

    if (repeats.length && paginationShift(handles, announced, [])) {
      knownIssue(PAGINATION_ISSUE, 'TBD');
    }

    expect(repeats).toEqual([]);
  });

  test('EMB_PLP_POS_047 - every card price matches its product page @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(all);
    await app.collection.loadAllProducts();

    const cards: { handle: string; name: string; price: number }[] = [];

    await test.step('Every card: singles at their own price, no compare-at or %', async () => {
      const mismatches: string[] = [];

      for (const card of await app.collection.cardsIn(page.locator('main'))) {
        const entry = {
          handle: await card.handleText(),
          name: await card.nameText(),
          price: await card.priceValue(),
        };
        cards.push(entry);

        if (
          SINGLES.has(entry.handle) &&
          entry.price !== (await singlePrice(page, entry.handle))
        ) {
          mismatches.push(`${entry.name}: card ${entry.price}`);
        }

        if (
          (await card.comparePrice.count()) !== Number(SHOW_COMPARE_AT) ||
          (await card.discount.count()) !== Number(SHOW_COMPARE_AT)
        ) {
          mismatches.push(`${entry.name}: compare-at or % shown`);
        }
      }

      expect(mismatches).toEqual([]);
    });

    await test.step('Every product page shows the card price', async () => {
      const mismatches: string[] = [];

      for (let start = 0; start < cards.length; start += CONCURRENCY) {
        await Promise.all(
          cards.slice(start, start + CONCURRENCY).map(async (card) => {
            const { price, compareAt } = await app.product.servedPrice(
              card.handle,
            );

            if (price !== card.price) {
              mismatches.push(`${card.name}: card ${card.price}, PDP ${price}`);
            } else if (compareAt !== SHOW_COMPARE_AT) {
              mismatches.push(
                `${card.name}: PDP ${compareAt ? 'shows' : 'lacks'} a compare-at price`,
              );
            }
          }),
        );
      }

      expect(mismatches).toEqual([]);
    });
  });

  test('EMB_PLP_POS_049 - at 1440px hovering a card animates ADD TO CART @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.collection.open(all);
    const card = app.collection.card(0);
    const resting = await shownStyle(card.addButton);

    await test.step('Hover the card', async () => {
      await card.image.hover();
      await card.addButton.hover();
    });

    await test.step('ADD TO CART is shown and transitions', async () => {
      await expect(card.addButton).toBeVisible();
      expect(
        await card.addButton.evaluate(
          (element) => getComputedStyle(element).transitionDuration,
        ),
      ).not.toMatch(/^0s(, 0s)*$/);
      await expect.poll(() => shownStyle(card.addButton)).not.toBe(resting);
    });
  });

  test('EMB_PLP_POS_050 - at 1440px hover and ADD TO CART adds the product @sanity @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.collection.open(all);
    const [card] = await addableSingles(app, page.locator('main'), 1);
    const name = await card.nameText();

    await test.step('Hover the card and click ADD TO CART', async () => {
      await card.image.hover();
      await card.addButton.hover();
      await card.addToCart();
      await app.cartDrawer.waitUntilOpen();
    });

    await test.step('The drawer holds the product', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(1);
      expect(await app.cartDrawer.lineName(0)).toBe(name);
    });
  });

  test('EMB_PLP_E2E_053 - at 1440px top bar Women > hover and add 2 > checkout @e2e @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    const women = tabPath('Women');
    const added: string[] = [];
    const prices: { price: number }[] = [];

    await app.collection.open(all);

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step('Click Women in the top bar', async () => {
      const tab = app.collection.tabTo(women);
      await expect(tab).toBeVisible();
      await tab.click();
      await app.collection.waitForPath(new RegExp(`${women}$`));
    });

    await test.step('Scroll to load every product', async () => {
      expect(await app.collection.loadAllProducts()).toBe(
        await app.collection.announcedCount(),
      );
    });

    const cards = await addableSingles(app, page.locator('main'), 2);

    for (const [index, card] of cards.entries()) {
      await test.step(`Hover and add card ${index + 1}`, async () => {
        added.push(await card.nameText());
        prices.push({
          price: await singlePrice(page, await card.handleText()),
        });
        await card.image.hover();
        await card.addButton.hover();
        await card.addToCart();
        await app.cartDrawer.waitUntilOpen();

        if (index === 0) {
          await app.cartDrawer.close();
        }
      });
    }

    const total = singlesTotal(...prices);

    await test.step('Cart holds both singles at the expected total', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(2);
      expect(near(await app.cartDrawer.totalValue(), total)).toBe(true);
    });

    await test.step('Tap CHECKOUT', async () => {
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step('Checkout shows the multi-buy discount and the same total', async () => {
      for (const name of added) {
        await expect(app.checkout.lineItem(name)).toBeVisible();
      }

      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      expect(near(await app.checkout.payableAmount(), total)).toBe(true);
    });
  });
});
