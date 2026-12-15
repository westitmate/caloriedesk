'use strict';

const ingredientDialog = byId('ingredient-dialog');
const photoDialog = byId('photo-dialog');
const ingredientSearch = byId('ingredient-search');
const ingredientForm = byId('ingredient-form');
const ingredientAmount = ingredientForm.elements.amount;
const ingredientStatus = byId('ingredient-status');
const speakFood = byId('speak-food');
const labelImage = byId('label-image');
const labelCamera = byId('label-camera');
let selectedLabelImage;
const labelForm = byId('label-form');
const labelEnergy = byId('label-energy');
const mealEstimates = byId('meal-estimates');
const scanButton = byId('scan-label');
const labelAIOptions = byId('label-ai-options');
const labelAIForm = byId('label-ai-form');
const labelAIStatus = byId('label-ai-status');
const labelBases = { serve: 'per serving', '100g': 'per 100 g', '100ml': 'per 100 mL' };
const assetRoot = new URL('./ocr/', document.currentScript.src);
let catalogue;
let selectedIngredient;
let recipe = [];
let scanGeneration = 0;
let recogniserScript;
let aiLabelRequest;

function returnToFood(dialog, filled = false) {
  dialog.close();
  foodDialog.showModal();
  if (filled) foodForm.elements.food.focus();
}

function setFoodCalories(dialog, calories, suggestedName = '', macros, useSuggestedName = false) {
  if (useSuggestedName || !foodForm.elements.food.value.trim()) {
    foodForm.elements.food.value = suggestedName.slice(0, 100);
    foodForm.elements.food.setCustomValidity('');
  }
  foodForm.elements.calories.value = Math.round(calories);
  setFormMacros(macros);
  returnToFood(dialog, true);
}

function searchWords(value) {
  return value.toLowerCase().replace(/\byoghurt\b/g, 'yogurt').replace(/\bchilli\b/g, 'chili')
    .replace(/[^a-z0-9 ]/g, ' ').trim().split(/\s+/).filter(Boolean);
}

const afcdCoffeeNames = {
  F009796: ['Flat white', 'Latte', 'Cappuccino'].map(name => name + ' coffee, full cream milk, no added sugar'),
  F003065: ['Long black coffee'],
  F003041: ['Espresso coffee (short black)'],
  F003017: ['Instant black coffee'],
  F003018: ['Decaf instant black coffee'],
};

async function readCatalogue(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error('Food catalogue unavailable');
  return response.json();
}

function afcdNutrition([kilojoules, protein, carbs, fat], unit) {
  return { kcal: kilojoules / 4.184, protein, carbs, fat, unit };
}

function publicFoodEntries(rows) {
  if (!Array.isArray(rows)) return [];
  return rows.filter(food => typeof food?.name === 'string' && Number.isFinite(food.kcal) &&
    (food.unit === 'g' || food.unit === 'mL')).map(food => ({
    ...food,
    protein: food.protein ?? undefined,
    carbs: food.carbs ?? undefined,
    fat: food.fat ?? undefined,
    source: typeof food.source === 'string' && food.source.startsWith('https://') ? food.source : undefined,
    words: searchWords(food.name),
  }));
}

const sharedFoodsKey = 'caloriedesk-shared-foods';
let sharedFoods = [];
let sharedFoodsSnapshot;
try {
  sharedFoodsSnapshot = localStorage.getItem(sharedFoodsKey);
  sharedFoods = publicFoodEntries(JSON.parse(sharedFoodsSnapshot));
} catch {
  // Lookup can start with the bundled catalogues.
}

let sharedFoodsRequest;
function refreshSharedFoods() {
  sharedFoodsRequest ??= fetch(apiUrl('/api/catalogue')).then(response => {
    if (response.ok) return response.json();
  }).then(result => {
    if (!result?.configured || !Array.isArray(result.foods)) return;
    const snapshot = JSON.stringify(result.foods);
    if (snapshot === sharedFoodsSnapshot) return;
    sharedFoodsSnapshot = snapshot;
    sharedFoods = publicFoodEntries(result.foods);
    try {
      localStorage.setItem(sharedFoodsKey, snapshot);
    } catch {
      // Lookup can use the fresh copy even when offline storage is unavailable.
    }
    if (ingredientDialog.open && ingredientForm.hidden && ingredientSearch.value.trim() &&
        !byId('ingredient-results').contains(document.activeElement)) showIngredientResults();
  }).catch(() => {
    // Shared additions use their last downloaded copy during a connection issue.
  }).finally(() => {
    sharedFoodsRequest = undefined;
  });
}

function loadCatalogue() {
  catalogue ??= Promise.allSettled([
    readCatalogue('./foods.json'), readCatalogue('./afcd-foods.json'), readCatalogue('./app-foods.json'),
  ]).then(([usda, afcd, additions]) => {
      if ([usda, afcd, additions].some(result => result.status === 'rejected')) catalogue = undefined;
      const foods = [
        ...(usda.value ?? []).map(([id, name, kcal, protein, carbs, fat]) =>
          ({ id, name, kcal, protein, carbs, fat, unit: 'g' })),
        ...(afcd.value?.foods ?? []).flatMap(([id, name, mass, volume]) =>
          (afcdCoffeeNames[id] ?? [name]).map(displayName => ({
            id, name: displayName, ...afcdNutrition(mass, 'g'),
            volume: volume ? afcdNutrition(volume, 'mL') : undefined,
            australian: true,
          }))),
      ];
      const appFoods = publicFoodEntries(additions.value);
      if (!foods.length && !appFoods.length) throw Error('Food catalogue unavailable');
      return [...foods.map(food => ({ ...food, words: searchWords(food.name) })), ...appFoods];
    }).catch(error => {
      catalogue = undefined;
      throw error;
    });
  return catalogue;
}

function foodLookupQuery(query) {
  const text = query.trim().replace(/^(?:how many calories (?:are )?in|calories (?:for|in|of))\s+/i, '');
  const portion = /^(\d+(?:[.,]\d+)?)\s*(grams?|g|millilit(?:res?|ers?)|ml)\b\s*(?:of\s+)?|[\s,]+(\d+(?:[.,]\d+)?)\s*(grams?|g|millilit(?:res?|ers?)|ml)\b[.?!]*$/i.exec(text);
  if (!portion) return { terms: searchWords(text) };
  const name = text.slice(0, portion.index) + text.slice(portion.index + portion[0].length);
  const amount = Number((portion[1] ?? portion[3]).replace(',', '.'));
  const unit = /^g/i.test(portion[2] ?? portion[4]) ? 'g' : 'mL';
  return { terms: searchWords(name), amount, unit };
}

function selectedFoodPortion() {
  if (!selectedIngredient || !ingredientAmount.validity.valid) return;
  const portion = portionOf({ calories: selectedIngredient.kcal, macros: selectedIngredient }, ingredientAmount.valueAsNumber / 100);
  if (validPortion(portion)) return portion;
}

function renderFoodPortion() {
  const portion = selectedFoodPortion();
  byId('use-ingredient').disabled = !portion;
  byId('add-ingredient').disabled = !portion;
  byId('ingredient-calories').textContent = portion
    ? number.format(portion.calories) + ' kcal for this portion'
    : ingredientAmount.validity.valid ? 'This portion exceeds the diary limit.' : '';
}

function matchCatalogueFoods(foods, terms, unit) {
  if (!terms.length) return [];
  const matches = [...foods, ...sharedFoods].filter(food => terms.every(term => food.words.some(word => word.startsWith(term))));
  const phrase = terms.join(' ');
  const rank = food => food.words.length - terms.filter(term => food.words.includes(term)).length * 5
    - (food.words.slice(0, terms.length).join(' ') === phrase ? 8 : 0)
    - (food.australian ? 2 : 0) - (unit === 'mL' && food.volume ? 5 : 0);
  return matches.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
}

function withCatalogueUnit(food, unit) {
  return food.volume && unit !== 'g' ? { ...food, ...food.volume } : food;
}

async function showIngredientResults() {
  const query = ingredientSearch.value;
  const { terms, amount, unit } = foodLookupQuery(query);
  const status = ingredientStatus;
  const results = byId('ingredient-results');
  results.replaceChildren();
  selectedIngredient = null;
  ingredientForm.hidden = true;
  if (query.trim().length < 2 || terms.length === 0) {
    status.textContent = '';
    return;
  }
  status.textContent = 'Searching food database…';
  try {
    const foods = await loadCatalogue();
    if (query !== ingredientSearch.value || !ingredientDialog.open) return;
    const matches = matchCatalogueFoods(foods, terms, unit);
    status.textContent = matches.length ? '' : 'No matches. Try a simpler food name or scan the package barcode.';
    results.replaceChildren(...matches.slice(0, 12).map(match => {
      const food = withCatalogueUnit(match, unit);
      const result = button(food.name, () => {
        selectedIngredient = food;
        byId('ingredient-choice').textContent = food.name;
        const sourceLink = byId('ingredient-source');
        sourceLink.hidden = !food.source;
        if (food.source) sourceLink.href = food.source;
        results.replaceChildren();
        status.textContent = '';
        ingredientForm.reset();
        byId('ingredient-amount-label').textContent = food.unit === 'mL' ? 'Volume (mL)' : 'Ingredient weight (g)';
        ingredientAmount.value = unit === food.unit ? amount : '';
        ingredientForm.hidden = false;
        renderFoodPortion();
        (selectedFoodPortion() ? byId('use-ingredient') : ingredientAmount).focus();
      });
      const source = food.australian ? ' · Australian data' : food.source ? ' · Nutrition source' : '';
      result.append(element('span', number.format(Math.round(food.kcal)) + ' kcal per 100 ' + food.unit + source, 'search-result-energy'));
      return result;
    }));
  } catch {
    if (query === ingredientSearch.value && ingredientDialog.open) {
      status.textContent = 'Could not load the food database. Edit your search to try again.';
    }
  }
}

function renderRecipe() {
  byId('ingredients-list').replaceChildren(...recipe.map((item, index) => {
    const row = element('li', '', 'entry');
    row.append(
      element('span', item.name, 'entry-name'),
      element('span', number.format(item.amount) + ' ' + item.unit),
      button('Remove', () => {
        recipe.splice(index, 1);
        renderRecipe();
        ingredientSearch.focus();
      }, 'Remove ' + item.name)
    );
    return row;
  }));
  updateRecipeTotal();
}

function recipeNutrition(servings) {
  const sum = key => recipe.reduce((total, item) => total + item.amount * item[key] / 100, 0);
  return {
    calories: sum('kcal') / servings,
    macros: Object.fromEntries(macroKeys.flatMap(key => recipe.every(item => Number.isFinite(item[key]))
      ? [[key, sum(key) / servings]] : [])),
  };
}

function recipeServing() {
  const made = byId('recipe-servings');
  if (recipe.length && made.validity.valid) return recipeNutrition(made.valueAsNumber);
}

function updateRecipeTotal() {
  const recipeTotal = byId('recipe-total');
  const eaten = byId('servings-eaten');
  const use = byId('use-recipe');
  const macroStatus = byId('recipe-macros');
  const serving = recipeServing();
  byId('save-recipe').disabled = !serving || !byId('recipe-name').value.trim() || !validPortion(portionOf(serving, 1))
    || !byId('recipe-batch-weight').validity.valid;
  macroStatus.textContent = '';
  use.disabled = true;
  if (!recipe.length) {
    recipeTotal.textContent = 'Add an ingredient to calculate calories.';
    return;
  }
  const batch = byId('recipe-batch-weight');
  const portionWeight = byId('recipe-portion-weight');
  const byWeight = portionWeight.value !== '' || !portionWeight.validity.valid;
  if (byWeight && (!batch.value || !batch.validity.valid || !portionWeight.validity.valid ||
      portionWeight.valueAsNumber > batch.valueAsNumber)) {
    recipeTotal.textContent = 'Enter a portion that fits within the cooked batch weight.';
    return;
  }
  if (!byWeight && (!serving || !eaten.validity.valid || eaten.valueAsNumber > byId('recipe-servings').valueAsNumber)) {
    recipeTotal.textContent = 'Enter how many servings were made and how many you ate.';
    return;
  }
  const portion = byWeight
    ? portionOf(recipeNutrition(1), portionWeight.valueAsNumber / batch.valueAsNumber)
    : portionOf(serving, eaten.valueAsNumber);
  if (!validPortion(portion)) {
    recipeTotal.textContent = 'The portion exceeds the diary limit. Check the weights and servings.';
    return;
  }
  recipeTotal.textContent = `${number.format(portion.calories)} kcal eaten · ${number.format(Math.round(recipeNutrition(1).calories))} kcal for the full recipe`;
  macroStatus.textContent = macroKeys.filter(key => Number.isFinite(portion.macros[key]))
    .map(key => `${macroNames[key]} ${grams.format(portion.macros[key])} g`).join(' · ');
  use.disabled = false;
  return portion;
}

function openIngredientLookup() {
  foodDialog.close();
  recipe = [];
  ingredientSearch.value = foodForm.elements.food.value;
  byId('recipe-name').value = '';
  byId('recipe-status').textContent = '';
  byId('recipe-servings').value = 1;
  byId('servings-eaten').value = 1;
  byId('recipe-batch-weight').value = '';
  byId('recipe-portion-weight').value = '';
  byId('recipe-weight-options').open = false;
  ingredientDialog.showModal();
  showIngredientResults();
  refreshSharedFoods();
  renderRecipe();
  ingredientSearch.focus();
}

byId('open-ingredients').addEventListener('click', openIngredientLookup);
byId('lookup-food-name').addEventListener('click', openIngredientLookup);
ingredientSearch.addEventListener('input', showIngredientResults);
ingredientAmount.addEventListener('input', renderFoodPortion);
byId('use-ingredient').addEventListener('click', () => {
  const portion = selectedFoodPortion();
  if (portion) setFoodCalories(ingredientDialog, portion.calories, selectedIngredient.name, portion.macros, true);
});

const FoodSpeechRecognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
let foodSpeechSession;
if (nativeTools?.dictateFood || FoodSpeechRecognition) speakFood.hidden = false;

function recogniseFoodInBrowser() {
  return new Promise((resolve, reject) => {
    const recognition = new FoodSpeechRecognition();
    recognition.lang = 'en-AU';
    foodSpeechSession = recognition;
    recognition.onresult = event => resolve({ text: event.results[0][0].transcript });
    recognition.onerror = () => reject(Error('Voice input is unavailable.'));
    recognition.onend = () => resolve({ text: '' });
    recognition.start();
  });
}

speakFood.addEventListener('click', async () => {
  speakFood.disabled = true;
  const previousStatus = ingredientStatus.textContent;
  ingredientStatus.textContent = 'Say a food name or a weight and food.';
  try {
    const result = nativeTools?.dictateFood ? await nativeTools.dictateFood() : await recogniseFoodInBrowser();
    if (!ingredientDialog.open) return;
    if (result.text?.trim()) {
      ingredientSearch.value = result.text.trim().slice(0, ingredientSearch.maxLength);
      await showIngredientResults();
    } else {
      ingredientStatus.textContent = previousStatus;
    }
  } catch {
    if (ingredientDialog.open) ingredientStatus.textContent = 'Voice input is unavailable. Type the food name to search.';
  } finally {
    foodSpeechSession = undefined;
    speakFood.disabled = false;
  }
});
ingredientDialog.addEventListener('close', () => {
  if (!ingredientDialog.open) foodSpeechSession?.abort();
});
ingredientForm.addEventListener('submit', event => {
  event.preventDefault();
  if (!selectedFoodPortion()) return;
  recipe.push({ ...selectedIngredient, amount: ingredientAmount.valueAsNumber });
  ingredientSearch.value = '';
  showIngredientResults();
  renderRecipe();
  ingredientSearch.focus();
});
for (const id of ['recipe-servings', 'servings-eaten', 'recipe-batch-weight', 'recipe-portion-weight']) {
  byId(id).addEventListener('input', updateRecipeTotal);
}
byId('use-recipe').addEventListener('click', () => {
  const portion = updateRecipeTotal();
  if (portion) {
    const name = byId('recipe-name').value.trim() || (recipe.length === 1 ? recipe[0].name : '');
    setFoodCalories(ingredientDialog, portion.calories, name, portion.macros);
  }
});

byId('recipe-name').addEventListener('input', updateRecipeTotal);
byId('save-recipe').addEventListener('click', () => {
  const serving = recipeServing();
  const food = byId('recipe-name').value.trim();
  if (!serving || !food) return;
  const portion = portionOf(serving, 1);
  if (!validPortion(portion)) return;
  const weight = byId('recipe-batch-weight');
  if (!weight.validity.valid) return;
  const batch = weight.value ? { grams: weight.valueAsNumber, ...recipeNutrition(1) } : undefined;
  const savedFoods = withSavedFood({ ...portion, food, kind: 'recipe', batch });
  const saved = save({ ...state, savedFoods });
  byId('recipe-status').textContent = saveMessage(saved, food + ' added to saved foods.');
});

function addScript() {
  recogniserScript ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('tesseract.min.js', assetRoot);
    script.onload = resolve;
    script.onerror = () => {
      script.remove();
      reject(Error('Unable to load text recognition'));
    };
    document.head.append(script);
  }).catch(error => {
    recogniserScript = undefined;
    throw error;
  });
  return recogniserScript;
}

function labelNumber(digits) {
  return Number(digits.replace(/,(?=\d{3}(?:[.,]|$))/g, '').replace(',', '.'));
}

function readTableEnergy(lines) {
  const basisPattern = /\bper\s*(serving|serve|100\s*ml|100\s*g)\b/gi;
  for (let index = 0; index < lines.length; index++) {
    const columns = [...lines[index].matchAll(basisPattern)].map(([, basis]) =>
      basis.toLowerCase().startsWith('serv') ? 'serve' : basis.replace(/\s/g, '').toLowerCase());
    if (columns.length !== 2 || columns[0] === columns[1]) continue;
    const nextLines = lines.slice(index + 1, index + 8);
    const energyRow = nextLines.findIndex(line => /^\s*energy\b/i.test(line));
    if (energyRow < 0) continue;
    const energyLines = [nextLines[energyRow], ...nextLines.slice(energyRow + 1, energyRow + 3)
      .filter(line => /^\s*[\d(]/.test(line) && !/\bg\b/i.test(line))];
    for (const line of energyLines) {
      const values = [...line.matchAll(/\b(\d[\d.,]*)\s*(kcal|cal(?:ories)?|kj)\b/gi)]
        .map(([, digits, unit]) => ({ quantity: labelNumber(digits), isKJ: /^kj$/i.test(unit) }));
      if (values.length !== 2 || values.some(value => !Number.isFinite(value.quantity) || value.isKJ !== values[0].isKJ)) continue;
      return values.map(({ quantity, isKJ }, column) => ({
        label: number.format(quantity) + (isKJ ? ' kJ' : ' kcal'),
        kcal: isKJ ? quantity / 4.184 : quantity,
        basis: columns[column],
        macros: {},
      }));
    }
  }
  return [];
}

function readEnergyValues(text) {
  const lines = text.split(/\r?\n/);
  const table = readTableEnergy(lines);
  if (table.length) return table;
  const matches = [];
  for (const line of lines) {
    const values = [...line.matchAll(/\b(\d[\d.,]*)\s*(kcal|kj|cal(?:ories)?)\b/gi)];
    const usCalories = line.match(/^\s*calories\s*[: ]\s*(\d[\d.,]*)\s*$/i);
    if (usCalories) values.push([usCalories[0], usCalories[1], 'kcal']);
    const bases = [
      [/\bper\s+(?:serving|serve)\b/i, 'serve'],
      [/\bper\s+100\s*g\b/i, '100g'],
      [/\bper\s+100\s*m[lL]\b/i, '100ml'],
    ].filter(([pattern]) => pattern.test(line));
    const basis = usCalories ? 'serve' : values.length === 1 && bases.length === 1 ? bases[0][1] : '';
    const macros = Object.fromEntries(macroKeys.flatMap(key => {
      const match = line.match(new RegExp('\\|\\s*' + macroNames[key] + '\\s+(\\d+(?:\\.\\d+)?)\\s*g\\b', 'i'));
      return match ? [[key, Number(match[1])]] : [];
    }));
    for (const [, digits, rawUnit] of values) {
      const quantity = labelNumber(digits);
      if (!Number.isFinite(quantity)) continue;
      const unit = rawUnit.toLowerCase() === 'kj' ? 'kJ' : 'kcal';
      matches.push({
        label: number.format(quantity) + ' ' + unit,
        kcal: unit === 'kJ' ? quantity / 4.184 : quantity,
        basis,
        macros,
      });
    }
  }
  return [...new Map(matches.map(choice => [choice.label + choice.basis, choice])).values()];
}

function updateLabelTotal() {
  const basis = labelForm.elements.basis.value;
  const amount = labelForm.elements.amount;
  const labels = { serve: 'Servings eaten', '100g': 'Amount eaten (g)', '100ml': 'Amount consumed (mL)' };
  byId('label-amount-name').textContent = labels[basis] || 'Amount eaten';
  const selected = labelEnergy.selectedOptions[0];
  const factor = amount.valueAsNumber / (basis === 'serve' ? 1 : 100);
  const portion = labelEnergy.value && basis && amount.validity.valid
    ? portionOf({ calories: Number(labelEnergy.value), macros: selected.macros }, factor)
    : null;
  const usable = portion && validPortion(portion);
  byId('use-label').disabled = !usable;
  const macrosSummary = usable ? macroKeys.filter(key => Number.isFinite(portion.macros[key]))
    .map(key => macroNames[key] + ' ' + grams.format(portion.macros[key]) + ' g') : [];
  byId('label-total').textContent = usable
    ? [number.format(portion.calories) + ' kcal for your portion', ...macrosSummary].join(' · ')
    : portion ? 'Check the nutrition values and portion.' : 'Choose the energy value and enter your portion.';
  return usable ? portion : null;
}

function resetLabelAmount() {
  labelForm.elements.amount.value = labelForm.elements.basis.value === 'serve' ? '1' : '';
}

function chooseEnergy() {
  const basis = labelEnergy.selectedOptions[0]?.dataset.basis;
  const basisField = labelForm.elements.basis;
  if (basisField.value !== (basis || '')) {
    basisField.value = basis || '';
    resetLabelAmount();
  }
  updateLabelTotal();
}

function updateEnergyChoices() {
  const choices = readEnergyValues(byId('label-text').value);
  labelEnergy.replaceChildren(new Option('Choose the matching value', ''), ...choices.map(choice => {
    const label = choice.basis ? choice.label + ' ' + labelBases[choice.basis] : choice.label;
    const option = new Option(label, choice.kcal);
    option.dataset.basis = choice.basis;
    option.macros = choice.macros;
    return option;
  }));
  const servingChoices = choices.filter(choice => choice.basis === 'serve');
  const suggested = choices.length === 1 ? choices[0]
    : servingChoices.length === 1 ? servingChoices[0] : null;
  if (suggested) labelEnergy.selectedIndex = choices.indexOf(suggested) + 1;
  labelForm.hidden = choices.length === 0;
  labelEnergy.parentElement.hidden = choices.length === 0;
  byId('photo-status').textContent = choices.length
    ? 'Check the energy value and whether it is per serving or per 100 g/mL.'
    : 'Could not confirm the label energy. Enter the printed value below (for example, 119 kcal), or take a closer photo of the nutrition panel.';
  chooseEnergy();
}

function parseMealEstimate(text) {
  const lines = text.trim().split(/\r?\n/).filter(line => line.trim() && !/^\s*```(?:text)?\s*$/i.test(line));
  const foods = lines.map(line => line.match(/^\s*([^|\r\n]{1,100})\|\s*(\d+(?:\.\d+)?)\s*(?:kcal)?\s*$/i));
  if (!foods.length || foods.some(food => !food || !food[1].trim())) return null;
  const calories = Math.round(foods.reduce((sum, food) => sum + Number(food[2]), 0));
  return calories <= 20000 ? { calories, name: foods.map(food => food[1].trim()).join(', ') } : null;
}

function updateMealEstimate() {
  const result = parseMealEstimate(mealEstimates.value);
  byId('use-meal-estimate').disabled = !result;
  byId('meal-estimate-total').textContent = result
    ? number.format(result.calories) + ' kcal estimated'
    : mealEstimates.value.trim() ? 'Use one line per food, for example Cooked rice | 195.' : '';
  return result;
}

function resetScan() {
  scanGeneration++;
  aiLabelRequest?.abort();
  aiLabelRequest = undefined;
  labelAIOptions.hidden = true;
  labelAIOptions.open = false;
  labelAIStatus.textContent = '';
  labelAIForm.querySelector('button').disabled = false;
  byId('scan-result').hidden = true;
  scanButton.disabled = !selectedLabelImage;
  byId('photo-status').textContent = '';
}

function labelCanvas(source, rectangle, scale, invert) {
  const { x, y, width, height } = rectangle;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(source, x, y, width, height, 0, 0, canvas.width, canvas.height);
  if (invert === false) return canvas;
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
  let brightness = 0;
  for (let index = 0; index < pixels.data.length; index += 4) {
    const grey = Math.round(.299 * pixels.data[index] + .587 * pixels.data[index + 1] + .114 * pixels.data[index + 2]);
    pixels.data[index] = grey;
    brightness += grey;
  }
  const dark = invert ?? brightness * 4 / pixels.data.length < 128;
  for (let index = 0; index < pixels.data.length; index += 4) {
    const grey = pixels.data[index];
    pixels.data[index] = pixels.data[index + 1] = pixels.data[index + 2] = dark ? 255 - grey : grey;
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas;
}

function nutritionPanel(blocks, image) {
  const lines = (blocks ?? []).flatMap(block => block.paragraphs.flatMap(paragraph => paragraph.lines));
  const heading = lines.find(line => /nutrition\s+(?:info|facts)/i.test(line.text));
  if (!heading) return;
  const box = heading.bbox;
  const headingWidth = box.x1 - box.x0;
  const columns = lines.find(line => line.bbox.y0 >= box.y0 && line.bbox.y0 < box.y0 + headingWidth * .6 &&
    line.bbox.x0 >= box.x0 && [...line.text.matchAll(/\bper\s*(?:serving|serve|100\s*(?:g|ml))\b/gi)].length === 2);
  const x = Math.max(0, box.x0 - headingWidth * .045);
  const y = Math.max(0, box.y0 - headingWidth * .01);
  const right = Math.min(image.width, columns ? columns.bbox.x1 + headingWidth * .043 : box.x1 + headingWidth * .18);
  const width = right - x;
  const height = Math.min(image.height - y, width * 1.1);
  if (width < 40 || height < 40) return;
  return {
    canvas: labelCanvas(image, { x, y, width, height }, Math.min(2, 1500 / Math.max(width, height)), undefined),
    columns: columns?.text.trim(),
  };
}

async function recogniseLabel(worker, file, active) {
  const image = await createImageBitmap(file);
  try {
    const rect = { x: 0, y: 0, width: image.width, height: image.height };
    const scale = Math.min(1, 1800 / Math.max(image.width, image.height));
    const original = labelCanvas(image, rect, scale, false);
    let fallback = '';
    for (const invert of [false, true]) {
      if (!active()) return '';
      const input = invert ? labelCanvas(original, { ...rect, width: original.width, height: original.height }, 1, true) : original;
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT });
      const { data } = await worker.recognize(input, {}, { text: true, blocks: true });
      if (!active()) return '';
      if (readTableEnergy(data.text.split(/\r?\n/)).length) return data.text;
      if (!fallback && readEnergyValues(data.text).length) fallback = data.text;
      const panel = nutritionPanel(data.blocks, original);
      if (!panel) continue;
      await worker.setParameters({ tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK });
      const { data: focused } = await worker.recognize(panel.canvas);
      if (!active()) return '';
      if (readTableEnergy(focused.text.split(/\r?\n/)).length) return focused.text;
      if (panel.columns) {
        const energyStart = focused.text.search(/^\s*energy\b/im);
        if (energyStart >= 0) {
          const withColumns = panel.columns + '\n' + focused.text.slice(energyStart);
          if (readTableEnergy(withColumns.split(/\r?\n/)).length) return withColumns;
        }
      }
      if (readEnergyValues(focused.text).length && !fallback) fallback = focused.text;
    }
    return fallback;
  } finally {
    image.close();
  }
}

async function scanLabel() {
  const image = selectedLabelImage;
  if (!image) return;
  const status = byId('photo-status');
  if (image.size > 15 * 1024 * 1024) {
    status.textContent = 'Choose a photo smaller than 15 MB.';
    revealLabelAI(image);
    return;
  }
  const generation = ++scanGeneration;
  const active = () => generation === scanGeneration && photoDialog.open;
  scanButton.disabled = true;
  byId('scan-result').hidden = true;
  status.textContent = 'Loading text recognition…';
  let worker;
  try {
    await addScript();
    if (!active()) return;
    worker = await Tesseract.createWorker('eng', 1, {
      workerPath: new URL('worker.min.js', assetRoot).href,
      corePath: new URL('tesseract-core-lstm.wasm.js', assetRoot).href,
      langPath: assetRoot.href.replace(/\/$/, ''),
      // Android asset packaging expands .gz files and removes the suffix.
      gzip: !nativeApp,
      workerBlobURL: false
    });
    if (!active()) return;
    status.textContent = 'Reading the nutrition label…';
    const text = await recogniseLabel(worker, image, active);
    if (!active()) return;
    const table = readTableEnergy(text.split(/\r?\n/));
    byId('label-text').value = table.length
      ? table.map(choice => choice.label + ' ' + labelBases[choice.basis]).join('\n')
      : text.trim();
    byId('scan-result').hidden = false;
    updateEnergyChoices();
  } catch {
    if (active()) {
      status.textContent = 'Could not read that photo. Try a clear JPEG or PNG of the label, or type the printed energy below.';
      byId('label-text').value = '';
      byId('scan-result').hidden = false;
      labelForm.hidden = true;
      labelEnergy.parentElement.hidden = true;
    }
  } finally {
    if (active()) {
      scanButton.disabled = false;
      revealLabelAI(image);
    }
    if (worker) await worker.terminate();
  }
}

async function revealLabelAI(image) {
  const features = await optionalFeatures();
  if (photoDialog.open && selectedLabelImage === image) labelAIOptions.hidden = !features.labelAI;
}

function aiLabelText(columns) {
  return columns.map(column => {
    const values = macroKeys.filter(key => Number.isFinite(column[key]))
      .map(key => macroNames[key] + ' ' + column[key] + ' g');
    return [column.energy + ' ' + column.unit + ' ' + labelBases[column.basis], ...values].join(' | ');
  }).join('\n');
}

labelAIForm.addEventListener('submit', async event => {
  event.preventDefault();
  const image = selectedLabelImage;
  if (!image || aiLabelRequest) return;
  if (image.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(image.type)) {
    labelAIStatus.textContent = 'Choose a JPEG, PNG or WebP photo smaller than 5 MB.';
    return;
  }
  const request = new AbortController();
  aiLabelRequest = request;
  const active = () => aiLabelRequest === request && photoDialog.open;
  const submit = labelAIForm.querySelector('button');
  submit.disabled = true;
  scanButton.disabled = true;
  labelAIStatus.textContent = 'Reading the label with AI…';
  try {
    const response = await fetch(apiUrl('/api/label-ai'), {
      method: 'POST',
      headers: { 'Content-Type': image.type, 'X-Label-Access-Code': labelAIForm.elements.code.value },
      body: image,
      signal: request.signal,
    });
    const result = await response.json();
    if (!active()) return;
    if (!response.ok) {
      labelAIStatus.textContent = result.error ?? 'AI label reading failed.';
      return;
    }
    byId('label-text').value = aiLabelText(result.columns);
    byId('scan-result').hidden = false;
    updateEnergyChoices();
    labelAIStatus.textContent = 'AI result ready. Check or correct the values below.';
    byId('label-text').focus();
  } catch {
    if (active()) labelAIStatus.textContent = 'AI label reading is unavailable. You can enter the values manually.';
  } finally {
    if (aiLabelRequest === request) {
      aiLabelRequest = undefined;
      submit.disabled = false;
      scanButton.disabled = false;
    }
  }
});

function openPhotoTool(fromDialog, labelOnly = false) {
  fromDialog.close();
  byId('photo-title').textContent = labelOnly ? 'Scan nutrition label' : 'Use a photo';
  byId('nutrition-label-subheading').hidden = labelOnly;
  byId('meal-photo-tools').hidden = labelOnly;
  labelImage.value = '';
  labelCamera.value = '';
  selectedLabelImage = undefined;
  byId('label-file-name').textContent = '';
  labelForm.reset();
  byId('label-amount-name').textContent = 'Amount eaten';
  resetScan();
  mealEstimates.value = '';
  updateMealEstimate();
  photoDialog.showModal();
  photoDialog.scrollTop = 0;
}
photoDialog.addEventListener('close', () => {
  if (!photoDialog.open) {
    resetScan();
    labelAIForm.reset();
  }
});
byId('open-photo').addEventListener('click', () => openPhotoTool(foodDialog));
byId('take-label-photo').addEventListener('click', () => labelCamera.click());
byId('choose-label-photo').addEventListener('click', () => labelImage.click());
for (const input of [labelCamera, labelImage]) {
  input.addEventListener('change', () => {
    const file = input.files[0];
    if (!file) return;
    selectedLabelImage = file;
    input.value = '';
    byId('label-file-name').textContent = file.name;
    resetScan();
    scanLabel();
  });
}
byId('label-text').addEventListener('input', updateEnergyChoices);
scanButton.addEventListener('click', scanLabel);
labelEnergy.addEventListener('change', chooseEnergy);
labelForm.elements.basis.addEventListener('input', resetLabelAmount);
labelForm.addEventListener('input', updateLabelTotal);
labelForm.addEventListener('submit', event => {
  event.preventDefault();
  const portion = updateLabelTotal();
  if (portion) setFoodCalories(photoDialog, portion.calories, '', portion.macros);
});
mealEstimates.addEventListener('input', updateMealEstimate);
byId('use-meal-estimate').addEventListener('click', () => {
  const result = updateMealEstimate();
  if (result) setFoodCalories(photoDialog, result.calories, result.name);
});

for (const [dialog, close] of [[ingredientDialog, 'cancel-ingredients'], [photoDialog, 'cancel-photo']]) {
  byId(close).addEventListener('click', () => returnToFood(dialog));
  dialog.addEventListener('cancel', event => {
    event.preventDefault();
    returnToFood(dialog);
  });
}
