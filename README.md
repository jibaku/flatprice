# Flatprice

Browser extension that shows, on an ikea.com product page, the price of the same
product in the other countries you selected (default: `fr/fr`, `ch/fr`, `de/de`).
Currency conversion uses daily rates and can be turned off in the settings.
Settings can also include IKEA Family prices where available; otherwise the
regular price is used.
For markets spanning time zones, offer dates use your device's time zone if it
belongs to that market, or a major city's time zone otherwise. Older browsers
that do not provide market time zones may use the device's time zone.

Plain Manifest V3 code in `extension/`, with no build step or dependencies.
Run the automated checks with `node --test` (Node.js 24 or newer).

![Flatprice comparing IKEA product prices in Switzerland and Germany](screenshot.png)

## Safari (macOS, iPhone, iPad)

On a Mac with Xcode, from this folder, generate the project once:

```sh
xcrun safari-web-extension-packager extension --project-location safari
```

(On older Xcode versions the tool is called `safari-web-extension-converter`.)
If the project already exists, answer `n` to the overwrite prompt and open
`safari/Flatprice/Flatprice.xcodeproj` instead. The project references the files
in `extension/`, so changes there do not require regenerating it.
If files have been added to `extension/` since the project was generated,
regenerate it or add those files to both extension targets in Xcode. Regenerating
overwrites the project and any signing settings you changed there.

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

1. Open `chrome://extensions` and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `extension/` folder.
3. Open an IKEA product page on one of your selected sites. Use the Extensions
   toolbar menu to open Flatprice's settings or pin its button.

After changing the extension files, reload Flatprice on `chrome://extensions`
and refresh the product page.

## Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Select **Load Temporary Add-on** and choose `extension/manifest.json`.
3. Open an IKEA product page on one of your selected sites. Use the Extensions
   toolbar menu to open Flatprice's settings or pin its button.

After changing the extension files, select **Reload** on Flatprice's card and
refresh the product page. This installation lasts until Firefox is restarted;
repeat these steps to install it again.

## How it works

- The 8-digit product number in the URL is the same in every country.
  `/<country>/<language>/p/-<id>/` redirects to the localized page, or to a
  category page when the product isn't sold there.
- The price comes from the schema.org JSON-LD in the page.
- Prices are cached for 30 minutes per tab, exchange rates for a day.
- Requests go to ikea.com (without cookies) and, for conversion only, to
  frankfurter.dev, which is not told which product you are viewing.

## License

BSD 3-Clause. See [LICENSE](LICENSE).

---

This project was written with the help of AI.

Created by [Fabien Schwob](https://schwob.dev).
