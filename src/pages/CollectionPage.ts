/** Collection listing, e.g. /collections/all, with its tabs and filter panel. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { escapeRegExp } from './BasePage';
import { ProductCard } from './components/ProductCard';
import { ProductListPage } from './ProductListPage';

const sel = brand.selectors.collection;

const exactly = (text: string): RegExp =>
  new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i');

export class CollectionPage extends ProductListPage {
  readonly title = this.page.locator(sel.title).first();
  readonly productCountLabel = this.page.locator(sel.productCount).first();
  // Desktop and mobile each render their own tab bar.
  readonly activeCategory = this.visibleOf(sel.activeCategory);
  readonly tabBar = this.visibleOf(sel.tabBar);
  readonly tabs = this.page.locator(sel.tab).filter({ visible: true });
  readonly loadMoreButton = this.page.locator(sel.loadMore).first();
  readonly loader = this.page.locator(sel.loader).filter({ visible: true });

  // Filter
  readonly filterButton = this.page.locator(sel.filterButton).first();
  readonly filterPanel = this.page.locator(sel.filterPanel).first();
  readonly clearAllButton = this.filterPanel.locator(sel.clearAll).first();
  readonly showResultsButton = this.filterPanel
    .locator(sel.showResults)
    .first();

  async open(path: string = brand.paths.allProducts): Promise<this> {
    await this.goto(path);
    return this;
  }

  /** The total the listing announces, e.g. "12 products" -> 12. */
  async announcedCount(): Promise<number> {
    return Number((await this.text(this.productCountLabel)).match(/\d+/)?.[0]);
  }

  /** The tab-bar link to `path`, e.g. /collections/women. */
  tabTo(path: string): Locator {
    return this.tabs.and(this.page.locator(`a[href="${path}"]`)).first();
  }

  tab(label: string): Locator {
    return this.tabs.filter({ hasText: exactly(label) }).first();
  }

  async openTab(label: string, path: string): Promise<void> {
    await this.tab(label).click();
    await this.waitForPath(new RegExp(`${escapeRegExp(path)}$`));
    await expect(this.tab(label)).toHaveAttribute('aria-current', 'page');
  }

  /**
   * Renders every product the listing announces. Taps Load more while the
   * listing offers one; otherwise scrolls, as the grid also loads the next
   * page when its last row comes into view.
   */
  async loadAllProducts(): Promise<number> {
    const expected = await this.announcedCount();

    await expect(async () => {
      if (await this.loadMoreButton.isVisible()) {
        await this.loadMoreButton.click();
      } else {
        // Scripted, not `mouse.wheel`: mobile WebKit has no wheel input.
        await this.page.evaluate(() => window.scrollBy(0, 4_000));
      }

      expect(await this.productCount()).toBeGreaterThanOrEqual(expected);
      await expect(this.loadMoreButton).toBeHidden({ timeout: 1_000 });
    }).toPass({ timeout: 45_000 });

    return this.productCount();
  }

  /** Product handles in grid order. */
  async handles(): Promise<string[]> {
    const cards = await this.cardsIn(this.page.locator('main'));
    return Promise.all(cards.map((card) => card.handleText()));
  }

  cardByName(name: string): ProductCard {
    return new ProductCard(
      this.productCards
        .filter({ has: this.page.getByRole('link', { name, exact: true }) })
        .first(),
    );
  }

  /* ---------------------------------------------------------------- filter */

  async openFilters(): Promise<void> {
    await this.filterButton.click();
    await expect(this.filterPanel).toBeVisible();
    await expect(
      this.filterPanel.locator(sel.filterOption).first(),
    ).toBeVisible();
  }

  /**
   * Group titles and option labels animate in under an aria-hidden copy of
   * their own text, so both are matched on what a screen reader reads.
   */
  filterGroup(title: string): Locator {
    return this.filterPanel
      .getByRole('group', { name: title, exact: true })
      .first();
  }

  /** Each option in a group with the count it advertises. */
  async filterOptions(
    title: string,
  ): Promise<{ label: string; count: number }[]> {
    const options = this.filterGroup(title).locator(sel.filterOption);
    const result: { label: string; count: number }[] = [];

    for (let index = 0; index < (await options.count()); index += 1) {
      const option = options.nth(index);
      result.push({
        label: await this.text(option.locator(sel.filterOptionLabel)),
        count: Number(await this.text(option.locator(sel.filterOptionCount))),
      });
    }

    return result;
  }

  /**
   * The checkbox for an option, e.g. "Light", in whichever group holds it.
   * Found by its name, "Light 4", not its place: ticking an option
   * re-renders the panel with fewer options.
   */
  async filterCheckbox(label: string): Promise<Locator> {
    const options = this.filterPanel.locator(sel.filterOption);

    for (let index = 0; index < (await options.count()); index += 1) {
      const option = options.nth(index);

      if (
        (
          await this.text(option.locator(sel.filterOptionLabel))
        ).toLowerCase() === label.toLowerCase()
      ) {
        return this.filterPanel
          .getByRole('checkbox', {
            name: new RegExp(`^${escapeRegExp(label)} \\d+$`, 'i'),
          })
          .first();
      }
    }

    throw new Error(`No filter option "${label}"`);
  }

  /** N in the panel's "SHOW N RESULTS" button. */
  async resultsToShow(): Promise<number> {
    const label = await this.text(this.showResultsButton);
    const match = label.match(/\d+/);

    if (!match) {
      throw new Error(`No count in "${label}"`);
    }

    return Number(match[0]);
  }

  /**
   * Runs `change` and waits for SHOW N RESULTS to move off its old N: the
   * panel recounts a moment after the tick, so reading it at once returns
   * the previous total.
   */
  private async recount(change: () => Promise<void>): Promise<void> {
    const before = await this.resultsToShow();
    await change();
    await expect.poll(() => this.resultsToShow()).not.toBe(before);
  }

  async tickFilter(label: string): Promise<void> {
    const checkbox = await this.filterCheckbox(label);

    await this.recount(async () => {
      await checkbox.locator('..').click();
      await expect(checkbox).toBeChecked();
    });
  }

  async clearAll(): Promise<void> {
    await this.recount(() => this.clearAllButton.click());
  }

  /**
   * Taps SHOW N RESULTS, waits for the listing to announce N and returns
   * how many products the grid then renders, every page loaded.
   */
  async showResults(): Promise<number> {
    const expected = await this.resultsToShow();
    await this.showResultsButton.click();
    await expect(this.filterPanel).toBeHidden();
    await expect.poll(() => this.announcedCount()).toBe(expected);
    return this.loadAllProducts();
  }

  async applyFilter(label: string): Promise<number> {
    await this.openFilters();
    await this.tickFilter(label);
    return this.showResults();
  }

  /** The filters the URL carries, decoded. */
  appliedFilters(): string[] {
    return new URL(this.page.url()).searchParams.getAll(
      brand.data.collection.filterParam,
    );
  }
}
