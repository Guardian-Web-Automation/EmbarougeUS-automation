/** A page of copy: Our Story, FAQs, the policies and the 404 page. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { BasePage } from './BasePage';

const sel = brand.selectors.info;

export class InfoPage extends BasePage {
  readonly title = this.page.locator(sel.title).first();
  readonly body = this.page.locator(sel.body);
  readonly questions = this.page.locator(sel.question);

  async bodyText(): Promise<string> {
    return (await this.body.allInnerTexts()).join(' ').trim();
  }

  link(label: string): Locator {
    return this.page.locator('main').getByRole('link', { name: label }).first();
  }

  async questionText(question: Locator): Promise<string> {
    return this.text(question.locator(sel.questionText).first());
  }

  async answer(question: Locator): Promise<Locator> {
    const id = await question.getAttribute('aria-controls');
    return this.page.locator(`[id="${id}"]`);
  }

  /** Taps a question and waits for its answer to show. */
  async expand(question: Locator): Promise<Locator> {
    await question.click();
    await expect(question).toHaveAttribute('aria-expanded', 'true');
    const answer = await this.answer(question);
    await expect(answer).toBeVisible();
    return answer;
  }
}
