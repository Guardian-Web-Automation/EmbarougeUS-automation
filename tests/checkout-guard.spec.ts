/**
 * Checkout guard — proves the guard in src/fixtures.ts holds: the checkout
 * page still opens and reads, Shopify's Proposal query (the order summary)
 * goes through, and every other POST to a checkout URL is aborted before
 * it leaves the browser.
 *
 * Nothing on the checkout is filled or clicked. The POSTs this spec sends
 * are synthetic, carry no persisted-query id or variables and either target
 * a checkout path that does not exist or name an operation the endpoint
 * would reject without them, so they would be harmless even if the guard
 * ever stopped matching.
 *
 *   npx playwright test tests/checkout-guard.spec.ts --project=desktop-chrome
 */
import { Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import { expect, skipIfSoldOut, test } from '../src/fixtures';
import { createPages } from '../src/pages';

const PERSISTED = '/checkouts/internal/graphql/persisted';

/** POSTs `body` to `url` from the page and checks the guard aborted it. */
async function expectBlocked(
  page: Page,
  blocked: string[],
  url: string,
  body: string,
): Promise<void> {
  const responses: number[] = [];
  page.on('response', (response) => {
    if (response.url() === url) {
      responses.push(response.status());
    }
  });
  const failed = page.waitForEvent(
    'requestfailed',
    (request) => request.url() === url,
  );
  const outcome = await page.evaluate(
    ({ url, body }) =>
      fetch(url, {
        method: 'POST',
        body,
        headers: { 'content-type': 'application/json' },
      }).then(
        (response) => `resolved ${response.status}`,
        (error: Error) => `rejected ${error.message}`,
      ),
    { url, body },
  );

  expect(outcome).toMatch(/^rejected/);
  expect((await failed).failure()?.errorText).toMatch(
    /BLOCKED_BY_CLIENT|Blocked by Web Inspector/,
  );
  expect(blocked).toContain(url);
  expect(responses).toEqual([]);
}

test.describe(`${brand.name} checkout guard`, () => {
  test('checkout guard lets only Proposal through and blocks every other checkout POST @sanity', async ({
    page,
    checkoutGuard,
  }) => {
    await skipIfSoldOut(page, brand.data.pdp.product.handle);
    const app = createPages(page);
    const proposals: { url: string; status: number }[] = [];
    page.on('response', (response) => {
      const url = new URL(response.url());

      if (
        response.request().method() === 'POST' &&
        url.pathname === PERSISTED &&
        url.searchParams.get('operationName') === 'Proposal'
      ) {
        proposals.push({ url: response.url(), status: response.status() });
      }
    });

    await test.step('Add a product and open the checkout (GET passes)', async () => {
      await app.product.addProduct(brand.data.pdp.product.handle);
      await app.cartDrawer.checkout();
      await app.checkout.waitUntilOpen();
    });

    await test.step("Shopify's Proposal query is let through and answered", async () => {
      await expect.poll(() => proposals.length).toBeGreaterThan(0);
      expect(proposals.map(({ status }) => status)).toContain(200);
      expect(
        checkoutGuard.filter((url) =>
          proposals.some((proposal) => proposal.url === url),
        ),
      ).toEqual([]);
    });

    await test.step('An empty POST to a checkout URL is aborted', async () => {
      await expectBlocked(
        page,
        checkoutGuard,
        new URL('/checkouts/guard-check', page.url()).toString(),
        '',
      );
    });

    await test.step('A SubmitForCompletion POST is aborted', async () => {
      await expectBlocked(
        page,
        checkoutGuard,
        new URL(
          `${PERSISTED}?operationName=SubmitForCompletion`,
          page.url(),
        ).toString(),
        JSON.stringify({ operationName: 'SubmitForCompletion' }),
      );
    });

    await test.step('A POST named Proposal in the URL but not in the body is aborted', async () => {
      await expectBlocked(
        page,
        checkoutGuard,
        new URL(
          `${PERSISTED}?operationName=Proposal&guard=mismatch`,
          page.url(),
        ).toString(),
        JSON.stringify({ operationName: 'SubmitForCompletion' }),
      );
    });
  });
});
