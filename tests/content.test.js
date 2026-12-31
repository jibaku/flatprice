const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const content = fs.readFileSync("extension/content.js", "utf8");
const shared = fs.readFileSync("extension/shared.js", "utf8");
const product = {
  "@type": "Product",
  sku: "704.590.47",
  offers: {
    price: "99.95",
    priceCurrency: "EUR",
    priceSpecification: {
      price: "79",
      priceCurrency: "EUR",
      validForMemberTier: { name: "IKEA Family" },
      validFrom: "2026-12-16Z",
      validThrough: "2027-01-06Z",
    },
  },
};

function documentFor(value) {
  return { querySelectorAll: () => [{ textContent: JSON.stringify(value) }] };
}

function priceContext(now) {
  class Clock extends Date {
    static now() { return now; }
  }
  const context = vm.createContext({ URL, Date: Clock, Intl });
  vm.runInContext(content.split("const host = element")[0], context);
  return context;
}

test("uses the offer currency when its price specification omits it", () => {
  const context = priceContext(Date.parse("2026-12-31T12:00:00Z"));
  const offer = { price: "99.95", priceCurrency: "EUR", priceSpecification: { price: "79" } };
  const result = context.readPrice(documentFor({ ...product, offers: offer }), "70459047", false, "fr/fr");
  assert.equal(result.amount, 79);
  assert.equal(result.currency, "EUR");
});

test("uses the offer price if the specification has no price", () => {
  const context = priceContext(Date.now());
  const offer = { price: "99.95", priceCurrency: "EUR", priceSpecification: {} };
  assert.equal(context.readPrice(documentFor({ ...product, offers: offer }), "70459047", false, "fr/fr").amount, 99.95);
});

test("uses the offer currency for an IKEA Family price", () => {
  const context = priceContext(Date.parse("2026-12-31T12:00:00Z"));
  const offer = { ...product.offers, priceSpecification: { ...product.offers.priceSpecification, priceCurrency: undefined } };
  const result = context.readPrice(documentFor({ ...product, offers: offer }), "70459047", true, "fr/fr");
  assert.equal(result.amount, 79);
  assert.equal(result.currency, "EUR");
  assert.equal(result.family, true);
});

test("checks IKEA Family dates in the market's time zone", () => {
  const context = priceContext(Date.parse("2026-12-15T23:30:00Z"));
  assert.equal(context.readPrice(documentFor(product), "70459047", true, "fr/fr").amount, 79);
  assert.equal(context.readPrice(documentFor(product), "70459047", false, "fr/fr").amount, 99.95);
  const expired = priceContext(Date.parse("2027-01-07T12:00:00Z"));
  assert.equal(expired.readPrice(documentFor(product), "70459047", true, "fr/fr").amount, 99.95);
});

function extension(start = "2026-12-31T12:00:00Z", fetchProduct) {
  let now = Date.parse(start);
  let interval;
  let onChanged;
  const requests = [];
  const cache = new Map();
  const storage = {};
  const settings = { locales: ["fr/fr", "ch/fr", "de/de"], convert: true, family: false };
  class Clock extends Date {
    static now() { return now; }
  }
  function node(tag) {
    const element = {
      tag, children: [], isConnected: false,
      append(...children) { this.children.push(...children); },
      replaceChildren(...children) { this.children = children; },
      setAttribute() {},
      remove() {
        body.children = body.children.filter((child) => child !== this);
        this.isConnected = false;
      },
      attachShadow() { return this; },
    };
    return element;
  }
  const body = node("body");
  function text(element) {
    return (element.textContent ?? "") + element.children.map(text).join("");
  }
  const doc = {
    createElement: node,
    querySelectorAll: () => documentFor(product).querySelectorAll(),
    querySelector: () => ({ after(host) { body.append(host); host.isConnected = true; } }),
  };
  const api = {
    storage: {
      local: {
        async get(keys) { return typeof keys === "string" ? { [keys]: storage[keys] } : { ...keys, ...settings }; },
        async set(values) { Object.assign(storage, values); },
      },
      onChanged: { addListener(listener) { onChanged = listener; } },
    },
    runtime: { async sendMessage() { return { rates: [{ quote: "CHF", rate: 0.9 }] }; } },
  };
  const context = vm.createContext({
    URL, Intl, Date: Clock, AbortController, console, document: doc, browser: api,
    location: { href: "https://www.ikea.com/fr/fr/p/item-70459047/" },
    sessionStorage: { getItem: (key) => cache.get(key) ?? null, setItem: (key, value) => cache.set(key, value) },
    DOMParser: class { parseFromString(value) { return documentFor(JSON.parse(value)); } },
    setInterval(callback) { interval = callback; },
    setTimeout() { return 1; }, clearTimeout() {},
    fetch(url, options) {
      requests.push(url);
      if (fetchProduct) return fetchProduct(url, options);
      if (url.includes("/de/de/")) return new Promise((resolve, reject) => options.signal.addEventListener("abort", () => reject(new Error("aborted"))));
      const swiss = url.includes("/ch/fr/");
      const value = swiss ? { ...product, offers: { price: "90", priceCurrency: "CHF" } } : product;
      return Promise.resolve({ ok: true, url, text: async () => JSON.stringify(value) });
    },
  });
  vm.runInContext(shared + "\n" + content, context);
  return {
    requests,
    rows() {
      const host = body.children.find((element) => element.id === "flatprice");
      return host?.children.find((element) => element.tag === "ul").children.map(text) ?? [];
    },
    tick(ms) { now += ms; return interval(); },
    advance(ms) { now += ms; },
    navigate(url) { context.location.href = url; },
    setFamily(value) { settings.family = value; onChanged({ family: { newValue: value } }); },
  };
}

async function settle() {
  for (let count = 0; count < 5; count++) await new Promise(setImmediate);
}

test("shows converted prices while another country is still loading", async () => {
  const app = extension();
  await settle();
  const strings = app.rows();
  assert.equal(strings.length, 2);
  assert.ok(strings.some((value) => value.includes("≈")));
  assert.ok(strings.some((value) => value.includes("…")));
});

test("refreshes displayed prices after 30 minutes even when the first response was delayed", async () => {
  let delayed = false;
  let currentAmount = "99.95";
  let swissAmount = "90";
  const app = extension(undefined, async (url) => ({
    ok: true, url,
    async text() {
      if (!delayed) {
        app.advance(5000);
        delayed = true;
      }
      const swiss = url.includes("/ch/fr/");
      return JSON.stringify({ ...product, offers: { price: swiss ? swissAmount : currentAmount, priceCurrency: swiss ? "CHF" : "EUR" } });
    },
  }));
  await settle();
  assert.match(app.rows()[0], /90/);
  const before = app.requests.length;
  currentAmount = "200";
  swissAmount = "270";
  app.tick(30 * 60 * 1000 - 5000);
  await settle();
  assert.equal(app.requests.length, before + 3);
  assert.match(app.rows()[0], /270/);
  assert.match(app.rows()[0], /\+50/);
  assert.doesNotMatch(app.rows()[0], /90/);
});

test("updates comparisons when IKEA Family prices are enabled", async () => {
  const app = extension();
  await settle();
  assert.ok(app.rows().some((value) => value.includes("≈")));
  assert.ok(app.rows().every((value) => !value.includes("+27")));
  app.setFamily(true);
  await settle();
  const strings = app.rows();
  assert.ok(strings.some((value) => value.includes("+27")));
  app.setFamily(false);
  await settle();
  assert.ok(app.rows().some((value) => value.includes("≈")));
  assert.ok(app.rows().every((value) => !value.includes("+27")));
});

test("ignores pending product responses after navigation and removes the comparison", async () => {
  const pending = [];
  const app = extension(undefined, (url) => new Promise((resolve) => pending.push(() => resolve({
    ok: true, url, text: async () => JSON.stringify(product),
  }))));
  await settle();
  const before = app.rows();
  assert.equal(before.length, 2);
  app.navigate("https://www.ikea.com/fr/fr/cat/products/");
  pending.forEach((complete) => complete());
  await settle();
  assert.deepEqual(app.rows(), before);
  await app.tick(1000);
  assert.deepEqual(app.rows(), []);
});

test("refreshes a Family comparison when the market date changes", async () => {
  const app = extension("2026-12-31T22:59:30Z");
  await settle();
  app.setFamily(true);
  await settle();
  const before = app.requests.length;
  app.tick(60 * 1000);
  await settle();
  assert.ok(app.requests.length >= before + 3);
});

test("aborts an IKEA request that does not respond", async () => {
  const signal = [];
  const context = priceContext(Date.now());
  Object.assign(context, {
    AbortController, sessionStorage: { getItem: () => null },
    setTimeout(callback) { callback(); return 1; }, clearTimeout() {},
    fetch(url, options) { signal.push(options.signal); return Promise.reject(new Error("aborted")); },
  });
  await assert.rejects(context.fetchPrice("de/de", "70459047", false));
  assert.equal(signal[0].aborted, true);
});

test("the settings checkbox saves the IKEA Family preference", async () => {
  const listeners = {};
  const elements = Object.fromEntries(["locales", "add", "convert", "family"].map((id) => [id, {
    checked: false,
    replaceChildren() {},
    addEventListener(event, callback) { listeners[id] = callback; },
  }]));
  const settings = { locales: [], convert: true, family: false };
  const context = vm.createContext({
    Intl, document: { getElementById: (id) => elements[id] },
    Option: class {},
    browser: { storage: { local: {
      async get(defaults) { return { ...defaults, ...settings }; },
      async set(change) { Object.assign(settings, change); },
    } } },
  });
  vm.runInContext(shared + "\n" + fs.readFileSync("extension/options.js", "utf8"), context);
  await settle();
  elements.family.checked = true;
  listeners.family();
  await settle();
  assert.equal(settings.family, true);
});

test("refreshes expired exchange rates", async () => {
  const context = priceContext(Date.parse("2026-12-31T12:00:00Z"));
  let saved;
  context.api = {
    storage: { local: {
      async get() { return { rates: { time: Date.parse("2026-12-29T12:00:00Z"), values: { CHF: 0.8 } } }; },
      async set(value) { saved = value; },
    } },
    runtime: { async sendMessage() { return { rates: [{ quote: "CHF", rate: 0.9 }] }; } },
  };
  const rates = await context.loadRates();
  assert.equal(rates.CHF, 0.9);
  assert.equal(saved.rates.values.CHF, 0.9);
});

test("uses downloaded exchange rates when saving the cache fails", async () => {
  const context = priceContext(Date.now());
  context.console = { warn() {} };
  context.api = {
    storage: { local: {
      async get() { return {}; },
      async set() { throw new Error("QUOTA_BYTES quota exceeded"); },
    } },
    runtime: { async sendMessage() { return { rates: [{ quote: "CHF", rate: 0.9 }] }; } },
  };
  const rates = await context.loadRates();
  assert.equal(rates?.CHF, 0.9);
  assert.equal(context.convert(90, "CHF", "EUR", rates), 100);
});

test("background rate requests return errors to the content script", async () => {
  let listener;
  const context = vm.createContext({
    AbortController,
    browser: { runtime: { onMessage: { addListener(callback) { listener = callback; } } } },
    setTimeout() { return 1; }, clearTimeout() {},
    async fetch() { return { ok: false, status: 503 }; },
  });
  vm.runInContext(fs.readFileSync("extension/background.js", "utf8"), context);
  const result = await new Promise((resolve) => assert.equal(listener({ type: "rates" }, {}, resolve), true));
  assert.equal(result.error, "HTTP 503");
});
