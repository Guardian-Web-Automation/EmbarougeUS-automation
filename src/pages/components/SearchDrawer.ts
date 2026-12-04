/**
 * The search overlay opened from the header: input, trending searches,
 * suggestions, product cards and the "see all results" link.
 */
import { expect, Locator } from '@playwright/test';
import { brand } from '../../brand.config';
import { BasePage, escapeRegExp, ownText, parsePrice } from '../BasePage';

const sel = brand.selectors.searchDrawer;
const data = brand.data.search;

const exactly = (text: string): RegExp =>
  new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i');

export class SearchDrawer extends BasePage {
  readonly root = this.page.locator(sel.root).first();
  readonly input = this.root.locator(sel.input).first();
  readonly backButton = this.root.locator(sel.backButton).first();
  readonly fieldButton = this.root.locator(sel.fieldButton).first();
  readonly suggestions = this.root.locator(sel.suggestion);
  readonly cards = this.root.locator(sel.card);
  readonly seeAllButton = this.root.locator(sel.seeAll).first();
  readonly browseCategories = this.root
    .locator(sel.browseCategories)
    .filter({ hasText: exactly(data.browseCategoriesLabel) })
    .first();

  private openPattern = new RegExp(`\\b${escapeRegExp(sel.openClass)}\\b`);

  async waitUntilOpen(timeout?: number): Promise<void> {
    await expect(this.root).toHaveClass(this.openPattern, { timeout });
    await expect(this.input).toBeVisible({ timeout });
  }

  async waitUntilClosed(): Promise<void> {
    await expect(this.root).not.toHaveClass(this.openPattern);
  }

  /** A section of the overlay by its heading, e.g. "Trending Searches". */
  section(heading: string): Locator {
    return this.root
      .locator(sel.section)
      .filter({
        has: this.page.locator(sel.heading, { hasText: exactly(heading) }),
      })
      .first();
  }

  heading(text: string): Locator {
    return this.root.locator(sel.heading, { hasText: exactly(text) }).first();
  }

  /** Overlay copy that reads `text`, e.g. "No results found". */
  message(text: string | RegExp): Locator {
    return this.root.locator(sel.noResults, { hasText: text }).first();
  }

  suggestion(name: string): Locator {
    return this.suggestions.filter({ hasText: exactly(name) }).first();
  }

  card(name: string): Locator {
    return this.cards
      .filter({
        has: this.page.locator(sel.cardName, { hasText: exactly(name) }),
      })
      .first();
  }

  cardsIn(section: Locator): Locator {
    return section.locator(sel.card);
  }

  async cardName(card: Locator): Promise<string> {
    return ownText(card.locator(sel.cardName).first());
  }

  async cardVariant(card: Locator): Promise<string> {
    return ownText(card.locator(sel.cardVariant).first());
  }

  cardImage(card: Locator): Locator {
    return card.locator(sel.cardImage).first();
  }

  async cardPrice(card: Locator): Promise<number> {
    return parsePrice(await ownText(card.locator(sel.cardPrice).first()));
  }

  cardComparePrice(card: Locator): Locator {
    return card.locator(sel.cardComparePrice).first();
  }

  /** Size, font and padding of the input and of the bar that wraps it. */
  async fieldMetrics(): Promise<Record<string, string>> {
    return this.input.evaluate((input) => {
      const metrics = (element: Element, prefix: string) => {
        const style = getComputedStyle(element);
        const box = element.getBoundingClientRect();
        return {
          [`${prefix} width`]: box.width.toFixed(1),
          [`${prefix} height`]: box.height.toFixed(1),
          [`${prefix} font`]: `${style.fontSize} ${style.fontWeight} ${style.fontFamily}`,
          [`${prefix} padding`]: style.padding,
        };
      };

      return {
        ...metrics(input, 'input'),
        ...metrics(input.parentElement ?? input, 'bar'),
      };
    });
  }

  /** Types a term and waits for the overlay to answer it. */
  async search(term: string): Promise<void> {
    await this.input.fill(term);
    await expect(this.input).toHaveValue(term);
  }

  /**
   * The suggestions server's answer to `term`, or null when it fails or
   * refuses (e.g. rate-limited), or is not asked within `askTimeout`: once
   * refused, the panel stops asking. Call it before typing.
   */
  async answerTo(
    term: string,
    askTimeout = 2_500,
    answerTimeout = 10_000,
  ): Promise<string | null> {
    try {
      const request = await this.page.waitForRequest(
        (candidate) =>
          data.suggestionsEndpoint.test(candidate.url()) &&
          new URL(candidate.url()).searchParams.get('q') === term,
        { timeout: askTimeout },
      );
      const body = await Promise.race([
        request
          .response()
          .then((response) => (response?.ok() ? response.json() : null))
          .catch(() => null),
        new Promise<null>((resolve) =>
          setTimeout(() => resolve(null), answerTimeout),
        ),
      ]);
      return body && body.success !== false ? JSON.stringify(body) : null;
    } catch {
      return null;
    }
  }

  /** Types `term` and returns the suggestions server's answer to it. */
  async searchAnswered(term: string): Promise<string | null> {
    const answer = this.answerTo(term);
    await this.search(term);
    return answer;
  }

  /** Types `term` and waits for its product card to render. */
  async searchFor(term: string, name: string): Promise<Locator> {
    await this.search(term);
    const card = this.card(name);
    await expect(card).toBeVisible();
    return card;
  }

  async close(): Promise<void> {
    await this.backButton.click();
    await this.waitUntilClosed();
  }
}
