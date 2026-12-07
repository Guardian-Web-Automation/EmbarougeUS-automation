/**
 * Footer suite — automates the EMB_FTR rows of the QA sheet.
 * 14 test cases: EMB_FTR_POS_001, 002, 005, 006, 007, 008, 009, 010, 011,
 * 013, EMB_FTR_E2E_020 and EMB_FTR_NEG_021, 022, 023.
 *
 * Mobile folds the link groups behind toggles; the page object unfolds
 * them. Off-site links are only read, never requested.
 *
 *   npx playwright test tests/footer.spec.ts --project=desktop-chrome
 */
import { brand } from '../src/brand.config';
import { expect, skipIfSoldOut, test } from '../src/fixtures';
import { App, createPages } from '../src/pages';

const footer = brand.data.footer;
const base = new URL(brand.baseUrl);
const YEAR = new Date().getFullYear();

const PAGES = [
  brand.paths.allProducts,
  `/products/${brand.data.pdp.product.handle}`,
  brand.paths.buildYourBox,
  '/blogs/news',
  '/policies/refund-policy',
];

const ABSENT = [
  { id: 'NEG_021', label: 'Find a Store', pattern: /find a store/i },
  { id: 'NEG_022', label: 'Live Chat', pattern: /live chat/i },
  { id: 'NEG_023', label: 'Blog', pattern: /\bblogs?\b/i },
];

function link(label: string): { label: string; path: string } {
  const found = footer.links.find((entry) => entry.label === label);

  if (!found) {
    throw new Error(`No footer link "${label}"`);
  }

  return found;
}

/** Taps a footer link and checks its page has a heading and copy. */
async function openFooterPage(app: App, label: string): Promise<void> {
  const { path } = link(label);
  await app.footer.open(label, path);
  await expect(app.info.title).toBeVisible();
  expect(await app.info.bodyText()).not.toBe('');
}

const isAccount = (url: URL): boolean =>
  url.pathname.startsWith(brand.paths.account);

test.describe(`${brand.name} footer`, () => {
  test(`EMB_FTR_POS_001 - the home footer shows logo, tagline, groups, socials, legal links, payment icons and © ${YEAR} @smoke`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.scrollThroughPage();

    await test.step('Logo and tagline', async () => {
      await expect(app.footer.logo).toBeVisible();
      await expect(app.footer.copy(footer.tagline)).toBeVisible();
    });

    await test.step(`Groups: ${footer.groups.join(', ')}`, async () => {
      for (const title of footer.groups) {
        await expect(app.footer.groupTitle(title)).toBeVisible();
      }
    });

    await test.step('Socials', async () => {
      for (const { label } of footer.socials) {
        await expect(app.footer.social(label)).toBeVisible();
      }
    });

    await test.step('Terms of Service and Privacy Policy', async () => {
      for (const label of ['Terms of Service', 'Privacy Policy']) {
        await expect(app.footer.link(label)).toBeVisible();
      }
    });

    await test.step('Payment icons', async () => {
      for (const name of footer.paymentIcons) {
        await expect(app.footer.paymentIcon(name)).toBeVisible();
      }
    });

    await test.step(`"${footer.copyright(YEAR)}"`, async () => {
      await expect(app.footer.copy(footer.copyright(YEAR))).toBeVisible();
    });
  });

  test('EMB_FTR_POS_002 - every page carries the same footer @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    const expected = await app.footer.content();
    expect(expected.text).toContain(footer.copyright(YEAR));

    for (const path of PAGES) {
      await test.step(path, async () => {
        await app.home.goto(path);
        await expect(app.footer.layout).toBeAttached();
        expect(await app.footer.content()).toEqual(expected);
      });
    }

    await app.home.waitUntilSettled();
  });

  test(`EMB_FTR_POS_005 - Our Story opens ${link('Our Story').path} with its story @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await openFooterPage(app, 'Our Story');
    await expect(app.info.title).toHaveText('Our Story');
  });

  test(`EMB_FTR_POS_006 - FAQs opens ${link('FAQs').path} and a question shows its answer @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await openFooterPage(app, 'FAQs');

    const question = app.info.questions.first();

    await test.step(`Tap "${await app.info.questionText(question)}"`, async () => {
      await expect(question).toHaveAttribute('aria-expanded', 'false');
      const answer = await app.info.expand(question);
      expect((await answer.innerText()).trim()).not.toBe('');
    });
  });

  for (const { id, label } of [
    { id: 'POS_007', label: 'Return Policy' },
    { id: 'POS_008', label: 'Shipping Info' },
  ]) {
    test(`EMB_FTR_${id} - ${label} opens ${link(label).path} with its content @sanity`, async ({
      page,
    }) => {
      const app = createPages(page);
      await app.home.open();
      await openFooterPage(app, label);
    });
  }

  test(`EMB_FTR_POS_009 - Terms of Service and Privacy Policy open their policies @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);

    for (const label of ['Terms of Service', 'Privacy Policy']) {
      await test.step(label, async () => {
        await app.home.open();
        await openFooterPage(app, label);
      });
    }
  });

  test('EMB_FTR_POS_010 - on-site footer links answer 200; off-site ones are exactly the approved list @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    const hrefs = [...new Set(await app.footer.hrefs())];
    const internal = hrefs
      .map((href) => new URL(href, base))
      .filter(
        (url) => url.protocol.startsWith('http') && url.host === base.host,
      );
    const external = hrefs.filter(
      (href) => !internal.some((url) => url.href === new URL(href, base).href),
    );

    await test.step('Off-site links are the approved list, unrequested', async () => {
      expect([...external].sort()).toEqual(
        [...brand.data.home.externalLinks].sort(),
      );
    });

    for (const url of internal) {
      await test.step(`${url.pathname} answers 200`, async () => {
        await expect
          .poll(
            async () => {
              const response = await page.request.get(url.href, {
                maxRedirects: isAccount(url) ? 0 : undefined,
              });
              const location = response.headers()['location'] ?? '';

              return isAccount(url) &&
                brand.data.home.signInHost.test(new URL(location, url).host)
                ? 200
                : response.status();
            },
            { message: url.href },
          )
          .toBe(200);
      });
    }
  });

  test(`EMB_FTR_POS_011 - the email link is ${footer.email} @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    const mail = (await app.footer.hrefs()).filter((href) =>
      href.startsWith('mailto:'),
    );

    expect(mail.length).toBeGreaterThan(0);
    expect([...new Set(mail)]).toEqual([footer.email]);
  });

  test('EMB_FTR_POS_013 - social icons point at the approved profiles and open in a new tab @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    for (const { label, href } of footer.socials) {
      await test.step(`${label}: ${href}`, async () => {
        const social = app.footer.social(label);
        await expect(social).toBeVisible();
        await expect(social).toHaveAttribute('href', href);
        await expect(social).toHaveAttribute('target', '_blank');
        expect(brand.data.home.externalLinks).toContain(href);
      });
    }
  });

  test('EMB_FTR_E2E_020 - with Amarouge in the cart, every footer page opens and the cart keeps it @e2e', async ({
    page,
  }) => {
    await skipIfSoldOut(page, brand.data.pdp.product.handle);
    const app = createPages(page);
    const name = await app.product.addProduct(brand.data.pdp.product.handle);
    await app.cartDrawer.close();

    for (const { label } of footer.links) {
      await test.step(`${label} and back`, async () => {
        const from = page.url();
        await openFooterPage(app, label);
        await page.goBack({ waitUntil: 'commit' });
        await app.home.waitForPath(
          new URL(from).origin + new URL(from).pathname,
        );
      });
    }

    await test.step(`The cart still holds ${name}`, async () => {
      await app.header.openCart();
      await expect(app.cartDrawer.lines).toHaveCount(1);
      await expect(app.cartDrawer.lineFor(name)).toBeVisible();
    });
  });

  for (const { id, label, pattern } of ABSENT) {
    test(`EMB_FTR_${id} - the footer has no "${label}" link @sanity`, async ({
      page,
    }) => {
      const app = createPages(page);
      await app.home.open();
      await expect(app.footer.layout).toBeAttached();

      expect(
        (await app.footer.linkLabels()).filter((text) => pattern.test(text)),
      ).toEqual([]);

      if (label === 'Blog') {
        expect(
          (await app.footer.hrefs()).filter((href) => href.includes('/blogs')),
        ).toEqual([]);
      }
    });
  }
});
