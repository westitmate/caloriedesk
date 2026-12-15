import { addCatalogueFood, listCatalogueFoods } from './catalogue.mjs';
import { hasFatSecret, lookupAustralianProduct } from './fatsecret.mjs';
import { hasLabelAI, scanNutritionLabel } from './ai-label.mjs';

const fields = 'product_name,product_name_en,brands,nutriments';

function nutritionValue(value) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return undefined;
  const amount = Number(value);
  return Number.isFinite(amount) && amount >= 0 ? amount : undefined;
}

export function readProduct(product) {
  const label = [product?.product_name_en, product?.product_name]
    .find(name => typeof name === 'string' && name.trim());
  const values = product?.nutriments ?? {};
  const kJ = nutritionValue(values['energy-kj_100g']);
  const calories = nutritionValue(values['energy-kcal_100g']) ?? (kJ === undefined ? undefined : kJ / 4.184);
  if (!label || calories === undefined) return null;

  const brand = typeof product.brands === 'string' ? product.brands.split(',')[0].trim() : '';
  const item = label.trim();
  const food = brand && !item.toLowerCase().includes(brand.toLowerCase()) ? item + ' · ' + brand : item;
  const names = { protein: 'proteins', carbs: 'carbohydrates', fat: 'fat' };
  const macros = Object.fromEntries(Object.entries(names).flatMap(([key, name]) => {
    const value = nutritionValue(values[name + '_100g']);
    return value === undefined ? [] : [[key, value]];
  }));
  return { food: food.slice(0, 100), calories, macros };
}

async function lookupOpenFoodFacts(code) {
  const url = new URL('https://world.openfoodfacts.org/api/v2/product/' + code + '.json');
  url.searchParams.set('fields', fields);
  const response = await fetch(url, {
    headers: { 'User-Agent': 'CalorieDesk/2.0 (https://westitmate.com.au)' },
    signal: AbortSignal.timeout(5000),
    cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86400, '404': 300, '500-599': -1 } },
  });
  if (response.status === 404) return { status: 404 };
  if (!response.ok) throw new Error('Product source unavailable.');
  const data = await response.json();
  if (data.status !== 1) return { status: 404 };
  const item = readProduct(data.product);
  return item ? { item } : { status: 422 };
}

const lookupErrors = {
  404: 'Product not found.',
  422: 'This product has no usable energy data. Scan the nutrition label for your portion.',
  502: 'Product lookup is unavailable. Try again or scan the nutrition label.',
};

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (pathname === '/api/catalogue') return listCatalogueFoods(request, env);
    if (pathname === '/api/admin/catalogue') return addCatalogueFood(request, env);
    if (pathname === '/api/label-ai') return scanNutritionLabel(request, env);
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    if (pathname === '/api/features') {
      return Response.json({ labelAI: hasLabelAI(env), australianLookup: hasFatSecret(env) },
        { headers: { 'Cache-Control': 'no-store' } });
    }
    const match = /^\/api\/barcode\/(\d{8,14})$/.exec(pathname);
    if (!match) return new Response(null, { status: 404 });

    const code = match[1];
    const result = await lookupOpenFoodFacts(code).catch(() => ({ status: 502 }));
    if (result.item) return Response.json(result.item, { headers: { 'Cache-Control': 'public, max-age=3600' } });
    if (hasFatSecret(env)) {
      try {
        const product = await lookupAustralianProduct(code, env);
        if (product) {
          return Response.json({ source: 'fatsecret', product }, { headers: { 'Cache-Control': 'no-store' } });
        }
      } catch {
        return Response.json({ error: lookupErrors[502] }, { status: 502 });
      }
    }
    return Response.json({ error: lookupErrors[result.status] }, { status: result.status });
  },
};
