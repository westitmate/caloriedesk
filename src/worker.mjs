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

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (!pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    const match = /^\/api\/barcode\/(\d{8,14})$/.exec(pathname);
    if (!match) return new Response(null, { status: 404 });
    if (request.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } });

    try {
      const url = new URL('https://world.openfoodfacts.org/api/v2/product/' + match[1] + '.json');
      url.searchParams.set('fields', fields);
      const response = await fetch(url, {
        headers: { 'User-Agent': 'CalorieDesk/2.0 (https://westitmate.com.au)' },
        signal: AbortSignal.timeout(8000),
        cf: { cacheEverything: true, cacheTtlByStatus: { '200-299': 86400, '404': 300, '500-599': -1 } },
      });
      if (response.status === 404) return Response.json({ error: 'Product not found.' }, { status: 404 });
      if (!response.ok) throw new Error('Product source unavailable.');
      const data = await response.json();
      if (data.status !== 1) return Response.json({ error: 'Product not found.' }, { status: 404 });
      const item = readProduct(data.product);
      if (!item) return Response.json({ error: 'This product has no usable energy data. You can enter it from the label.' }, { status: 422 });
      return Response.json(item, { headers: { 'Cache-Control': 'public, max-age=3600' } });
    } catch {
      return Response.json({ error: 'Barcode lookup is unavailable. Try again or enter the label values manually.' }, { status: 502 });
    }
  },
};
