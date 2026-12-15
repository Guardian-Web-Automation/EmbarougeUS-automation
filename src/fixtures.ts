/**
 * The `test` every spec imports. Each test still gets its own browser
 * context; on top of that every test is held to two guardrails:
 *
 * - Checkout guard: every POST to a Shopify checkout URL is aborted, so no
 *   order can ever be submitted, except Shopify's Proposal query, which
 *   only works out the order summary (its Total). GETs pass, so the
 *   checkout page still opens and its order summary can be read.
 * - Cart cleanup: a test that added to the cart empties it again through
 *   the cart drawer once it is done.
 *
 * Tests that check for errors take `consoleErrors`: the page errors and
 * console errors the test raised, minus the noise accepted as not a bug.
 */
import { gunzipSync } from 'node:zlib';
import { test as base, expect, Page, Request } from '@playwright/test';
import {
  BASELINE,
  CartItemKind,
  Prices,
  UNIT_PRICE,
  usePrices,
} from '../utils/pricing';
import { brand } from './brand.config';
import { createPages, escapeRegExp, parsePrice } from './pages';

type Guardrails = {
  /** URLs of the checkout POSTs the guard aborted during the test. */
  checkoutGuard: string[];
  cartCleanup: void;
  consoleErrors: string[];
  /** The live prices the test's expected figures are worked out from. */
  livePrices: Prices;
};

/**
 * Errors accepted as not a bug: React hydration mismatches (#418, #421,
 * #422, #425), the consent banner's missing checkout domain, the CSP
 * blocking the Google Ads remarketing pixel on a regional Google domain
 * (www.google.com is allowed), Safari's "Load failed" for analytics
 * and data requests cut off by a navigation, and the Meta pixel's own
 * error reports ("Invalid parameter format for currency", "[SmartSetup]
 * Rule processing issues") that the CSP's img-src blocks, and the
 * Pinterest tag's a6.pinterest.com/pcv/v1/ call that its connect-src
 * blocks. Safari also reports React Router's route-manifest fetches
 * (/__manifest) that a navigation cuts off.
 */
const ACCEPTED_ERRORS = [
  /Minified React error #(418|421|422|425)\b/,
  /consent\.checkoutDomain is required/,
  /^(Loading the \w+ '|Refused to (load|connect to) '?)https:\/\/www\.google\.(co\.[a-z]{2}|com\.[a-z]{2}|[a-z]{2})\/(pagead|ads)\/\S*'? (violates the following Content Security Policy directive|because it does not appear in the [\w-]+ directive of the Content Security Policy)/,
  /^sendShopifyAnalytics request is unsuccessful TypeError: Load failed$/,
  /^React Router caught the following error during render TypeError: Load failed$/,
  /^TypeError: Load failed$/,
  /(monorail-edge\.shopifysvc\.com\/unstable\/produce_batch|\/api\/unstable\/graphql\.json) due to access control checks\.$/,
  /^(Loading the image '|Refused to load )https:\/\/connect\.facebook\.net\/\/?log\/error\?p=pixel&\S*?\be=(Invalid%20parameter%20format%20for%20currency|Error%3A%20%5BSmartSetup%5D%20Rule%20processing%20issues)\S*'? (violates the following Content Security Policy directive: "img-src |because it does not appear in the img-src directive of the Content Security Policy)/,
  /^\[(Meta|Facebook) Pixel\] - .*(Invalid parameter format for currency|\[SmartSetup\] Rule processing issues)/,
  /^Failed to fetch manifest patches TypeError: Load failed$/,
  /\/embarouge\.com\/__manifest\?\S* due to access control checks\.$/,
  /^(Refused to connect to |Connecting to ')https:\/\/a6\.pinterest\.com\/pcv\/v1\/[^\s']*'? (because it does not appear in the connect-src directive of the Content Security Policy\.$|violates the following Content Security Policy directive: "connect-src )/,
];

/** The only checkout endpoint a POST may reach, and only as Proposal. */
const PROPOSAL_PATH = '/checkouts/internal/graphql/persisted';

/**
 * Whether `request` is Shopify's Proposal query and nothing else: the exact
 * path, one operationName in the URL equal to Proposal, and a JSON body
 * (sent gzip-compressed) naming the same operation. Proposal works out the
 * order summary; placing an order is another operation
 * (SubmitForCompletion) and stays blocked, as does any body that cannot be
 * read.
 */
async function isProposal(request: Request): Promise<boolean> {
  const url = new URL(request.url());

  if (
    url.pathname !== PROPOSAL_PATH ||
    url.searchParams.getAll('operationName').join('|') !== 'Proposal'
  ) {
    return false;
  }

  try {
    const raw = request.postDataBuffer();

    if (!raw) {
      return false;
    }

    const encoding = (await request.allHeaders())['content-encoding'] ?? '';
    const text = (
      encoding === 'gzip' ? gunzipSync(raw) : encoding === '' ? raw : null
    )?.toString('utf8');

    if (text === undefined) {
      return false;
    }

    const body: unknown = JSON.parse(text);
    return (
      typeof body === 'object' &&
      body !== null &&
      (body as { operationName?: unknown }).operationName === 'Proposal'
    );
  } catch {
    return false;
  }
}

export const test = base.extend<Guardrails>({
  livePrices: [
    async ({ page }, use, testInfo) => {
      const { prices: live, unread } = await pricesOf(page);
      usePrices(live);

      for (const kind of Object.keys(BASELINE) as CartItemKind[]) {
        if (unread.includes(kind)) {
          testInfo.annotations.push({
            type: 'price-unread',
            description: `${PRICED[kind]}: live price not read, baseline ${money(BASELINE[kind])} used`,
          });
        } else if (
          Math.round(live[kind] * 100) !== Math.round(BASELINE[kind] * 100)
        ) {
          testInfo.annotations.push({
            type: 'price-changed',
            description: `${PRICED[kind]} ${money(BASELINE[kind])} → ${money(live[kind])}`,
          });
        }
      }

      await use(live);
    },
    { auto: true },
  ],

  checkoutGuard: [
    async ({ context }, use) => {
      const blocked: string[] = [];

      await context.route(brand.selectors.checkout.url, async (route) => {
        if (
          route.request().method() === 'POST' &&
          !(await isProposal(route.request()))
        ) {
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
/** Known issue: the home journal teaser has no link while nothing is published. */
export const JOURNAL_ISSUE =
  "Home 'Our Journal' shows a 'Coming soon' teaser with no Read More link; /blogs/news has no articles – site content";

export function knownIssue(description: string, bug = 'TBD'): void {
  test.fail();
  test.info().annotations.push({
    type: 'known-issue',
    description: `${description} – bug: ${bug}`,
  });
}

const money = (value: number) => `${brand.currencySymbol}${value.toFixed(2)}`;

const { contents, unsized } = brand.data.buildYourBox;

/**
 * A box cart line listing `names` in order, each as "<name> 100ml"; only a
 * bottle whose variant is "Default Title" may go without its size, which
 * expectBoxSizes() then reports as a known issue.
 */
export function boxContents(names: string[]): RegExp {
  return new RegExp(
    `^${names
      .map(
        (name) =>
          `${escapeRegExp(name)}${unsized.includes(name) ? '(?: 100ml)?' : ' 100ml'}`,
      )
      .join(' \\+ ')}$`,
  );
}

/**
 * Known issue: a box line prints no size for a "Default Title" bottle.
 * Run last in a test, after every other check: when the box holds such a
 * bottle, holds the line to "<name> 100ml" for all of them as an expected
 * failure, so the test turns red by itself once the catalog is fixed.
 */
export async function expectBoxSizes(
  details: string[],
  names: string[],
): Promise<void> {
  const affected = names.filter((name) => unsized.includes(name));

  if (!affected.length) {
    return;
  }

  await test.step(`Known issue: ${affected.join(', ')} listed at 100ml`, async () => {
    knownIssue(
      `BYOB box line shows no size for products with variant 'Default Title' (${unsized.join(', ')}) – site catalog data`,
      'TBD',
    );
    expect(details).toContain(contents(names));
  });
}

/** What each price is, as the `price-changed` note names it. */
const PRICED: Record<CartItemKind, string> = {
  single: `${brand.data.pdp.product.name} (single)`,
  combo: brand.data.pdp.combo.name,
  box2: brand.data.buildYourBox.cartLine(2),
  box3: brand.data.buildYourBox.cartLine(3),
};

/** Each worker reads the live prices once, once all of them could be read. */
let livePrices: Prices | undefined;

/**
 * The live prices, read from the product pages as served: a single from
 * the reference perfume, the combo from its pairing block on that page,
 * and each box from the product behind it. A price that cannot be read
 * falls back to the baseline and is listed in `unread`.
 */
async function pricesOf(
  page: Page,
): Promise<{ prices: Prices; unread: CartItemKind[] }> {
  if (livePrices) {
    return { prices: livePrices, unread: [] };
  }

  const sel = brand.selectors.pdp;
  const product = brand.data.pdp.product.handle;
  const boxes = brand.data.buildYourBox.boxHandles;
  const sources: Record<CartItemKind, [string, string]> = {
    single: [product, `${sel.root} ${sel.price}`],
    combo: [product, sel.comboPrice],
    box2: [boxes.box2, `${sel.root} ${sel.price}`],
    box3: [boxes.box3, `${sel.root} ${sel.price}`],
  };
  const prices = { ...BASELINE };
  const unread: CartItemKind[] = [];

  for (const [kind, [handle, selector]] of Object.entries(sources) as [
    CartItemKind,
    [string, string],
  ][]) {
    const price = await servedPrice(page, handle, selector);

    if (price === undefined) {
      unread.push(kind);
    } else {
      prices[kind] = price;
    }
  }

  if (!unread.length) {
    livePrices = prices;
  }

  return { prices, unread };
}

/** The price `selector` shows on the served /products/`handle` page. */
async function servedPrice(
  page: Page,
  handle: string,
  selector: string,
): Promise<number | undefined> {
  try {
    const response = await page.request.get(`/products/${handle}`, {
      timeout: 10_000,
    });

    if (!response.ok()) {
      return undefined;
    }

    const text = await page.evaluate(
      ({ html, selector }) => {
        const shown = new DOMParser()
          .parseFromString(html, 'text/html')
          .querySelector(selector)
          ?.cloneNode(true) as Element | undefined;
        shown
          ?.querySelectorAll('[aria-hidden="true"]')
          .forEach((hidden) => hidden.remove());
        return shown?.textContent ?? '';
      },
      { html: await response.text(), selector },
    );

    return parsePrice(text);
  } catch {
    return undefined;
  }
}

type Stock = { name: string; soldOut: boolean; price?: number };

/**
 * Each worker reads a product's stock and price at most once a minute:
 * both change on live while a run is going.
 */
const STOCK_TTL = 60_000;
const stock = new Map<
  string,
  { at: number; read: Promise<Stock | undefined> }
>();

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
 * pairing) is sold out, and what it costs: its product page is fetched,
 * not opened, and the server-rendered ADD TO CART or Add Combo button read
 * for `disabled`, the price beside the title for the price. Undefined when
 * the page or button cannot be read, so the test runs and reports it.
 */
function stockOf(page: Page, item: string): Promise<Stock | undefined> {
  const pdp = brand.data.pdp;
  const sel = brand.selectors.pdp;
  const isCombo = item === 'combo';
  const handle = isCombo ? pdp.product.handle : handleOf(item);
  const key = isCombo ? item : handle;

  const cached = stock.get(key);

  if (!cached || Date.now() - cached.at > STOCK_TTL) {
    stock.set(key, {
      at: Date.now(),
      read: (async () => {
        const response = await page.request.get(`/products/${handle}`, {
          timeout: 5_000,
        });

        if (!response.ok()) {
          return undefined;
        }

        const read = await page.evaluate(
          ({ html, button, title, price, fallback }) => {
            const doc = new DOMParser().parseFromString(html, 'text/html');
            const control = doc.querySelector(button);
            const shown = doc.querySelector(price)?.cloneNode(true) as
              Element | undefined;
            shown
              ?.querySelectorAll('[aria-hidden="true"]')
              .forEach((hidden) => hidden.remove());

            return control
              ? {
                  name:
                    fallback ||
                    doc.querySelector(title)?.textContent?.trim() ||
                    '',
                  soldOut: control.hasAttribute('disabled'),
                  price: shown?.textContent ?? '',
                }
              : undefined;
          },
          {
            html: await response.text(),
            button: isCombo
              ? `${sel.comboAdd}[aria-label="Add ${pdp.combo.name} to cart"]`
              : `${sel.root} ${sel.addToCart}`,
            title: `${sel.root} ${sel.title}`,
            price: `${sel.root} ${sel.price}`,
            fallback: isCombo ? pdp.combo.name : '',
          },
        );

        if (!read) {
          return undefined;
        }

        let price: number | undefined;

        try {
          price = isCombo ? undefined : parsePrice(read.price);
        } catch {
          price = undefined;
        }

        return { name: read.name, soldOut: read.soldOut, price };
      })()
        .catch(() => undefined)
        .then((read) => {
          // An unreadable page (e.g. a bot check) is asked again next time.
          if (!read) {
            stock.delete(key);
          }

          return read;
        }),
    });
  }

  return stock.get(key)!.read;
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

/**
 * What the product `item` (a handle or name: a single or a bundle) costs
 * on live, read from its own product page, with a `price-changed` note
 * when a single differs from the baseline. A single whose page cannot be
 * read falls back to the reference single's live price; any other product
 * fails, as there is no price to hold it to.
 */
export async function singlePrice(page: Page, item: string): Promise<number> {
  const read = await stockOf(page, item);
  const isSingle = brand.data.pdp.handles.includes(handleOf(item));

  if (read?.price === undefined) {
    if (!isSingle) {
      throw new Error(`No live price could be read for ${item}`);
    }

    return UNIT_PRICE;
  }

  // The reference single's change is already noted by livePrices.
  if (isSingle && handleOf(item) !== brand.data.pdp.product.handle) {
    notePriceChange(read.name || item, read.price);
  }

  return read.price;
}

function notePriceChange(name: string, price: number): void {
  if (Math.round(price * 100) === Math.round(BASELINE.single * 100)) {
    return;
  }

  const description = `${name} ${money(BASELINE.single)} → ${money(price)}`;
  const annotations = test.info().annotations;

  if (
    !annotations.some(
      (note) =>
        note.type === 'price-changed' && note.description === description,
    )
  ) {
    annotations.push({ type: 'price-changed', description });
  }
}

export type Single = { handle: string; name: string; price: number };

/**
 * The singles a test uses only as stand-ins, each sold-out one swapped for
 * the first in-stock single the test does not already use, with a
 * `substituted` note. Each comes with its own live price. Skips only when
 * no single is left in stock; a restocked original is used again.
 */
export async function inStockSingles(
  page: Page,
  ...items: string[]
): Promise<Single[]> {
  const taken = new Set(items.map(handleOf));
  const singles: Single[] = [];

  for (const item of items) {
    const handle = handleOf(item);
    const own = await stockOf(page, item);
    const name = own?.name || item;

    if (!own?.soldOut) {
      singles.push({ handle, name, price: await singlePrice(page, item) });
      continue;
    }

    let swap: Single | undefined;

    for (const candidate of brand.data.pdp.handles) {
      const found = taken.has(candidate)
        ? undefined
        : await stockOf(page, candidate);

      if (found && !found.soldOut && found.name) {
        swap = {
          handle: candidate,
          name: found.name,
          price: await singlePrice(page, candidate),
        };
        break;
      }
    }

    if (!swap) {
      skipAsSoldOut(name);
      return singles;
    }

    taken.add(swap.handle);
    test.info().annotations.push({
      type: 'substituted',
      description: `${name} → ${swap.name} (sold out)`,
    });
    singles.push(swap);
  }

  return singles;
}

/**
 * A single the store sells `quantity` of at once, `preferred` first, then
 * the other in-stock singles not in `exclude`. A single with fewer left
 * than that disables ADD TO CART past what is left, so each is opened and
 * tried; a swap is noted as `substituted`. Navigates the page, so call it
 * before the journey starts.
 */
export async function singleWithStock(
  page: Page,
  preferred: string,
  quantity: number,
  exclude: string[] = [],
): Promise<Single> {
  const product = createPages(page).product;
  const skip = new Set(exclude.map(handleOf));
  const own = handleOf(preferred);
  let ownName = preferred;

  for (const handle of [
    own,
    ...brand.data.pdp.handles.filter((h) => h !== own && !skip.has(h)),
  ]) {
    const read = await stockOf(page, handle);

    if (handle === own) {
      ownName = read?.name || preferred;
    }

    if (read?.soldOut) {
      continue;
    }

    await product.open(handle);
    await product.setQuantity(quantity);

    if (await product.addToCartButton.isEnabled()) {
      const name = read?.name || (await product.productName());

      if (handle !== own) {
        test.info().annotations.push({
          type: 'substituted',
          description: `${ownName} → ${name} (fewer than ${quantity} left)`,
        });
      }

      return { handle, name, price: await singlePrice(page, handle) };
    }
  }

  skipAsSoldOut(`every single (fewer than ${quantity} of each left)`);
  throw new Error('unreachable');
}

/** Skips the running test because `product` is sold out on live. */
export function skipAsSoldOut(product: string): void {
  test.info().annotations.push({ type: 'out-of-stock', description: product });
  test.skip(true, `${product} is sold out on live – skipped until restocked`);
}
