# Calorie Desk for Cloudflare Workers

This package contains the Calorie Desk web app and its ingredient catalogue, nutrition-label scanner, and installable PWA. It uses a Cloudflare Worker to serve static assets and look up barcodes. Tracking data is stored in the browser on the domain you open. If you previously used the ChatGPT-hosted version, your entries there stay on that domain and do not transfer automatically.

- **Diary** logs meals, calories, macronutrients, water, exercise and daily weight. Copy yesterday’s entries into an empty meal slot.
- **Saved foods** stores reusable diary items and recipes from the ingredient calculator. Choose a serving quantity, meal and date when logging a saved item.
- **Goals** sets daily and weekend calorie goals, macro and water targets, and an optional exercise calorie adjustment.
- **Progress** shows 7-, 30- and 90-day intake, weight, nutrition and activity views.
- **Data** exports diary CSV and full JSON backups. Both original and current Calorie Desk backups can be imported. Imports merge by record ID, or by date for weight, while keeping existing values.

The app sends only the barcode to the lookup endpoint. The Worker uses [Open Food Facts](https://world.openfoodfacts.org/), a community-maintained catalogue. Lookup needs internet access. Camera scanning also needs a secure context and a browser that supports barcode detection. Manual barcode entry is available on other browsers.

## Optional Australian barcode lookup and AI label reading

For FatSecret, request trial access to the Australian dataset with barcode and localization scopes. Confirm that the account's OAuth IP allowlist works with your Worker's outbound IP setup before rollout. Store the Client ID and Client Secret as Worker secrets named `FATSECRET_CLIENT_ID` and `FATSECRET_CLIENT_SECRET`. Calorie Desk checks Open Food Facts first. FatSecret matches display a product name temporarily and direct the user to the label scanner for diary nutrition. Calorie Desk does not save the FatSecret match or its nutrient data. See the [FatSecret storage rules](https://platform.fatsecret.com/docs/guides/storable-data).

For AI label reading, add a billed OpenAI API project key as the `OPENAI_API_KEY` Worker secret and a separate randomly generated `LABEL_AI_ACCESS_CODE` secret of at least 16 characters. Enter the access code in **Try AI label reading** after selecting a label photo. The optional scan sends that photo to OpenAI. Users review the extracted column and portion before saving. The standard label scanner runs in the browser.

Set secrets under **Workers & Pages → caloriedesk → Settings → Variables and Secrets**, or use `npx wrangler secret put NAME`. For local development, put the same variables in `.dev.vars`. Keep secrets out of Git and share the separate AI access code only with intended users.

To evaluate the Australian dataset before purchase, scan 20–30 products you regularly buy, starting with known misses. Record how many return usable Open Food Facts nutrition, how many only identify a product through FatSecret, and how many still require the label. Keep the store and exact package variant constant when comparing.

## Preview locally

From the project folder in a terminal with Node.js 22 or newer:

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Wrangler. Run `npm run check` for JavaScript syntax validation and a deployment dry run.

## Deploy to your Cloudflare account

```sh
npm ci
npx wrangler login
npm run deploy
```

Sign in to the Cloudflare account that will own the Worker. Use the HTTPS URL printed by Wrangler. The default Worker name is `caloriedesk`. Check that you do not already have a Worker with this name in the selected account. To use another name, change `name` in `wrangler.jsonc`.

The generated workers.dev URL is public by default. To keep the app private, use Cloudflare Access under **Workers & Pages → caloriedesk → Settings → Domains & Routes** and allow your email address. For a private deployment from the first release, configure Cloudflare Access protection for all Workers on the account before deploying, or use a custom hostname protected by an existing Access policy and disable workers.dev and preview URLs in Wrangler. See the [Cloudflare Access setup guide](https://developers.cloudflare.com/workers/configuration/cloudflare-access/).

## Deploy from GitHub

1. Sign in to the Cloudflare account that will host Calorie Desk. Use the existing `westitmate/caloriedesk` GitHub repository.
2. In Cloudflare, go to **Workers & Pages → Create application → GitHub**, authorize the repository, and select it.
3. Use Worker name `caloriedesk`, production branch `main` (or your default branch), and the repository root. Leave the dashboard build command empty. Wrangler prepares the OCR assets using the pinned npm dependencies. Set the deploy command to `npx wrangler deploy`.
4. Select **Save and Deploy**. Each push to the configured production branch will deploy using the same settings. If you already deployed the Worker, connect the repository under the Worker's **Settings → Builds**.

## Install the app

- **Android:** Open the HTTPS URL in Chrome. Tap **Install Calorie Desk** when shown, or open Chrome's menu and choose **Install app** or **Add to Home screen**.
- **iPhone:** Open the URL in Safari. Tap **Share → Add to Home Screen**.

The diary, goals, saved foods, progress and ingredient search work offline after a successful first visit and cache installation. Label scanning can work offline once the browser has downloaded and cached its OCR files during a successful scan. Meal-photo estimates still use the separate ChatGPT workflow and require internet access.

When updating files in the PWA's cached bundles, increment the cache version in `public/sw.js` in the same commit. The new version activates after the old app windows close.

## Android test build

With Node.js 22+, JDK 21 and Android SDK Platform 36 installed:

```sh
npm ci
npm run android:sync
cd android
./gradlew assembleDebug
```

Install `android/app/build/outputs/apk/debug/app-debug.apk` on an Android test phone. Under **Diary → Daily activity → Health Connect**, choose **Connect** and allow access to steps and active calories. Availability depends on the device, permissions and which data its fitness apps share. Health totals stay on the phone and are shown separately from manually logged exercise.

Under **Log food → Find calories**, type a name or tap the microphone when voice input is available. A search such as `150 g cooked white rice` also fills the weight after you choose a match. Review the portion before using it in the diary. Search uses the bundled Australian Food Composition Database and USDA catalogue. Android voice input uses the device's speech recognition service.

To install the voice preview alongside an existing APK signed with a different key, build with `./gradlew assembleDebug -PvoicePreview`. The preview has a separate package ID and diary.

The native app has its own diary storage. To move entries over, download a JSON backup from the web app's **Data** tab and import it in the Android app.

Food catalogue source: [USDA FoodData Central, SR Legacy](https://fdc.nal.usda.gov/download-datasets/). Browser OCR components and their licenses are included in `public/ocr/`.


## Updating the Australian food catalogue

The bundled Australian data is adapted from Food Standards Australia New Zealand's AFCD Release 3 under the [FSANZ Data User Licence Agreement](https://www.foodstandards.gov.au/science-data/monitoringnutrients/afcd/datauserlicenceagreement). The data file includes the attribution, licence link and limitations.

To regenerate the app's food lookup data, download the [Release 3 nutrient profiles workbook](https://www.foodstandards.gov.au/science-data/food-nutrient-databases/afcd/data-files), install `openpyxl` in your Python environment, and run:

```sh
python3 scripts/import-afcd.py /path/to/afcd-nutrients.xlsx public/afcd-foods.json
```

## Adding foods to the shared catalogue

`public/app-foods.json` contains entries bundled with the app, including Riviana dry Arborio rice. Use a unique ID, a name including its preparation, a unit of `g` or `mL`, calories per 100 units, optional macros, and the nutrition source URL.

For live additions, create a Cloudflare D1 database for the food catalogue. Add its D1 ID to the Worker's Wrangler configuration as a `d1_databases` binding named `CATALOGUE_DB`. Apply `migrations/0001_shared_foods.sql` with `wrangler d1 migrations apply CATALOGUE_DB --remote` and set a random secret of at least 32 characters using `wrangler secret put CATALOGUE_ADMIN_KEY`. Deploy the Worker with its binding. Keep the key private.

Open `/catalogue-admin.html` on the deployed app and enter the admin key, a food name, the nutrition basis and its verified values. Add preparation or brand to names when it matters, such as dry rice or curry with coconut milk. The regular lookup loads shared additions in the background and keeps the most recent copy for offline use. User diary data stays in the app's local storage.
