/**
 * Everything brand-specific lives in this ONE file.
 *
 * To run the same suite against another brand:
 *   1. add an entry to `brands` below (copy `embarougeUs` and change URL / paths / selectors),
 *   2. run with `BRAND=<key> npm test` (or set BRAND in .env).
 *
 * `src/pages` is brand-agnostic and reads only from here, so no page object
 * or spec ever needs to change for a new brand.
 */
import dotenv from 'dotenv';

dotenv.config({ quiet: true });

export type BrandConfig = {
  /** Display name, used in assertions and test titles. */
  name: string;
  baseUrl: string;
  /** Matched against the URL after navigation. */
  urlPattern: RegExp;
  currencySymbol: string;
  /**
   * A `window` property the storefront only defines once its scripts have
   * bound, used as the proof that controls are ready to be driven.
   *
   * The DOM arrives server-rendered and looks finished long before this
   * appears, and controls touched in that window fall back to plain
   * navigation.
   */
  readySignal: string;
  /** Route paths, relative to baseUrl. */
  paths: {
    home: string;
    allProducts: string;
    bestsellers: string;
    /** Account routes hand off to Shopify's hosted sign-in. */
    account: string;
    buildYourBox: string;
    search: string;
  };
  /** Data the specs need but that differs per brand. */
  data: {
    /** Single-bottle line: what every single's card advertises. */
    single: {
      /** Number of single perfumes on the "all products" listing. */
      count: number;
      variant: string;
    };
    /** Handles or names that mark a combo, duo or build-your-box item. */
    comboPattern: RegExp;
    /** Data the home suite runs against. */
    home: {
      /** Section keys in the order they must render, top to bottom. */
      sectionOrder: string[];
      /** Section headings, used to find each section. */
      sections: {
        bestsellers: string;
        whyUs: string;
        shopByCategory: string;
        summerCollection: string;
        shopAll: string;
        testimonials: string;
        journal: string;
      };
      /** Cards a product row shows before it has to be scrolled. */
      cardsInView: number;
      viewMoreLabel: string;
      addToCartLabel: string;
      /** Shop By Category tiles: visible label -> destination path. */
      categoryTiles: { label: string; path: string }[];
      /** Host of the sign-in page that account links redirect to. */
      signInHost: RegExp;
      /** The only off-site destinations the home page may link to. */
      externalLinks: string[];
      /** Sections taken off the home page. */
      removedSections: string[];
      /** The Shop All label before it was renamed. */
      oldShopAllLabel: RegExp;
    };
    /** Header nav and hamburger menu. */
    menu: {
      /** Header nav links, in the order they render. */
      links: { label: string; path: string }[];
      /** Links the hamburger menu carries below the nav. */
      accountLinks: { label: string; path: string }[];
      /** Accessible names of the menu's social icons. */
      socials: string[];
    };
    search: {
      placeholder: string;
      noMatchTerm: string;
      noResultsTitle: string;
      noResultsHint: string;
      browseCategoriesLabel: string;
      headings: {
        trending: string;
        bestsellers: string;
        noMatchBestsellers: string;
        suggestions: string;
      };
      seeAllLabel: (term: string) => string;
      /** Search term -> the product name it must surface. */
      newPerfumes: { term: string; name: string }[];
      /** Hosts the suggestions may be served from: the store's own. */
      suggestionHosts: RegExp;
      /** The request that answers a typed keyword with suggestions and cards. */
      suggestionsEndpoint: RegExp;
    };
    collection: {
      /** Collection tabs: visible label -> path. */
      tabs: { label: string; path: string }[];
      /** Every collection the PLP cases open, with its path. */
      listings: { label: string; path: string }[];
      /** Badges a card may carry. */
      badges: string[];
      filterGroups: { intensity: string; scentFamily: string };
      intensityOptions: string[];
      /** URL parameter that carries an applied filter. */
      filterParam: string;
    };
    /** Product detail pages. */
    pdp: {
      /** Handle of every single perfume's product page. */
      handles: string[];
      /** The product the single-page cases run on. */
      product: { handle: string; name: string; notes: string };
      /** Accordion titles, in the order they render. */
      accordions: string[];
      recommendationsHeading: string;
      reviewsAnchor: string;
      /** Review sort options by their visible label. */
      reviewSort: { highest: string };
      /** The "pair together" block: only the main product carries it. */
      combo: {
        heading: string;
        name: string;
        items: string[];
        contents: string;
        addLabel: string;
      };
    };
    /** Build-your-own-box page. */
    buildYourBox: {
      title: string;
      /** Sections top to bottom, each with the singles it offers. */
      sections: { heading: string; products: string[] }[];
      addLabel: string;
      /** Bar copy for each number of bottles picked. */
      bar: {
        empty: string;
        locked: RegExp;
        twoUnlocked: string;
        twoHint: string;
        complete: string;
        bestValue: (price: string) => string;
        saving: string;
      };
      panelTitle: { label: string; count: (count: number) => string };
      panelRows: { subtotal: string; offer: string; total: string };
      /** The single cart line a box becomes. */
      cartLine: (count: number) => string;
      /** The products behind a box of two and of three, for their price. */
      boxHandles: { box2: string; box3: string };
      /** How the cart line lists the bottles, e.g. "Amarouge 100ml + …". */
      contents: (names: string[]) => string;
      /** Bottles whose variant is "Default Title": a box line prints no size for them. */
      unsized: string[];
    };
    /** Cart drawer copy. */
    cart: {
      title: string;
      emptyTitle: string;
      shopAllLabel: string;
      bestsellersHeading: string;
      recommendationsHeading: string;
      /** Rewards bar text with `count` singles still to add. */
      rewardLocked: (count: number) => string;
      rewardUnlocked: string;
      /** Variant line of a single, by product. */
      variants: Record<string, string>;
      summaryRows: { subtotal: string; discounts: string };
    };
    /** Site footer, the same on every page. */
    footer: {
      tagline: string;
      /** Link group titles, in render order. */
      groups: string[];
      /** On-site links, by label. */
      links: { label: string; path: string }[];
      email: string;
      /** Social icons by accessible name; each opens in a new tab. */
      socials: { label: string; href: string }[];
      paymentIcons: string[];
      copyright: (year: number) => string;
    };
    /** The page an unknown URL answers with. */
    notFound: { title: string; shopAllLabel: string };
  };
  selectors: Selectors;
};

export type Selectors = {
  productCard: {
    root: string;
    name: string;
    image: string;
    variant: string;
    price: string;
    comparePrice: string;
    discount: string;
    addButton: string;
    imageLink: string;
    notes: string;
    badge: string;
  };
  header: {
    root: string;
    logo: string;
    nav: string;
    menuButton: string;
    searchButton: string;
    cartButton: string;
    cartBadge: string;
  };
  menu: {
    root: string;
    openClass: string;
    close: string;
    logo: string;
  };
  searchDrawer: {
    root: string;
    openClass: string;
    input: string;
    backButton: string;
    /** The X inside the field: "Close search" when empty, "Clear search" once typed in. */
    fieldButton: string;
    heading: string;
    section: string;
    suggestion: string;
    card: string;
    cardName: string;
    cardVariant: string;
    cardImage: string;
    cardPrice: string;
    cardComparePrice: string;
    seeAll: string;
    noResults: string;
    browseCategories: string;
  };
  searchPage: {
    result: string;
  };
  /** Home page sections. */
  home: {
    hero: string;
    heroLink: string;
    heroImage: string;
    section: string;
    sectionHeading: string;
    readMore: string;
    /** The horizontally scrolling strip of a product row or tile row. */
    row: string;
    summerSlide: string;
    summerImageLink: string;
    summerName: string;
    summerPrice: string;
    summerComparePrice: string;
    summerNext: string;
    summerPrevious: string;
    /** The dots or tabs that mark the current slide. */
    slideIndicator: string;
  };
  /** Collection page shell. */
  collection: {
    title: string;
    productCount: string;
    activeCategory: string;
    tabBar: string;
    tab: string;
    loadMore: string;
    /** Shown while the next page of products loads. */
    loader: string;
    filterButton: string;
    filterPanel: string;
    filterGroup: string;
    filterOption: string;
    filterOptionLabel: string;
    filterOptionCount: string;
    clearAll: string;
    showResults: string;
  };
  article: {
    root: string;
    title: string;
    date: string;
    body: string;
  };
  pdp: {
    root: string;
    title: string;
    price: string;
    comparePrice: string;
    discount: string;
    quantityValue: string;
    increaseQuantity: string;
    decreaseQuantity: string;
    addToCart: string;
    /** Desktop stacks every image in a column, mobile pages a carousel. */
    gallery: string;
    galleryImage: string;
    /** Ribbons and labels laid over the images, e.g. "Bestseller". */
    galleryLabel: string;
    thumbnail: string;
    slide: string;
    /** A strip that scrolls sideways: the mobile carousel, a product row. */
    row: string;
    soldOutLabel: string;
    notes: string;
    tagline: string;
    rating: string;
    filledStar: string;
    section: string;
    sectionHeading: string;
    accordion: string;
    accordionTitle: string;
    comboItem: string;
    comboPrice: string;
    comboComparePrice: string;
    comboSaving: string;
    comboAdd: string;
    recommendationCard: string;
    recommendationName: string;
    recommendationPrice: string;
    reviewsRating: string;
    reviewsCount: string;
    reviewsSort: string;
    review: string;
    reviewRating: string;
    reviewPage: (page: number) => string;
    reviewCurrentPage: string;
  };
  cartDrawer: {
    root: string;
    openClass: string;
    panel: string;
    title: string;
    /** The dimmed page beside the drawer; zero-width on mobile. */
    backdrop: string;
    rewardsBar: string;
    rewardsLabel: string;
    line: string;
    lineName: string;
    lineImage: string;
    /** Every line of copy under the name: variant, notes, contents. */
    lineDetails: string;
    linePrice: string;
    lineComparePrice: string;
    lineQuantity: string;
    increaseButton: string;
    decreaseButton: string;
    removeButton: string;
    section: string;
    sectionHeading: string;
    shopAllLink: string;
    suggestion: string;
    suggestionName: string;
    suggestionPrice: string;
    suggestionAdd: string;
    summaryRow: string;
    summaryLabel: string;
    summaryValue: string;
    estimatedTotal: string;
    checkoutButton: string;
    closeButton: string;
  };
  buildYourBox: {
    title: string;
    selectedCount: string;
    section: string;
    sectionHeading: string;
    card: string;
    cardName: string;
    cardImage: string;
    cardPrice: string;
    cardComparePrice: string;
    /** The tick laid over a picked card's image. */
    cardTick: string;
    addButton: string;
    takeOneOut: string;
    addAnother: string;
    cardQuantity: string;
    /** The sticky bar: mobile and desktop each render their own. */
    bar: string;
    viewBox: string;
    /** Box price and the struck sum of its bottles. */
    barPrice: string;
    barComparePrice: string;
    checkoutButton: string;
    /** "Your box": a bottom sheet on mobile, a panel above the bar on desktop. */
    panel: string;
    panelTitle: string;
    panelItem: string;
    panelItemImage: string;
    panelRemove: string;
    panelRow: string;
    panelClose: string;
  };
  checkout: {
    url: RegExp;
    table: string;
    row: string;
    rowHeader: string;
    /** A line item's cells: image with quantity badge, name, quantity, price. */
    cell: string;
    totalRowHeader: string;
    /** The line items' total after their discounts, before shipping. */
    subtotalRowHeader: string;
    /** A discount code applied to a line item, e.g. "BUY 2, GET 15% OFF (-$10.48)". */
    discount: string;
    /** Below 1000px Shopify folds the order summary behind this toggle. */
    summaryToggle: string;
    /** The page title, e.g. "Embarouge US Checkout". */
    heading: string;
    /** Delivery's Country/Region dropdown. */
    country: string;
  };
  footer: {
    root: string;
    /** Desktop and mobile each render their own copy; only one is visible. */
    layout: string;
    logo: string;
    /** Mobile folds each link group behind a toggle. */
    group: string;
    groupToggle: string;
    groupTitle: string;
    link: string;
  };
  /** Our Story, FAQs, the policies and the 404 page. */
  info: {
    title: string;
    body: string;
    question: string;
    questionText: string;
  };
};

const embarougeUs: BrandConfig = {
  name: 'EMBAROUGE US',
  baseUrl: 'https://embarouge.com/',
  urlPattern: /embarouge\.com/,
  currencySymbol: '$',
  // React Router publishes this once it has hydrated; before then the page
  // carries only __reactRouterContext, its server-rendered payload.
  readySignal: '__reactRouterDataRouter',
  paths: {
    home: '/',
    allProducts: '/collections/all',
    bestsellers: '/collections/bestsellers',
    account: '/account',
    buildYourBox: '/build-your-box',
    search: '/search',
  },
  data: {
    single: {
      count: 12,
      variant: '100ml • Eau De Parfum',
    },
    comboPattern:
      /duo|combo|couple|two-souls|day-night|smoke-spark|opulence|build-your-box|byob|\bbox\b|\bset\b/i,
    home: {
      sectionOrder: [
        'hero',
        'bestsellers',
        'whyUs',
        'shopByCategory',
        'summerCollection',
        'shopAll',
        'testimonials',
        'journal',
        'footer',
      ],
      sections: {
        bestsellers: 'Bestsellers',
        whyUs: 'Why Us',
        shopByCategory: 'Shop By Category',
        // Seasonal title: Summer Collection until December 2026.
        summerCollection: 'Holiday Collection',
        shopAll: 'Shop All',
        testimonials: 'Testimonials',
        journal: 'Our Journal',
      },
      cardsInView: 4,
      viewMoreLabel: 'View more',
      addToCartLabel: 'Add to cart',
      categoryTiles: [
        { label: 'Women', path: '/collections/women' },
        { label: 'Men', path: '/collections/men' },
        { label: 'Unisex', path: '/collections/unisex' },
      ],
      signInHost: /(^|\.)shopify\.com$/,
      externalLinks: [
        'https://www.facebook.com/share/1CS1oxhVHw/',
        'https://www.instagram.com/embarouge_usa',
        'https://www.tiktok.com/@embarouge.usa',
        'https://pin.it/3VGYa2PWs',
        'mailto:care@embarouge.com',
      ],
      removedSections: ['Rouge Club', 'Make an Impact'],
      oldShopAllLabel: /shop all products?/i,
    },
    menu: {
      links: [
        { label: 'Shop All', path: '/collections/all' },
        { label: 'Women', path: '/collections/women' },
        { label: 'Men', path: '/collections/men' },
        { label: 'Unisex', path: '/collections/unisex' },
        { label: 'BYOB', path: '/build-your-box' },
      ],
      accountLinks: [
        { label: 'My Account', path: '/account' },
        { label: 'Order Tracking', path: '/account/orders' },
      ],
      socials: ['Facebook', 'Instagram', 'TikTok', 'Pinterest'],
    },
    search: {
      placeholder: 'Search Amarouge, Urban Oud...',
      noMatchTerm: 'xyz123',
      noResultsTitle: 'No results found',
      noResultsHint: 'Try a different search term',
      browseCategoriesLabel: 'Browse Categories',
      headings: {
        trending: 'Trending Searches',
        bestsellers: 'Bestsellers',
        noMatchBestsellers: 'Try our bestsellers',
        suggestions: 'Suggestions',
      },
      seeAllLabel: (term) => `See all results for "${term}"`,
      newPerfumes: [
        { term: 'monark', name: 'Monark' },
        { term: 'kama', name: 'Kama Noir' },
        { term: 'luxeria', name: 'Luxeria' },
        { term: 'oud studio', name: 'Oud Studio' },
        { term: 'vetiver', name: 'Vetiver De Luxe' },
        { term: 'azure', name: 'AZURE DÓR' },
      ],
      suggestionHosts: /(^|\.)(embarouge\.com|myshopify\.com|shopify\.com)$/,
      suggestionsEndpoint: /\/search\/autocomplete\b/,
    },
    collection: {
      tabs: [
        { label: 'Women', path: '/collections/women' },
        { label: 'Men', path: '/collections/men' },
        { label: 'Unisex', path: '/collections/unisex' },
        { label: 'All', path: '/collections/all' },
      ],
      listings: [
        { label: 'Women', path: '/collections/women' },
        { label: 'Men', path: '/collections/men' },
        { label: 'Unisex', path: '/collections/unisex' },
        { label: 'Bestsellers', path: '/collections/bestsellers' },
      ],
      badges: ['Bestseller', 'New Launch'],
      filterGroups: { intensity: 'Intensity', scentFamily: 'Scent family' },
      intensityOptions: ['Light', 'Moderate', 'Intense'],
      filterParam: 'filter',
    },
    pdp: {
      handles: [
        'amarouge',
        'urban-oud',
        '22-north',
        'lumiora',
        'arabian-noir',
        'midnight-mirage-bloom',
        'monark',
        'kama-noir',
        'oud-studio',
        'luxeria',
        'vetiver-de-luxe',
        'azure-dor',
      ],
      product: {
        handle: 'amarouge',
        name: 'Amarouge',
        notes: 'Woody • Spicy • Fresh',
      },
      accordions: ['Product Details', 'FAQs', 'All Ingredients', 'How To Use'],
      recommendationsHeading: 'Recommended For You',
      reviewsAnchor: '#reviews',
      reviewSort: { highest: 'Highest Rating' },
      combo: {
        heading: 'Best Scents That Pair Together',
        name: 'Velvet Dark Rouge',
        items: ['Amarouge', 'Urban Oud'],
        contents: 'Amarouge 100ml + Urban Oud 100ml',
        addLabel: 'Add Combo',
      },
    },
    buildYourBox: {
      title: 'Build Your Own Box',
      sections: [
        { heading: 'Women fragrances', products: ['Arabian Noir', 'Lumiora'] },
        { heading: 'Men fragrances', products: ['Urban Oud', '22° North'] },
        {
          heading: 'Unisex fragrances',
          products: ['Midnight Mirage Bloom', 'Amarouge'],
        },
      ],
      addLabel: 'Add to box',
      bar: {
        empty: 'Pick 2 or 3 to unlock box pricing',
        locked: /unlock box pricing/i,
        twoUnlocked: '2-perfume box unlocked',
        twoHint: 'Add a 3rd and save more',
        complete: 'Your box is complete',
        bestValue: (price) => `Best value — 3 for ${price}`,
        saving: 'You save',
      },
      panelTitle: { label: 'Your box', count: (count) => `(${count} items)` },
      panelRows: {
        subtotal: 'Subtotal',
        offer: 'Box offer',
        total: 'Box total',
      },
      cartLine: (count) => `BYOB Pack of ${count}`,
      boxHandles: { box2: 'box-of-2', box3: 'box-of-3' },
      contents: (names) => names.map((name) => `${name} 100ml`).join(' + '),
      unsized: ['Monark', 'Kama Noir', 'Oud Studio', 'Luxeria', 'AZURE DÓR'],
    },
    cart: {
      title: 'Cart',
      emptyTitle: 'Your bag feels a little too light',
      shopAllLabel: 'Shop all fragrances',
      bestsellersHeading: 'Our bestsellers',
      recommendationsHeading: 'Recommended for you',
      rewardLocked: (count) =>
        count === 1
          ? 'Add 1 more item to unlock 15% off'
          : `Add ${count} items to unlock 15% off`,
      rewardUnlocked: '15% off unlocked',
      variants: { Amarouge: '100ml • EDP • Woody' },
      summaryRows: { subtotal: 'Subtotal', discounts: 'Discounts' },
    },
    footer: {
      tagline: 'Your Presence in Your Absence',
      groups: ['Company', 'Get Help', 'Information'],
      links: [
        { label: 'Our Story', path: '/pages/our-story' },
        { label: 'FAQs', path: '/pages/faqs' },
        { label: 'Return Policy', path: '/policies/refund-policy' },
        { label: 'Shipping Info', path: '/policies/shipping-policy' },
        { label: 'Terms of Service', path: '/policies/terms-of-service' },
        { label: 'Privacy Policy', path: '/policies/privacy-policy' },
      ],
      email: 'mailto:care@embarouge.com',
      socials: [
        {
          label: 'Facebook',
          href: 'https://www.facebook.com/share/1CS1oxhVHw/',
        },
        { label: 'Instagram', href: 'https://www.instagram.com/embarouge_usa' },
        { label: 'TikTok', href: 'https://www.tiktok.com/@embarouge.usa' },
        { label: 'Pinterest', href: 'https://pin.it/3VGYa2PWs' },
      ],
      paymentIcons: [
        'Visa',
        'Mastercard',
        'American Express',
        'PayPal',
        'Diners Club',
        'Discover',
      ],
      copyright: (year) => `© ${year} EmbarougeUS`,
    },
    notFound: {
      title: "We can't find that page",
      shopAllLabel: 'Shop all fragrances',
    },
  },
  selectors: {
    // Home rails render cards as divs, listings as <article>s; the inner
    // markup differs, so each field lists both shapes.
    productCard: {
      root: 'article, div.font-gsf:has(form[action="/cart"])',
      name: 'a[href*="/products/"]:not([aria-label]):not([aria-hidden])',
      image: 'img',
      variant: 'a[href*="/products/"] + span, h3 + p',
      price: 'span.inline-flex > span:first-child',
      comparePrice: 's',
      discount: 'span.inline-flex + span, span.inline-flex + p',
      addButton: 'form[action="/cart"] button[type="submit"]',
      imageLink: 'a[aria-hidden="true"][href*="/products/"]',
      notes: 'h3 + p',
      badge: 'a[aria-hidden="true"] + div.absolute p',
    },
    // Three headers ship (mobile, tablet, desktop); only one is visible.
    header: {
      root: 'header',
      logo: 'a[href="/"]',
      // Hidden from 1024px up on collection pages, where the tabs take over.
      nav: 'nav[aria-label="Main"]',
      menuButton: 'button[aria-label="Open menu"]',
      searchButton: 'button[aria-label="Search"]',
      cartButton: 'button[aria-label="Cart"]',
      cartBadge: 'button[aria-label="Cart"] > span[aria-hidden="true"]',
    },
    menu: {
      root: '#mobile-menu',
      openClass: 'expanded',
      close: 'button[aria-label="Close menu"]',
      logo: 'a[href="/"]',
    },
    searchDrawer: {
      root: '.overlay--search',
      openClass: 'expanded',
      input: 'input[name="q"]',
      backButton: 'button[aria-label="Close search"]',
      fieldButton: 'input[name="q"] + button',
      heading: 'h3',
      section: 'section',
      suggestion: 'section:has(h3) button',
      card: 'a[href*="/products/"]',
      cardName: 'span:first-child',
      cardVariant: 'span + span',
      cardImage: 'img',
      cardPrice: 'div + div > span:first-child',
      cardComparePrice: 's',
      seeAll: 'button:has-text("See all results for")',
      noResults: 'p',
      browseCategories: 'a[href="/collections/all"]',
    },
    searchPage: {
      result: 'main a[href*="/products/"]',
    },
    home: {
      hero: 'main > div > div:first-child',
      heroLink: 'a[href]',
      heroImage: 'img',
      section: 'main section',
      // Headings animate letter by letter; the screen-reader copy holds the
      // whole word.
      sectionHeading: '.sr-only',
      readMore: 'a[href*="/blogs/"]',
      row: '.idam-no-scrollbar',
      summerSlide: '[data-summer-slide]',
      // Named "Shop <product>"; its picture is added only once lazy-loaded.
      summerImageLink:
        'a[aria-label^="Shop "][href*="/products/"], a:has(> picture)',
      summerName: 'a.font-playfair',
      summerPrice: 'span.font-gsf > span:first-child',
      summerComparePrice: 's',
      summerNext: 'button[aria-label="Next slide"]',
      summerPrevious: 'button[aria-label="Previous slide"]',
      slideIndicator: '[role="tab"], [aria-current]',
    },
    collection: {
      title: 'main h1 .sr-only',
      productCount: 'main h1 + p',
      // Desktop renders the tabs as "Categories", mobile as "Collections".
      activeCategory:
        'nav[aria-label="Categories"] a[aria-current="page"], nav[aria-label="Collections"] a[aria-current="page"]',
      tabBar: 'nav[aria-label="Categories"], nav[aria-label="Collections"]',
      tab: 'nav[aria-label="Categories"] a, nav[aria-label="Collections"] a',
      loadMore: 'main :is(a, button):has-text("Load more")',
      loader:
        'main :is([aria-busy="true"], [role="status"], [role="progressbar"], .animate-spin, .animate-pulse)',
      filterButton: 'button[aria-label="Filter products"]',
      filterPanel: 'main dialog',
      filterGroup: '[role="group"]',
      filterOption: 'label',
      // Ticking swaps the leading empty span for a checkbox image.
      filterOptionLabel: ':scope > span:nth-last-of-type(2)',
      filterOptionCount: ':scope > span:last-of-type',
      clearAll: 'button:has-text("Clear all")',
      showResults: 'button:has-text("Show")',
    },
    article: {
      root: 'main article',
      title: 'h1',
      date: 'time[datetime]',
      body: 'p',
    },
    pdp: {
      root: '.product-main',
      title: 'h1 .sr-only',
      // Products sold without a compare-at price render the price alone.
      price:
        'span:has(+ span.line-through), div.whitespace-nowrap > span:only-child',
      comparePrice: 'span.line-through',
      discount: 'div:has(> span + span.line-through) + span',
      quantityValue: '.idam-qty-value',
      increaseQuantity: '[aria-label="Increase quantity"]',
      decreaseQuantity: '[aria-label="Decrease quantity"]',
      addToCart: '.product-form button[type="submit"]',
      gallery: '.product > div.md\\:block, .product > div.md\\:hidden',
      galleryImage: 'img:not([aria-hidden="true"])',
      galleryLabel: 'p',
      thumbnail: 'button[aria-label^="View image"]',
      slide: '.snap-center',
      row: '.snap-x',
      soldOutLabel: 'SOLD OUT',
      notes: 'p[data-reveal-sub]',
      tagline: '.scent-rise p',
      rating: 'a[href="#reviews"]',
      filledStar: 'img[src*="star-filled"]',
      section: 'section',
      // Headings animate letter by letter; the screen-reader copy holds the
      // whole title.
      sectionHeading: 'h2 .sr-only',
      accordion: 'button[aria-expanded][aria-controls]',
      accordionTitle: '.sr-only',
      comboItem: 'li li img[alt]',
      comboPrice: 'p:has(> s) > span',
      comboComparePrice: 'p > s',
      comboSaving: 'p:has-text("Save")',
      comboAdd: 'button[aria-label$=" to cart"]',
      recommendationCard: '.snap-x > div:has(a[href*="/products/"])',
      recommendationName: 'a:not([aria-label])[href*="/products/"]',
      recommendationPrice: 'span:not([aria-hidden]):has-text("$")',
      // The summary comes first; each review below carries its own rating.
      reviewsRating: '[role="img"][aria-label^="Rated"]',
      reviewsCount: 'span:has-text("Based on")',
      reviewsSort: '#reviews-sort',
      review: 'ul > li',
      reviewRating: '[role="img"][aria-label^="Rated"]',
      reviewPage: (page) =>
        `nav[aria-label="Review pages"] button[aria-label="Page ${page}"]`,
      reviewCurrentPage: 'nav[aria-label="Review pages"] [aria-current="page"]',
    },
    cartDrawer: {
      root: '.overlay--cart',
      openClass: 'expanded',
      panel: 'aside',
      title: 'h2 > span',
      backdrop: 'button.close-outside',
      rewardsBar: '[role="progressbar"]',
      rewardsLabel: 'div:has(+ [role="progressbar"]) > p:first-child',
      line: 'li:has(button[aria-label^="Remove "])',
      // Singles link to their product; a combo's or box's name is plain text.
      lineName: 'a.font-playfair, p.font-playfair',
      lineImage: 'img',
      lineDetails: 'a.font-playfair ~ p, p.font-playfair ~ p',
      linePrice: 'div.whitespace-nowrap > span:first-child',
      lineComparePrice: 'div.whitespace-nowrap > s',
      lineQuantity: 'button[aria-label^="Decrease quantity"] + span',
      increaseButton: 'button[aria-label^="Increase quantity of "]',
      decreaseButton: 'button[aria-label^="Decrease quantity of "]',
      removeButton: 'button[aria-label^="Remove "]',
      section: 'section:has(> h2)',
      sectionHeading: 'h2',
      shopAllLink: 'a[href="/collections/all"]',
      suggestion: 'li:has(button[aria-label$=" to bag"])',
      suggestionName: 'a:not([aria-hidden])',
      suggestionPrice: 'p > span:first-child',
      suggestionAdd: 'button[aria-label$=" to bag"]',
      summaryRow: 'dl > div',
      summaryLabel: 'dt',
      summaryValue: 'dd',
      estimatedTotal: 'dl > div:last-child dd',
      checkoutButton: 'a[href*="/cart/c/"]',
      closeButton: 'button[aria-label="Close cart"]',
    },
    checkout: {
      url: /\/checkouts\//,
      table: '[role="table"]',
      row: '[role="row"]',
      rowHeader: '[role="rowheader"]',
      cell: '[role="cell"]',
      totalRowHeader: 'Total',
      subtotalRowHeader: 'Subtotal',
      discount: 'p:has(> span[dir="auto"])',
      summaryToggle: 'button[aria-controls][data-event-name^="order_summary_"]',
      heading: 'h1',
      country: 'select[name="countryCode"]',
    },
    buildYourBox: {
      title: 'main h1 .sr-only',
      selectedCount: 'main h1 + p',
      section: 'main section',
      // Headings animate letter by letter; the screen-reader copy holds the
      // whole title.
      sectionHeading: 'h2 .sr-only',
      card: 'article',
      cardName: 'h3 a',
      cardImage: 'img',
      cardPrice: 'span.inline-flex > span:first-child',
      cardComparePrice: 's',
      cardTick: 'a[aria-hidden="true"] span:has(> svg)',
      addButton: 'button:not([aria-label])',
      takeOneOut: 'button[aria-label^="Take one "]',
      addAnother: 'button[aria-label^="Add another "]',
      cardQuantity: 'span[aria-live="polite"]',
      bar: '.build-your-box > .sticky > div > div:not([role])',
      viewBox: 'button[aria-label^="View your box"], button[aria-expanded]',
      barPrice: 'span:has(> s) > span',
      barComparePrice: 'span:has(> s) > s',
      checkoutButton: 'button:has-text("Checkout")',
      panel: '[role="dialog"][aria-labelledby^="box-"]',
      panelTitle: 'h2',
      panelItem: 'li',
      panelItemImage: 'img',
      panelRemove: 'button[aria-label^="Remove "]',
      panelRow: 'p:has(> span + span)',
      panelClose: 'button[aria-label="Close your box"]',
    },
    footer: {
      root: 'footer',
      layout: ':scope > div',
      logo: 'img',
      group: 'details',
      groupToggle: 'summary',
      groupTitle: 'h3, summary > span',
      link: 'a[href]',
    },
    info: {
      title: 'main h1 .sr-only',
      body: 'main p',
      question: 'main button[aria-expanded][aria-controls]',
      questionText: '.sr-only',
    },
  },
};

const brands: Record<string, BrandConfig> = { 'embarouge-us': embarougeUs };

// `||` not `??`: an unset `${{ vars.BRAND }}` in CI expands to an empty
// string, and `??` would let that win and fail brand lookup.
const key = (process.env.BRAND || 'embarouge-us').toLowerCase();
const selected = brands[key];

if (!selected) {
  throw new Error(
    `Unknown BRAND "${key}". Available: ${Object.keys(brands).join(', ')}. Add it to src/brand.config.ts.`,
  );
}

/**
 * The active brand. BASE_URL overrides the brand's own URL (staging,
 * preview, etc.).
 *
 * `||` rather than `??`: an unset `${{ vars.BASE_URL }}` in CI expands to an
 * empty string, and with `??` that empty string would win and leave baseURL
 * blank, making every relative goto() an invalid URL.
 */
export const brand: BrandConfig = {
  ...selected,
  baseUrl: process.env.BASE_URL || selected.baseUrl,
};

export const availableBrands = Object.keys(brands);
