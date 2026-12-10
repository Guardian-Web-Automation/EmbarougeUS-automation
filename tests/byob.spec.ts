/**
 * Build-your-own-box suite — automates the EMB_BYOB rows of the QA sheet.
 * 12 test cases: EMB_BYOB_POS_001, 002, 003, 004, 005, BND_006, POS_009,
 * 010, 013, 019 and EMB_BYOB_E2E_023, 024. POS_001's section order is a
 * case of its own, a known failure.
 *
 * Every BYOB card must be one of the singles; the store offers all of
 * them, not only the sheet's six (accepted). Bottles are picked from
 * in-stock ones: a bottle sold out on live is swapped at run time for an
 * in-stock single (a `substituted` note).
 *
 * Mobile renders its own sticky bar and opens "Your box" as a bottom sheet
 * with its own CHECKOUT; desktop opens a panel above the bar and checks out
 * from the bar. The page object picks whichever is showing.
 *
 * Prices are held to utils/pricing.ts. The journeys stop on Shopify's
 * checkout page: nothing is entered there and no order is placed.
 *
 *   npx playwright test tests/byob.spec.ts
 */
import { Page } from '@playwright/test';
import { brand } from '../src/brand.config';
import {
  boxContents,
  expect,
  expectBoxSizes,
  inStockSingles,
  knownIssue,
  singlePrice,
  test,
} from '../src/fixtures';
import { App, createPages, escapeRegExp } from '../src/pages';
import { BOX2, BOX3, SHOW_COMPARE_AT } from '../utils/pricing';

const box = brand.data.buildYourBox;
const sel = brand.selectors.buildYourBox;
const SINGLES = brand.data.pdp.handles;
const PICKS = ['Amarouge', 'Urban Oud', '22° North', 'Arabian Noir'];

/** PICKS, with any bottle sold out on live swapped for an in-stock one. */
async function inStockPicks(page: Page): Promise<string[]> {
  return (await inStockSingles(page, ...PICKS)).map((pick) => pick.name);
}

/** The box reaches the cart within this; CHECKOUT stays disabled until then. */
const CART_WRITE = 10_000;

const money = (value: number) => `${brand.currencySymbol}${value.toFixed(2)}`;

/** What `names` cost bought one by one, each at its own live price. */
async function separately(page: Page, names: string[]): Promise<number> {
  let cents = 0;

  for (const name of names) {
    cents += Math.round((await singlePrice(page, name)) * 100);
  }

  return cents / 100;
}

async function expectBoxPrice(
  app: App,
  price: number,
  struck: number,
): Promise<void> {
  expect(await app.buildYourBox.priceOf(app.buildYourBox.barPrice)).toBeCloseTo(
    price,
    2,
  );
  expect(
    await app.buildYourBox.priceOf(app.buildYourBox.barComparePrice),
  ).toBeCloseTo(struck, 2);
}

/** CHECKOUT in "Your box" when it carries one (mobile), else in the bar. */
async function expectCheckoutEnabled(app: App): Promise<void> {
  const checkout = (await app.buildYourBox.panelCheckout.isVisible())
    ? app.buildYourBox.panelCheckout
    : app.buildYourBox.barCheckout;
  await expect(checkout).toBeVisible();
  await expect(checkout, 'CHECKOUT is enabled').toBeEnabled({
    timeout: CART_WRITE,
  });
}

/** Checkout from the box and read what Shopify charges. */
async function checkoutBox(app: App): Promise<number> {
  await expectCheckoutEnabled(app);
  await app.buildYourBox.checkout();
  await app.checkout.waitUntilOpen();
  await expect(app.checkout.lineItem(box.cartLine(3))).toBeVisible();
  expect(await app.checkout.lineTotal(box.cartLine(3))).toBeCloseTo(BOX3, 2);
  const total = await app.checkout.payableAmount();
  await app.checkout.waitUntilSettled();
  return total;
}

test.describe(`${brand.name} build your own box`, () => {
  test('EMB_BYOB_POS_001 - loads with title, sections, cards and the sticky bar @smoke', async ({
    page,
  }) => {
    const picks = await inStockPicks(page);
    const app = createPages(page);
    await app.buildYourBox.open();

    await test.step('Title and "0 selected"', async () => {
      await expect(app.buildYourBox.title).toHaveText(box.title);
      await expect(app.buildYourBox.selectedCount).toHaveText(
        /^\s*0 selected\s*$/,
      );
    });

    await test.step('Women, Men and Unisex sections', async () => {
      expect((await app.buildYourBox.sectionHeadings()).sort()).toEqual(
        box.sections.map((section) => section.heading).sort(),
      );
    });

    await test.step('Every card at its own price with no struck price', async () => {
      const count = await app.buildYourBox.cards.count();

      for (let index = 0; index < count; index += 1) {
        const card = app.buildYourBox.cards.nth(index);
        const name = await app.buildYourBox.text(
          card.locator(sel.cardName).first(),
        );
        expect(
          await app.buildYourBox.priceOf(card.locator(sel.cardPrice).first()),
          name,
        ).toBe(await singlePrice(page, name));
        await expect(card.locator(sel.cardComparePrice)).toHaveCount(
          Number(SHOW_COMPARE_AT),
        );
      }
    });

    await test.step(`ADD TO BOX on ${picks.join(', ')}`, async () => {
      for (const name of picks) {
        await expect(app.buildYourBox.addButton(name)).toHaveText(
          new RegExp(`^\\s*${box.addLabel}\\s*$`, 'i'),
        );
      }
    });

    await test.step(`Sticky bar: "${box.bar.empty}"`, async () => {
      await expect(app.buildYourBox.bar).toBeVisible();
      expect(await app.buildYourBox.barText()).toContain(box.bar.empty);
    });
  });

  test('EMB_BYOB_POS_001 - sections read Women, Men, Unisex in that order @sanity', async ({
    page,
  }) => {
    knownIssue('BYOB sections ordered Unisex / Men / Women', 'TBD');

    const app = createPages(page);
    await app.buildYourBox.open();

    expect(await app.buildYourBox.sectionHeadings()).toEqual(
      box.sections.map((section) => section.heading),
    );
  });

  test(`EMB_BYOB_POS_002 - every card is one of the ${brand.data.single.count} singles, named and at the single price, no combos or bundles @sanity`, async ({
    page,
  }) => {
    const app = createPages(page);
    await app.buildYourBox.open();
    const count = await app.buildYourBox.cards.count();
    expect(count).toBeGreaterThan(0);

    for (let index = 0; index < count; index += 1) {
      const card = app.buildYourBox.cards.nth(index);
      const link = card.locator(sel.cardName).first();
      const name = await app.buildYourBox.text(link);
      const handle =
        ((await link.getAttribute('href')) ?? '')
          .split('?')[0]
          .split('/')
          .pop() ?? '';

      await test.step(`${name || `card ${index + 1}`}: a single at its own price`, async () => {
        expect(name).not.toBe('');
        expect(SINGLES).toContain(handle);
        expect(`${name} ${handle}`).not.toMatch(brand.data.comboPattern);
        expect(
          await app.buildYourBox.priceOf(card.locator(sel.cardPrice).first()),
        ).toBe(await singlePrice(page, handle));
      });
    }
  });

  test('EMB_BYOB_POS_003 - picking one ticks the card and still asks for 2 or 3 @sanity', async ({
    page,
  }) => {
    const [first] = await inStockPicks(page);
    const app = createPages(page);
    await app.buildYourBox.open();

    await test.step(`ADD TO BOX on ${first}`, async () => {
      await app.buildYourBox.pick(first);
    });

    await test.step('"1 selected", a tick and a quantity stepper', async () => {
      await expect(app.buildYourBox.selectedCount).toHaveText(
        /^\s*1 selected\s*$/,
      );
      await expect(app.buildYourBox.cardTick(first)).toBeVisible();
      await expect(app.buildYourBox.takeOneOutButton(first)).toBeVisible();
      await expect(app.buildYourBox.addAnotherButton(first)).toBeVisible();
      await expect(app.buildYourBox.cardQuantity(first)).toHaveText('1');
      await expect(app.buildYourBox.addButton(first)).toHaveCount(0);
    });

    await test.step('The bar still asks for 2 or 3', async () => {
      const bar = await app.buildYourBox.barText();
      expect(bar).toMatch(box.bar.locked);
      expect(bar).not.toContain(box.bar.twoUnlocked);
    });
  });

  test(`EMB_BYOB_POS_004 - picking two unlocks the box-of-2 price @smoke`, async ({
    page,
  }) => {
    const [first, second] = await inStockPicks(page);
    const app = createPages(page);
    const struck = await separately(page, [first, second]);
    const saving = struck - BOX2;
    await app.buildYourBox.buildBox([first, second]);

    await test.step(`"${box.bar.twoUnlocked}", "${box.bar.twoHint}", "${box.bar.saving} ${money(saving)}"`, async () => {
      const bar = await app.buildYourBox.barText();
      expect(bar).toContain(box.bar.twoUnlocked);
      expect(bar).toContain(box.bar.twoHint);
      expect(bar).toContain(`${box.bar.saving} ${money(saving)}`);
    });

    await test.step(`${money(BOX2)} struck ${money(struck)}`, async () => {
      await expectBoxPrice(app, BOX2, struck);
    });
  });

  test(`EMB_BYOB_POS_005 - picking three completes the box at the box-of-3 price @smoke`, async ({
    page,
    isMobile,
  }) => {
    const [first, second, third] = await inStockPicks(page);
    const app = createPages(page);
    const struck = await separately(page, [first, second, third]);
    const saving = struck - BOX3;
    await app.buildYourBox.buildBox([first, second, third]);

    // Only the mobile bar carries "You save"; desktop shows CHECKOUT there.
    await test.step(`"${box.bar.complete}", "${box.bar.bestValue(money(BOX3))}", "${box.bar.saving} ${money(saving)}" (mobile)`, async () => {
      await expect(app.buildYourBox.selectedCount).toHaveText(
        /^\s*3 selected\s*$/,
      );
      const bar = await app.buildYourBox.barText();
      expect(bar).toContain(box.bar.complete);
      expect(bar).toContain(box.bar.bestValue(money(BOX3)));

      if (isMobile) {
        expect(bar).toContain(`${box.bar.saving} ${money(saving)}`);
      } else {
        await expect(app.buildYourBox.barCheckout).toBeVisible();
      }
    });

    await test.step(`${money(BOX3)} struck ${money(struck)}`, async () => {
      await expectBoxPrice(app, BOX3, struck);
    });
  });

  test('EMB_BYOB_BND_006 - a fourth perfume cannot be added @sanity', async ({
    page,
  }) => {
    const [first, second, third, fourth] = await inStockPicks(page);
    const app = createPages(page);
    await app.buildYourBox.buildBox([first, second, third]);

    await test.step('Every other ADD TO BOX and every + is disabled', async () => {
      const count = await app.buildYourBox.addButtons.count();

      for (let index = 0; index < count; index += 1) {
        await expect(app.buildYourBox.addButtons.nth(index)).toBeDisabled();
      }

      for (const name of [first, second, third]) {
        await expect(app.buildYourBox.addAnotherButton(name)).toBeDisabled();
      }
    });

    await test.step(`Tap ADD TO BOX on ${fourth}: the count stays 3`, async () => {
      await app.buildYourBox.addButton(fourth).click({ force: true });
      await expect(app.buildYourBox.selectedCount).toHaveText(
        /^\s*3 selected\s*$/,
      );
      await expect(app.buildYourBox.cardTick(fourth)).toHaveCount(0);
    });
  });

  test(`EMB_BYOB_POS_009 - − takes one out and reprices the box to the box-of-2 price @sanity`, async ({
    page,
  }) => {
    const [first, second, third] = await inStockPicks(page);
    const app = createPages(page);
    await app.buildYourBox.buildBox([first, second, third]);

    await test.step(`Tap − on ${third}`, async () => {
      await app.buildYourBox.takeOneOut(third);
    });

    await test.step(`"2 selected" at ${money(BOX2)}`, async () => {
      await expect(app.buildYourBox.selectedCount).toHaveText(
        /^\s*2 selected\s*$/,
      );
      await expect(app.buildYourBox.addButton(third)).toBeEnabled();
      expect(await app.buildYourBox.barText()).toContain(box.bar.twoUnlocked);
      await expectBoxPrice(app, BOX2, await separately(page, [first, second]));
    });
  });

  test('EMB_BYOB_POS_010 - "View your box" lists the bottles, the box offer and CHECKOUT @sanity', async ({
    page,
  }) => {
    const [first, second, third] = await inStockPicks(page);
    const app = createPages(page);
    const rows = box.panelRows;
    const subtotal = await separately(page, [first, second, third]);
    await app.buildYourBox.buildBox([first, second, third]);

    await test.step('Open "View your box"', async () => {
      await app.buildYourBox.openBox();
    });

    await test.step(`"${box.panelTitle.label} ${box.panelTitle.count(3)}" with the three bottles`, async () => {
      expect(await app.buildYourBox.panelTitleText()).toBe(
        `${box.panelTitle.label} ${box.panelTitle.count(3)}`,
      );
      expect(await app.buildYourBox.panelNames()).toEqual([
        first,
        second,
        third,
      ]);
      expect(await app.buildYourBox.panelImageCount()).toBe(3);
    });

    await test.step(`${rows.subtotal} ${money(subtotal)}, ${rows.offer} −${money(subtotal - BOX3)}, ${rows.total} ${money(BOX3)}`, async () => {
      const row = (label: string, value: string) =>
        new RegExp(`^${escapeRegExp(label)}\\s*${value}$`);

      await expect(app.buildYourBox.panelRows).toHaveText([
        row(
          `${rows.subtotal} ${box.panelTitle.count(3)}`,
          escapeRegExp(money(subtotal)),
        ),
        row(rows.offer, `[−-]${escapeRegExp(money(subtotal - BOX3))}`),
        row(rows.total, escapeRegExp(money(BOX3))),
      ]);
    });

    await test.step('CHECKOUT is offered', async () => {
      await expectCheckoutEnabled(app);
    });
  });

  test(`EMB_BYOB_POS_013 - two picks are one "${box.cartLine(2)}" cart line at the box-of-2 price @smoke`, async ({
    page,
  }) => {
    const [first, second] = await inStockPicks(page);
    const app = createPages(page);
    const line = box.cartLine(2);
    await app.buildYourBox.buildBox([first, second]);

    await test.step('Open the cart', async () => {
      await app.header.openCart();
    });

    const details =
      await test.step(`One "${line}" line with both names at ${money(BOX2)}`, async () => {
        await expect(app.cartDrawer.lineFor(line)).toBeVisible({
          timeout: CART_WRITE,
        });
        await expect(app.cartDrawer.lines).toHaveCount(1);
        const lineDetails = await app.cartDrawer.lineDetails(line);
        expect(lineDetails).toContainEqual(
          expect.stringMatching(boxContents([first, second])),
        );
        expect(await app.cartDrawer.linePriceOf(line)).toBeCloseTo(BOX2, 2);
        return lineDetails;
      });

    await test.step('The line links nowhere', async () => {
      const url = page.url();
      await expect(app.cartDrawer.lineFor(line).locator('a')).toHaveCount(0);
      await app.cartDrawer
        .lineFor(line)
        .getByText(line, { exact: true })
        .click();
      expect(page.url()).toBe(url);
      await app.cartDrawer.waitUntilOpen();
    });

    await expectBoxSizes(details, [first, second]);
  });

  test(`EMB_BYOB_POS_019 - CHECKOUT takes "${box.cartLine(3)}" to Shopify at the box-of-3 price @e2e`, async ({
    page,
  }) => {
    const [first, second, third] = await inStockPicks(page);
    const app = createPages(page);
    await app.buildYourBox.buildBox([first, second, third]);

    await test.step('CHECKOUT is enabled', async () => {
      await expectCheckoutEnabled(app);
    });

    const cartTotal = await test.step('Read the cart total', async () => {
      await app.header.openCart();
      const total = await app.cartDrawer.totalValue();
      expect(total).toBeCloseTo(BOX3, 2);
      await app.cartDrawer.close();
      return total;
    });

    await test.step(`CHECKOUT: ${box.cartLine(3)} at ${money(BOX3)}, total = cart`, async () => {
      expect(await checkoutBox(app)).toBeCloseTo(cartTotal, 2);
    });
  });

  test(`EMB_BYOB_E2E_023 - Menu > BYOB > pick 3 > View box > CHECKOUT at the box-of-3 price @e2e`, async ({
    page,
  }) => {
    const [first, second, third] = await inStockPicks(page);
    const app = createPages(page);
    const byob = brand.data.menu.links.find((link) => link.label === 'BYOB');

    if (!byob) {
      throw new Error('No BYOB menu link');
    }

    await test.step('Menu > BYOB', async () => {
      await app.home.open();
      await app.header.navigateTo(byob.label, byob.path);
      await expect(app.buildYourBox.addButtons.first()).toBeVisible();
    });

    await test.step('Pick three and view the box', async () => {
      for (const name of [first, second, third]) {
        await app.buildYourBox.pick(name);
      }

      await app.buildYourBox.openBox();
    });

    await test.step(`CHECKOUT: ${money(BOX3)}`, async () => {
      expect(await checkoutBox(app)).toBeCloseTo(BOX3, 2);
    });
  });

  test(`EMB_BYOB_E2E_024 - change of mind: swap a bottle in "Your box", then CHECKOUT at the box-of-3 price @e2e`, async ({
    page,
  }) => {
    const [first, second, third, fourth] = await inStockPicks(page);
    const app = createPages(page);
    await app.buildYourBox.buildBox([first, second, third]);

    await test.step(`Remove ${second} in "Your box"`, async () => {
      await app.buildYourBox.openBox();
      await app.buildYourBox.removeFromBox(second);
      await app.buildYourBox.closeBox();
    });

    await test.step(`Pick ${fourth}`, async () => {
      await app.buildYourBox.pick(fourth);
    });

    await test.step('The box holds the final three', async () => {
      await app.buildYourBox.openBox();
      expect((await app.buildYourBox.panelNames()).sort()).toEqual(
        [first, third, fourth].sort(),
      );
      expect(await app.buildYourBox.panelTitleText()).toBe(
        `${box.panelTitle.label} ${box.panelTitle.count(3)}`,
      );
    });

    await test.step(`CHECKOUT: ${money(BOX3)}`, async () => {
      expect(await checkoutBox(app)).toBeCloseTo(BOX3, 2);
    });
  });
});
