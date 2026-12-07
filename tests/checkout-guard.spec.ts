/**
 * Checkout guard — proves the guard in src/fixtures.ts holds: the checkout
 * page still opens and reads, while a POST to a checkout URL is aborted
 * before it leaves the browser.
 *
 * Nothing on the checkout is filled or clicked. The POST is synthetic, has
 * an empty body and targets a checkout path that does not exist, so it
 * would be harmless even if the guard ever stopped matching.
 *
 *   npx playwright test tests/checkout-guard.spec.ts --project=desktop-chrome
 */
import { brand } from '../src/brand.config';
import { expect, skipIfSoldOut, test } from '../src/fixtures';
import { createPages } from '../src/pages';

test.describe(`${brand.name} checkout guard`, () => {
  test('checkout guard blocks a checkout POST and still lets the checkout page load @sanity', async ({
    page,
    checkoutGuard,
  }) => {
    await skipIfSoldOut(page, brand.data.pdp.product.handle);
    const app = createPages(page);

    await test.step('Add a product and open the checkout (GET passes)', async () => {
      await app.product.addProduct(brand.data.pdp.product.handle);
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    const target = new URL('/checkouts/guard-check', page.url()).toString();
    const responses: number[] = [];
    page.on('response', (response) => {
      if (response.url() === target) {
        responses.push(response.status());
      }
    });

    await test.step('An empty POST to a checkout URL is aborted', async () => {
      const failed = page.waitForEvent(
        'requestfailed',
        (request) => request.url() === target,
      );
      const outcome = await page.evaluate(
        (url) =>
          fetch(url, { method: 'POST', body: '' }).then(
            (response) => `resolved ${response.status}`,
            (error: Error) => `rejected ${error.message}`,
          ),
        target,
      );

      expect(outcome).toMatch(/^rejected/);
      expect((await failed).failure()?.errorText).toMatch(
        /BLOCKED_BY_CLIENT|Blocked by Web Inspector/,
      );
      expect(checkoutGuard).toContain(target);
      expect(responses).toEqual([]);
    });
  });
});
