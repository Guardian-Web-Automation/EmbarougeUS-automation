/**
 * Shared base for every page object and component.
 *
 * Brand-agnostic: holds no selector, path or label of its own.
 */
import { expect, Locator, Page } from '@playwright/test';
import { brand } from '../brand.config';

/** Escapes a plain string so it can be used inside a RegExp. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** `"₹1,399"` -> `1399`. Handles ₹, Rs., commas and stray whitespace. */
export function parsePrice(text: string): number {
  const value = Number(text.replace(/Rs\.?/gi, '').replace(/[^0-9.]/g, ''));

  if (!Number.isFinite(value) || text.trim() === '') {
    throw new Error(`Unable to parse price: "${text}"`);
  }

  return value;
}

/**
 * A locator's text as a screen reader reads it.
 *
 * The storefront animates copy on hover by stacking an `aria-hidden` copy
 * of the same text beside it, so a plain read of a hovered price returns
 * it twice.
 */
export async function ownText(locator: Locator): Promise<string> {
  const text = await locator.evaluate((element) => {
    const clone = element.cloneNode(true) as Element;
    clone
      .querySelectorAll('[aria-hidden="true"]')
      .forEach((hidden) => hidden.remove());
    return clone.textContent ?? '';
  });

  return text.replace(/\s+/g, ' ').trim();
}

/** `"-25% OFF"` -> `25`. */
export function parsePercent(text: string): number {
  const match = text.match(/(\d+(?:\.\d+)?)\s*%/);

  if (!match) {
    throw new Error(`Unable to parse percentage: "${text}"`);
  }

  return Number(match[1]);
}

export function discountPercent(comparePrice: number, price: number): number {
  if (comparePrice <= 0) {
    throw new Error('Compare-at price must be greater than zero');
  }

  return ((comparePrice - price) / comparePrice) * 100;
}

/**
 * Current scroll offset, read only once it has stopped moving.
 *
 * Opening the cart drawer locks body scroll and closing it restores the
 * position; on mobile WebKit that restore is animated, so an immediate read
 * catches the page mid-flight and reports a position the shopper never
 * actually saw. Two equal reads in a row mean the page has settled.
 */
export async function settledScrollY(page: Page): Promise<number> {
  // Wait for the scroll lock to be released first. While a drawer is open
  // the storefront pins <body> with `position: fixed`, and `window.scrollY`
  // then reads 0 no matter where the shopper actually is — a value stable
  // enough to fool the loop below, which is how a page sitting at 1756
  // reported a scroll delta of 1756 rather than 0.
  await expect
    .poll(
      async () => page.evaluate(() => getComputedStyle(document.body).position),
      { timeout: 20_000 },
    )
    .not.toBe('fixed');

  let previous = -1;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    const current = await page.evaluate(() => Math.round(window.scrollY));

    if (current === previous) {
      return current;
    }

    previous = current;
    await page.waitForTimeout(150);
  }

  return previous;
}

/**
 * Loads a URL and returns its HTTP status.
 *
 * Uses a real navigation rather than a bare API request: that is what the
 * test cases describe, and the storefront intermittently resets plain
 * requests under load. Transient connection errors are retried.
 */
export async function loadStatus(page: Page, url: string): Promise<number> {
  let lastError: unknown;

  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await page.goto(url, { waitUntil: 'domcontentloaded' });

      if (response) {
        return response.status();
      }

      throw new Error(`No response received for ${url}`);
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(1_000);
    }
  }

  throw lastError;
}

/**
 * Whether a failed navigation is the storefront misbehaving rather than a
 * real problem with the page.
 *
 * Three transient shapes show up against this site: it cancels its own
 * first navigation, which Playwright reports as ERR_ABORTED in well under a
 * second, or drops its connection (ERR_TIMED_OUT); the page being left fires a late navigation of its own, which
 * interrupts the new one; and it stalls one, where the document arrives
 * but never answers in time. All three clear on another attempt — a retry after a 45s stall has been seen to finish in 4.5s.
 *
 * Repeating a navigation is safe precisely because it changes nothing.
 */
function isTransientNavigation(error: unknown): boolean {
  const text = String(error);

  return (
    text.includes('net::ERR_ABORTED') ||
    text.includes('net::ERR_TIMED_OUT') ||
    text.includes('page.goto: Timeout') ||
    text.includes('is interrupted by another navigation')
  );
}

export class BasePage {
  constructor(protected readonly page: Page) {}

  /**
   * The storefront renders a different control for the same job at each
   * breakpoint — a header nav or a hamburger, a sort dropdown or a sort
   * drawer, an inline CTA or a sticky bar. Both are in the DOM; only one is
   * visible. This picks whichever the current viewport is showing, so one
   * page object drives desktop and mobile alike.
   */
  protected visibleOf(...selectors: string[]): Locator {
    return this.page
      .locator(selectors.join(', '))
      .filter({ visible: true })
      .first();
  }

  async goto(path: string): Promise<void> {
    let lastError: unknown;

    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await this.page.goto(path, {
          waitUntil: 'domcontentloaded',
          ...(attempt === 1 ? {} : { timeout: 20_000 }),
        });

        await this.waitForReady();
        return;
      } catch (error) {
        if (!isTransientNavigation(error)) {
          throw error;
        }

        lastError = error;

        // Let the abandoned navigation settle before starting another.
        // Issuing one immediately cancels the request still in flight, so
        // the retry fails with an ERR_ABORTED of its own making.
        await this.page.waitForTimeout(1_000);
      }
    }

    throw lastError;
  }

  /**
   * Until the storefront's scripts are bound its controls fall back to
   * plain navigation (ADD follows a bare href to /cart), so wait for the
   * storefront to say it is ready. Not `load`: one hung third-party
   * resource holds that open while the page is usable.
   *
   * The router is published before React has hydrated the page, and a
   * tap on a link not hydrated yet is lost: the URL never changes. So the
   * wait also holds until every router link carries React's props.
   */
  async waitForReady(): Promise<void> {
    await this.page
      .waitForFunction(
        (flag) =>
          flag in window &&
          [...document.querySelectorAll('a[data-discover]')].every((link) =>
            Object.keys(link).some((key) => key.startsWith('__reactProps$')),
          ),
        brand.readySignal,
        { timeout: 15_000 },
      )
      .catch(() => undefined);
  }

  /**
   * Waits for a navigation the test set off to reach `url`, then for the
   * storefront to be ready and its router idle — never for `load`. The
   * query is left out: the storefront appends its own (a variant, the
   * listing's page cursor) once the page is up.
   */
  async waitForPath(url: string | RegExp): Promise<void> {
    const address = expect.poll(
      () => {
        const { origin, pathname } = new URL(this.page.url());
        return origin + pathname;
      },
      { timeout: 45_000 },
    );
    await (typeof url === 'string' ? address.toBe(url) : address.toMatch(url));
    await this.waitForReady();
    await this.waitUntilSettled();
  }

  /**
   * Waits for the storefront's router to finish any navigation or data
   * load in flight, e.g. the next page a listing fetches by itself.
   */
  async waitUntilSettled(): Promise<void> {
    await this.page
      .waitForFunction(
        (flag) => {
          const router = (window as unknown as Record<string, unknown>)[
            flag
          ] as
            | {
                state: {
                  navigation: { state: string };
                  fetchers: Map<string, { state: string }>;
                };
              }
            | undefined;

          return (
            !router ||
            (router.state.navigation.state === 'idle' &&
              [...router.state.fetchers.values()].every(
                (fetcher) => fetcher.state === 'idle',
              ))
          );
        },
        brand.readySignal,
        { timeout: 15_000 },
      )
      .catch(() => undefined);
  }

  async text(locator: Locator): Promise<string> {
    return ownText(locator);
  }

  async priceOf(locator: Locator): Promise<number> {
    return parsePrice(await this.text(locator));
  }

  async expectUrlContains(fragment: string | RegExp): Promise<void> {
    await expect(this.page).toHaveURL(
      typeof fragment === 'string'
        ? new RegExp(escapeRegExp(fragment))
        : fragment,
    );
  }
}
