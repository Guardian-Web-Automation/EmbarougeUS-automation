/** Build-your-own-box: pick two or three singles for a box price. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { BasePage, escapeRegExp } from './BasePage';
import { Header } from './components/Header';

const sel = brand.selectors.buildYourBox;

const exactly = (text: string): RegExp =>
  new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i');

export class BuildYourBoxPage extends BasePage {
  readonly header = new Header(this.page);
  readonly title = this.page.locator(sel.title).first();
  readonly selectedCount = this.page.locator(sel.selectedCount).first();
  readonly sections = this.page.locator(sel.section);
  readonly cards = this.page.locator(`main ${sel.card}`);
  readonly addButtons = this.cards.locator(sel.addButton);

  // Mobile and desktop each render their own bar and their own "Your box".
  readonly bar = this.visibleOf(sel.bar);
  readonly viewBoxButton = this.bar.locator(sel.viewBox).first();
  readonly barPrice = this.bar.locator(sel.barPrice).first();
  readonly barComparePrice = this.bar.locator(sel.barComparePrice).first();
  readonly barCheckout = this.bar.locator(sel.checkoutButton).first();
  readonly panel = this.visibleOf(sel.panel);
  readonly panelTitle = this.panel.locator(sel.panelTitle).first();
  readonly panelItems = this.panel.locator(sel.panelItem);
  /** The summary rows, e.g. "Box offer −$24.98", in render order. */
  readonly panelRows = this.panel.locator(sel.panelRow);
  readonly panelCheckout = this.panel.locator(sel.checkoutButton).first();

  async open(): Promise<this> {
    await this.goto(brand.paths.buildYourBox);
    await expect(this.addButtons.first()).toBeVisible();
    return this;
  }

  async selectedValue(): Promise<number> {
    return parseInt(await this.text(this.selectedCount), 10);
  }

  section(heading: string): Locator {
    return this.sections
      .filter({
        has: this.page.locator(sel.sectionHeading, {
          hasText: exactly(heading),
        }),
      })
      .first();
  }

  async sectionHeadings(): Promise<string[]> {
    return (
      await this.sections.locator(sel.sectionHeading).allTextContents()
    ).map((heading) => heading.trim());
  }

  /** Product names on the page, or within `scope`, in render order. */
  async productNames(
    scope: Locator = this.page.locator('main'),
  ): Promise<string[]> {
    const names = scope.locator(`${sel.card} ${sel.cardName}`);
    const result: string[] = [];

    for (let index = 0; index < (await names.count()); index += 1) {
      result.push(await this.text(names.nth(index)));
    }

    return result;
  }

  card(name: string): Locator {
    return this.cards
      .filter({
        has: this.page.locator(sel.cardName, { hasText: exactly(name) }),
      })
      .first();
  }

  cardImage(name: string): Locator {
    return this.card(name).locator(sel.cardImage).first();
  }

  cardTick(name: string): Locator {
    return this.card(name).locator(sel.cardTick).first();
  }

  addButton(name: string): Locator {
    return this.card(name).locator(sel.addButton).first();
  }

  takeOneOutButton(name: string): Locator {
    return this.card(name).locator(sel.takeOneOut).first();
  }

  addAnotherButton(name: string): Locator {
    return this.card(name).locator(sel.addAnother).first();
  }

  cardQuantity(name: string): Locator {
    return this.card(name).locator(sel.cardQuantity).first();
  }

  async cardPrice(name: string): Promise<number> {
    return this.priceOf(this.card(name).locator(sel.cardPrice).first());
  }

  async cardComparePrice(name: string): Promise<number> {
    return this.priceOf(this.card(name).locator(sel.cardComparePrice).first());
  }

  /** Taps ADD TO BOX on `name` and waits for the count to move. */
  async pick(name: string): Promise<void> {
    const next = (await this.selectedValue()) + 1;
    await this.addButton(name).click();
    await expect(this.selectedCount).toHaveText(new RegExp(`^\\s*${next}\\b`));
    await this.waitForCart(next);
  }

  /** Taps − on a picked card. */
  async takeOneOut(name: string): Promise<void> {
    const next = (await this.selectedValue()) - 1;
    await this.takeOneOutButton(name).click();
    await expect(this.selectedCount).toHaveText(new RegExp(`^\\s*${next}\\b`));
    await this.waitForCart(next);
  }

  /**
   * From two bottles on the box is written to the cart as one line; CHECKOUT
   * stays busy while that is in flight.
   */
  private async waitForCart(picked: number): Promise<void> {
    if (picked >= 2) {
      await expect(this.barCheckout).not.toHaveAttribute('aria-busy', 'true');
    }
  }

  /** Opens a fresh page and picks every name, in order. */
  async buildBox(names: string[]): Promise<void> {
    await this.open();

    for (const name of names) {
      await this.pick(name);
    }
  }

  /** The bar's copy as shown, with prices and labels. */
  async barText(): Promise<string> {
    return (await this.bar.innerText()).replace(/\s+/g, ' ').trim();
  }

  async openBox(): Promise<void> {
    await this.viewBoxButton.click();
    await expect(this.panel).toBeVisible();
  }

  async closeBox(): Promise<void> {
    await this.panel.locator(sel.panelClose).first().click();
    await expect(
      this.page.locator(sel.panel).filter({ visible: true }),
    ).toHaveCount(0);
  }

  /** "Your box (3 items)": the label and count render as separate spans. */
  async panelTitleText(): Promise<string> {
    return (await this.panelTitle.locator('span').allTextContents())
      .map((part) => part.trim())
      .join(' ');
  }

  async panelNames(): Promise<string[]> {
    const names: string[] = [];

    for (let index = 0; index < (await this.panelItems.count()); index += 1) {
      const label =
        (await this.panelItems
          .nth(index)
          .locator(sel.panelRemove)
          .getAttribute('aria-label')) ?? '';
      names.push(label.replace(/^Remove /, '').replace(/ from the box$/, ''));
    }

    return names;
  }

  async panelImageCount(): Promise<number> {
    return this.panelItems.locator(sel.panelItemImage).count();
  }

  async removeFromBox(name: string): Promise<void> {
    const next = (await this.selectedValue()) - 1;
    await this.panel
      .locator(`${sel.panelRemove}[aria-label="Remove ${name} from the box"]`)
      .click();
    await expect(this.selectedCount).toHaveText(new RegExp(`^\\s*${next}\\b`));
    await this.waitForCart(next);
  }

  /** CHECKOUT in "Your box" when it carries one (mobile), else in the bar. */
  async checkout(): Promise<void> {
    if (await this.panelCheckout.isVisible()) {
      await this.panelCheckout.click();
      return;
    }

    await this.barCheckout.click();
  }
}
