import { matchesAccessCode } from './ai-label.mjs';

function reply(body, status = 200, headers = {}) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

export async function listCatalogueFoods(request, env) {
  if (request.method !== 'GET') return reply({ error: 'Use GET.' }, 405, { Allow: 'GET' });
  if (!env.CATALOGUE_DB) return reply({ configured: false, foods: [] });
  try {
    const { results } = await env.CATALOGUE_DB.prepare(
      'SELECT id, name, unit, kcal, protein, carbs, fat, source FROM catalogue_foods ORDER BY name, id'
    ).all();
    return reply({ configured: true, foods: results });
  } catch {
    return reply({ error: 'The shared catalogue is temporarily unavailable.' }, 503);
  }
}

async function readFood(request) {
  if (!request.body) throw Error('Enter the food details.');
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let json = '';
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4096) {
      await reader.cancel();
      throw Error('The food details are too long.');
    }
    json += decoder.decode(value, { stream: true });
  }
  const input = JSON.parse(json + decoder.decode());
  const name = typeof input?.name === 'string' ? input.name.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 100) throw Error('Enter a food name up to 100 characters.');
  if (!['g', 'mL'].includes(input.unit)) throw Error('Choose a basis of 100 g or 100 mL.');
  if (!['kcal', 'kJ'].includes(input.energyUnit) || !Number.isFinite(input.energy) || input.energy < 0) {
    throw Error('Enter the energy per 100 g or 100 mL.');
  }
  const kcal = input.energyUnit === 'kJ' ? input.energy / 4.184 : input.energy;
  if (kcal > 20000) throw Error('Check the energy and portion units.');
  const macros = ['protein', 'carbs', 'fat'].map(key => {
    const amount = input[key] ?? null;
    if (amount !== null && (!Number.isFinite(amount) || amount < 0 || (input.unit === 'g' && amount > 100))) {
      throw Error('Check the nutrient amounts for the selected basis, or leave them blank.');
    }
    return amount;
  });
  let source = null;
  if (input.source) {
    const url = URL.canParse(input.source) ? new URL(input.source) : null;
    if (url?.protocol !== 'https:' || url.username || url.password || url.href.length > 1000) {
      throw Error('Enter a valid HTTPS link for the nutrition source.');
    }
    source = url.href;
  }
  return { id: crypto.randomUUID(), name, unit: input.unit, kcal, macros, source };
}

export async function addCatalogueFood(request, env) {
  if (request.method !== 'POST') return reply({ error: 'Use POST.' }, 405, { Allow: 'POST' });
  if (!env.CATALOGUE_DB || !(env.CATALOGUE_ADMIN_KEY?.length >= 32)) {
    return reply({ error: 'Shared food editing has not been configured.' }, 503);
  }
  if (!await matchesAccessCode(request.headers.get('X-Catalogue-Key'), env.CATALOGUE_ADMIN_KEY)) {
    return reply({ error: 'The admin key was not accepted.' }, 403);
  }
  let food;
  try {
    food = await readFood(request);
  } catch (error) {
    return reply({ error: error instanceof SyntaxError ? 'Enter valid food details.' : error.message }, 400);
  }
  try {
    const result = await env.CATALOGUE_DB.prepare(
      'INSERT INTO catalogue_foods (id, name, unit, kcal, protein, carbs, fat, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(name, unit) DO NOTHING'
    ).bind(food.id, food.name, food.unit, food.kcal, ...food.macros, food.source).run();
    if (!result.meta.changes) return reply({ error: 'This name and measurement are already in the shared catalogue.' }, 409);
    return reply({ name: food.name }, 201);
  } catch {
    return reply({ error: 'Could not save to the shared food catalogue.' }, 503);
  }
}
