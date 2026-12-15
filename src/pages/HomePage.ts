/** Home page / storefront landing page. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { escapeRegExp, ownText } from './BasePage';
import { ProductCard } from './components/ProductCard';
import { ProductListPage } from './ProductListPage';

const sel = brand.selectors.home;
const sections = brand.data.home.sections;

type SectionName = keyof typeof sections;

export class HomePage extends ProductListPage {
  readonly hero = this.page.locator(sel.hero).first();
  // Desktop and mobile each render their own hero; only one is visible.
  readonly heroLink = this.hero
    .locator(sel.heroLink)
    .filter({ visible: true })
    .first();
  readonly heroImage = this.heroLink.locator(sel.heroImage).first();

  readonly bestsellers = this.titled('bestsellers');
  readonly bestsellersViewMore = this.viewMoreIn(this.bestsellers);

  readonly shopByCategory = this.titled('shopByCategory');
  readonly shopAll = this.titled('shopAll');
  readonly shopAllViewMore = this.viewMoreIn(this.shopAll);
  readonly shopAllHeading = this.shopAll.locator(sel.sectionHeading).first();

  readonly summerCollection = this.titled('summerCollection');
  readonly summerSlides = this.summerCollection.locator(sel.summerSlide);
  readonly summerNext = this.summerCollection.locator(sel.summerNext).first();
  readonly summerPrevious = this.summerCollection
    .locator(sel.summerPrevious)
    .first();
  readonly slideIndicators = this.summerCollection.locator(sel.slideIndicator);

  readonly journal = this.titled('journal');
  readonly journalReadMore = this.journal
    .locator(sel.readMore)
    .filter({ visible: true })
    .first();

  /** Whether Our Journal, once shown, offers a Read More link. */
  async hasJournalReadMore(): Promise<boolean> {
    await this.journal.scrollIntoViewIfNeeded();
    await expect(this.journal).toBeVisible();
    return this.journalReadMore
      .waitFor({ state: 'visible', timeout: 5_000 })
      .then(
        () => true,
        () => false,
      );
  }

  readonly footer = this.page.locator(brand.selectors.footer.root).first();

  async open(): Promise<this> {
    await this.goto(brand.paths.home);
    return this;
  }

  private viewMoreIn(section: Locator): Locator {
    return section
      .locator('a')
      .filter({
        hasText: new RegExp(escapeRegExp(brand.data.home.viewMoreLabel), 'i'),
      })
      .first();
  }

  /** The section whose heading reads exactly `name`'s configured title. */
  private titled(name: SectionName): Locator {
    return this.page
      .locator(sel.section)
      .filter({
        has: this.page.locator(sel.sectionHeading, {
          hasText: new RegExp(`^\\s*${escapeRegExp(sections[name])}\\s*$`, 'i'),
        }),
      })
      .first();
  }

  section(name: string): Locator {
    if (name === 'hero') {
      return this.hero;
    }

    if (name === 'footer') {
      return this.footer;
    }

    if (!(name in sections)) {
      throw new Error(`Unknown home section "${name}"`);
    }

    return this.titled(name as SectionName);
  }

  /**
   * Scrolls the whole page in steps so lazy sections render. A scripted
   * scroll, not `mouse.wheel`: mobile WebKit has no wheel input.
   */
  async scrollThroughPage(): Promise<void> {
    await expect(async () => {
      await this.page.evaluate(() => window.scrollBy(0, 1_500));
      await expect(this.footer).toBeInViewport({ timeout: 500 });
    }).toPass({ timeout: 45_000 });
  }

  /**
   * Document order of each named section, so a spec can assert they render
   * top to bottom. Document order rather than pixels: the header is sticky
   * and the hero is pulled up underneath it.
   */
  async sectionPositions(names: string[]): Promise<number[]> {
    const handles = await Promise.all(
      names.map(async (name) => {
        const handle = await this.section(name).elementHandle();

        if (!handle) {
          throw new Error(`Home section "${name}" is not rendered`);
        }

        return handle;
      }),
    );

    return this.page.evaluate(
      (elements: Element[]) =>
        elements.map(
          (element) =>
            elements.filter(
              (other) =>
                other !== element &&
                (element.compareDocumentPosition(other) &
                  Node.DOCUMENT_POSITION_PRECEDING) !==
                  0,
            ).length,
        ),
      handles,
    );
  }

  /** Whether the hero image has actually decoded. */
  async heroImageLoaded(): Promise<boolean> {
    return this.heroImage.evaluate(
      (image: HTMLImageElement) => image.complete && image.naturalWidth > 0,
    );
  }

  categoryTile(label: string): Locator {
    // Matched on the tile's caption: its accessible name also carries the
    // image's alt text.
    return this.shopByCategory
      .locator('a')
      .filter({ hasText: new RegExp(`^\\s*${escapeRegExp(label)}\\s*$`, 'i') })
      .first();
  }

  /**
   * Every href the home page carries, visible or not: the header, footer,
   * menu, search and cart overlays are part of the page too.
   */
  async linkHrefs(): Promise<string[]> {
    return this.page
      .locator('a[href]')
      .evaluateAll((links) =>
        links.map((link) => link.getAttribute('href') ?? ''),
      );
  }

  /** The strip of a section that scrolls sideways. */
  row(section: Locator): Locator {
    return section.locator(sel.row).first();
  }

  /** Scrolls a row sideways by `by` pixels and waits for it to settle. */
  async scrollRow(row: Locator, by: number): Promise<number> {
    await row.evaluate((element, left) => {
      element.scrollBy({ left, behavior: 'instant' });
    }, by);

    let previous = -1;

    for (let attempt = 0; attempt < 20; attempt += 1) {
      const current = await this.rowOffset(row);

      if (current === previous) {
        return current;
      }

      previous = current;
      await this.page.waitForTimeout(150);
    }

    return previous;
  }

  async rowOffset(row: Locator): Promise<number> {
    return row.evaluate((element) => Math.round(element.scrollLeft));
  }

  /** How far a row can scroll before it reaches its end. */
  async rowMaxOffset(row: Locator): Promise<number> {
    return row.evaluate((element) =>
      Math.round(element.scrollWidth - element.clientWidth),
    );
  }

  /**
   * Pages a product row from its start to its end, a row's width at a
   * time, and returns the handle of every card that came fully into view.
   */
  async reachableHandles(section: Locator): Promise<string[]> {
    const row = this.row(section);
    const cards = await this.cardsIn(section);
    const seen = new Set<string>();
    await this.scrollRow(row, -(await this.rowMaxOffset(row)));

    for (let step = 0; step <= cards.length; step += 1) {
      const box = await row.boundingBox();

      for (const card of cards) {
        const cardBox = await card.root.boundingBox();

        if (
          box &&
          cardBox &&
          cardBox.x >= box.x - 1 &&
          cardBox.x + cardBox.width <= box.x + box.width + 1
        ) {
          seen.add(await card.handleText());
        }
      }

      const before = await this.rowOffset(row);

      if ((await this.scrollRow(row, box?.width ?? 0)) === before) {
        break;
      }
    }

    return [...seen];
  }

  /** Every product card on the page: Bestsellers and Shop All. */
  async homeCards(): Promise<ProductCard[]> {
    return [
      ...(await this.cardsIn(this.bestsellers)),
      ...(await this.cardsIn(this.shopAll)),
    ];
  }

  async summerName(slide: Locator): Promise<string> {
    return ownText(slide.locator(sel.summerName).first());
  }

  async summerHandle(slide: Locator): Promise<string> {
    const href =
      (await slide.locator(sel.summerName).first().getAttribute('href')) ?? '';

    return href.split('?')[0].replace(/\/$/, '').split('/').pop() ?? '';
  }

  async summerPrice(slide: Locator): Promise<number> {
    return this.priceOf(slide.locator(sel.summerPrice).first());
  }

  summerComparePrice(slide: Locator): Locator {
    return slide.locator(sel.summerComparePrice).first();
  }

  summerImageLink(slide: Locator): Locator {
    return slide.locator(sel.summerImageLink).first();
  }

  /** Visible copy that is shown to the shopper, menus and overlays included. */
  async visibleText(): Promise<string> {
    return this.page.locator('body').innerText();
  }
}
