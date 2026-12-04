/** Full search results page, /search?q=<term>. */
import { brand } from '../brand.config';
import { BasePage } from './BasePage';
import { Header } from './components/Header';

const sel = brand.selectors.searchPage;

export class SearchPage extends BasePage {
  readonly header = new Header(this.page);
  readonly results = this.page.locator(sel.result);

  async open(term: string): Promise<this> {
    await this.goto(`${brand.paths.search}?q=${encodeURIComponent(term)}`);
    return this;
  }

  async resultNames(): Promise<string[]> {
    return (await this.results.allInnerTexts()).map((text) => text.trim());
  }
}
