let token;
let tokenRequest;

async function requestToken(env) {
  const credentials = btoa(env.FATSECRET_CLIENT_ID + ':' + env.FATSECRET_CLIENT_SECRET);
  const response = await fetch('https://oauth.fatsecret.com/connect/token', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + credentials },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope: 'premier barcode localization' }),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error('FatSecret authorization failed.');
  const data = await response.json();
  if (typeof data.access_token !== 'string' || !Number.isFinite(data.expires_in)) {
    throw new Error('FatSecret returned an invalid token.');
  }
  token = { value: data.access_token, expires: Date.now() + (data.expires_in - 60) * 1000 };
  return token.value;
}

function accessToken(env) {
  if (token?.expires > Date.now()) return token.value;
  tokenRequest ??= requestToken(env).finally(() => { tokenRequest = undefined; });
  return tokenRequest;
}

export function hasFatSecret(env) {
  return Boolean(env.FATSECRET_CLIENT_ID && env.FATSECRET_CLIENT_SECRET);
}

export async function lookupAustralianProduct(code, env) {
  // Preserve the distinction between retail UPC/EAN and non-zero GTIN-14 pack codes.
  const retailCode = code.length === 14 && code.startsWith('0') ? code.slice(1) : code;
  if (![8, 12, 13].includes(retailCode.length)) return null;

  const url = new URL('https://platform.fatsecret.com/rest/food/barcode/find-by-id/v3');
  url.search = new URLSearchParams({ barcode: retailCode.padStart(13, '0'), region: 'AU', format: 'json' });
  const access = await accessToken(env);
  const response = await fetch(url, {
    headers: { Authorization: 'Bearer ' + access },
    signal: AbortSignal.timeout(6000),
  });
  if (response.status === 401 && token?.value === access) token = undefined;
  const data = await response.json();
  if (String(data.error?.code) === '211') return null;
  if (!response.ok || data.error) throw new Error('FatSecret lookup failed.');
  const food = data.food?.food_name?.trim();
  const brand = data.food?.brand_name?.trim();
  if (!food) return null;
  return (brand && !food.toLowerCase().includes(brand.toLowerCase()) ? food + ' · ' + brand : food).slice(0, 100);
}
