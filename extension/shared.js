// Loaded before content.js and options.js.
const api = globalThis.browser ?? globalThis.chrome;

const DEFAULTS = {
  locales: ["fr/fr", "ch/fr", "de/de"], // "country/language", as in ikea.com URLs
  convert: true,
  family: false,
};

const loadSettings = () => api.storage.local.get(DEFAULTS);

function flag(locale) {
  const country = locale.slice(0, 2).toUpperCase();
  return String.fromCodePoint(...[...country].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

function countryName(locale, displayLanguage) {
  const country = locale.slice(0, 2).toUpperCase();
  return new Intl.DisplayNames([displayLanguage], { type: "region" }).of(country);
}
