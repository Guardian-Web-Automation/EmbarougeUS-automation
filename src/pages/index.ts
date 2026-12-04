/**
 * Single entry point for every page object.
 *
 * Specs import from here, so adding or renaming a module file never touches
 * a spec:
 *
 *   import { createPages } from '../src/pages';
 *
 *   const app = createPages(page);
 */
import { Page } from '@playwright/test';
import { brand } from '../brand.config';
import { ArticlePage } from './ArticlePage';
import { BuildYourBoxPage } from './BuildYourBoxPage';
import { CheckoutPage } from './CheckoutPage';
import { CollectionPage } from './CollectionPage';
import { HomePage } from './HomePage';
import { InfoPage } from './InfoPage';
import { ProductDetailPage } from './ProductDetailPage';
import { SearchPage } from './SearchPage';
import { CartDrawer } from './components/CartDrawer';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { SearchDrawer } from './components/SearchDrawer';

export {
  BasePage,
  discountPercent,
  escapeRegExp,
  loadStatus,
  ownText,
  settledScrollY,
  parsePercent,
  parsePrice,
} from './BasePage';
export { ProductListPage } from './ProductListPage';
export { ArticlePage } from './ArticlePage';
export { BuildYourBoxPage } from './BuildYourBoxPage';
export { CheckoutPage } from './CheckoutPage';
export { CollectionPage } from './CollectionPage';
export { HomePage } from './HomePage';
export { InfoPage } from './InfoPage';
export { ProductDetailPage } from './ProductDetailPage';
export { SearchPage } from './SearchPage';
export { CartDrawer } from './components/CartDrawer';
export { Footer } from './components/Footer';
export { Header } from './components/Header';
export { ProductCard } from './components/ProductCard';
export { SearchDrawer } from './components/SearchDrawer';

export type App = ReturnType<typeof createPages>;

/** One call per spec gives access to every page object for the active brand. */
export function createPages(page: Page) {
  return {
    brand,
    home: new HomePage(page),
    collection: new CollectionPage(page),
    product: new ProductDetailPage(page),
    article: new ArticlePage(page),
    info: new InfoPage(page),
    buildYourBox: new BuildYourBoxPage(page),
    cartDrawer: new CartDrawer(page),
    checkout: new CheckoutPage(page),
    header: new Header(page),
    footer: new Footer(page),
    searchDrawer: new SearchDrawer(page),
    search: new SearchPage(page),
  };
}
