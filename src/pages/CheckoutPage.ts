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

export class CheckoutPage extends BasePage {
  /** First table: one row per line item, after a header row. */
  readonly lineItems = this.page.locator(sel.table).first();

  /** Second table: Subtotal, discounts, Shipping, Total. */
  readonly totals = this.page.locator(sel.table).nth(1);

  readonly summaryToggle = this.visibleOf(sel.summaryToggle);

  /** Its rows with cells, so without the header row. */
  readonly lineRows = this.lineItems.locator(sel.row).filter({
    has: this.page.locator(sel.cell),
  });

  readonly heading = this.visibleOf(sel.heading);
  readonly country = this.page.locator(sel.country).first();

  /** Opens the order summary, which mobile folds away behind a toggle. */
  async waitUntilOpen(): Promise<void> {
    await expect(this.page).toHaveURL(sel.url, { timeout: 60_000 });
    await expect(this.lineItems).toBeAttached({ timeout: 45_000 });
    await expect(async () => {
      if (
        !(await this.lineItems.isVisible()) &&
        (await this.summaryToggle.isVisible())
      ) {
        await this.summaryToggle.click();
      }

      await expect(this.lineItems).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 45_000 });
    await expect(this.totals).toBeVisible();
  }

  private totalsRow(header: string): Locator {
    return this.totals
      .locator(sel.row)
      .filter({
        has: this.page.locator(sel.rowHeader, {
          hasText: new RegExp(`^${header}$`, 'i'),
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

  async payableAmount(): Promise<number> {
    const total = this.totalsRow(sel.totalRowHeader);
    const amounts = (await this.text(total)).match(/\$\s?[\d,]+(?:\.\d+)?/g);

    if (!amounts?.length) {
      throw new Error(
        `No amount in the Total row: "${await this.text(total)}"`,
      );
    }

    return parsePrice(amounts[amounts.length - 1]);
  }
}
