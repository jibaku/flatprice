// Sites listed on https://www.ikea.com/, as "country/language".
const AVAILABLE = `
  ae/ar ae/en at/de at/en au/en be/en be/fr be/nl bh/ar bh/en ca/en ca/fr ch/de ch/en ch/fr
  ch/it cl/es co/es cz/cs cz/en de/de de/en dk/da ee/en ee/et ee/ru eg/ar eg/en es/ca es/en
  es/es es/eu es/gl fi/en fi/fi fi/sv fr/fr gb/en hr/hr hu/hu ie/en il/he in/en it/it jo/ar
  jo/en jp/en jp/ja kr/en kr/ko kw/ar kw/en lt/en lt/lt lt/ru lv/en lv/lv lv/ru ma/ar ma/en
  ma/fr mx/en mx/es my/en my/ms nl/en nl/nl no/en no/no nz/en om/ar om/en ph/en pl/pl pt/en
  pt/pt qa/ar qa/en ro/ro rs/sr sa/ar sa/en se/en se/sv sg/en si/sl sk/sk th/en th/th ua/uk
  us/en us/es
`.trim().split(/\s+/);

const list = document.getElementById("locales");
const add = document.getElementById("add");
const convertBox = document.getElementById("convert");
const familyBox = document.getElementById("family");
const languageNames = new Intl.DisplayNames(["en"], { type: "language" });

function describe(locale) {
  return `${flag(locale)} ${countryName(locale, "en")} – ${languageNames.of(locale.slice(3))}`;
}

function render({ locales, convert, family }) {
  convertBox.checked = convert;
  familyBox.checked = family;
  list.replaceChildren(
    ...locales.map((locale) => {
      const row = document.createElement("li");
      const code = document.createElement("span");
      code.className = "code";
      code.textContent = locale;
      const remove = document.createElement("button");
      remove.textContent = "Remove";
      remove.setAttribute("aria-label", `Remove ${describe(locale)}`);
      remove.addEventListener("click", () => save({ locales: locales.filter((l) => l !== locale) }));
      row.append(describe(locale), code, remove);
      return row;
    }),
  );
  add.replaceChildren(
    new Option("Choose…", ""),
    ...AVAILABLE.filter((l) => !locales.includes(l))
      .sort((a, b) => countryName(a, "en").localeCompare(countryName(b, "en")))
      .map((l) => new Option(describe(l), l)),
  );
}

async function save(change) {
  await api.storage.local.set(change);
  render(await loadSettings());
}

add.addEventListener("change", async () => {
  if (!add.value) return;
  const { locales } = await loadSettings();
  save({ locales: [...locales, add.value] });
});
convertBox.addEventListener("change", () => save({ convert: convertBox.checked }));
familyBox.addEventListener("change", () => save({ family: familyBox.checked }));

loadSettings().then(render);
