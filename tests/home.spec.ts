/**
 * Home suite — automates the EMB_HOME rows of the QA sheet.
 * 29 test cases: EMB_HOME_POS_001, 004, 006, 013, 015, 018, 027, 028,
 * 030, 031, 034, 035, 037, 038, 041, 045, 046, 048, 055, 056, 061, 062,
 * 063, 065, EMB_HOME_NEG_051, 052 and EMB_HOME_E2E_025, 026, 067.
 * EMB_HOME_UI_049 and UI_060 are manual.
 *
 * POS_037, 038, 041, 055 and 056 run at 1440px on desktop only; POS_048,
 * 062, 063 and 065 run on the mobile projects only.
 *
 * Prices are held to utils/pricing.ts. Marketing copy is only required to
 * be present, never to match a wording.
 *
 * The journeys stop on Shopify's checkout page: nothing is entered there
 * and no order is placed.
 *
 *   npx playwright test tests/home.spec.ts --project=desktop-chrome
 */
import { APIRequestContext, Locator, Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import {
  JOURNAL_ISSUE,
  expect,
  knownIssue,
  singlePrice,
  skipAsSoldOut,
  test,
} from '../src/fixtures';
import {
  App,
  ProductCard,
  createPages,
  loadStatus,
  settledScrollY,
} from '../src/pages';
import {
  MULTI_BUY,
  SHOW_COMPARE_AT,
  TOLERANCE,
  singlesTotal,
} from '../utils/pricing';

const home = brand.data.home;
const base = new URL(brand.baseUrl);
const SINGLES = new Set(brand.data.pdp.handles);
const [ROUGE_CLUB, MAKE_AN_IMPACT] = home.removedSections;

const DESKTOP = { width: 1440, height: 900 };
const MOBILE_WIDTHS = [375, 390];

/** Requests in flight at once against the live store. */
const CONCURRENCY = 3;

type Classified = { internal: string[]; external: string[] };

/** Splits hrefs into deduplicated internal URLs and raw external hrefs. */
function classify(hrefs: string[]): Classified {
  const internal = new Set<string>();
  const external = new Set<string>();

  for (const href of hrefs) {
    if (!href || href.startsWith('#')) {
      continue;
    }

    const url = new URL(href, base);

    if (url.protocol.startsWith('http') && url.host === base.host) {
      url.hash = '';
      internal.add(url.toString());
    } else {
      external.add(href);
    }
  }

  return { internal: [...internal], external: [...external] };
}

const isAccount = (url: string): boolean =>
  new URL(url).pathname.startsWith(brand.paths.account);

const near = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= TOLERANCE + 1e-9;

/** Runs `work` over `items` with at most CONCURRENCY in flight. */
async function inBatches<T, R>(
  items: T[],
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = [];

  for (let start = 0; start < items.length; start += CONCURRENCY) {
    results.push(
      ...(await Promise.all(items.slice(start, start + CONCURRENCY).map(work))),
    );
  }

  return results;
}

/** GET with retries: the storefront intermittently resets bare requests. */
async function fetchPage(
  request: APIRequestContext,
  url: string,
  options: { maxRedirects?: number } = {},
) {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await request.get(url, { timeout: 45_000, ...options });
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError;
}

/** No struck compare-at price and no % badge, unless SHOW_COMPARE_AT says so. */
async function expectCompareAtAsConfigured(card: ProductCard): Promise<void> {
  await expect(card.comparePrice).toHaveCount(Number(SHOW_COMPARE_AT));
  await expect(card.discount).toHaveCount(Number(SHOW_COMPARE_AT));
}

async function handlesOf(cards: ProductCard[]): Promise<string[]> {
  return Promise.all(cards.map((card) => card.handleText()));
}

/** The first card in `scope` that is a single in stock, other than `except`. */
async function firstAddableSingle(
  app: App,
  scope: Locator,
  except: string[] = [],
): Promise<ProductCard> {
  const soldOut: string[] = [];

  for (const card of await app.collection.cardsIn(scope)) {
    const handle = await card.handleText();

    if (SINGLES.has(handle) && !except.includes(handle)) {
      if (!(await card.isSoldOut())) {
        return card;
      }

      soldOut.push(handle);
    }
  }

  if (soldOut.length) {
    skipAsSoldOut(soldOut.join(', '));
  }

  throw new Error('No single perfume is offered');
}

/**
 * Wheels down until the header hides. A scroll made before the header's
 * scroll listener is bound moves the page but leaves the header showing,
 * so the gesture is repeated rather than the check relaxed.
 */
async function scrollUntilHeaderHides(app: App, page: Page): Promise<void> {
  await expect(async () => {
    await page.mouse.wheel(0, 400);
    await expect(app.header.root).not.toBeInViewport({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

/** Parts of a card drawn outside the card or the viewport, or cut short by their own box. */
async function clippedNow(card: ProductCard): Promise<string[]> {
  const root = await card.root.elementHandle();
  const clipped: string[] = [];

  for (const [part, locator] of [
    ['name', card.name],
    ['notes', card.variant],
    ['price', card.price],
    ['CTA', card.addButton],
  ] as const) {
    const fits = await locator.evaluate((element, cardRoot) => {
      const box = element.getBoundingClientRect();
      const cardBox = (cardRoot as Element).getBoundingClientRect();

      return (
        box.width > 0 &&
        box.left >= cardBox.left - 1 &&
        box.right <= cardBox.right + 1 &&
        box.left >= -1 &&
        box.right <= window.innerWidth + 1 &&
        element.scrollWidth <= element.clientWidth + 1
      );
    }, root);

    if (!fits) {
      clipped.push(`${await card.nameText()}: ${part}`);
    }
  }

  return clipped;
}

/**
 * Clipped parts of a card once its copy has settled: copy animates in as
 * it scrolls into view.
 */
async function clippedParts(card: ProductCard): Promise<string[]> {
  await card.root.scrollIntoViewIfNeeded();
  let clipped: string[] = [];

  await expect
    .poll(async () => (clipped = await clippedNow(card)), { timeout: 3_000 })
    .toEqual([])
    .catch(() => undefined);

  return clipped;
}

test.describe(`${brand.name} home page`, () => {
  test('EMB_HOME_POS_001 - home page loads all sections in order @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    await test.step('Scroll to the bottom so lazy sections render', async () => {
      await app.home.scrollThroughPage();
    });

    await test.step('Every section is present and not empty', async () => {
      for (const name of home.sectionOrder) {
        const section = app.home.section(name);
        await expect(section, `${name} section`).toBeVisible();
        expect((await section.boundingBox())?.height ?? 0).toBeGreaterThan(0);

        // The hero is artwork only; every other section carries copy.
        if (name !== 'hero') {
          expect((await section.innerText()).trim()).not.toBe('');
        }
      }
    });

    await test.step('Sections appear top to bottom in the expected order', async () => {
      const positions = await app.home.sectionPositions(home.sectionOrder);
      expect(positions).toEqual(home.sectionOrder.map((_, index) => index));
    });
  });

  test('EMB_HOME_POS_004 - hero image loads with alt text @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    await test.step('Hero image is shown and has loaded', async () => {
      await expect(app.home.hero).toBeVisible();
      await expect(app.home.heroImage).toBeVisible();
      await expect.poll(() => app.home.heroImageLoaded()).toBe(true);
    });

    await test.step('Hero image has alt text', async () => {
      // The hero renders no text over the artwork, by design.
      expect(
        (await app.home.heroImage.getAttribute('alt'))?.trim(),
      ).toBeTruthy();
    });
  });

  test('EMB_HOME_POS_006 - Bestsellers shows its heading, View more and a scrolling row of cards @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.bestsellers.scrollIntoViewIfNeeded();

    await test.step('Heading and View more link are shown', async () => {
      await expect(app.home.bestsellers).toContainText(
        home.sections.bestsellers,
      );
      await expect(app.home.bestsellersViewMore).toBeVisible();
      expect(await app.home.text(app.home.bestsellersViewMore)).toMatch(
        new RegExp(`^${home.viewMoreLabel}$`, 'i'),
      );
    });

    const cards = await app.home.cardsIn(app.home.bestsellers);

    await test.step(`More than ${home.cardsInView} cards, in a row that scrolls`, async () => {
      expect(cards.length).toBeGreaterThan(home.cardsInView);
      expect(
        await app.home.rowMaxOffset(app.home.row(app.home.bestsellers)),
      ).toBeGreaterThan(0);
    });

    const blankImages: string[] = [];

    for (const [index, card] of cards.entries()) {
      await test.step(`Card ${index + 1} carries every element at the configured price`, async () => {
        const name = await card.nameText();

        if (
          !(await card.image
            // Once one tile is blank the rest are judged quickly.
            .waitFor({
              state: 'visible',
              timeout: blankImages.length ? 2_000 : 15_000,
            })
            .then(
              () => true,
              () => false,
            ))
        ) {
          blankImages.push(name);
        }

        expect(name).not.toBe('');
        expect(await card.priceValue(), name).toBe(
          await singlePrice(page, await card.handleText()),
        );
        await expectCompareAtAsConfigured(card);
        await expect(card.addButton).toBeVisible();
        expect(await card.addButtonText()).toMatch(
          new RegExp(home.addToCartLabel, 'i'),
        );
      });
    }

    // Known issue: Bestsellers images intermittently never render.
    if (blankImages.length) {
      await test.step(`Known issue: no image on ${blankImages.join(', ')}`, async () => {
        knownIssue(
          'Home Bestsellers product images intermittently do not render (blank tiles)',
          'TBD',
        );
        expect(blankImages).toEqual([]);
      });
    }
  });

  test('EMB_HOME_POS_013 - Women, Men and Unisex tiles open their collections @sanity', async ({
    page,
  }) => {
    const app = createPages(page);

    for (const tile of home.categoryTiles) {
      await test.step(`Tap ${tile.label}`, async () => {
        await app.home.open();
        await app.home.shopByCategory.scrollIntoViewIfNeeded();
        await app.home.categoryTile(tile.label).click();
        await app.collection.waitForPath(new RegExp(`${tile.path}$`));
      });

      await test.step(`The ${tile.label} collection opens with products`, async () => {
        await expect
          .poll(() => app.collection.text(app.collection.activeCategory))
          .toMatch(new RegExp(`^\\s*${tile.label}\\s*$`, 'i'));
        await expect(app.collection.productCards.first()).toBeVisible();
      });

      await test.step(`${tile.path} answers with HTTP 200`, async () => {
        const status = await loadStatus(
          page,
          new URL(tile.path, brand.baseUrl).toString(),
        );
        expect(status).toBe(200);
      });
    }
  });

  test('EMB_HOME_POS_015 - home Shop All section lists live products @sanity', async ({
    page,
  }) => {
    // Bundles such as The Sovereign Duo are allowed here (decision B).
    const app = createPages(page);
    await app.home.open();
    await app.home.shopAll.scrollIntoViewIfNeeded();

    const cards = await app.home.cardsIn(app.home.shopAll);
    expect(cards.length).toBeGreaterThan(0);
    const listed: { name: string; handle: string }[] = [];

    for (const card of cards) {
      const name = await card.nameText();
      const handle = await card.handleText();
      expect(name, 'card name').not.toBe('');
      expect(handle, `${name} links to a product`).not.toBe('');
      expect(await card.priceValue(), name).toBe(
        await singlePrice(page, handle),
      );
      listed.push({ name, handle });
    }

    for (const { name, handle } of listed) {
      await test.step(`${name} opens its product page`, async () => {
        expect(
          await loadStatus(
            page,
            new URL(`/products/${handle}`, brand.baseUrl).toString(),
          ),
        ).toBe(200);
        await expect(app.product.title).toHaveText(name, { ignoreCase: true });
      });
    }
  });

  test('EMB_HOME_POS_018 - Read More opens the journal article @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    if (!(await app.home.hasJournalReadMore())) {
      knownIssue(JOURNAL_ISSUE, 'TBD');
    }

    const href = await app.home.journalReadMore.getAttribute('href');
    expect(href).toMatch(/^\/blogs\/news\/[^/]+$/);

    await test.step('Tap Read More', async () => {
      await app.home.journalReadMore.click();
      await app.article.waitForPath(new RegExp(`${href}$`));
    });

    await test.step('The article opens with a title, a date and a body', async () => {
      await expect(app.article.title).toBeVisible();
      expect((await app.article.title.innerText()).trim()).not.toBe('');
      await expect(app.article.date).toBeVisible();
      await expect(app.article.date).toHaveAttribute(
        'datetime',
        /\d{4}-\d{2}-\d{2}/,
      );
      expect((await app.article.body.allInnerTexts()).join('').trim()).not.toBe(
        '',
      );
    });
  });

  test('EMB_HOME_E2E_025 - Home > Bestseller > PDP > qty 2 > checkout @e2e', async ({
    page,
  }) => {
    const app = createPages(page);
    const quantity = 2;

    await app.home.open();

    await test.step('Cart starts empty', async () => {
      // A fresh browser context carries no cart.
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await app.home.bestsellers.scrollIntoViewIfNeeded();
    const card = await app.home.firstAddableCard(app.home.bestsellers);
    const name = await card.nameText();
    const handle = await card.handleText();
    const price = await singlePrice(page, handle);
    const total = singlesTotal({ price, quantity });

    await test.step(`The ${name} card shows its own price`, async () => {
      expect(await card.priceValue()).toBe(price);
    });

    await test.step(`Tap ${name}`, async () => {
      await card.open();
      await app.product.waitForPath(new RegExp(`/products/${handle}`));
    });

    await test.step('Product page shows the same product and price', async () => {
      await expect(app.product.title).toHaveText(name);
      expect(await app.product.currentPrice()).toBe(price);
      await expect(app.product.comparePrice).toHaveCount(
        Number(SHOW_COMPARE_AT),
      );
      await expect(app.product.discount).toHaveCount(Number(SHOW_COMPARE_AT));
    });

    await test.step(`Set quantity to ${quantity} and ADD TO CART`, async () => {
      await app.product.setQuantity(quantity);
      await app.product.addToCart();
      await app.cartDrawer.waitUntilOpen();
    });

    await test.step(`Cart holds ${quantity} × ${name} at ${total}`, async () => {
      await expect(app.cartDrawer.lines).toHaveCount(1);
      expect(await app.cartDrawer.lineName(0)).toBe(name);
      expect(await app.cartDrawer.lineQuantity(0)).toBe(quantity);
      await expect
        .poll(() => app.cartDrawer.totalValue())
        .toBeCloseTo(total, 2);
    });

    await test.step('Tap CHECKOUT', async () => {
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step(`Checkout applies "${MULTI_BUY.label}" and charges ${total}`, async () => {
      await expect(app.checkout.lineItem(name)).toBeVisible();
      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      await expect
        .poll(() => app.checkout.discountAmount(MULTI_BUY.label))
        .toBeGreaterThan(0);
      await expect
        .poll(async () => near(await app.checkout.payableAmount(), total))
        .toBe(true);
    });
  });

  test('EMB_HOME_E2E_026 - every home link or button opens a live page @e2e', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.scrollThroughPage();

    const { internal, external } = classify(await app.home.linkHrefs());

    await test.step('External links point only at the approved destinations', async () => {
      expect(
        external.filter((href) => !home.externalLinks.includes(href)),
      ).toEqual([]);
    });

    await test.step(`All ${internal.length} internal links answer with HTTP 200`, async () => {
      const failures = (
        await inBatches(internal, async (url) => {
          if (isAccount(url)) {
            // Account pages hand off to Shopify's hosted sign-in.
            const response = await fetchPage(page.request, url, {
              maxRedirects: 0,
            });
            const location = response.headers()['location'] ?? '';
            const signIn =
              response.status() >= 300 &&
              response.status() < 400 &&
              home.signInHost.test(new URL(location, url).host);

            return signIn ? null : `${url} -> ${response.status()} ${location}`;
          }

          const response = await fetchPage(page.request, url);
          return response.status() === 200
            ? null
            : `${url} -> ${response.status()}`;
        })
      ).filter(Boolean);

      expect(failures).toEqual([]);
    });
  });

  test(`EMB_HOME_POS_027 - the Shop All heading reads "${home.sections.shopAll}" @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.shopAll.scrollIntoViewIfNeeded();

    const heading = await app.home.text(app.home.shopAllHeading);
    expect(heading).toBe(home.sections.shopAll);
    expect(heading).not.toMatch(/products?/i);
  });

  test('EMB_HOME_POS_028 - "Shop All Products" appears nowhere; home and menu read "Shop All" @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.scrollThroughPage();

    await test.step('Home page and footer', async () => {
      expect(await app.home.visibleText()).not.toMatch(home.oldShopAllLabel);
      expect(await app.home.footer.innerText()).not.toMatch(
        home.oldShopAllLabel,
      );
      expect(await app.home.text(app.home.shopAllHeading)).toBe(
        home.sections.shopAll,
      );
    });

    await test.step('Menu', async () => {
      const link = await app.header.categoryLink(home.sections.shopAll);
      await expect(link).toBeVisible();
      expect(await app.home.text(link)).toBe(home.sections.shopAll);
      expect(await app.home.visibleText()).not.toMatch(home.oldShopAllLabel);

      if (await app.header.isMenuOpen()) {
        await app.header.closeMenu();
      }
    });

    await test.step(brand.paths.allProducts, async () => {
      await app.collection.open(brand.paths.allProducts);
      await expect(app.collection.title).toBeAttached();
      expect(await app.collection.text(app.collection.title)).toMatch(
        new RegExp(`^${home.sections.shopAll}$`, 'i'),
      );
      expect(await app.home.visibleText()).not.toMatch(home.oldShopAllLabel);
      await app.collection.waitUntilSettled();
    });
  });

  test('EMB_HOME_POS_030 - Shop All shows a View more link @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.shopAll.scrollIntoViewIfNeeded();

    await expect(app.home.shopAllViewMore).toBeVisible();
    expect(await app.home.text(app.home.shopAllViewMore)).toMatch(
      new RegExp(`^${home.viewMoreLabel}$`, 'i'),
    );
  });

  test(`EMB_HOME_POS_031 - Shop All View more opens ${brand.paths.allProducts} with its products @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.shopAll.scrollIntoViewIfNeeded();

    await test.step('Tap View more', async () => {
      await app.home.shopAllViewMore.click();
      await expect(page).toHaveURL(
        new RegExp(`${brand.paths.allProducts}(\\?|$)`),
      );
    });

    await test.step('The listing shows its products', async () => {
      await expect(app.collection.productCards.first()).toBeVisible();
      await app.collection.waitUntilSettled();
    });
  });

  test('EMB_HOME_POS_034 - Bestsellers shows a View more link @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.bestsellers.scrollIntoViewIfNeeded();

    await expect(app.home.bestsellersViewMore).toBeVisible();
    expect(await app.home.text(app.home.bestsellersViewMore)).toMatch(
      new RegExp(`^${home.viewMoreLabel}$`, 'i'),
    );
  });

  test(`EMB_HOME_POS_035 - Bestsellers View more opens ${brand.paths.bestsellers} with the home bestsellers @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.bestsellers.scrollIntoViewIfNeeded();
    const bestsellers = await handlesOf(
      await app.home.cardsIn(app.home.bestsellers),
    );

    await test.step('Tap View more', async () => {
      await app.home.bestsellersViewMore.click();
      await app.collection.waitForPath(
        new RegExp(`${brand.paths.bestsellers}$`),
      );
    });

    // Bundles are allowed here as on the home Shop All row (decision B).
    await test.step('The listing holds the home Bestsellers, each at its own price', async () => {
      await app.collection.loadAllProducts();
      const handles = await app.collection.handles();
      expect(bestsellers.filter((handle) => !handles.includes(handle))).toEqual(
        [],
      );

      for (const card of await app.collection.cardsIn(page.locator('main'))) {
        const name = await card.nameText();
        expect(name, 'card name').not.toBe('');
        expect(await card.priceValue(), name).toBe(
          await singlePrice(page, await card.handleText()),
        );
      }
    });
  });

  for (const [id, key] of [
    ['POS_037', 'bestsellers'],
    ['POS_038', 'shopAll'],
  ] as const) {
    test(`EMB_HOME_${id} - at 1440px every ${home.sections[key]} product can be scrolled into view @regression @desktop-only`, async ({
      page,
    }) => {
      await page.setViewportSize(DESKTOP);
      const app = createPages(page);
      await app.home.open();
      const section = app.home.section(key);
      await section.scrollIntoViewIfNeeded();
      const all = await handlesOf(await app.home.cardsIn(section));

      expect(all.length).toBeGreaterThan(home.cardsInView);
      expect((await app.home.reachableHandles(section)).sort()).toEqual(
        all.sort(),
      );
    });
  }

  test('EMB_HOME_POS_041 - at 1440px the mouse wheel over Bestsellers does not scroll the row @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.home.open();
    const row = app.home.row(app.home.bestsellers);
    await row.scrollIntoViewIfNeeded();
    await row.hover();
    expect(await app.home.rowOffset(row)).toBe(0);

    await page.mouse.wheel(0, 300);
    await settledScrollY(page);

    expect(await app.home.rowOffset(row)).toBe(0);
  });

  test('EMB_HOME_POS_045 - seasonal collection names match the PDP, PLP and cart exactly @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.summerCollection.scrollIntoViewIfNeeded();

    const products: { handle: string; name: string }[] = [];

    for (const slide of await app.home.summerSlides.all()) {
      products.push({
        handle: await app.home.summerHandle(slide),
        name: await app.home.summerName(slide),
      });
    }

    expect(products.length).toBeGreaterThan(0);

    await test.step('PLP card names', async () => {
      await app.collection.open(brand.paths.allProducts);
      await app.collection.loadAllProducts();
      const cards = await app.collection.cardsIn(page.locator('main'));
      const handles = await handlesOf(cards);

      for (const { handle, name } of products) {
        const card = cards[handles.indexOf(handle)];
        expect(card, `${name} is listed`).toBeDefined();
        expect(await card.nameText()).toBe(name);
      }
    });

    for (const { handle, name } of products) {
      await test.step(`${name}: PDP title and cart line`, async () => {
        await app.product.open(handle);
        await expect(app.product.title).toHaveText(name);
        await expect(app.product.addToCartButton).toBeVisible();

        // A sold-out product cannot reach the cart; its PDP and PLP
        // names are still checked.
        if (await app.product.addToCartButton.isDisabled()) {
          test.info().annotations.push({
            type: 'out-of-stock',
            description: `${name} – cart line not checked`,
          });
          return;
        }

        await app.product.addToCart();
        await app.cartDrawer.waitUntilOpen();
        await expect.poll(() => app.cartDrawer.lineNames()).toContain(name);
        // The open drawer holds a history entry that would pull the next
        // navigation back to this page on WebKit.
        await app.cartDrawer.close();
      });
    }
  });

  test('EMB_HOME_POS_046 - a seasonal collection image opens its product page @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.summerCollection.scrollIntoViewIfNeeded();

    const slide = app.home.summerSlides.first();
    const handle = await app.home.summerHandle(slide);

    await app.home.summerImageLink(slide).click();
    await expect(page).toHaveURL(new RegExp(`/products/${handle}`));
  });

  test('EMB_HOME_POS_048 - swiping the seasonal collection pages the images @regression @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.summerCollection.scrollIntoViewIfNeeded();
    const row = app.home.row(app.home.summerCollection);
    const width = (await row.boundingBox())?.width ?? 0;
    const slides = app.home.summerSlides;

    await test.step('Previous and next controls are shown', async () => {
      expect(await slides.count()).toBeGreaterThan(1);
      await expect(app.home.summerNext).toBeVisible();
      await expect(app.home.summerPrevious).toBeVisible();
      await expect(slides.nth(0)).toBeInViewport({ ratio: 0.9 });
    });

    await test.step('Swipe left: the next image is shown', async () => {
      await app.home.scrollRow(row, width);
      await expect(slides.nth(1)).toBeInViewport({ ratio: 0.9 });
    });

    await test.step('Swipe right: the previous image is shown', async () => {
      await app.home.scrollRow(row, -width);
      await expect(slides.nth(0)).toBeInViewport({ ratio: 0.9 });
    });
  });

  for (const [id, name] of [
    ['NEG_051', ROUGE_CLUB],
    ['NEG_052', MAKE_AN_IMPACT],
  ] as const) {
    test(`EMB_HOME_${id} - the home page has no ${name} section @sanity`, async ({
      page,
    }) => {
      const app = createPages(page);
      await app.home.open();
      await app.home.scrollThroughPage();

      expect(await app.home.visibleText()).not.toMatch(new RegExp(name, 'i'));
    });
  }

  test('EMB_HOME_POS_055 - at 1440px scrolling down hides the header @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.home.open();
    await expect(app.header.root).toBeInViewport();

    await scrollUntilHeaderHides(app, page);
  });

  test('EMB_HOME_POS_056 - at 1440px scrolling back up a little shows the header again @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.home.open();

    await scrollUntilHeaderHides(app, page);
    // The page scrolls smoothly: a scroll up sent while it is still easing
    // down is swallowed by the downward run.
    const scrolledTo = await settledScrollY(page);

    await page.mouse.wheel(0, -100);
    await expect.poll(() => settledScrollY(page)).toBeLessThan(scrolledTo);
    await expect(app.header.root).toBeInViewport();
  });

  test('EMB_HOME_POS_061 - every home card price matches its PDP and the price list @regression', async ({
    page,
  }) => {
    test.slow();
    const app = createPages(page);
    await app.home.open();
    await app.home.scrollThroughPage();
    const prices = new Map<string, number>();

    await test.step('Bestsellers and Shop All cards', async () => {
      for (const card of await app.home.homeCards()) {
        const name = await card.nameText();
        expect(await card.priceValue(), name).toBe(
          await singlePrice(page, await card.handleText()),
        );
        await expectCompareAtAsConfigured(card);
        prices.set(await card.handleText(), await card.priceValue());
      }
    });

    await test.step('Seasonal collection cards', async () => {
      for (const slide of await app.home.summerSlides.all()) {
        const name = await app.home.summerName(slide);
        expect(await app.home.summerPrice(slide), name).toBe(
          await singlePrice(page, await app.home.summerHandle(slide)),
        );
        await expect(app.home.summerComparePrice(slide)).toHaveCount(
          Number(SHOW_COMPARE_AT),
        );
        prices.set(
          await app.home.summerHandle(slide),
          await app.home.summerPrice(slide),
        );
      }
    });

    for (const [handle, price] of prices) {
      await test.step(`${handle}: PDP shows ${price}`, async () => {
        await app.product.open(handle);
        expect(await app.product.currentPrice()).toBe(price);
        await expect(app.product.comparePrice).toHaveCount(
          Number(SHOW_COMPARE_AT),
        );
        await expect(app.product.discount).toHaveCount(Number(SHOW_COMPARE_AT));
      });
    }
  });

  for (const [id, key] of [
    ['POS_062', 'bestsellers'],
    ['POS_063', 'shopAll'],
  ] as const) {
    test(`EMB_HOME_${id} - ${home.sections[key]} cards show all their text at 375px and 390px @regression @mobile-only`, async ({
      page,
    }) => {
      const app = createPages(page);
      await page.setViewportSize({ width: MOBILE_WIDTHS[0], height: 844 });
      await app.home.open();

      for (const width of MOBILE_WIDTHS) {
        await test.step(`${width}px`, async () => {
          await page.setViewportSize({ width, height: 844 });
          const section = app.home.section(key);
          await section.scrollIntoViewIfNeeded();
          const clipped: string[] = [];

          for (const card of await app.home.cardsIn(section)) {
            clipped.push(...(await clippedParts(card)));
          }

          expect(clipped).toEqual([]);
        });
      }
    });
  }

  test('EMB_HOME_POS_065 - Shop By Category stops after its last tile @regression @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.shopByCategory.scrollIntoViewIfNeeded();
    const row = app.home.row(app.home.shopByCategory);
    const labels = home.categoryTiles.map((tile) => tile.label);
    const width = (await row.boundingBox())?.width ?? 0;

    await test.step('Swipe to the end', async () => {
      for (let swipe = 0; swipe < labels.length; swipe += 1) {
        await app.home.scrollRow(row, width);
      }

      expect(await app.home.rowOffset(row)).toBe(
        await app.home.rowMaxOffset(row),
      );
      await expect(
        app.home.categoryTile(labels[labels.length - 1]),
      ).toBeInViewport({
        ratio: 0.9,
      });
    });

    await test.step('One more swipe goes nowhere and no tile repeats', async () => {
      const offset = await app.home.rowOffset(row);
      expect(await app.home.scrollRow(row, width)).toBe(offset);
      expect(
        (await app.home.shopByCategory.locator('a').allInnerTexts()).map(
          (label) => label.trim(),
        ),
      ).toEqual(labels);
    });
  });

  test('EMB_HOME_E2E_067 - Bestsellers and Shop All View more each add a product; the cart takes the multi-buy @e2e', async ({
    page,
  }) => {
    const app = createPages(page);
    const added: string[] = [];

    await app.home.open();

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    await test.step('Bestsellers View more > open a product > ADD TO CART', async () => {
      await app.home.bestsellers.scrollIntoViewIfNeeded();
      await app.home.bestsellersViewMore.click();
      await app.collection.waitForPath(
        new RegExp(`${brand.paths.bestsellers}$`),
      );
      await expect(app.collection.productCards.first()).toBeVisible();
      const card = await firstAddableSingle(app, page.locator('main'));
      const handle = await card.handleText();
      await app.collection.cardByName(await card.nameText()).open();
      await app.product.waitForPath(new RegExp(`/products/${handle}`));
      added.push(handle);
      await app.product.addToCart();
      await app.cartDrawer.waitUntilOpen();
      await expect(app.cartDrawer.lines).toHaveCount(1);
      await app.cartDrawer.close();
    });

    await test.step('Back home > Shop All View more > ADD TO CART on another product', async () => {
      await app.home.open();
      await app.home.shopAll.scrollIntoViewIfNeeded();
      await app.home.shopAllViewMore.click();
      await app.collection.waitForPath(
        new RegExp(`${brand.paths.allProducts}$`),
      );
      await expect(app.collection.productCards.first()).toBeVisible();
      const card = await firstAddableSingle(app, page.locator('main'), added);
      added.push(await card.handleText());
      await app.collection.cardByName(await card.nameText()).addToCart();
      await app.cartDrawer.waitUntilOpen();
      await expect(app.cartDrawer.lines).toHaveCount(2);
    });

    const prices: { price: number }[] = [];

    for (const handle of added) {
      prices.push({ price: await singlePrice(page, handle) });
    }

    const total = singlesTotal(...prices);

    await test.step(`Cart holds both, with ${MULTI_BUY.percentOff}% off: ${total}`, async () => {
      await expect(app.cartDrawer.lines).toHaveCount(2);
      await expect(app.cartDrawer.rewardsLabel).toHaveText(
        brand.data.cart.rewardUnlocked,
      );
      await expect
        .poll(() => app.cartDrawer.totalValue())
        .toBeCloseTo(total, 2);
    });

    await app.collection.waitUntilSettled();
  });
});
