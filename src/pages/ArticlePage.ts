/** A journal article under /blogs. */
import { brand } from '../brand.config';
import { BasePage } from './BasePage';

const sel = brand.selectors.article;

export class ArticlePage extends BasePage {
  readonly root = this.page.locator(sel.root).first();
  readonly title = this.root.locator(sel.title).first();
  readonly date = this.root.locator(sel.date).first();
  readonly body = this.root.locator(sel.body);
}
