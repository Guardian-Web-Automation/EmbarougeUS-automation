/**
 * Cross-feature journeys — automates the EMB_E2E rows of the QA sheet.
 * 9 test cases: EMB_E2E_E2E_002, 003, 004, 007, 008, 009, 010, 011 and 013.
 * EMB_E2E_E2E_005, 006 and 012 are manual.
 *
 * Every journey starts from an empty cart and uses in-stock singles; where
 * a journey needs the multi-buy it picks singles, never bundles. E2E_013
 * swipes the gallery on mobile only, inside the same journey.
 *
 * Prices are held to utils/pricing.ts. The journeys stop on Shopify's
 * checkout page: nothing is entered there and no order is placed.
 *
 *   npx playwright test tests/e2e.spec.ts --project=desktop-chrome
 */
import { Locator } from '@playwright/test';
import { brand } from '../src/brand.config';
import {
  JOURNAL_ISSUE,
  expect,
  Single,
  inStockSingles,
  isSoldOut,
  knownIssue,
  singlePrice,
  skipAsSoldOut,
  skipIfSoldOut,
  test,
} from '../src/fixtures';
import {
  App,
  createPages,
  escapeRegExp,
  loadStatus,
  settledScrollY,
} from '../src/pages';
import {
  BOX2,
  MULTI_BUY,
  UNIT_PRICE,
  expectedTotal,
  singlesTotal,
} from '../utils/pricing';

const box = brand.data.buildYourBox;
const cart = brand.data.cart;
const combo = brand.data.pdp.combo;
const AMAROUGE = brand.data.pdp.product;
const URBAN_OUD = { handle: 'urban-oud', name: 'Urban Oud' };
const SINGLES = brand.data.pdp.handles;
const HOME = new URL(brand.paths.home, brand.baseUrl).href;

const money = (value: number) => `${brand.currencySymbol}${value.toFixed(2)}`;
const handleOf = (href: string) =>
  href.split('?')[0].replace(/\/$/, '').split('/').pop() ?? '';

function menuLink(label: string): { label: string; path: string } {
  const found = brand.data.menu.links.find((entry) => entry.label === label);

  if (!found) {
    throw new Error(`No menu link "${label}"`);
  }

  return found;
}

function footerLink(label: string): { label: string; path: string } {
  const found = brand.data.footer.links.find((entry) => entry.label === label);

  if (!found) {
    throw new Error(`No footer link "${label}"`);
  }

  return found;
}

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

/** Opens a footer link and checks its page has a heading and copy. */
async function openFooterPage(app: App, label: string): Promise<void> {
  await app.footer.open(label, footerLink(label).path);
  await expect(app.info.title).toBeVisible();
  expect(await app.info.bodyText()).not.toBe('');
}

/** Adds two singles, by name, from the listing on screen. */
async function addTwoFromListing(app: App, singles: Single[]): Promise<void> {
  await expect(app.collection.productCards.first()).toBeVisible();
  await app.collection.loadAllProducts();

  for (const [index, { name }] of singles.entries()) {
    await app.collection.cardByName(name).addToCart();
    await app.cartDrawer.waitUntilOpen();
    await expect(app.cartDrawer.lineFor(name)).toBeVisible();
    await expect(app.cartDrawer.lines).toHaveCount(index + 1);

    if (index === 0) {
      await app.cartDrawer.close();
    }
  }

  await expectTotal(app, singlesTotal(...singles));
}

/**
 * The first link among `links` to an in-stock single other than `except`.
 * Skips the test when every one offered is sold out on live.
 */
async function inStockSingle(links: Locator, except: string): Promise<Locator> {
  await expect(links.first()).toBeAttached();
  const soldOut: string[] = [];

  for (let index = 0; index < (await links.count()); index += 1) {
    const handle = handleOf(
      (await links.nth(index).getAttribute('href')) ?? '',
    );

    if (SINGLES.includes(handle) && handle !== except) {
      if (!(await isSoldOut(links.page(), handle))) {
        return links.nth(index);
      }

      soldOut.push(handle);
    }
  }

  if (soldOut.length) {
    skipAsSoldOut(soldOut.join(', '));
  }

  throw new Error('No in-stock single is offered');
}

test.describe(`${brand.name} end-to-end journeys`, () => {
  test(`EMB_E2E_E2E_002 - Menu > BYOB > pick 2 > View your box > CHECKOUT at the box-of-2 price @e2e`, async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(
      page,
      AMAROUGE.handle,
      URBAN_OUD.handle,
    );
    const app = createPages(page);
    const byob = menuLink('BYOB');

    await test.step('Menu > BYOB', async () => {
      await app.home.open();
      await app.header.navigateTo(byob.label, byob.path);
      await expect(app.buildYourBox.addButtons.first()).toBeVisible();
    });

    await test.step(`Pick ${first.name} and ${second.name}; View your box`, async () => {
      await app.buildYourBox.pick(first.name);
      await app.buildYourBox.pick(second.name);
      await app.buildYourBox.openBox();
    });

    await test.step(`CHECKOUT: "${box.cartLine(2)}" at ${money(BOX2)}`, async () => {
      await app.buildYourBox.checkout();
      await app.checkout.waitUntilOpen();
      await expect(app.checkout.lineItem(box.cartLine(2))).toBeVisible();
      expect(await app.checkout.lineTotal(box.cartLine(2))).toBeCloseTo(
        BOX2,
        2,
      );
      expect(await app.checkout.payableAmount()).toBeCloseTo(
        expectedTotal([{ kind: 'box2', quantity: 1 }]),
        2,
      );
      await app.checkout.waitUntilSettled();
    });
  });

  test(`EMB_E2E_E2E_003 - add 1, add 1 more (15% off), remove 1 > CHECKOUT at the single price with no discount @e2e`, async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(
      page,
      AMAROUGE.handle,
      URBAN_OUD.handle,
    );
    const app = createPages(page);

    await test.step(`${first.name}: ${money(first.price)}, no 15% yet`, async () => {
      await app.product.addProduct(first.handle);
      await expect(app.cartDrawer.rewardsLabel).toHaveText(
        cart.rewardLocked(MULTI_BUY.minSingles - 1),
      );
      await expectTotal(app, first.price);
    });

    await test.step(`+ ${second.name}: 15% off, ${money(singlesTotal(first, second))}`, async () => {
      await app.product.addProduct(second.handle);
      await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardUnlocked);
      await expectTotal(app, singlesTotal(first, second));
    });

    await test.step(`Remove ${second.name}: ${money(first.price)}`, async () => {
      await app.cartDrawer.remove(second.name);
      await expectTotal(app, first.price);
    });

    await test.step(`CHECKOUT: ${money(first.price)}, no "${MULTI_BUY.label}"`, async () => {
      expect(await checkout(app)).toBeCloseTo(first.price, 2);
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toHaveCount(0);
    });
  });

  test(`EMB_E2E_E2E_004 - 2 singles survive a reload and a new tab > CHECKOUT at the 2-single total @e2e`, async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(
      page,
      AMAROUGE.handle,
      URBAN_OUD.handle,
    );
    const app = createPages(page);
    const names = [
      await app.product.addProduct(first.handle),
      await app.product.addProduct(second.handle),
    ].sort();
    const total = singlesTotal(first, second);
    await expectTotal(app, total);

    const expectSameCart = async (on: App) => {
      await expect(on.cartDrawer.lines).toHaveCount(names.length);
      expect((await on.cartDrawer.lineNames()).sort()).toEqual(names);
      await expectTotal(on, total);
    };

    await test.step('Reload and reopen the cart', async () => {
      await page.reload({ waitUntil: 'domcontentloaded' });
      await app.product.waitForReady();
      await app.header.openCart();
      await expectSameCart(app);
    });

    const tab = createPages(await page.context().newPage());

    await test.step('Home in a new tab > open the cart', async () => {
      await tab.home.open();
      await tab.header.openCart();
      await expectSameCart(tab);
    });

    await test.step(`CHECKOUT: ${money(total)}`, async () => {
      expect(await checkout(tab)).toBeCloseTo(total, 2);

      for (const name of names) {
        await expect(tab.checkout.lineItem(name)).toBeVisible();
      }
    });
  });

  test('EMB_E2E_E2E_007 - Home > Journal article > back > Our Story > FAQs > policies > logo home @e2e', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    // Known issue: no Read More while nothing is published. The rest of the
    // journey still runs; the journal is judged at the end.
    const journalLink = await app.home.hasJournalReadMore();

    if (journalLink) {
      await test.step('Journal: Read More opens the article', async () => {
        const href =
          (await app.home.journalReadMore.getAttribute('href')) ?? '';
        await app.home.journalReadMore.click();
        await app.article.waitForPath(new RegExp(`${escapeRegExp(href)}$`));
        await expect(app.article.title).toBeVisible();
      });

      await test.step('Back returns home', async () => {
        await page.goBack({ waitUntil: 'commit' });
        await app.home.waitForPath(HOME);
        await expect(app.home.hero).toBeVisible();
      });
    }

    for (const { label } of brand.data.footer.links) {
      await test.step(`Footer: ${label}`, async () => {
        await openFooterPage(app, label);
      });
    }

    await test.step('The logo returns home', async () => {
      await app.header.logo.click();
      await app.home.waitForPath(HOME);
      await expect(app.home.hero).toBeVisible();
    });

    if (!journalLink) {
      await test.step('Known issue: Our Journal has no Read More link', async () => {
        knownIssue(JOURNAL_ISSUE, 'TBD');
        await expect(app.home.journalReadMore).toBeVisible({ timeout: 1_000 });
      });
    }
  });

  test(`EMB_E2E_E2E_008 - footer FAQs > Shipping Info > menu Shop All > add 2 singles > CHECKOUT at the 2-single total @e2e`, async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(
      page,
      AMAROUGE.handle,
      URBAN_OUD.handle,
    );
    const app = createPages(page);
    const shopAll = menuLink('Shop All');
    await app.home.open();

    for (const label of ['FAQs', 'Shipping Info']) {
      await test.step(`Footer: ${label}`, async () => {
        await openFooterPage(app, label);
      });
    }

    await test.step(`Menu > ${shopAll.label} > add ${first.name} and ${second.name}`, async () => {
      await app.header.navigateTo(shopAll.label, shopAll.path);
      await addTwoFromListing(app, [first, second]);
    });

    await test.step(`CHECKOUT: ${money(singlesTotal(first, second))}`, async () => {
      expect(await checkout(app)).toBeCloseTo(singlesTotal(first, second), 2);
    });
  });

  test(`EMB_E2E_E2E_009 - ${AMAROUGE.name} + a recommended single > CHECKOUT at the 2-single total @e2e`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE.handle);
    const app = createPages(page);
    const names = [await app.product.addProduct(AMAROUGE.handle)];
    await app.cartDrawer.close();

    const total =
      await test.step('Tap a recommended single and add it', async () => {
        await app.product.recommendedProducts();
        const recommended = await inStockSingle(
          app.product.recommendationCards.locator(
            brand.selectors.pdp.recommendationName,
          ),
          AMAROUGE.handle,
        );
        const handle = handleOf((await recommended.getAttribute('href')) ?? '');
        const name = await app.product.text(recommended);
        await recommended.click();
        await app.product.waitForPath(
          new RegExp(`/products/${escapeRegExp(handle)}$`),
        );
        await expect(app.product.title).toHaveText(name);
        names.push(await app.product.addOpenProduct());
        const sum = singlesTotal(
          { price: UNIT_PRICE },
          { price: await singlePrice(page, handle) },
        );
        await expect(app.cartDrawer.lines).toHaveCount(2);
        await expectTotal(app, sum);
        return sum;
      });

    await test.step(`CHECKOUT: 2 singles at ${money(total)}`, async () => {
      expect(await checkout(app)).toBeCloseTo(total, 2);

      for (const name of names) {
        await expect(app.checkout.lineItem(name)).toBeVisible();
      }
    });
  });

  test(`EMB_E2E_E2E_010 - ${AMAROUGE.name} reviews: rating > Highest Rating > page 2 > scroll up > ADD TO CART @e2e`, async ({
    page,
  }) => {
    await skipIfSoldOut(page, AMAROUGE.handle);
    const app = createPages(page);
    await app.product.open(AMAROUGE.handle);

    await test.step('Tap the rating', async () => {
      await app.product.rating.click();
      await expect(app.product.reviews).toBeInViewport();
    });

    const firstPage =
      await test.step(`Sort by ${brand.data.pdp.reviewSort.highest}`, async () => {
        await app.product.sortReviews(brand.data.pdp.reviewSort.highest);
        await expect(app.product.reviewsSort).toHaveValue('highest');
        const reviews = await app.product.reviewList();
        const ratings = reviews.map((review) => review.rating);
        expect(reviews.length).toBeGreaterThan(0);
        expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
        return reviews;
      });

    await test.step('Page 2 shows other reviews, still highest first', async () => {
      await app.product.reviewPage(2);
      await expect(app.product.reviewsSort).toHaveValue('highest');
      const reviews = await app.product.reviewList();
      const ratings = reviews.map((review) => review.rating);
      expect(reviews.length).toBeGreaterThan(0);
      expect(
        reviews.filter((review) =>
          firstPage.some((first) => first.text === review.text),
        ),
      ).toEqual([]);
      expect(ratings).toEqual([...ratings].sort((a, b) => b - a));
      expect(Math.max(...ratings)).toBeLessThanOrEqual(
        Math.min(...firstPage.map((review) => review.rating)),
      );
    });

    await test.step('Scroll up > ADD TO CART', async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      await expect.poll(() => settledScrollY(page)).toBe(0);
      await app.product.addOpenProduct();
      await expect(app.cartDrawer.lineFor(AMAROUGE.name)).toBeVisible();
    });
  });

  test(`EMB_E2E_E2E_011 - 404 > Shop all fragrances > add 2 singles > CHECKOUT at the 2-single total @e2e`, async ({
    page,
  }) => {
    const [first, second] = await inStockSingles(
      page,
      AMAROUGE.handle,
      URBAN_OUD.handle,
    );
    const app = createPages(page);
    const notFound = brand.data.notFound;

    await test.step('/products/xyz answers 404', async () => {
      expect(await loadStatus(page, '/products/xyz')).toBe(404);
      await app.info.waitForReady();
      await expect(app.info.title).toHaveText(notFound.title);
    });

    await test.step(notFound.shopAllLabel, async () => {
      await app.info.link(notFound.shopAllLabel).click();
      await app.collection.waitForPath(
        new RegExp(`${escapeRegExp(brand.paths.allProducts)}$`),
      );
      await addTwoFromListing(app, [first, second]);
    });

    await test.step(`CHECKOUT: ${money(singlesTotal(first, second))}`, async () => {
      expect(await checkout(app)).toBeCloseTo(singlesTotal(first, second), 2);
    });
  });

  test('EMB_E2E_E2E_013 - View more > scroll-loaded listing > PDP gallery and pairs > search bestseller > 15% > CHECKOUT @e2e', async ({
    page,
    isMobile,
  }) => {
    await skipIfSoldOut(page, AMAROUGE.handle);
    const app = createPages(page);
    const names: string[] = [];

    await test.step('Home > Shop All View more', async () => {
      await app.home.open();
      await app.home.shopAll.scrollIntoViewIfNeeded();
      await app.home.shopAllViewMore.click();
      await app.collection.waitForPath(
        new RegExp(`${escapeRegExp(brand.paths.allProducts)}$`),
      );
      // The home grid can still be mounted for a moment after the URL moves.
      await expect(
        app.collection.tabTo(brand.paths.allProducts),
      ).toHaveAttribute('aria-current', 'page');
      await expect(app.collection.productCards.first()).toBeVisible();
    });

    await test.step('Scrolling loads more products', async () => {
      const before = await app.collection.productCount();
      expect(before).toBeLessThan(await app.collection.announcedCount());
      // Scripted scroll, repeated: Safari's smooth scroller can swallow one.
      await expect(async () => {
        await page.evaluate(() =>
          window.scrollTo(0, document.documentElement.scrollHeight),
        );
        expect(await app.collection.productCount()).toBeGreaterThan(before);
      }).toPass({ timeout: 30_000 });
      await app.collection.waitUntilSettled();
    });

    await test.step(`Open ${AMAROUGE.name}`, async () => {
      await app.collection.cardByName(AMAROUGE.name).open();
      await app.product.waitForPath(
        new RegExp(`/products/${escapeRegExp(AMAROUGE.handle)}$`),
      );
    });

    if (isMobile) {
      await test.step('Swipe the gallery', async () => {
        await app.product.swipeGallery('left');
        await expect(app.product.slide(2)).toBeInViewport({ ratio: 0.9 });
      });
    }

    await test.step(`"${combo.heading}" shows the pair`, async () => {
      await app.product.combo.scrollIntoViewIfNeeded();
      await expect(app.product.combo).toBeVisible();
      expect(await app.product.comboItemNames()).toEqual(combo.items);
    });

    await test.step(`Add ${AMAROUGE.name}`, async () => {
      await page.evaluate(() => window.scrollTo(0, 0));
      names.push(await app.product.addOpenProduct());
      await app.cartDrawer.close();
    });

    const total =
      await test.step('Search panel: open a bestseller and add it', async () => {
        await app.header.openSearch();
        const bestseller = await inStockSingle(
          app.searchDrawer.cardsIn(
            app.searchDrawer.section(brand.data.search.headings.bestsellers),
          ),
          AMAROUGE.handle,
        );
        const href = (await bestseller.getAttribute('href')) ?? '';
        const name = await app.searchDrawer.cardName(bestseller);
        await bestseller.click();
        await app.product.waitForPath(
          new RegExp(`${escapeRegExp(href.split('?')[0])}$`),
        );
        await app.searchDrawer.waitUntilClosed();
        await expect(app.product.title).toHaveText(name, { ignoreCase: true });
        names.push(await app.product.addOpenProduct());
        return singlesTotal(
          { price: UNIT_PRICE },
          { price: await singlePrice(page, handleOf(href)) },
        );
      });

    await test.step(`Cart: ${cart.rewardUnlocked}, ${money(total)}`, async () => {
      await expect(app.cartDrawer.lines).toHaveCount(names.length);
      await expect(app.cartDrawer.rewardsLabel).toHaveText(cart.rewardUnlocked);
      await expectTotal(app, total);
    });

    await test.step(`CHECKOUT: ${money(total)}`, async () => {
      expect(await checkout(app)).toBeCloseTo(total, 2);
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
    });
  });
});
