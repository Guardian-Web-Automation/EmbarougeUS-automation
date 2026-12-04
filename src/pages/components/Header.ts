/** Site header: logo, primary nav, hamburger menu, search and cart icons. */
import { expect, Locator } from '@playwright/test';
import { brand } from '../../brand.config';
import { BasePage, escapeRegExp } from '../BasePage';
import { CartDrawer } from './CartDrawer';
import { SearchDrawer } from './SearchDrawer';

const sel = brand.selectors.header;
const menu$ = brand.selectors.menu;

export class Header extends BasePage {
  // Mobile, tablet and desktop each render their own header.
  readonly root = this.page.locator(sel.root).filter({ visible: true }).first();
  readonly logo = this.root.locator(sel.logo).first();
  readonly nav = this.root.locator(sel.nav).first();
  readonly navLinks = this.nav.locator('a');
  readonly menuButton = this.root.locator(sel.menuButton).first();
  readonly searchButton = this.root.locator(sel.searchButton).first();
  readonly cartButton = this.root.locator(sel.cartButton).first();
  readonly cartBadge = this.root.locator(sel.cartBadge).first();

  // Hamburger menu
  readonly menu = this.page.locator(menu$.root).first();
  readonly menuClose = this.menu.locator(menu$.close).first();
  readonly menuLogo = this.menu.locator(menu$.logo).first();

  /** True when the viewport shows the hamburger rather than the nav. */
  async isMobileLayout(): Promise<boolean> {
    return this.menuButton.isVisible();
  }

  navLink(label: string): Locator {
    return this.nav.getByRole('link', { name: label, exact: true }).first();
  }

  /** The nav link to `path`, found even while the nav is hidden. */
  navLinkTo(path: string): Locator {
    return this.nav.locator(`a[href="${path}"]`).first();
  }

  menuLink(label: string): Locator {
    return this.menu.getByRole('link', { name: label, exact: true }).first();
  }

  async isMenuOpen(): Promise<boolean> {
    const classes = (await this.menu.getAttribute('class')) ?? '';
    return classes.split(/\s+/).includes(menu$.openClass);
  }

  async openMenu(): Promise<void> {
    await this.menuButton.click();
    await expect(this.menu).toHaveClass(
      new RegExp(`\\b${escapeRegExp(menu$.openClass)}\\b`),
    );
  }

  async closeMenu(): Promise<void> {
    await this.menuClose.click();
    await expect(this.menu).not.toHaveClass(
      new RegExp(`\\b${escapeRegExp(menu$.openClass)}\\b`),
    );
  }

  /**
   * The link for `label` on this viewport: the header nav on desktop, the
   * hamburger menu on mobile. Opens the menu first when needed.
   */
  async categoryLink(label: string): Promise<Locator> {
    if (!(await this.isMobileLayout())) {
      return this.navLink(label);
    }

    if (!(await this.isMenuOpen())) {
      await this.openMenu();
    }

    return this.menuLink(label);
  }

  async navigateTo(label: string, path: string): Promise<void> {
    await (await this.categoryLink(label)).click();
    await this.waitForPath(new RegExp(`${escapeRegExp(path)}$`));
  }

  /** Visible nav labels, in render order. */
  async navLabels(): Promise<string[]> {
    return (await this.navLinks.allInnerTexts()).map((label) => label.trim());
  }

  /**
   * Whether the link is drawn as the current page: marked current and
   * carrying its full-width underline.
   */
  async isStyledActive(link: Locator): Promise<boolean> {
    return link.evaluate((element) => {
      const underline = element.querySelector('span') ?? element;
      return (
        element.getAttribute('aria-current') === 'page' &&
        getComputedStyle(underline).backgroundSize.startsWith('100%')
      );
    });
  }

  /**
   * Opens the search panel. A page that has just loaded can still fire a
   * navigation of its own that closes a panel opened before it, so the tap
   * is repeated until the input stays shown.
   */
  async openSearch(): Promise<SearchDrawer> {
    const drawer = new SearchDrawer(this.page);

    await expect(async () => {
      if (!(await drawer.input.isVisible())) {
        await this.searchButton.click({ timeout: 5_000 });
      }

      await drawer.waitUntilOpen(3_000);
    }).toPass({ timeout: 30_000 });
    return drawer;
  }

  async openCart(): Promise<CartDrawer> {
    await this.cartButton.click();
    const drawer = new CartDrawer(this.page);
    await drawer.waitUntilOpen();
    return drawer;
  }

  /**
   * Items in the cart per the header badge; `0` when no badge is rendered.
   * The badge is aria-hidden, so it is read directly rather than through
   * `text()`.
   */
  async cartCount(): Promise<number> {
    if ((await this.cartBadge.count()) === 0) {
      return 0;
    }

    return Number(((await this.cartBadge.textContent()) ?? '').trim() || 0);
  }
}
