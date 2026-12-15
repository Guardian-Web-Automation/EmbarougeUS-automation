/** Product detail page (PDP). */
import { expect, Locator } from '@playwright/test';
import { brand } from '../brand.config';
import { BasePage, escapeRegExp, parsePercent, parsePrice } from './BasePage';
import { CartDrawer } from './components/CartDrawer';
import { Header } from './components/Header';

const sel = brand.selectors.pdp;
const pdp = brand.data.pdp;

export class ProductDetailPage extends BasePage {
  readonly header = new Header(this.page);
  readonly root = this.page.locator(sel.root).first();
  readonly title = this.root.locator(sel.title).first();
  readonly price = this.root.locator(sel.price).first();
  readonly comparePrice = this.root.locator(sel.comparePrice).first();
  readonly discount = this.root.locator(sel.discount).first();
  readonly quantityValue = this.root.locator(sel.quantityValue).first();
  readonly increaseQuantity = this.root.locator(sel.increaseQuantity).first();
  readonly decreaseQuantity = this.root.locator(sel.decreaseQuantity).first();
  readonly addToCartButton = this.root.locator(sel.addToCart).first();

  // Gallery
  readonly gallery = this.visibleOf(sel.gallery);
  readonly galleryImages = this.gallery.locator(sel.galleryImage);
  readonly galleryLabels = this.gallery.locator(sel.galleryLabel);
  readonly thumbnails = this.gallery.locator(sel.thumbnail);
  readonly slides = this.gallery.locator(sel.slide);
  readonly carousel = this.gallery.locator(sel.row).first();

  // Title block
  readonly notes = this.root.locator(sel.notes).first();
  readonly tagline = this.root.locator(sel.tagline).first();
  readonly rating = this.root.locator(sel.rating).first();

  readonly accordions = this.root.locator(sel.accordion);

  readonly combo = this.titledSection(pdp.combo.heading);
  readonly comboItems = this.combo.locator(sel.comboItem);
  readonly comboPrice = this.combo.locator(sel.comboPrice).first();
  readonly comboComparePrice = this.combo
    .locator(sel.comboComparePrice)
    .first();
  readonly comboSaving = this.combo.locator(sel.comboSaving).first();
  readonly comboAddButton = this.combo.locator(sel.comboAdd).first();

  readonly recommendations = this.titledSection(pdp.recommendationsHeading);
  readonly recommendationCards = this.recommendations.locator(
    sel.recommendationCard,
  );
  readonly recommendationsRow = this.recommendations.locator(sel.row).first();

  readonly reviews = this.page.locator(pdp.reviewsAnchor).first();
  readonly reviewsRating = this.reviews.locator(sel.reviewsRating).first();
  readonly reviewsCount = this.reviews.locator(sel.reviewsCount).first();
  readonly reviewsSort = this.reviews.locator(sel.reviewsSort).first();
  readonly reviewItems = this.reviews.locator(sel.review);
  readonly reviewCurrentPage = this.reviews
    .locator(sel.reviewCurrentPage)
    .first();

  async open(handle: string = pdp.product.handle): Promise<this> {
    await this.goto(`/products/${handle}`);
    await expect(this.page).toHaveURL(
      new RegExp(`/products/${escapeRegExp(handle)}(\\?|$)`),
    );
    return this;
  }

  /**
   * A section by its heading. Desktop and mobile each render their own copy
   * of some sections; only one is visible.
   */
  private titledSection(heading: string): Locator {
    return this.page
      .locator(sel.section)
      .filter({
        has: this.page.locator(sel.sectionHeading, {
          hasText: new RegExp(`^\\s*${escapeRegExp(heading)}\\s*$`, 'i'),
        }),
      })
      .filter({ visible: true })
      .first();
  }

  async productName(): Promise<string> {
    return (await this.title.textContent())?.trim() ?? '';
  }

  async currentPrice(): Promise<number> {
    return this.priceOf(this.price);
  }

  async comparePriceValue(): Promise<number> {
    return this.priceOf(this.comparePrice);
  }

  async discountPercentValue(): Promise<number> {
    return parsePercent(await this.text(this.discount));
  }

  async quantity(): Promise<number> {
    return Number(await this.text(this.quantityValue));
  }

  async setQuantity(quantity: number): Promise<void> {
    // A tap on the stepper before React has bound it is lost.
    await expect
      .poll(() =>
        this.increaseQuantity.evaluate((button) =>
          Object.keys(button).some((key) => key.startsWith('__reactProps$')),
        ),
      )
      .toBe(true);

    while ((await this.quantity()) < quantity) {
      const next = (await this.quantity()) + 1;
      await this.increaseQuantity.click();
      await expect(this.quantityValue).toHaveText(String(next));
    }
  }

  async reduceQuantity(): Promise<void> {
    const next = (await this.quantity()) - 1;
    await this.decreaseQuantity.click();
    await expect(this.quantityValue).toHaveText(String(next));
  }

  async addToCart(): Promise<void> {
    await this.addToCartButton.click();
  }

  /**
   * Opens `handle`, adds `quantity` of it and waits for its line in the
   * cart drawer. Returns the product's name.
   */
  async addProduct(handle: string, quantity = 1): Promise<string> {
    await this.open(handle);
    return this.addOpenProduct(quantity);
  }

  /**
   * Adds `quantity` of the product already open and waits for its line in
   * the cart drawer. Returns the product's name.
   */
  async addOpenProduct(quantity = 1): Promise<string> {
    const name = await this.productName();
    await this.submitToCart(name, async () => {
      await this.setQuantity(quantity);
      await this.addToCart();
    });
    return name;
  }

  /**
   * Runs `add` and waits for `name`'s line in the cart drawer.
   *
   * Frozen WebKit now and then leaves the cart request hanging, the button
   * stuck on "Loading" and the drawer shut. The page is then reloaded and,
   * unless the cart already holds the line, `add` runs once more.
   */
  private async submitToCart(
    name: string,
    add: () => Promise<void>,
  ): Promise<void> {
    const drawer = new CartDrawer(this.page);
    await add();

    try {
      await drawer.waitUntilOpen(20_000);
    } catch {
      await this.goto(this.page.url());
      await this.header.openCart();
      const added = await drawer
        .lineFor(name)
        .waitFor({ timeout: 5_000 })
        .then(
          () => true,
          () => false,
        );

      if (!added) {
        await drawer.close();
        await add();
        await drawer.waitUntilOpen();
      }
    }

    await expect(drawer.lineFor(name)).toBeVisible();
  }

  /**
   * The label as shown, e.g. "Add to cart — $104.97". Each breakpoint
   * renders its own separator and every word stacks an aria-hidden copy,
   * so only the rendered, non-hidden text is read.
   */
  async addToCartLabel(): Promise<string> {
    return this.addToCartButton.evaluate((button) => {
      const parts: string[] = [];
      const walker = document.createTreeWalker(button, NodeFilter.SHOW_TEXT);

      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const parent = node.parentElement;

        if (
          parent &&
          !parent.closest('[aria-hidden="true"]') &&
          parent.getClientRects().length > 0
        ) {
          parts.push(node.textContent?.trim() ?? '');
        }
      }

      return parts.filter(Boolean).join(' ');
    });
  }

  /**
   * `handle`'s price, and whether it shows a compare-at price, as its
   * product page is served: read from the HTML without opening the page,
   * so every product can be checked without a page load each.
   */
  async servedPrice(
    handle: string,
  ): Promise<{ price: number; compareAt: boolean }> {
    const response = await this.page.request.get(`/products/${handle}`);
    expect(response.status(), `/products/${handle}`).toBe(200);

    const served = await this.page.evaluate(
      ({ html, root, price, comparePrice }) => {
        const main = new DOMParser()
          .parseFromString(html, 'text/html')
          .querySelector(root);
        const shown = main?.querySelector(price)?.cloneNode(true) as
          Element | undefined;
        shown
          ?.querySelectorAll('[aria-hidden="true"]')
          .forEach((hidden) => hidden.remove());

        return {
          price: shown?.textContent ?? '',
          compareAt: !!main?.querySelector(comparePrice),
        };
      },
      {
        html: await response.text(),
        root: sel.root,
        price: sel.price,
        comparePrice: sel.comparePrice,
      },
    );

    return { price: parsePrice(served.price), compareAt: served.compareAt };
  }

  /** A sold-out product keeps its button, disabled and labelled SOLD OUT. */
  async isSoldOut(): Promise<boolean> {
    return (
      (await this.addToCartButton.isDisabled()) &&
      (await this.addToCartLabel()).toUpperCase() === sel.soldOutLabel
    );
  }

  /** The `n`th thumbnail, counting from 1. */
  thumbnail(n: number): Locator {
    return this.thumbnails.nth(n - 1);
  }

  slide(n: number): Locator {
    return this.slides.nth(n - 1);
  }

  /** Where a row has scrolled to, in pixels from its start. */
  async rowOffset(row: Locator): Promise<number> {
    return row.evaluate((element) => Math.round(element.scrollLeft));
  }

  /**
   * Swipes the mobile carousel one image on (left) or back (right) and
   * waits for it to snap. Scripted: mobile WebKit takes no touch drag.
   */
  async swipeGallery(direction: 'left' | 'right'): Promise<void> {
    const target = await this.carousel.evaluate(
      (element, sign) => {
        const width = element.clientWidth;
        const end = element.scrollWidth - width;
        const next = (Math.round(element.scrollLeft / width) + sign) * width;
        return Math.max(0, Math.min(end, next));
      },
      direction === 'left' ? 1 : -1,
    );

    await expect(async () => {
      await this.carousel.evaluate((element, left) => {
        element.scrollTo({ left, behavior: 'instant' });
      }, target);
      await expect
        .poll(
          async () => Math.abs((await this.rowOffset(this.carousel)) - target),
          { timeout: 2_000 },
        )
        .toBeLessThanOrEqual(1);
    }).toPass();
  }

  /* ---------------------------------------------------------------- rating */

  /** The title block's rating, e.g. "4.8 (365 reviews)". */
  async ratingSummary(): Promise<{ value: number; count: number }> {
    const text = await this.text(this.rating);
    const match = text.match(/([\d.]+)\s*\(\s*([\d,]+)\s*reviews?\)/i);

    if (!match) {
      throw new Error(`Unable to read the rating: "${text}"`);
    }

    return { value: Number(match[1]), count: parsePrice(match[2]) };
  }

  /** The Customer Reviews summary, e.g. "4.8 out of 5 / Based on 365 reviews". */
  async reviewsSummary(): Promise<{ value: number; count: number }> {
    const label = (await this.reviewsRating.getAttribute('aria-label')) ?? '';
    const value = label.match(/([\d.]+)\s+out of/i);
    const count = (await this.text(this.reviewsCount)).match(/([\d,]+)/);

    if (!value || !count) {
      throw new Error(`Unable to read the reviews summary: "${label}"`);
    }

    return { value: Number(value[1]), count: parsePrice(count[1]) };
  }

  /** Each review on the current page: its stars and its copy. */
  async reviewList(): Promise<{ rating: number; text: string }[]> {
    return this.reviewItems.evaluateAll(
      (items, ratingSelector) =>
        items.map((item) => ({
          rating: Number(
            (
              item.querySelector(ratingSelector)?.getAttribute('aria-label') ??
              ''
            ).match(/([\d.]+)\s+out of/)?.[1] ?? NaN,
          ),
          text: (item.textContent ?? '').replace(/\s+/g, ' ').trim(),
        })),
      sel.reviewRating,
    );
  }

  async sortReviews(label: string): Promise<void> {
    await this.reviewsSort.selectOption({ label });
    await this.waitUntilSettled();
  }

  /** Taps page `n` of the reviews and waits for it to be the current one. */
  async reviewPage(n: number): Promise<void> {
    await this.reviews.locator(sel.reviewPage(n)).first().click();
    await expect(this.reviewCurrentPage).toHaveText(String(n));
    await this.waitUntilSettled();
  }

  async filledStars(stars: Locator): Promise<number> {
    return stars.locator(sel.filledStar).count();
  }

  /* ------------------------------------------------------------ accordions */

  accordion(title: string): Locator {
    return this.accordions
      .filter({
        has: this.page.locator(sel.accordionTitle, {
          hasText: new RegExp(`^\\s*${escapeRegExp(title)}\\s*$`),
        }),
      })
      .first();
  }

  async accordionPanel(title: string): Promise<Locator> {
    const id = await this.accordion(title).getAttribute('aria-controls');
    return this.page.locator(`[id="${id}"]`);
  }

  async accordionTitles(): Promise<string[]> {
    return (
      await this.accordions.locator(sel.accordionTitle).allTextContents()
    ).map((title) => title.trim());
  }

  /* ----------------------------------------------------------------- combo */

  async comboItemNames(): Promise<string[]> {
    return this.comboItems.evaluateAll((images) =>
      images.map((image) => image.getAttribute('alt') ?? ''),
    );
  }

  async comboPriceValue(): Promise<number> {
    return this.priceOf(this.comboPrice);
  }

  async comboComparePriceValue(): Promise<number> {
    return this.priceOf(this.comboComparePrice);
  }

  async comboSavingPercent(): Promise<number> {
    return parsePercent(await this.text(this.comboSaving));
  }

  /** Taps Add Combo and waits for the combo's line in the cart drawer. */
  async addCombo(): Promise<void> {
    await this.submitToCart(pdp.combo.name, () => this.comboAddButton.click());
  }

  /* ------------------------------------------------------- recommendations */

  /** Each card's name, price and the product page it links to. */
  async recommendedProducts(): Promise<
    { name: string; price: number; href: string }[]
  > {
    await expect(async () => {
      await this.recommendations.scrollIntoViewIfNeeded({ timeout: 2_000 });
    }).toPass();
    await expect(this.recommendationCards.first()).toBeVisible();
    const cards: { name: string; price: number; href: string }[] = [];

    for (const card of await this.recommendationCards.all()) {
      const name = card.locator(sel.recommendationName).first();
      cards.push({
        name: await this.text(name),
        price: await this.priceOf(
          card.locator(sel.recommendationPrice).first(),
        ),
        href: (await name.getAttribute('href')) ?? '',
      });
    }

    return cards;
  }
}
