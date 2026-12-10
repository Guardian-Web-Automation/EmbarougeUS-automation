/**
 * Header & menu suite — automates the EMB_MENU rows of the QA sheet.
 * 18 test cases: EMB_MENU_POS_001, 002, 006, 007, 008, 015, 016, 017, 021,
 * 022, 023, 024, 025, 027, 028, 030, 031 and EMB_MENU_E2E_020.
 *
 * The hamburger is display:none from 768px up, so POS_001, 002, 022 and
 * E2E_020 run on the mobile projects only. POS_006/007/008 tap the
 * hamburger menu on mobile and the header nav on desktop. POS_015, 021,
 * 027, 028, 030 and 031 run at 1440px on desktop only.
 *
 * Prices are held to utils/pricing.ts.
 *
 *   npx playwright test tests/menu.spec.ts --project=desktop-chrome
 */
import { brand } from '../src/brand.config';
import { expect, knownIssue, singlePrice, test } from '../src/fixtures';
import { createPages, escapeRegExp } from '../src/pages';
import { TOLERANCE, singlesTotal } from '../utils/pricing';

const menu = brand.data.menu;
const cart = brand.data.cart;
const link = (label: string) => {
  const found = menu.links.find((entry) => entry.label === label);

  if (!found) {
    throw new Error(`No menu link "${label}"`);
  }

  return found;
};

const CATEGORIES = ['Women', 'Men', 'Unisex'];
const TABS = ['All', ...CATEGORIES];
const isCollection = (path: string): boolean =>
  path.startsWith('/collections/');
const COLLECTION_TABS = menu.links.filter((entry) => isCollection(entry.path));

const DESKTOP = { width: 1440, height: 900 };

const near = (actual: number, expected: number) =>
  Math.abs(actual - expected) <= TOLERANCE + 1e-9;

test.describe(`${brand.name} header and menu`, () => {
  test('EMB_MENU_POS_001 - hamburger opens the nav menu @smoke @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();

    await test.step('Tap Open menu', async () => {
      await app.header.openMenu();
    });

    await test.step('The panel shows the logo, X, nav, account links and socials', async () => {
      await expect(app.header.menuLogo).toBeVisible();
      await expect(app.header.menuClose).toBeVisible();

      for (const entry of [...menu.links, ...menu.accountLinks]) {
        await expect(app.header.menuLink(entry.label)).toBeVisible();
        await expect(app.header.menuLink(entry.label)).toHaveAttribute(
          'href',
          entry.path,
        );
      }

      for (const social of menu.socials) {
        await expect(
          app.header.menu.getByRole('link', { name: social }),
        ).toBeVisible();
      }
    });
  });

  test('EMB_MENU_POS_002 - X closes the menu @sanity @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openMenu();

    await test.step('Tap X', async () => {
      await app.header.closeMenu();
    });

    await test.step('The menu is gone and the page behind responds', async () => {
      await expect(app.header.menu).toHaveAttribute('inert', '');
      await expect(app.header.menuButton).toHaveAttribute(
        'aria-expanded',
        'false',
      );
      await page.evaluate(() => window.scrollBy(0, 600));
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(0);
    });
  });

  test('EMB_MENU_POS_006 - Shop All opens /collections/all with its products @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    const shopAll = link('Shop All');
    await app.home.open();
    const onMobile = await app.header.isMobileLayout();

    await test.step('Tap Shop All', async () => {
      await app.header.navigateTo(shopAll.label, shopAll.path);
    });

    if (onMobile) {
      await test.step('The menu closes', async () => {
        expect(await app.header.isMenuOpen()).toBe(false);
      });
    }

    await test.step('The collection shows its products', async () => {
      await expect(page).toHaveURL(new RegExp(`${shopAll.path}(\\?|$)`));
      await expect(app.collection.productCards.first()).toBeVisible();
      await app.collection.waitUntilSettled();
    });
  });

  test('EMB_MENU_POS_007 - Women, Men and Unisex open their collections @sanity', async ({
    page,
  }) => {
    const app = createPages(page);

    for (const label of CATEGORIES) {
      const entry = link(label);

      await test.step(`Tap ${label}`, async () => {
        await app.home.open();
        await app.header.navigateTo(entry.label, entry.path);
      });

      await test.step(`${entry.path} opens with the ${label} tab selected`, async () => {
        if (await app.header.isMobileLayout()) {
          expect(await app.header.isMenuOpen()).toBe(false);
        }

        await expect
          .poll(() => app.collection.text(app.collection.activeCategory))
          .toMatch(new RegExp(`^\\s*${label}\\s*$`, 'i'));
        await expect(app.collection.productCards.first()).toBeVisible();
      });
    }
  });

  test('EMB_MENU_POS_008 - BYOB opens Build Your Own Box @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    const byob = link('BYOB');
    await app.home.open();

    await test.step('Tap BYOB', async () => {
      await app.header.navigateTo(byob.label, byob.path);
    });

    await test.step(`${byob.path} opens`, async () => {
      if (await app.header.isMobileLayout()) {
        expect(await app.header.isMenuOpen()).toBe(false);
      }

      await expect(app.buildYourBox.title).toBeVisible();
      await expect(app.buildYourBox.addButtons.first()).toBeVisible();
    });
  });

  test('EMB_MENU_POS_015 - each desktop nav link opens its page and is styled active @sanity @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);

    for (const entry of menu.links) {
      await test.step(`Click ${entry.label}`, async () => {
        await app.home.open();
        await app.header.navLink(entry.label).click();
        await app.home.waitForPath(new RegExp(`${escapeRegExp(entry.path)}$`));
      });

      await test.step(`${entry.path} opens with ${entry.label} styled active`, async () => {
        await expect(page.locator('main')).toBeVisible();

        if (isCollection(entry.path)) {
          const active = app.collection.tabTo(entry.path);
          await expect(active).toBeVisible();
          await expect(active).toHaveAttribute('aria-current', 'page');
          await expect(app.collection.activeCategory).toHaveAttribute(
            'href',
            entry.path,
          );
        } else {
          const active = app.header.navLinkTo(entry.path);
          await expect(active).toBeVisible();
          await expect.poll(() => app.header.isStyledActive(active)).toBe(true);
        }
      });
    }
  });

  test('EMB_MENU_POS_016 - logo opens home from any page @sanity', async ({
    page,
  }) => {
    const app = createPages(page);

    for (const path of [
      link('Women').path,
      '/products/amarouge',
      brand.paths.buildYourBox,
    ]) {
      await test.step(`Tap the logo on ${path}`, async () => {
        await app.home.goto(path);
        await app.header.logo.click();
        await app.home.waitForPath(
          new URL(brand.paths.home, brand.baseUrl).href,
        );
        await expect(app.home.hero).toBeVisible();
      });
    }
  });

  test('EMB_MENU_POS_017 - cart badge shows the item count @smoke', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(brand.paths.allProducts);

    await test.step('No badge while the cart is empty', async () => {
      await expect(app.header.cartBadge).toHaveCount(0);
      expect(await app.header.cartCount()).toBe(0);
    });

    const card = await app.collection.firstAddableCard(page.locator('main'));

    for (const expected of [1, 2]) {
      await test.step(`Add a product: the badge reads ${expected}`, async () => {
        await card.addToCart();
        await app.cartDrawer.waitUntilOpen();
        await expect(app.header.cartBadge).toHaveText(String(expected));
        await app.cartDrawer.close();
      });
    }
  });

  test('EMB_MENU_E2E_020 - menu category sweep: Women + Men product to cart @e2e @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    const added: string[] = [];
    const prices: { price: number }[] = [];

    await app.home.open();

    for (const label of ['Women', 'Men']) {
      const entry = link(label);

      await test.step(`Menu > ${label} > add a product`, async () => {
        await app.header.navigateTo(entry.label, entry.path);
        await expect(app.collection.tabTo(entry.path)).toHaveAttribute(
          'aria-current',
          'page',
        );
        await expect(app.collection.productCards.first()).toBeVisible();
        const card = await app.collection.firstAddableCard(
          page.locator('main'),
        );
        added.push(await card.nameText());
        const price = await singlePrice(page, await card.handleText());
        expect(await card.priceValue()).toBe(price);
        prices.push({ price });
        await card.addToCart();
        await app.cartDrawer.waitUntilOpen();
        await app.cartDrawer.close();
      });
    }

    const total = singlesTotal(...prices);

    await test.step(`Open the cart: two items, 15% off, total ${total}`, async () => {
      await app.header.openCart();
      await expect(app.cartDrawer.lines).toHaveCount(2);
      expect((await app.cartDrawer.lineNames()).sort()).toEqual(added.sort());

      const subtotal = await app.cartDrawer.summaryValue(
        cart.summaryRows.subtotal,
      );
      expect(
        near(
          subtotal,
          prices.reduce((sum, { price }) => sum + price, 0),
        ),
      ).toBe(true);
      expect(
        near(
          await app.cartDrawer.summaryValue(cart.summaryRows.discounts),
          subtotal - total,
        ),
      ).toBe(true);
      expect(near(await app.cartDrawer.totalValue(), total)).toBe(true);
    });
  });

  test('EMB_MENU_POS_021 - desktop nav reads SHOP ALL, WOMEN, MEN, UNISEX, BYOB @smoke @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.home.open();

    await expect(app.header.nav).toBeVisible();
    expect(await app.header.navLabels()).toEqual(
      menu.links.map((entry) => entry.label.toUpperCase()),
    );
  });

  test('EMB_MENU_POS_022 - menu lists Women, Men, Unisex in order @sanity @mobile-only', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.header.openMenu();

    const links = app.header.menu.locator('a');
    const labels: string[] = [];

    for (let index = 0; index < (await links.count()); index += 1) {
      const label = await app.header.text(links.nth(index));

      if (CATEGORIES.includes(label)) {
        labels.push(label);
      }
    }

    expect(labels).toEqual(CATEGORIES);
  });

  test('EMB_MENU_POS_023 - collection tabs read All, Women, Men, Unisex @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.collection.open(brand.paths.allProducts);

    await expect(app.collection.tabs.first()).toBeVisible();
    const labels: string[] = [];

    for (
      let index = 0;
      index < (await app.collection.tabs.count());
      index += 1
    ) {
      labels.push(await app.collection.text(app.collection.tabs.nth(index)));
    }

    expect(labels).toEqual(TABS);
  });

  test('EMB_MENU_POS_024 - Shop By Category tiles read Women, Men, Unisex @sanity', async ({
    page,
  }) => {
    const app = createPages(page);
    await app.home.open();
    await app.home.shopByCategory.scrollIntoViewIfNeeded();
    const tiles = app.home.shopByCategory.locator('a');
    const labels: string[] = [];

    for (let index = 0; index < (await tiles.count()); index += 1) {
      labels.push(await app.home.text(tiles.nth(index)));
    }

    expect(labels).toEqual(CATEGORIES);
  });

  test('EMB_MENU_POS_025 - BYOB sections read Women, Men, Unisex @sanity', async ({
    page,
  }) => {
    knownIssue('BYOB sections ordered Unisex / Men / Women', 'TBD');

    const app = createPages(page);
    await app.buildYourBox.open();

    expect(await app.buildYourBox.sectionHeadings()).toEqual(CATEGORIES);
  });

  test('EMB_MENU_POS_027 - collection tab bar stays at the top on scrolling down @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.collection.open(link('Women').path);
    await expect(app.collection.tabBar).toBeInViewport();

    await test.step('Scroll down 400px', async () => {
      await page.evaluate(() => window.scrollBy(0, 400));
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(0);
    });

    await test.step('The tab bar stays in view, pinned to the top', async () => {
      await expect(app.collection.tabBar).toBeInViewport();
      await expect
        .poll(async () => (await app.collection.tabBar.boundingBox())?.y)
        .toBeLessThanOrEqual(1);
    });
  });

  test('EMB_MENU_POS_028 - collection tab bar is still shown on scrolling back up @regression @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.collection.open(brand.paths.allProducts);

    await test.step('Scroll down 400px', async () => {
      await page.evaluate(() => window.scrollBy(0, 400));
      await expect
        .poll(() => page.evaluate(() => window.scrollY))
        .toBeGreaterThan(300);
    });

    await test.step('Scroll back up a little', async () => {
      await page.evaluate(() => window.scrollBy(0, -100));
    });

    await test.step('The tab bar is still in view, pinned to the top', async () => {
      await expect(app.collection.tabBar).toBeInViewport();
      await expect
        .poll(async () => (await app.collection.tabBar.boundingBox())?.y)
        .toBeLessThanOrEqual(1);
    });
  });

  test('EMB_MENU_POS_030 - collection page top bar shows the collection links @sanity @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);
    await app.collection.open(link('Women').path);

    for (const entry of COLLECTION_TABS) {
      const tab = app.collection.tabTo(entry.path);
      await expect(tab).toBeVisible();
      await expect(tab).toBeEnabled();
    }
  });

  test('EMB_MENU_POS_031 - each top-bar collection link opens its collection @sanity @desktop-only', async ({
    page,
  }) => {
    await page.setViewportSize(DESKTOP);
    const app = createPages(page);

    for (const entry of COLLECTION_TABS) {
      await test.step(`Click ${entry.label} in the top bar`, async () => {
        await app.collection.open(link('Women').path);
        const tab = app.collection.tabTo(entry.path);
        await expect(tab).toBeVisible();
        await tab.click();
        await app.home.waitForPath(new RegExp(`${escapeRegExp(entry.path)}$`));
      });
    }
  });
});
