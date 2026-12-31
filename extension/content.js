const PRICE_TTL = 30 * 60 * 1000;
const RATES_TTL = 24 * 60 * 60 * 1000;
const REQUEST_TIMEOUT = 15000;

// First match wins; the later ones are fallbacks in case IKEA renames things.
const ANCHORS = [
  ".pipf-price-package__price-module-wrapper",
  ".pipf-price-package",
  ".pipcom-price-module",
];

const STYLE = `
  :host { all: initial; display: block; margin: 16px 0 28px; }
  ul {
    margin: 0; padding: 4px 14px; list-style: none; color: #111; background: #f5f5f5;
    border-radius: 8px; font: 14px/1.4 "Noto IKEA", "Noto Sans", system-ui, sans-serif;
  }
  li { display: flex; flex-wrap: wrap; gap: 2px 12px; align-items: baseline; padding: 9px 0; }
  li + li { border-top: 1px solid #dfdfdf; }
  a { color: inherit; text-underline-offset: 3px; }
  .prices { margin-inline-start: auto; text-align: end; }
  .price { font-weight: 700; }
  .muted { color: #595959; }
  .cheaper { color: #0a6b2d; font-weight: 700; }
  .dearer { color: #a3000b; }
`;

/** "/ch/fr/p/some-name-s79428117/" -> { locale: "ch/fr", id: "s79428117" } */
function parseProductUrl(url) {
  const match = new URL(url).pathname.match(/^\/([a-z]{2}\/[a-z]{2})\/p\/(?:.*-)?(s?\d{8})\/?$/i);
  return match && { locale: match[1].toLowerCase(), id: match[2].toLowerCase() };
}

function marketDate(locale, time = Date.now()) {
  const country = locale.slice(0, 2).toUpperCase();
  const primaryZones = {
    AU: "Australia/Sydney", CA: "America/Toronto", CH: "Europe/Zurich",
    CL: "America/Santiago", DE: "Europe/Berlin", ES: "Europe/Madrid",
    FR: "Europe/Paris", MX: "America/Mexico_City", MY: "Asia/Kuala_Lumpur",
    NZ: "Pacific/Auckland", PT: "Europe/Lisbon", UA: "Europe/Kyiv", US: "America/New_York",
  };
  const region = new Intl.Locale(`und-${country}`);
  const zones = region.getTimeZones?.() ?? region.timeZones ?? [];
  const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timeZone = zones.includes(localZone) ? localZone : primaryZones[country] ?? zones[0] ?? localZone;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(time);
  const part = (type) => parts.find((item) => item.type === type).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/** Reads the current price from the page's schema.org data; null if there is none. */
function readPrice(doc, id, family, locale) {
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    let data;
    try {
      data = JSON.parse(script.textContent);
    } catch {
      continue;
    }
    if (data?.["@type"] !== "Product") continue;
    if (String(data.sku).replace(/\D/g, "") !== id.replace(/\D/g, "")) continue;

    const offer = [data.offers].flat()[0];
    // On offer, priceSpecification also lists the old (strikethrough) or member price.
    const specs = [offer?.priceSpecification ?? []].flat();
    const today = family ? marketDate(locale) : null;
    const familySpec = family && specs.find((spec) =>
      spec.validForMemberTier?.name?.toLowerCase() === "ikea family" &&
      (!spec.validFrom || spec.validFrom.slice(0, 10) <= today) &&
      (!spec.validThrough || spec.validThrough.slice(0, 10) >= today) &&
      Number.isFinite(Number.parseFloat(spec.price)) && (spec.priceCurrency || offer.priceCurrency)
    );
    const spec = familySpec || specs.find((item) => !item.priceType && !item.validForMemberTier);
    const price = spec?.price ?? offer?.price;
    const priceCurrency = spec?.priceCurrency ?? offer?.priceCurrency;
    const amount = Number.parseFloat(price);
    if (Number.isFinite(amount) && priceCurrency) return { amount, currency: priceCurrency, family: !!familySpec };
  }
  return null;
}

/** -> { status: "ok", amount, currency, url } | { status: "unavailable", url } ; throws on failure */
async function fetchPrice(locale, id, family, refresh = false) {
  const key = `flatprice:${locale}:${id}:${family ? "family" : "regular"}`;
  try {
    const cached = refresh ? null : JSON.parse(sessionStorage.getItem(key));
    if (cached && Date.now() - cached.time < PRICE_TTL &&
        (!family || marketDate(locale, cached.time) === marketDate(locale))) {
      return cached.result;
    }
  } catch {
    // Unreadable cache: fetch again.
  }

  // The slug is optional: IKEA redirects to the localized URL, or to a category
  // page if the product isn't sold there. Without cookies, the visit to another
  // country's site can't affect the user's own session.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
  try {
    const response = await fetch(`https://www.ikea.com/${locale}/p/-${id}/`, { credentials: "omit", signal: controller.signal });
    if (!response.ok && response.status !== 404 && response.status !== 410) {
      throw new Error(`HTTP ${response.status}`);
    }

    let result = { status: "unavailable", url: null };
    if (response.ok && parseProductUrl(response.url)?.id === id) {
      const doc = new DOMParser().parseFromString(await response.text(), "text/html");
      const price = readPrice(doc, id, family, locale);
      if (!price) throw new Error("No price found in page");
      result = { status: "ok", url: response.url, ...price };
    }
    try {
      sessionStorage.setItem(key, JSON.stringify({ time: Date.now(), result }));
    } catch {
      // Storage full or disabled: the cache is only an optimization.
    }
    return result;
  } finally {
    clearTimeout(timeout);
  }
}

/** Units of each currency per euro, refreshed daily; stale rates beat none. */
async function loadRates() {
  const { rates: cached } = await api.storage.local.get("rates");
  if (cached && Date.now() - cached.time < RATES_TTL) return cached.values;
  try {
    const response = await api.runtime.sendMessage({ type: "rates" });
    if (response.error) throw new Error(response.error);
    const values = { EUR: 1 };
    for (const { quote, rate } of response.rates) values[quote] = rate;
    try {
      await api.storage.local.set({ rates: { time: Date.now(), values } });
    } catch (error) {
      console.warn("[Flatprice] exchange rates cache unavailable:", error);
    }
    return values;
  } catch (error) {
    console.warn("[Flatprice] exchange rates unavailable:", error);
    return cached?.values ?? null;
  }
}

function convert(amount, from, to, rates) {
  if (from === to) return amount;
  return rates?.[from] && rates[to] ? (amount / rates[from]) * rates[to] : null;
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function renderRow(locale, result, here, settings, rates, pageLocale) {
  const row = element("li");
  const [country, language] = pageLocale.split("/");
  const displayLocale = `${language}-${country.toUpperCase()}`;
  const money = (amount, currency, options) =>
    new Intl.NumberFormat(displayLocale, {
      style: "currency",
      currency,
      trailingZeroDisplay: "stripIfInteger",
      ...options,
    }).format(amount);

  const label = `${flag(locale)} ${countryName(locale, displayLocale)}`;
  const name = element(result.url ? "a" : "span", "", label);
  if (result.url) name.href = result.url;
  const prices = element("span", "prices");
  row.append(name, prices);

  if (result.status !== "ok") {
    const text = { loading: "…", unavailable: "Not sold here", error: "Price unavailable" };
    prices.append(element("span", "muted", text[result.status]));
    return row;
  }

  prices.append(element("span", "price", money(result.amount, result.currency)));
  if (result.family) prices.append(element("span", "muted", " IKEA Family"));
  if (!here) return row;

  const foreign = result.currency !== here.currency;
  if (foreign && !settings.convert) return row;
  const converted = convert(result.amount, result.currency, here.currency, rates);
  if (converted === null) return row;
  if (foreign) prices.append(element("span", "muted", ` ≈ ${money(converted, here.currency)}`));

  const difference = converted - here.amount;
  const percent = here.amount ? difference / here.amount : 0;
  if (Math.abs(percent) >= 0.005) {
    const text = new Intl.NumberFormat(displayLocale, {
      style: "percent",
      signDisplay: "always",
    }).format(percent);
    const badge = element("span", difference < 0 ? "cheaper" : "dearer", ` ${text}`);
    badge.title = money(difference, here.currency, { signDisplay: "always" });
    prices.append(badge);
  }
  return row;
}

const host = element("div");
host.id = "flatprice";
const list = element("ul");
list.setAttribute("aria-label", "Price in other countries");
host.attachShadow({ mode: "open" }).append(element("style", "", STYLE), list);

let active = false; // whether the box belongs on the current page
let run = 0; // identifies the latest update, so that older ones can't overwrite it
let currentUrl = null;
let lastUpdate = 0;
let pageLoaded = 0;
let marketDates = null;
let datesChecked = 0;

/** Puts the box under the price, again if IKEA's own rendering dropped it. */
function place() {
  if (!active) return host.remove();
  if (host.isConnected) return;
  const anchor = ANCHORS.map((s) => document.querySelector(s)).find(Boolean);
  anchor?.after(host);
}

async function update(refresh = false) {
  const thisRun = ++run;
  lastUpdate = Date.now();
  if (currentUrl !== location.href) pageLoaded = lastUpdate;
  currentUrl = location.href;
  const page = parseProductUrl(currentUrl);
  const settings = await loadSettings();
  if (thisRun !== run || location.href !== currentUrl) return;
  marketDates = settings.family ? Object.fromEntries(settings.locales.map((locale) => [locale, marketDate(locale)])) : null;
  datesChecked = Date.now();

  const others = page ? settings.locales.filter((l) => l !== page.locale) : [];
  active = others.length > 0 && settings.locales.includes(page.locale);
  if (!active) return place();

  const results = new Map(others.map((l) => [l, { status: "loading", url: null }]));
  let here = lastUpdate - pageLoaded < PRICE_TTL ? readPrice(document, page.id, settings.family, page.locale) : null;
  let rates = null;
  let ratesLoading = false;
  const render = () => {
    if (thisRun !== run || location.href !== currentUrl) return;
    list.replaceChildren(...others.map((l) => renderRow(l, results.get(l), here, settings, rates, page.locale)));
    place();
    if (!ratesLoading && settings.convert && here &&
        [...results.values()].some((result) => result.currency && result.currency !== here.currency)) {
      ratesLoading = true;
      loadRates().then((values) => { rates = values; render(); });
    }
  };
  render();

  const jobs = others.map(async (locale) => {
    try {
      results.set(locale, await fetchPrice(locale, page.id, settings.family, refresh));
    } catch (error) {
      console.warn(`[Flatprice] ${locale}:`, error);
      results.set(locale, { status: "error", url: `https://www.ikea.com/${locale}/p/-${page.id}/` });
    }
    render();
  });
  jobs.push(
    fetchPrice(page.locale, page.id, settings.family, refresh)
      .then((result) => {
        if (result.status === "ok") here = result;
        render();
      })
      .catch(() => {}),
  );
  await Promise.all(jobs);
}

update();
api.storage.onChanged.addListener((changes) => {
  if (changes.locales || changes.convert || changes.family) update();
});
// Covers both a re-render that drops the box and in-page navigation to a variant.
setInterval(() => {
  const now = Date.now();
  if (location.href !== currentUrl) return update();
  if (now - lastUpdate >= PRICE_TTL) return update(true);
  if (marketDates && now - datesChecked >= 60000) {
    datesChecked = now;
    if (Object.entries(marketDates).some(([locale, date]) => marketDate(locale, now) !== date)) return update();
  }
  place();
}, 1000);
