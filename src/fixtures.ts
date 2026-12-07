/**
 * The `test` every spec imports. Each test still gets its own browser
 * context; on top of that every test is held to two guardrails:
 *
 * - Checkout guard: any POST to a Shopify checkout URL is aborted, so no
 *   order can ever be submitted. GETs pass, so the checkout page still
 *   opens and its order summary can be read.
 * - Cart cleanup: a test that added to the cart empties it again through
 *   the cart drawer once it is done.
 *
 * Tests that check for errors take `consoleErrors`: the page errors and
 * console errors the test raised, minus the noise accepted as not a bug.
 */
import { test as base, expect, Page } from '@playwright/test';
import { brand } from './brand.config';
import { createPages } from './pages';

type Guardrails = {
  /** URLs of the checkout POSTs the guard aborted during the test. */
  checkoutGuard: string[];
  cartCleanup: void;
  consoleErrors: string[];
};

/**
 * Errors accepted as not a bug: React hydration mismatches (#418, #421,
 * #422, #425), the consent banner's missing checkout domain, the CSP
 * blocking the Google Ads remarketing pixel on a regional Google domain
 * (www.google.com is allowed), and Safari's "Load failed" for analytics
 * and data requests cut off by a navigation.
 */
const ACCEPTED_ERRORS = [
  /Minified React error #(418|421|422|425)\b/,
  /consent\.checkoutDomain is required/,
  /^(Loading the \w+ '|Refused to (load|connect to) '?)https:\/\/www\.google\.(co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})\/(pagead|ads)\/\S*'? (violates the following Content Security Policy directive|because it does not appear in the [\w-]+ directive of the Content Security Policy)/,
  /^sendShopifyAnalytics request is unsuccessful TypeError: Load failed$/,
  /^React Router caught the following error during render TypeError: Load failed$/,
  /^TypeError: Load failed$/,
  /(monorail-edge\.shopifysvc\.com\/unstable\/produce_batch|\/api\/unstable\/graphql\.json) due to access control checks\.$/,
];

export const test = base.extend<Guardrails>({
  checkoutGuard: [
    async ({ context }, use) => {
      const blocked: string[] = [];

      await context.route(brand.selectors.checkout.url, async (route) => {
        if (route.request().method() === 'POST') {
          blocked.push(route.request().url());
          await route.abort('blockedbyclient');
          return;
        }

        await route.continue();
      });

      await use(blocked);

      // Frozen WebKit can hang closing a context whose page is still
      // mid-navigation or holds a routed request, so the routes go first
      // and every page is parked on a blank document.
      await context
        .unrouteAll({ behavior: 'ignoreErrors' })
        .catch(() => undefined);

      for (const page of context.pages()) {
        await page
          .goto('about:blank', { timeout: 5_000 })
          .catch(() => undefined);
      }
    },
    { auto: true },
  ],

  cartCleanup: [
    async ({ page }, use, testInfo) => {
      let added = false;
      page.on('request', (request) => {
        if (
          request.method() === 'POST' &&
          new URL(request.url()).pathname.startsWith('/cart')
        ) {
          added = true;
        }
      });

      await use();

      if (!added || page.isClosed()) {
        return;
      }

      // Best effort: a cart left behind by a broken cleanup is noted on the
      // test rather than failing a case that already finished.
      let timer: NodeJS.Timeout | undefined;

      try {
        const app = createPages(page);

        await Promise.race([
          (async () => {
            await app.home.open();
            await app.header.openCart();
            await app.cartDrawer.empty();
          })(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error('cleanup took over 30s')),
              30_000,
            );
          }),
        ]);
      } catch (error) {
        testInfo.annotations.push({
          type: 'cart-cleanup',
          description: `Cart not emptied: ${String(error).split('\n')[0]}`,
        });
      } finally {
        clearTimeout(timer);
      }
    },
    { auto: true, timeout: 60_000 },
  ],

  consoleErrors: async ({ page }, use) => {
    const errors: string[] = [];
    const record = (message: string) => {
      if (!ACCEPTED_ERRORS.some((accepted) => accepted.test(message))) {
        errors.push(message);
      }
    };

    page.on('pageerror', (error) => record(error.message));
    // A failed network request is logged by the browser itself, not
    // thrown by a script, so it is not counted as an error here.
    page.on('console', (message) => {
      if (
        message.type() === 'error' &&
        !message.text().startsWith('Failed to load resource')
      ) {
        record(message.text());
      }
    });

    await use(errors);
  },
});

export { expect };

/**
 * Marks the running test as a known failure and records why, so it shows
 * as expected rather than red until the product is fixed — and turns red
 * by itself once it is.
 */
export function knownIssue(description: string, bug = 'TBD'): void {
  test.fail();
  test.info().annotations.push({
    type: 'known-issue',
    description: `${description} – bug: ${bug}`,
  });
}

type Stock = { name: string; soldOut: boolean };

/** Each worker reads a product's stock once. */
const stock = new Map<string, Promise<Stock | undefined>>();

/** `"22° North"` -> `22-north`; a handle stays as it is. */
const handleOf = (product: string) =>
  product
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/**
 * Whether `item` (a product handle or name, or 'combo' for the PDP's
 * pairing) is sold out: its product page is fetched, not opened, and the
 * server-rendered ADD TO CART or Add Combo button read for `disabled`.
 * Undefined when the page or button cannot be read, so the test runs and
 * reports it.
 */
function stockOf(page: Page, item: string): Promise<Stock | undefined> {
  const pdp = brand.data.pdp;
  const sel = brand.selectors.pdp;
  const isCombo = item === 'combo';
  const handle = isCombo ? pdp.product.handle : handleOf(item);
  const key = isCombo ? item : handle;

  if (!stock.has(key)) {
    stock.set(
      key,
      (async () => {
        const response = await page.request.get(`/products/${handle}`, {
          timeout: 5_000,
        });

        if (!response.ok()) {
          return undefined;
        }

        return page.evaluate(
          ({ html, button, title, fallback }) => {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const control = doc.querySelector(button);

            return control
              ? {
                  name:
                    fallback ||
                    doc.querySelector(title)?.textContent?.trim() ||
                    '',
                  soldOut: control.hasAttribute('disabled'),
                }
              : undefined;
          },
          {
            html: await response.text(),
            button: isCombo
              ? `${sel.comboAdd}[aria-label="Add ${pdp.combo.name} to cart"]`
              : `${sel.root} ${sel.addToCart}`,
            title: `${sel.root} ${sel.title}`,
            fallback: isCombo ? pdp.combo.name : '',
          },
        );
      })().catch(() => {
        stock.delete(key);
        return undefined;
      }),
    );
  }

  return stock.get(key)!;
}

/** Whether `item` (a product handle or name, or 'combo') is sold out. */
export async function isSoldOut(page: Page, item: string): Promise<boolean> {
  return (await stockOf(page, item))?.soldOut ?? false;
}

/**
 * Skips the running test, with an `out-of-stock` note, while any of `items`
 * (product handles or names, or 'combo') is sold out on the live store.
 * Called first in a test, so nothing half-runs; once restocked the test
 * runs again.
 */
export async function skipIfSoldOut(
  page: Page,
  ...items: string[]
): Promise<void> {
  const results = await Promise.all(items.map((item) => stockOf(page, item)));

  for (const [index, result] of results.entries()) {
    if (result?.soldOut) {
      skipAsSoldOut(result.name || items[index]);
    }
  }
}

/** Skips the running test because `product` is sold out on live. */
export function skipAsSoldOut(product: string): void {
  test.info().annotations.push({ type: 'out-of-stock', description: product });
  test.skip(true, `${product} is sold out on live – skipped until restocked`);
}
