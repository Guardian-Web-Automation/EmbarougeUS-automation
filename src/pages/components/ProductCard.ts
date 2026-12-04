/**
 * A single product tile. Reused on the home page and collection listings,
 * so it lives as a component rather than on one page.
 */
import { Locator } from '@playwright/test';
import { brand } from '../../brand.config';
import { ownText, parsePercent, parsePrice } from '../BasePage';

const sel = brand.selectors.productCard;

export class ProductCard {
  readonly image: Locator;
  readonly name: Locator;
  readonly variant: Locator;
  readonly price: Locator;
  readonly comparePrice: Locator;
  readonly discount: Locator;
  readonly addButton: Locator;
  readonly imageLink: Locator;
  readonly notes: Locator;
  readonly badge: Locator;

  constructor(readonly root: Locator) {
    this.image = root.locator(sel.image).first();
    this.name = root.locator(sel.name).first();
    this.variant = root.locator(sel.variant).first();
    this.price = root.locator(sel.price).first();
    this.comparePrice = root.locator(sel.comparePrice).first();
    this.discount = root.locator(sel.discount).first();
    this.addButton = root.locator(sel.addButton).first();
    this.imageLink = root.locator(sel.imageLink).first();
    this.notes = root.locator(sel.notes).first();
    this.badge = root.locator(sel.badge).first();
  }

  async open(): Promise<void> {
    await this.name.click();
  }

  /** The product's handle, taken from the card's own link. */
  async handleText(): Promise<string> {
    const href = (await this.name.getAttribute('href')) ?? '';

    return href.split('?')[0].replace(/\/$/, '').split('/').pop() ?? '';
  }

  async nameText(): Promise<string> {
    return ownText(this.name);
  }

  async notesText(): Promise<string> {
    return ownText(this.notes);
  }

  /** The card's ribbon, e.g. "Bestseller"; empty when it has none. */
  async badgeText(): Promise<string> {
    if ((await this.badge.count()) === 0) {
      return '';
    }

    return ownText(this.badge);
  }

  async addToCart(): Promise<void> {
    await this.addButton.click();
  }

  async variantText(): Promise<string> {
    return ownText(this.variant);
  }

  async discountText(): Promise<string> {
    return ownText(this.discount);
  }

  async addButtonText(): Promise<string> {
    return ownText(this.addButton);
  }

  /** A sold-out card renders its ADD button disabled rather than hiding it. */
  async isSoldOut(): Promise<boolean> {
    if ((await this.addButton.count()) === 0) {
      return true;
    }

    return this.addButton.isDisabled();
  }

  async priceValue(): Promise<number> {
    return parsePrice(await ownText(this.price));
  }

  async comparePriceValue(): Promise<number> {
    return parsePrice(await ownText(this.comparePrice));
  }

  async discountPercentValue(): Promise<number> {
    return parsePercent(await ownText(this.discount));
  }
}
