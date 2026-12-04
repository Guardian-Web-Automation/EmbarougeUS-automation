/** Site footer: logo, tagline, link groups, socials, legal links and payment icons. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../../brand.config';
import { BasePage, escapeRegExp } from '../BasePage';

const sel = brand.selectors.footer;

const exactly = (text: string): RegExp =>
  new RegExp(`^\\s*${escapeRegExp(text)}\\s*$`, 'i');

export class Footer extends BasePage {
  readonly root = this.page.locator(sel.root).first();
  readonly layout = this.root
    .locator(sel.layout)
    .filter({ visible: true })
    .first();
  readonly logo = this.layout.locator(sel.logo).first();
  readonly links = this.root.locator(sel.link);

  groupTitle(title: string): Locator {
    return this.layout
      .locator(sel.groupTitle)
      .filter({ hasText: exactly(title) })
      .first();
  }

  /** The link labelled `label` in the visible layout, shown or folded away. */
  link(label: string): Locator {
    return this.layout
      .locator(sel.link)
      .filter({ hasText: exactly(label) })
      .first();
  }

  social(label: string): Locator {
    return this.layout.locator(`${sel.link}[aria-label="${label}"]`).first();
  }

  paymentIcon(name: string): Locator {
    return this.layout.locator(`img[alt="${name}"]`).first();
  }

  copy(value: string): Locator {
    return this.layout.getByText(value, { exact: true }).first();
  }

  /** Every href the footer carries, both layouts included. */
  async hrefs(): Promise<string[]> {
    return this.links.evaluateAll((links) =>
      links.map((link) => link.getAttribute('href') ?? ''),
    );
  }

  /** Each link's text and accessible name, both layouts included. */
  async linkLabels(): Promise<string[]> {
    return this.links.evaluateAll((links) =>
      links.flatMap((link) => [
        (link.textContent ?? '').trim(),
        link.getAttribute('aria-label') ?? '',
      ]),
    );
  }

  /** What the footer says, links to and shows, whichever layout is visible. */
  async content(): Promise<{
    text: string;
    hrefs: string[];
    images: string[];
  }> {
    return {
      text: ((await this.root.textContent()) ?? '').replace(/\s+/g, ' ').trim(),
      hrefs: await this.hrefs(),
      images: await this.root
        .locator('img')
        .evaluateAll((images) =>
          images.map((image) => image.getAttribute('alt') ?? ''),
        ),
    };
  }

  /** Unfolds the group that holds `label`'s link, if any, so it can be tapped. */
  async reveal(label: string): Promise<Locator> {
    const link = this.link(label);
    const toggle = this.layout
      .locator(sel.group)
      .filter({
        has: this.page.locator(sel.link).filter({ hasText: exactly(label) }),
      })
      .locator(sel.groupToggle)
      .first();
    await this.root.scrollIntoViewIfNeeded();

    await expect(async () => {
      if (!(await link.isVisible()) && (await toggle.isVisible())) {
        await toggle.click({ timeout: 2_000 });
      }

      await expect(link).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });

    return link;
  }

  /** Taps the link labelled `label` and waits for its page. */
  async open(label: string, path: string): Promise<void> {
    await (await this.reveal(label)).click();
    await this.waitForPath(new RegExp(`${escapeRegExp(path)}$`));
  }
}
