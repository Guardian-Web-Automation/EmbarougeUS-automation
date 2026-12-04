/**
 * Shared parent for every page that renders product cards: home and
 * collection listings.
 */
import { Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { BasePage } from './BasePage';
import { Header } from './components/Header';
import { ProductCard } from './components/ProductCard';

const sel = brand.selectors.productCard;

export abstract class ProductListPage extends BasePage {
  readonly header = new Header(this.page);
  readonly productCards = this.page.locator(`main :is(${sel.root})`);

  card(index: number): ProductCard {
    return new ProductCard(this.productCards.nth(index));
  }

  async productCount(): Promise<number> {
    return this.productCards.count();
  }

  /** Every card within `scope`, wrapped. */
  async cardsIn(scope: Locator): Promise<ProductCard[]> {
    const cards = scope.locator(`:is(${sel.root})`);
    const total = await cards.count();

    return Array.from(
      { length: total },
      (_, index) => new ProductCard(cards.nth(index)),
    );
  }

  /** The first card in `scope` the storefront will actually let you buy. */
  async firstAddableCard(scope: Locator): Promise<ProductCard> {
    const cards = await this.cardsIn(scope);

    for (const card of cards) {
      if (!(await card.isSoldOut())) {
        return card;
      }
    }

    throw new Error(`No product is in stock (${cards.length} cards checked)`);
  }
}
