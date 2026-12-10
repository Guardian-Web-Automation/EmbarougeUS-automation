/**
 * Product detail page suite — automates the EMB_PDP rows of the QA sheet.
 * 20 test cases: EMB_PDP_POS_001, 004, 009, 010, 012, 014, 015, 017, 020,
 * 021, 024, 025, 026, 041, 042, 046, EMB_PDP_NEG_033 and EMB_PDP_E2E_038,
 * 039, 040. No PDP shows a compare-at price or badge, by design, and
 * Recommended For You may list singles and bundles alike. Urban Oud's
 * missing reviews and the All Ingredients accordion outside Amarouge are
 * by design, not gaps.
 *
 * The thumbnail strip, the swipeable carousel and the floating bag button
 * only render below 768px (from 768px up the gallery stacks every image),
 * so POS_004, 017, 041 and 042 run on the mobile projects only; POS_046
 * runs at 1440px on desktop only.
 *
 * Prices are held to utils/pricing.ts. The journeys stop on Shopify's
 * checkout page: nothing is entered there and no order is placed.
 *
 *   npx playwright test tests/pdp.spec.ts --project=desktop-chrome
 */
import { Locator, Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import { expect, singlePrice, skipIfSoldOut, test } from '../src/fixtures';
import {
  App,
  createPages,
  escapeRegExp,
  loadStatus,
  settledScrollY,
} from '../src/pages';
import {
  COMBO,
  MULTI_BUY,
  SHOW_COMPARE_AT,
  TOLERANCE,
  UNIT_PRICE,
  expectedTotal,
} from '../utils/pricing';

const pdp = brand.data.pdp;
const product = pdp.product;
const combo = pdp.combo;

const DESKTOP = { width: 1440, height: 900 };

const SECTIONS = [
  'gallery',
  'price',
  'compare-at',
  'badge',
  'notes',
  ...pdp.accordions,
  'rating',
  'reviews',
  'add to cart',
];

/**
 * Sections a PDP may lack by design: Urban Oud has no reviews yet, and
 * only Amarouge lists its ingredients.
 */
const NOT_EXPECTED: Record<string, string[]> = Object.fromEntries(
  pdp.handles.map((handle) => [
    handle,
    [
      ...(handle === 'urban-oud' ? ['rating', 'reviews'] : []),
      ...(handle === product.handle ? [] : ['All Ingredients']),
    ],
  ]),
);

const isAcceptedGap = (handle: string, section: string) =>
  NOT_EXPECTED[handle]?.includes(section);

const near = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= TOLERANCE + 1e-9;

/** Between 1 and 5, from at least one review, with the stars rounded to it. */
async function expectRating(
  app: App,
  rating: { value: number; count: number },
  stars: Locator,
): Promise<void> {
  expect(rating.value).toBeGreaterThanOrEqual(1);
  expect(rating.value).toBeLessThanOrEqual(5);
  expect(rating.count).toBeGreaterThan(0);
  expect(await app.product.filledStars(stars)).toBe(Math.round(rating.value));
}

/** One row of the content table: "✓", "missing" or what it shows instead. */
async function contentRow(
  app: App,
  page: Page,
  handle: string,
): Promise<{ name: string; cells: Record<string, string> }> {
  const { product: pdpPage } = app;
  const cells: Record<string, string> = {};
  const check = (section: string, shown: string | null, ok: boolean) => {
    cells[section] = shown === null ? 'missing' : ok ? '✓' : shown;
  };
  const present = async (locator: Locator) => (await locator.count()) > 0;

  await pdpPage.open(handle);
  await expect(pdpPage.title).toBeAttached();
  const name = await pdpPage.productName();

  check('gallery', '', await pdpPage.galleryImages.first().isVisible());

  const price = (await present(pdpPage.price))
    ? await pdpPage.text(pdpPage.price)
    : null;
  check(
    'price',
    price,
    price !== null &&
      (await pdpPage.currentPrice()) === (await singlePrice(page, handle)),
  );

  // Held to SHOW_COMPARE_AT: shown when it is set, absent when it is not.
  for (const [section, locator] of [
    ['compare-at', pdpPage.comparePrice],
    ['badge', pdpPage.discount],
  ] as const) {
    const shown = (await present(locator)) ? await pdpPage.text(locator) : null;
    cells[section] =
      (shown !== null) === SHOW_COMPARE_AT ? '✓' : (shown ?? 'missing');
  }

  const notes = (await present(pdpPage.notes))
    ? await pdpPage.text(pdpPage.notes)
    : null;
  check('notes', notes, !!notes);

  for (const title of pdp.accordions) {
    check(title, (await present(pdpPage.accordion(title))) ? '' : null, true);
  }

  const rating = (await present(pdpPage.rating))
    ? await pdpPage.ratingSummary()
    : null;
  check(
    'rating',
    rating && `${rating.value} (${rating.count})`,
    !!rating && rating.value >= 1 && rating.value <= 5 && rating.count > 0,
  );

  const reviews = (await present(pdpPage.reviewsRating))
    ? await pdpPage.reviewsSummary()
    : null;
  check(
    'reviews',
    reviews && `${reviews.value} (${reviews.count})`,
    !!reviews && reviews.count > 0,
  );

  check('add to cart', '', await pdpPage.addToCartButton.isVisible());

  return { name, cells };
}

const isGap = (cell: string) => cell !== '✓';

test.describe(`${brand.name} product detail page`, () => {
  test('EMB_PDP_POS_001 - every product page loads with gallery, title, price and ADD TO CART @smoke', async ({
    page,
  }) => {
    test.slow();
    const app = createPages(page);
    const soldOut: string[] = [];

    for (const handle of pdp.handles) {
      await test.step(handle, async () => {
        expect(
          await loadStatus(
            page,
            new URL(`/products/${handle}`, brand.baseUrl).toString(),
          ),
        ).toBe(200);
        await expect(app.product.galleryImages.first()).toBeVisible();
        await expect(app.product.title).not.toHaveText('');
        expect(await app.product.currentPrice()).toBe(
          await singlePrice(page, handle),
        );
        await expect(app.product.addToCartButton).toBeVisible();

        if (await app.product.isSoldOut()) {
          soldOut.push(handle);
        } else {
          await expect(app.product.addToCartButton).toBeEnabled();
          expect(await app.product.addToCartLabel()).toMatch(/^ADD TO CART\b/i);
        }
      });
    }

    await app.product.waitUntilSettled();

    if (soldOut.length) {
      test.info().annotations.push({
        type: 'sold-out',
        description: soldOut.join(', '),
      });
    }
  });

  test('EMB_PDP_POS_004 - a thumbnail changes the main image @sanity @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();

    await test.step('Tap View image 4', async () => {
      await app.product.thumbnail(4).click();
    });

    await test.step('Image 4 is the main image and its thumbnail is highlighted', async () => {
      await expect(app.product.slide(4)).toBeInViewport({ ratio: 0.9 });
      await expect(app.product.thumbnail(4)).toHaveAttribute(
        'aria-current',
        'true',
      );
      await expect(app.product.thumbnail(1)).toHaveAttribute(
        'aria-current',
        'false',
      );
    });
  });

  test('EMB_PDP_POS_009 - title block shows badge, name, notes, rating and tagline @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();

    // Each label stacks an aria-hidden copy of its text, so read it as a
    // screen reader would.
    const labels = await Promise.all(
      (await app.product.galleryLabels.all()).map(async (label) =>
        (await app.product.text(label)).toLowerCase(),
      ),
    );
    expect(
      brand.data.collection.badges.some((badge) =>
        labels.includes(badge.toLowerCase()),
      ),
      `gallery labels: ${labels.join(', ')}`,
    ).toBe(true);
    await expect(app.product.title).toHaveText(product.name);
    expect(await app.product.text(app.product.notes)).toBe(product.notes);
    await expectRating(
      app,
      await app.product.ratingSummary(),
      app.product.rating,
    );
    await expect(app.product.tagline).toBeVisible();
    expect(await app.product.text(app.product.tagline)).not.toBe('');
  });

  test('EMB_PDP_POS_010 - price block shows the price with no struck compare-at or badge @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();

    expect(await app.product.currentPrice()).toBe(UNIT_PRICE);
    await expect(app.product.comparePrice).toHaveCount(Number(SHOW_COMPARE_AT));
    await expect(app.product.discount).toHaveCount(Number(SHOW_COMPARE_AT));
  });

  test('EMB_PDP_POS_012 - quantity stepper counts up and down @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();
    expect(await app.product.quantity()).toBe(1);

    await test.step('+ twice', async () => {
      await app.product.setQuantity(3);
      expect(await app.product.quantity()).toBe(3);
    });

    await test.step('− once', async () => {
      await app.product.reduceQuantity();
      expect(await app.product.quantity()).toBe(2);
    });
  });

  test('EMB_PDP_POS_014 - ADD TO CART label shows price × quantity @sanity', async ({
    page,
  }) => {
    await skipIfSoldOut(page, product.handle);
    const app = createPages(page);
    const quantity = 3;
    await app.product.open();
    await app.product.setQuantity(quantity);

    await expect
      .poll(() => app.product.addToCartLabel())
      .toMatch(
        new RegExp(
          `^ADD TO CART\\s*[-—]\\s*${escapeRegExp(brand.currencySymbol)}${(UNIT_PRICE * quantity).toFixed(2)}$`,
          'i',
        ),
      );
  });

  test('EMB_PDP_POS_015 - ADD TO CART adds the quantity and opens the drawer @smoke', async ({
    page,
  }) => {
    await skipIfSoldOut(page, product.handle);
    const app = createPages(page);
    const quantity = 2;
    await app.product.open();

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step(`Set quantity to ${quantity} and ADD TO CART`, async () => {
      await app.product.setQuantity(quantity);
      await app.product.addToCart();
      await app.cartDrawer.waitUntilOpen();
    });

    await test.step(`The drawer holds ${product.name} × ${quantity} at the expected total`, async () => {
      await expect(app.cartDrawer.lines).toHaveCount(1);
      expect(await app.cartDrawer.lineName(0)).toBe(product.name);
      expect(await app.cartDrawer.lineQuantity(0)).toBe(quantity);
      expect(
        near(
          await app.cartDrawer.totalValue(),
          expectedTotal([{ kind: 'single', quantity }]),
        ),
      ).toBe(true);
    });
  });

  test('EMB_PDP_POS_017 - floating bag button adds the product @sanity @mobile-only', async ({
    page,
  }) => {
    await skipIfSoldOut(page, product.handle);
    const app = createPages(page);
    await app.product.open();

    await test.step('Scroll down and tap the floating bag', async () => {
      await page.evaluate(() => window.scrollBy(0, 1_500));
      await expect(app.product.addToCartButton).toBeInViewport();
      await app.product.addToCart();
      await app.cartDrawer.waitUntilOpen();
    });

    await test.step(`The drawer holds ${product.name}`, async () => {
      await expect(app.cartDrawer.lines).toHaveCount(1);
      expect(await app.cartDrawer.lineName(0)).toBe(product.name);
    });
  });

  test('EMB_PDP_POS_020 - "Best Scents That Pair Together" shows the combo and its saving @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();
    await expect(async () => {
      await app.product.combo.scrollIntoViewIfNeeded({ timeout: 2_000 });
    }).toPass();

    let separately = 0;

    for (const item of combo.items) {
      separately += await singlePrice(page, item);
    }

    expect(await app.product.comboItemNames()).toEqual(combo.items);
    expect(await app.product.comboPriceValue()).toBe(COMBO);
    expect(await app.product.comboComparePriceValue()).toBeCloseTo(
      separately,
      2,
    );
    expect(await app.product.comboSavingPercent()).toBe(
      Math.round(((separately - COMBO) / separately) * 100),
    );

    if (await app.product.comboAddButton.isDisabled()) {
      test.info().annotations.push({
        type: 'out-of-stock',
        description: `${combo.name} – "${combo.addLabel}" label not checked`,
      });
    } else {
      await expect(app.product.comboAddButton).toHaveText(combo.addLabel);
    }
  });

  test('EMB_PDP_POS_021 - Add Combo adds the combo line @smoke', async ({
    page,
  }) => {
    await skipIfSoldOut(page, 'combo');
    const app = createPages(page);
    await app.product.open();

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step('Tap Add Combo', async () => {
      await app.product.addCombo();
      await app.cartDrawer.waitUntilOpen();
    });

    await test.step(`The drawer holds ${combo.name} at the combo price`, async () => {
      await expect(app.cartDrawer.lines).toHaveCount(1);
      expect(await app.cartDrawer.lineName(0)).toBe(combo.name);
      await expect(app.cartDrawer.line(0)).toContainText(combo.contents);
      expect(await app.cartDrawer.linePrice(0)).toBe(COMBO);
    });
  });

  test('EMB_PDP_POS_024 - accordions expand and collapse @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();

    expect(await app.product.accordionTitles()).toEqual(pdp.accordions);

    for (const title of pdp.accordions) {
      await test.step(title, async () => {
        const toggle = app.product.accordion(title);
        const panel = await app.product.accordionPanel(title);
        const wasOpen = (await toggle.getAttribute('aria-expanded')) === 'true';

        for (const open of [!wasOpen, wasOpen]) {
          await toggle.click();
          await expect(toggle).toHaveAttribute('aria-expanded', String(open));
          await expect(panel).toHaveAttribute('aria-hidden', String(!open));

          if (open) {
            await expect(panel).toBeVisible();
          } else {
            await expect(panel).toBeHidden();
          }
        }
      });
    }
  });

  test('EMB_PDP_POS_025 - rating link scrolls to the reviews @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();
    await expect(app.product.reviews).not.toBeInViewport();

    await app.product.rating.click();
    await expect(app.product.reviews).toBeInViewport();
  });

  test('EMB_PDP_POS_026 - top rating matches the Customer Reviews summary @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();

    const top = await app.product.ratingSummary();
    await app.product.reviews.scrollIntoViewIfNeeded();
    const summary = await app.product.reviewsSummary();

    await expectRating(app, top, app.product.rating);
    await expectRating(app, summary, app.product.reviewsRating);
    expect(top).toEqual(summary);
  });

  test('EMB_PDP_POS_041 - swiping the main image left shows the next image @sanity @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();
    await expect(app.product.slide(1)).toBeInViewport({ ratio: 0.9 });

    await app.product.swipeGallery('left');

    await expect(app.product.slide(2)).toBeInViewport({ ratio: 0.9 });
    await expect(app.product.slide(1)).not.toBeInViewport();
  });

  test('EMB_PDP_POS_042 - swiping left then right shows the previous image again @sanity @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.product.open();

    await test.step('Swipe left', async () => {
      await app.product.swipeGallery('left');
      await expect(app.product.slide(2)).toBeInViewport({ ratio: 0.9 });
    });

    await test.step('Swipe right', async () => {
      await app.product.swipeGallery('right');
      await expect(app.product.slide(1)).toBeInViewport({ ratio: 0.9 });
      await expect(app.product.slide(2)).not.toBeInViewport();
    });
  });

  test('EMB_PDP_POS_046 - at 1440px the mouse wheel over Recommended For You scrolls the page, not the row @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.product.open();
    const row = app.product.recommendationsRow;
    await row.scrollIntoViewIfNeeded();
    expect(await app.product.rowOffset(row)).toBe(0);
    const pageOffset = await settledScrollY(page);

    await row.hover();
    await page.mouse.wheel(0, 300);

    await expect.poll(() => settledScrollY(page)).toBeGreaterThan(pageOffset);
    expect(await app.product.rowOffset(row)).toBe(0);
  });

  test('EMB_PDP_NEG_033 - Recommended For You shows named, priced cards that open a live product page @sanity', async ({
    page,
  }) => {
    test.slow();
    const app = createPages(page);
    const problems: string[] = [];
    const linked = new Set<string>();

    for (const handle of pdp.handles) {
      await test.step(handle, async () => {
        await app.product.open(handle);
        const cards = await app.product.recommendedProducts();
        expect(cards.length, handle).toBeGreaterThan(0);

        for (const { name, price, href } of cards) {
          if (!name || !(price > 0) || !/^\/products\/[^/?]+/.test(href)) {
            problems.push(`${handle}: "${name}" ${price} ${href}`);
          }

          linked.add(href.split('?')[0]);
        }
      });
    }

    await app.product.waitUntilSettled();

    await test.step(`All ${linked.size} linked product pages answer with HTTP 200`, async () => {
      for (const href of linked) {
        await expect
          .poll(
            async () =>
              (
                await page.request.get(new URL(href, brand.baseUrl).toString())
              ).status(),
            { message: href },
          )
          .toBe(200);
      }
    });

    expect(problems).toEqual([]);
  });

  test('EMB_PDP_E2E_038 - PDP > qty 2 > cart > checkout @e2e', async ({
    page,
  }) => {
    await skipIfSoldOut(page, product.handle);
    const app = createPages(page);
    const quantity = 2;
    const total = expectedTotal([{ kind: 'single', quantity }]);
    await app.product.open();

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step(`Set quantity to ${quantity} and ADD TO CART`, async () => {
      await app.product.setQuantity(quantity);
      await app.product.addToCart();
      await app.cartDrawer.waitUntilOpen();
      expect(near(await app.cartDrawer.totalValue(), total)).toBe(true);
    });

    await test.step('Tap CHECKOUT', async () => {
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step('Checkout shows the multi-buy discount and the expected total', async () => {
      await expect(app.checkout.lineItem(product.name)).toBeVisible();
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      expect(near(await app.checkout.payableAmount(), total)).toBe(true);
    });
  });

  test('EMB_PDP_E2E_039 - Add Combo > checkout @e2e', async ({ page }) => {
    await skipIfSoldOut(page, 'combo');
    const app = createPages(page);
    const total = expectedTotal([{ kind: 'combo', quantity: 1 }]);
    await app.product.open();

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step('Tap Add Combo', async () => {
      await app.product.addCombo();
      await app.cartDrawer.waitUntilOpen();
      expect(near(await app.cartDrawer.totalValue(), total)).toBe(true);
    });

    await test.step('Tap CHECKOUT', async () => {
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step('Checkout charges the combo price with no multi-buy discount', async () => {
      await expect(app.checkout.lineItem(combo.name)).toBeVisible();
      expect(near(await app.checkout.payableAmount(), total)).toBe(true);
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toHaveCount(0);
    });
  });

  test('EMB_PDP_E2E_040 - content sweep finds no new gap on any PDP @e2e', async ({
    page,
  }) => {
    test.slow();
    const app = createPages(page);
    const rows: string[] = [];
    const newGaps: string[] = [];

    for (const handle of pdp.handles) {
      await test.step(handle, async () => {
        const { name, cells } = await contentRow(app, page, handle);
        rows.push(
          `| ${name || handle} | ${SECTIONS.map((section) => cells[section]).join(' | ')} |`,
        );

        for (const section of SECTIONS) {
          if (isGap(cells[section]) && !isAcceptedGap(handle, section)) {
            newGaps.push(`${handle}: ${section} (${cells[section]})`);
          }
        }
      });
    }

    await app.product.waitUntilSettled();
    await test.info().attach('PDP content table', {
      body: [
        `| Product | ${SECTIONS.join(' | ')} |`,
        `|${' --- |'.repeat(SECTIONS.length + 1)}`,
        ...rows,
      ].join('\n'),
      contentType: 'text/markdown',
    });

    expect(newGaps).toEqual([]);
  });
});
