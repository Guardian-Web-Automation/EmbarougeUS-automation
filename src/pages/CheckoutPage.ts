/**
 * Shopify's hosted checkout.
 *
 * The suite reads the order summary only — it never enters contact or
 * payment details and never places an order.
 */
import { expect, Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { BasePage, escapeRegExp, parsePrice } from './BasePage';

const sel = brand.selectors.checkout;

/** "Subtotal", which may go on to count the items. */
const SUBTOTAL = new RegExp(`^${sel.subtotalRowHeader}\\b`, 'i');

export class CheckoutPage extends BasePage {
  private readonly tables = this.page.locator(sel.table);

  /**
   * One row per line item, after a header row. Mobile renders the summary
   * more than once (header, page foot, a hidden copy), so the table is
   * picked by what it holds and that it is shown, not by its place.
   */
  readonly lineItems = this.tables
    .filter({ hasNot: this.page.locator(sel.rowHeader) })
    .filter({ visible: true })
    .first();

  /** Subtotal, discounts, Shipping, Total: the shown table that has them. */
  readonly totals = this.tables
    .filter({
      has: this.page.locator(sel.rowHeader, {
        hasText: SUBTOTAL,
      }),
    })
    .filter({ visible: true })
    .first();

  readonly summaryToggle = this.visibleOf(sel.summaryToggle);

  /** Its rows with cells, so without the header row. */
  readonly lineRows = this.lineItems.locator(sel.row).filter({
    has: this.page.locator(sel.cell),
  });

  readonly heading = this.visibleOf(sel.heading);
  readonly country = this.page.locator(sel.country).first();

  /**
   * Opens the order summary, which mobile folds away behind a toggle.
   * The server-rendered summary shows unfolded until hydration folds it,
   * so the toggle's own state decides, not the table's visibility.
   */
  async waitUntilOpen(): Promise<void> {
    await expect(this.page).toHaveURL(sel.url, { timeout: 60_000 });
    await expect(this.tables.first()).toBeAttached({ timeout: 45_000 });
    await expect(async () => {
      if (await this.summaryToggle.isVisible()) {
        if (
          (await this.summaryToggle.getAttribute('aria-expanded')) !== 'true'
        ) {
          await this.summaryToggle.click();
        }

        await expect(this.summaryToggle).toHaveAttribute(
          'aria-expanded',
          'true',
          { timeout: 2_000 },
        );
      }

      await expect(this.lineItems).toBeVisible({ timeout: 2_000 });
      await expect(this.totals).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 45_000 });
  }

  /** The totals row headed exactly `header`, or matching it as a pattern. */
  private totalsRow(header: string | RegExp): Locator {
    return this.totals
      .locator(sel.row)
      .filter({
        has: this.page.locator(sel.rowHeader, {
          hasText:
            typeof header === 'string'
              ? new RegExp(`^${header}$`, 'i')
              : header,
        }),
      })
      .first();
  }

  async lineItemsText(): Promise<string> {
    return this.text(this.lineItems);
  }

  /** The line-item row for `name`, e.g. "Quantity 2 Amarouge 100ml 2 $69.98". */
  lineItem(name: string): Locator {
    return this.lineItems.locator(sel.row).filter({ hasText: name }).first();
  }

  /** The quantity badge on the line's image: "Quantity 2" -> 2. */
  async lineQuantity(name: string): Promise<number> {
    const badge = await this.text(
      this.lineItem(name).locator(sel.cell).first(),
    );
    const match = badge.match(/(\d+)$/);

    if (!match) {
      throw new Error(`No quantity badge on the ${name} line: "${badge}"`);
    }

    return Number(match[1]);
  }

  /** The Country/Region the delivery form has selected, by its label. */
  async countryName(): Promise<string> {
    return this.country.evaluate(
      (select: HTMLSelectElement) =>
        select.options[select.selectedIndex]?.text.trim() ?? '',
    );
  }

  /** The row's figures: the last amount is the line total. */
  async lineTotal(name: string): Promise<number> {
    const amounts = (await this.text(this.lineItem(name))).match(
      /\$\s?[\d,]+(?:\.\d+)?/g,
    );

    if (!amounts?.length) {
      throw new Error(`No amount in the ${name} line`);
    }

    return parsePrice(amounts[amounts.length - 1]);
  }

  /**
   * A discount the checkout applied, by its title. Shopify renders a
   * product discount under each line item it applies to, and an order
   * discount as a row of its own in the totals.
   */
  private discountLines(title: string): Locator {
    return this.lineItems
      .locator(sel.discount)
      .filter({ hasText: new RegExp(escapeRegExp(title)) })
      .or(this.totalsRow(escapeRegExp(title)));
  }

  discountLine(title: string): Locator {
    return this.discountLines(title).first();
  }

  /** What the discount takes off, summed over every line it applies to. */
  async discountAmount(title: string): Promise<number> {
    let total = 0;

    for (const text of await this.discountLines(title).allInnerTexts()) {
      const amounts = text.match(/\$\s?[\d,]+(?:\.\d+)?/g);
      total += amounts ? parsePrice(amounts[amounts.length - 1]) : 0;
    }

    return total;
  }

  /** The last amount in a totals row, or 0 when the row or amount is absent. */
  private async rowAmount(header: string | RegExp): Promise<number> {
    const row = this.totalsRow(header);

    if (!(await row.count())) {
      return 0;
    }

    const amounts = (await this.text(row)).match(/\$\s?[\d,]+(?:\.\d+)?/g);
    return amounts?.length ? parsePrice(amounts[amounts.length - 1]) : 0;
  }

  /**
   * What the checkout charges, from the Total row. The page is served with
   * a $0.00 placeholder there until Shopify's Proposal query (let through
   * by the checkout guard) works the Total out, so this waits for it.
   */
  async payableAmount(): Promise<number> {
    let total = 0;

    await expect
      .poll(
        async () => {
          total = await this.rowAmount(sel.totalRowHeader);
          return total;
        },
        {
          message: `Total row: "${sel.totalRowHeader}" with an amount`,
          timeout: 30_000,
        },
      )
      .toBeGreaterThan(0);

    return total;
  }
}
