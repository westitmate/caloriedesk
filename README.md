# CalorieDesk for Cloudflare Workers

This package contains the CalorieDesk web app and its ingredient catalogue, nutrition-label scanner, and installable PWA. It uses a Cloudflare Worker with static assets. The app stores diary entries and goals in the browser on the domain you open. If you previously used the ChatGPT-hosted version, your entries there stay on that domain and do not transfer automatically.

Use the **Diary** to log calories and, where available, protein, carbs and fat. **Progress** shows 7- and 30-day views. **Data** exports and imports JSON backups. Imports add entries missing from the current browser and preserve existing entries.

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

1. Sign in to the Cloudflare account that will host CalorieDesk. Use the existing `westitmate/caloriedesk` GitHub repository.
2. In Cloudflare, go to **Workers & Pages → Create application → GitHub**, authorize the repository, and select it.
3. Use Worker name `caloriedesk`, production branch `main` (or your default branch), and the repository root. Leave the dashboard build command empty. Wrangler prepares the OCR assets using the pinned npm dependencies. Set the deploy command to `npx wrangler deploy`.
4. Select **Save and Deploy**. Each push to the configured production branch will deploy using the same settings. If you already deployed the Worker, connect the repository under the Worker's **Settings → Builds**.

## Install the app

- **Android:** Open the HTTPS URL in Chrome. Tap **Install CalorieDesk** when shown, or open Chrome's menu and choose **Install app** or **Add to Home screen**.
- **iPhone:** Open the URL in Safari. Tap **Share → Add to Home Screen**.

The diary, goals and ingredient search work offline after a successful first visit and cache installation. Label scanning can work offline once the browser has downloaded and cached its OCR files during a successful scan. Meal-photo estimates still use the separate ChatGPT workflow and require internet access.

When updating files in the PWA's cached bundles, increment the cache version in `public/sw.js` in the same commit. The new version activates after the old app windows close.

Food catalogue source: [USDA FoodData Central, SR Legacy](https://fdc.nal.usda.gov/download-datasets/). Browser OCR components and their licenses are included in `public/ocr/`.
