/** The slide-out cart, shown after add-to-cart. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../../brand.config';
import { BasePage, escapeRegExp, parsePrice } from '../BasePage';

const sel = brand.selectors.cartDrawer;
const cart = brand.data.cart;

const exactly = (text: string): RegExp =>
  new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i');

export class CartDrawer extends BasePage {
  readonly root = this.page.locator(sel.root).first();
  readonly panel = this.root.locator(sel.panel).first();
  readonly title = this.root.locator(sel.title).first();
  readonly backdrop = this.root.locator(sel.backdrop).first();
  readonly rewardsBar = this.root.locator(sel.rewardsBar).first();
  readonly rewardsLabel = this.root.locator(sel.rewardsLabel).first();
  readonly lines = this.root.locator(sel.line);
  readonly shopAllLink = this.root.locator(sel.shopAllLink).first();
  readonly estimatedTotal = this.root.locator(sel.estimatedTotal).first();
  readonly checkoutButton = this.root.locator(sel.checkoutButton).first();
  readonly closeButton = this.root.locator(sel.closeButton).first();

  /** The drawer is always in the DOM; a class shows it. */
  async waitUntilOpen(timeout = 30_000): Promise<void> {
    await expect(this.root).toHaveClass(
      new RegExp(`\\b${escapeRegExp(sel.openClass)}\\b`),
      { timeout },
    );
  }

  async close(): Promise<void> {
    await this.closeButton.click();
    await this.waitUntilClosed();
  }

  async waitUntilClosed(): Promise<void> {
    await expect(this.root).not.toHaveClass(
      new RegExp(`\\b${escapeRegExp(sel.openClass)}\\b`),
    );
    // The page behind only takes clicks again once the drawer goes inert.
    await expect(this.root).toHaveAttribute('inert', '');
  }

  /** Taps the dimmed page beside the drawer. */
  async closeByBackdrop(): Promise<void> {
    await this.backdrop.click();
    await this.waitUntilClosed();
  }

  async closeByEscape(): Promise<void> {
    await this.page.keyboard.press('Escape');
    await this.waitUntilClosed();
  }

  /** The backdrop has no width once the drawer fills the viewport. */
  async hasBackdrop(): Promise<boolean> {
    return ((await this.backdrop.boundingBox())?.width ?? 0) > 0;
  }

  /** A block of the drawer by its heading, e.g. "Recommended for you". */
  section(heading: string): Locator {
    return this.root
      .locator(sel.section)
      .filter({
        has: this.page.locator(sel.sectionHeading, {
          hasText: exactly(heading),
        }),
      })
      .first();
  }

  /** Products a section offers, with their price, in render order. */
  async suggestions(
    heading: string = cart.recommendationsHeading,
  ): Promise<{ name: string; handle: string; price: number }[]> {
    const items = this.section(heading).locator(sel.suggestion);
    await expect(items.first()).toBeAttached();
    const result: { name: string; handle: string; price: number }[] = [];

    for (let index = 0; index < (await items.count()); index += 1) {
      const name = items.nth(index).locator(sel.suggestionName).first();
      result.push({
        name: await this.text(name),
        handle:
          ((await name.getAttribute('href')) ?? '')
            .split('?')[0]
            .split('/')
            .pop() ?? '',
        price: await this.priceOf(
          items.nth(index).locator(sel.suggestionPrice).first(),
        ),
      });
    }

    return result;
  }

  /** Taps "Add <name> to bag" and waits for its line. */
  /**
   * Adds a recommendation and waits for the cart to settle on it: a line
   * shown at once can still be dropped when the add does not go through.
   */
  async addSuggestion(name: string): Promise<void> {
    const before = await this.lines.count();
    await this.root
      .locator(`${sel.suggestionAdd}[aria-label="Add ${name} to bag"]`)
      .click();
    await this.waitUntilSettled();
    await expect(this.lineFor(name)).toBeVisible();
    await expect(this.lines).toHaveCount(before + 1);
  }

  /** The line for a product, by name. */
  lineFor(name: string): Locator {
    return this.lines
      .filter({
        has: this.page.locator(sel.lineName, {
          hasText: new RegExp(`^\\s*${escapeRegExp(name)}\\s*$`),
        }),
      })
      .first();
  }

  async lineNames(): Promise<string[]> {
    const names: string[] = [];

    for (let index = 0; index < (await this.lines.count()); index += 1) {
      names.push(await this.lineName(index));
    }

    return names;
  }

  line(index: number): Locator {
    return this.lines.nth(index);
  }

  async lineName(index: number): Promise<string> {
    return this.text(this.line(index).locator(sel.lineName).first());
  }

  /** The line's total: unit price × quantity. */
  async linePrice(index: number): Promise<number> {
    return this.priceOf(this.line(index).locator(sel.linePrice).first());
  }

  async lineQuantity(index: number): Promise<number> {
    return Number(
      await this.text(this.line(index).locator(sel.lineQuantity).first()),
    );
  }

  async totalValue(): Promise<number> {
    return parsePrice(await this.text(this.estimatedTotal));
  }

  /** A figure from the summary, e.g. "Subtotal"; discounts read as positive. */
  async summaryValue(label: string): Promise<number> {
    return parsePrice(
      await this.text(this.summaryRow(label).locator(sel.summaryValue)),
    );
  }

  /** A row of the summary by its label, e.g. "Discounts". */
  summaryRow(label: string): Locator {
    return this.root
      .locator(sel.summaryRow)
      .filter({
        has: this.page.locator(sel.summaryLabel, { hasText: exactly(label) }),
      })
      .first();
  }

  async rewardsText(): Promise<string> {
    return this.text(this.rewardsLabel);
  }

  /** The copy under a line's name: variant and notes, or what a set holds. */
  async lineDetails(name: string): Promise<string[]> {
    return (
      await this.lineFor(name).locator(sel.lineDetails).allTextContents()
    ).map((text) => text.replace(/\s+/g, ' ').trim());
  }

  async lineQuantityOf(name: string): Promise<number> {
    return Number(
      await this.text(this.lineFor(name).locator(sel.lineQuantity).first()),
    );
  }

  async linePriceOf(name: string): Promise<number> {
    return this.priceOf(this.lineFor(name).locator(sel.linePrice).first());
  }

  async lineComparePriceOf(name: string): Promise<number> {
    return this.priceOf(
      this.lineFor(name).locator(sel.lineComparePrice).first(),
    );
  }

  /** Steps a line's quantity and waits for the cart to settle on it. */
  async changeQuantity(name: string, by: 1 | -1): Promise<void> {
    const line = this.lineFor(name);
    const next = (await this.lineQuantityOf(name)) + by;
    await line
      .locator(by > 0 ? sel.increaseButton : sel.decreaseButton)
      .first()
      .click();
    await expect(line.locator(sel.lineQuantity).first()).toHaveText(
      String(next),
    );
  }

  async remove(name: string): Promise<void> {
    const count = await this.lines.count();
    await this.lineFor(name).locator(sel.removeButton).first().click();
    await expect(this.lines).toHaveCount(count - 1);
  }

  /** Removes every line, one at a time, until the cart is empty. */
  async empty(): Promise<void> {
    for (let count = await this.lines.count(); count > 0; count -= 1) {
      await this.line(0).locator(sel.removeButton).click();
      await expect(this.lines).toHaveCount(count - 1);
    }
  }

  async checkout(): Promise<void> {
    await this.checkoutButton.click();
  }

  /** The amount CHECKOUT carries, e.g. "CHECKOUT $59.50" -> 59.5. */
  async checkoutAmount(): Promise<number> {
    const label = await this.text(this.checkoutButton);
    const amount = label.match(/\$\s?[\d,]+(?:\.\d+)?/);

    if (!amount) {
      throw new Error(`CHECKOUT shows no amount: "${label}"`);
    }

    return parsePrice(amount[0]);
  }
}
