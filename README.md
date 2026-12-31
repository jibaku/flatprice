# Flatprice

Browser extension that shows, on an ikea.com product page, the price of the same
product in the other countries you selected (default: `fr/fr`, `ch/fr`, `de/de`).
Currency conversion uses daily rates and can be turned off in the settings.

Plain Manifest V3 code in `extension/`, with no build step or dependencies.

## Safari (macOS, iPhone, iPad)

On a Mac with Xcode, from this folder, generate the project once:

```sh
xcrun safari-web-extension-packager extension --project-location safari
```

(On older Xcode versions the tool is called `safari-web-extension-converter`.)
If the project already exists, answer `n` to the overwrite prompt and open
`safari/Flatprice/Flatprice.xcodeproj` instead. The project references the files
in `extension/`, so changes there do not require regenerating it.

In Xcode, select your team under *Signing & Capabilities* for the app and
extension targets for your platform, then:

- **Mac**: run the macOS scheme, then enable the extension in Safari > Settings >
  Extensions. For a development build, enable Safari > Settings > Advanced >
  Show features for web developers, then Develop > Allow Unsigned Extensions.
- **iPhone / iPad**: plug in the device, run the iOS scheme on it, then enable the
  extension in the Safari extension settings of the device.

Allow the extension on `www.ikea.com`. Its settings open from its toolbar button
(on iPhone, from the extensions entry in the page menu).

## Chrome / Chromium

`chrome://extensions` > Developer mode > Load unpacked > choose `extension/`.

## How it works

- The 8-digit product number in the URL is the same in every country.
  `/<country>/<language>/p/-<id>/` redirects to the localized page, or to a
  category page when the product isn't sold there.
- The price comes from the schema.org JSON-LD in the page.
- Prices are cached for 30 minutes per tab, exchange rates for a day.
- Requests go to ikea.com (without cookies) and, for conversion only, to
  frankfurter.dev, which is not told which product you are viewing.
