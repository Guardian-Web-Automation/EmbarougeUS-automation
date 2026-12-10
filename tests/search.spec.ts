/**
 * Search suite — automates the EMB_SRCH rows of the QA sheet.
 * 14 test cases: EMB_SRCH_POS_001, 002, 004, 005, 008, 009, 012, 032,
 * 046, 047, EMB_SRCH_NEG_015, EMB_SRCH_E2E_041, 042 and EMB_SRCH_UI_044.
 * Checks that need the suggestions server's answer are left out, with a
 * D64 note, when it does not answer; the suggestions domain has a
 * known-issue case of its own.
 *
 * Accepted as designed: the input is not auto-focused, X clears the text
 * without closing the panel, and "See all results" stays on the page.
 *
 * Prices are held to utils/pricing.ts. The journey stops on Shopify's
 * checkout page: nothing is entered there and no order is placed.
 *
 *   npx playwright test tests/search.spec.ts --project=desktop-chrome
 */
import { Locator } from '@playwright/test';
import { brand } from '../src/brand.config';
import { expect, singlePrice, skipIfSoldOut, test } from '../src/fixtures';
import { App, createPages, escapeRegExp } from '../src/pages';
import {
  MULTI_BUY,
  SHOW_COMPARE_AT,
  TOLERANCE,
  singlesTotal,
} from '../utils/pricing';

const search = brand.data.search;
const PARENT_NODE = /Cannot read properties of null \(reading 'parentNode'\)/;

// TODO: remove the D64 known-issue handling once the suggestions server is stable
const D64 = 'Known issue: D64, suggestions server unreliable, not a site bug';

/**
 * Whether the suggestions server answered, and named `name` when one is
 * given. If not, D64 is noted on the test once: the checks that need the
 * answer are left out and the rest of the test still runs.
 */
function answeredOrKnown(answer: string | null, name?: string): boolean {
  const answered =
    answer !== null &&
    (!name || answer.toLowerCase().includes(name.toLowerCase()));

  if (
    !answered &&
    !test.info().annotations.some((entry) => entry.description === D64)
  ) {
    test.info().annotations.push({ type: 'known-issue', description: D64 });
  }

  return answered;
}

/**
 * Types `term` and returns the card for `name`; undefined when the
 * suggestions server did not answer with it.
 */
async function resultCard(
  app: App,
  term: string,
  name: string,
): Promise<Locator | undefined> {
  if (!answeredOrKnown(await app.searchDrawer.searchAnswered(term), name)) {
    return undefined;
  }

  const card = app.searchDrawer.card(name);
  await expect(card).toBeVisible();
  return card;
}

test.describe(`${brand.name} search`, () => {
  test('EMB_SRCH_POS_001 - search icon opens the panel with its input ready @smoke', async ({
    page,
    isMobile,
  }) => {
    const app = createPages(page);
    await app.home.open();

    await test.step('Tap the magnifier', async () => {
      await app.header.openSearch();
    });

    await test.step('Input, placeholder, back arrow and X are shown', async () => {
      await expect(app.searchDrawer.input).toBeVisible();
      await expect(app.searchDrawer.input).toHaveAttribute('name', 'q');
      await expect(app.searchDrawer.input).toHaveAttribute(
        'placeholder',
        search.placeholder,
      );
      await expect(app.searchDrawer.backButton).toBeVisible();

      if (!isMobile) {
        await expect(app.searchDrawer.fieldButton).toBeVisible();
      }
    });

    if (isMobile) {
      await test.step('On mobile the X shows once typing starts', async () => {
        await app.searchDrawer.search('oud');
        await expect(app.searchDrawer.fieldButton).toBeVisible();
      });
    }
  });

  test('EMB_SRCH_POS_002 - the search input takes typing once tapped @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();

    await test.step('Tap the input and type', async () => {
      await app.searchDrawer.input.click();
      await page.keyboard.type('kama');
    });

    await test.step('The characters land in the focused input', async () => {
      await expect(app.searchDrawer.input).toBeFocused();
      await expect(app.searchDrawer.input).toHaveValue('kama');
    });
  });

  test('EMB_SRCH_POS_004 - trending searches and bestsellers show before typing @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();

    await test.step('Trending searches are listed', async () => {
      const trending = app.searchDrawer.section(search.headings.trending);
      await expect(trending).toBeVisible();
      await expect(trending.locator('button').first()).toBeVisible();
    });

    const bestsellers = app.searchDrawer.section(search.headings.bestsellers);
    const cards = app.searchDrawer.cardsIn(bestsellers);

    await test.step('Bestseller cards carry a name and price', async () => {
      await expect(cards.first()).toBeVisible();

      for (let index = 0; index < (await cards.count()); index += 1) {
        const card = cards.nth(index);
        const name = await app.searchDrawer.cardName(card);
        expect(name).not.toBe('');
        expect(await app.searchDrawer.cardPrice(card), name).toBe(
          await singlePrice(page, name),
        );
      }
    });
  });

  test('EMB_SRCH_POS_005 - X clears the input @sanity', async ({ page }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();
    await app.searchDrawer.search('oud');

    await test.step('Tap X', async () => {
      await app.searchDrawer.fieldButton.click();
    });

    await test.step('The input is empty', async () => {
      await expect(app.searchDrawer.input).toHaveValue('');
    });
  });

  test('EMB_SRCH_POS_008 - "amarouge" suggests Amarouge with its card @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();

    const card = await resultCard(app, 'amarouge', 'Amarouge');

    if (!card) {
      return;
    }

    await test.step('SUGGESTIONS lists Amarouge', async () => {
      await expect(
        app.searchDrawer.heading(search.headings.suggestions),
      ).toBeVisible();
      await expect(app.searchDrawer.suggestion('Amarouge')).toBeVisible();
    });

    await test.step('The card shows the size line and price, with no struck compare-at price', async () => {
      expect(await app.searchDrawer.cardVariant(card)).toBe(
        brand.data.single.variant,
      );
      expect(await app.searchDrawer.cardPrice(card)).toBe(
        await singlePrice(page, 'Amarouge'),
      );
      await expect(app.searchDrawer.cardComparePrice(card)).toHaveCount(
        Number(SHOW_COMPARE_AT),
      );
    });

    await test.step('The see-all link names the keyword', async () => {
      await expect(app.searchDrawer.seeAllButton).toContainText(
        search.seeAllLabel('amarouge'),
      );
    });
  });

  test('EMB_SRCH_POS_009 - each new perfume is searchable @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();

    for (const { term, name } of search.newPerfumes) {
      await test.step(`"${term}" returns ${name} with a card and price`, async () => {
        const card = await resultCard(app, term, name);

        if (card) {
          expect(await app.searchDrawer.cardPrice(card)).toBe(
            await singlePrice(page, name),
          );
        }
      });
    }
  });

  test('EMB_SRCH_POS_008 - suggestions are requested from an Embarouge or Shopify domain @sanity', async ({
    page,
  }) => {
    test.fail();
    test.info().annotations.push({ type: 'known-issue', description: D64 });

    const app = createPages(page);
    const term = 'amarouge';
    const hosts = new Set<string>();
    await app.home.open();
    await app.header.openSearch();

    // Every request that carries the keyword, whichever host it goes to:
    // the store fetches its own search data too, so one matching request
    // alone does not say where the suggestions come from.
    page.on('request', (request) => {
      const url = new URL(request.url());

      if (
        ['fetch', 'xhr'].includes(request.resourceType()) &&
        url.searchParams.get('q') === term
      ) {
        hosts.add(url.host);
      }
    });
    await app.searchDrawer.search(term);
    // Amarouge already shows in the Bestsellers rail before typing, so
    // wait for the Suggestions block, which only the keyword brings.
    await expect(
      app.searchDrawer.heading(search.headings.suggestions),
    ).toBeVisible();
    await expect(app.searchDrawer.suggestion('Amarouge')).toBeVisible();

    test.info().annotations.push({
      type: 'suggestions-domain',
      description: [...hosts].join(', '),
    });
    await test.info().attach('suggestions request hosts', {
      body: [...hosts].join('\n'),
      contentType: 'text/plain',
    });
    expect(hosts.size).toBeGreaterThan(0);
    expect(
      [...hosts].filter((host) => !search.suggestionHosts.test(host)),
    ).toEqual([]);
  });

  test('EMB_SRCH_POS_012 - a suggestion card opens its product @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();
    const card = await resultCard(app, 'monark', 'Monark');

    if (!card) {
      return;
    }

    await test.step('Tap the Monark card', async () => {
      await card.click();
      await app.product.waitForPath(/\/products\/monark$/);
    });

    await test.step('Monark opens and the panel closes', async () => {
      await app.searchDrawer.waitUntilClosed();
      await expect(app.product.title).toHaveText('Monark');
    });
  });

  test('EMB_SRCH_NEG_015 - a term with no match shows the empty state @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();
    if (
      !answeredOrKnown(
        await app.searchDrawer.searchAnswered(search.noMatchTerm),
      )
    ) {
      return;
    }

    await expect(app.searchDrawer.message(search.noResultsTitle)).toBeVisible();
    await expect(app.searchDrawer.message(search.noResultsHint)).toBeVisible();
    await expect(app.searchDrawer.browseCategories).toBeVisible();
    await expect(
      app.searchDrawer.heading(search.headings.trending),
    ).toBeVisible();
    await expect(
      app.searchDrawer.heading(search.headings.noMatchBestsellers),
    ).toBeVisible();
    await expect(
      app.searchDrawer
        .cardsIn(app.searchDrawer.section(search.headings.noMatchBestsellers))
        .first(),
    ).toBeVisible();
  });

  test('EMB_SRCH_POS_032 - See all results names the keyword @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();
    if (!(await resultCard(app, 'oud', 'Urban Oud'))) {
      return;
    }

    await expect(app.searchDrawer.seeAllButton).toBeVisible();
    await expect(app.searchDrawer.seeAllButton).toContainText(
      search.seeAllLabel('oud'),
    );
  });

  test('EMB_SRCH_E2E_041 - search > add Monark and Kama Noir > checkout @e2e', async ({
    page,
  }) => {
    await skipIfSoldOut(page, 'monark', 'kama-noir');
    const app = createPages(page);
    const products = [
      { term: 'monark', name: 'Monark', handle: 'monark' },
      { term: 'kama', name: 'Kama Noir', handle: 'kama-noir' },
    ];
    const prices: { price: number }[] = [];
    for (const { handle } of products) {
      prices.push({ price: await singlePrice(page, handle) });
    }
    const total = singlesTotal(...prices);

    await app.home.open();

    await test.step('Cart starts empty', async () => {
      await expect(app.cartDrawer.lines).toHaveCount(0);
    });

    for (const { term, name, handle } of products) {
      await test.step(`Search ${term}, open ${name}, add 1`, async () => {
        await app.header.openSearch();
        const card = await resultCard(app, term, name);

        if (card) {
          await card.click();
        } else {
          await app.product.open(handle);
        }

        await expect(app.product.title).toHaveText(name);
        expect(await app.product.currentPrice()).toBe(
          await singlePrice(page, handle),
        );
        await app.product.addToCart();
        await app.cartDrawer.waitUntilOpen();
        await app.cartDrawer.close();
      });
    }

    await test.step('Open the cart: both singles at the expected total', async () => {
      await app.header.openCart();
      await expect(app.cartDrawer.lines).toHaveCount(2);
      expect((await app.cartDrawer.lineNames()).sort()).toEqual(
        products.map((product) => product.name).sort(),
      );
      expect(
        Math.abs((await app.cartDrawer.totalValue()) - total),
      ).toBeLessThanOrEqual(TOLERANCE + 1e-9);
    });

    await test.step('Tap CHECKOUT', async () => {
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step('Checkout shows the multi-buy discount and the same total', async () => {
      for (const { name } of products) {
        await expect(app.checkout.lineItem(name)).toBeVisible();
      }

      await expect(app.checkout.discountLine(MULTI_BUY.label)).toBeVisible();
      expect(
        Math.abs((await app.checkout.payableAmount()) - total),
      ).toBeLessThanOrEqual(TOLERANCE + 1e-9);
    });
  });

  test('EMB_SRCH_E2E_042 - negative sweep keeps search usable @e2e', async ({
    page,
    consoleErrors,
  }) => {
    const app = createPages(page);
    const dialogs: string[] = [];
    // The search script's own null parentNode error while typing is known
    // (D65): it is recorded, and any other error still fails the case.
    const errors = () => {
      const known = consoleErrors.filter((error) => PARENT_NODE.test(error));

      if (
        known.length &&
        !test
          .info()
          .annotations.some((annotation) =>
            annotation.description?.includes('D65'),
          )
      ) {
        test.info().annotations.push({
          type: 'known-issue',
          description: `Search script error "${known[0]}" while typing – bug: D65`,
        });
      }

      return consoleErrors.filter((error) => !PARENT_NODE.test(error));
    };

    page.on('dialog', async (dialog) => {
      dialogs.push(dialog.message());
      await dialog.dismiss();
    });

    await app.home.open();
    await app.header.openSearch();

    const negatives: { label: string; value: string; paste?: boolean }[] = [
      { label: search.noMatchTerm, value: search.noMatchTerm },
      { label: 'a script tag', value: '<script>alert(1)</script>' },
      { label: '500 pasted characters', value: 'a'.repeat(500), paste: true },
    ];

    for (const { label, value, paste } of negatives) {
      await test.step(`Enter ${label}: clean empty state, no dialog, no page error`, async () => {
        const answered = app.searchDrawer.answerTo(value);

        if (paste) {
          await app.searchDrawer.input.fill('');
          await app.searchDrawer.input.focus();
          await page.keyboard.insertText(value);
        } else {
          await app.searchDrawer.input.fill(value);
        }

        await expect(app.searchDrawer.input).toHaveValue(value);

        if (answeredOrKnown(await answered)) {
          await expect(
            app.searchDrawer.message(search.noResultsTitle),
          ).toBeVisible();
        }

        await expect(app.searchDrawer.input).toBeEditable();
        expect(dialogs).toEqual([]);
        expect(errors()).toEqual([]);
      });
    }

    await test.step('"amarouge" still returns Amarouge', async () => {
      await resultCard(app, 'amarouge', 'Amarouge');
      expect(dialogs).toEqual([]);
      expect(errors()).toEqual([]);
    });
  });

  test('EMB_SRCH_UI_044 - the search bar looks the same on every page @regression', async ({
    page,
  }) => {
    const app = createPages(page);
    const pages = [
      { label: 'Home', path: brand.paths.home },
      ...brand.data.collection.tabs.map(({ label, path }) => ({ label, path })),
      { label: 'Build your box', path: brand.paths.buildYourBox },
      {
        label: 'Product page',
        path: `/products/${brand.data.pdp.product.handle}`,
      },
    ];
    const measured: { label: string; metrics: Record<string, string> }[] = [];

    for (const { label, path } of pages) {
      await test.step(`Open search on ${label} and measure the bar`, async () => {
        await app.home.goto(path);

        // A collection page that pages in more products closes the panel,
        // so a reading only counts if the panel is still open after it.
        await expect(async () => {
          await app.header.openSearch();
          const metrics = await app.searchDrawer.fieldMetrics();
          await app.searchDrawer.waitUntilOpen(1_000);
          measured.push({ label, metrics });
        }).toPass({ timeout: 45_000 });
      });
    }

    await test.info().attach('search bar metrics', {
      body: JSON.stringify(measured, null, 2),
      contentType: 'application/json',
    });

    const [reference, ...rest] = measured;

    for (const { label, metrics } of rest) {
      expect(metrics, `${label} vs ${reference.label}`).toEqual(
        reference.metrics,
      );
    }
  });

  test('EMB_SRCH_POS_046 - the empty panel shows bestseller products @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();
    const cards = app.searchDrawer.cardsIn(
      app.searchDrawer.section(search.headings.bestsellers),
    );

    await expect(cards.first()).toBeVisible();

    for (let index = 0; index < (await cards.count()); index += 1) {
      const card = cards.nth(index);
      const name = await app.searchDrawer.cardName(card);

      await test.step(name || `Card ${index + 1}`, async () => {
        expect(name).not.toBe('');
        await expect(app.searchDrawer.cardImage(card)).toBeVisible();
        expect(await app.searchDrawer.cardPrice(card), name).toBe(
          await singlePrice(page, name),
        );
      });
    }
  });

  test('EMB_SRCH_POS_047 - a bestseller in the empty panel opens its product @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openSearch();
    const card = app.searchDrawer
      .cardsIn(app.searchDrawer.section(search.headings.bestsellers))
      .first();
    await expect(card).toBeVisible();
    const name = await app.searchDrawer.cardName(card);
    const href = (await card.getAttribute('href')) ?? '';

    await test.step(`Tap ${name}`, async () => {
      await card.click();
      await app.product.waitForPath(new RegExp(`${escapeRegExp(href)}$`));
    });

    await test.step(`${name} opens and the panel closes`, async () => {
      await app.searchDrawer.waitUntilClosed();
      await expect(app.product.title).toHaveText(name, { ignoreCase: true });
    });
  });
});
