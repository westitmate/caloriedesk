'use strict';

const plateDialog = byId('plate-dialog');
const plateForm = byId('plate-form');
const plateDescription = byId('meal-description');
const plateStatus = byId('plate-status');
const speakPlate = byId('dictate-plate');
let plateRows = [];
let returnToFoodEntry = false;
let plateRequest = 0;

plateForm.elements.meal.replaceChildren(...meals.map(meal => new Option(meal, meal)));
speakPlate.hidden = !nativeTools?.dictateFood && !FoodSpeechRecognition;

function preparePlate(title, mode, meal, name = '') {
  plateRequest++;
  plateRows = [];
  plateForm.reset();
  plateForm.hidden = mode === 'describe';
  plateForm.elements.date.value = selectedDate;
  plateForm.elements.meal.value = meal;
  plateForm.elements.name.value = name;
  byId('plate-title').textContent = title;
  byId('describe-input').hidden = mode !== 'describe';
  byId('plate-destination').hidden = mode === 'save';
  byId('log-plate').hidden = mode === 'save';
  byId('plate-items').replaceChildren();
  plateStatus.textContent = '';
  plateDialog.showModal();
  plateDialog.scrollTop = 0;
}

function platePortions() {
  return plateRows.map(row => row.portion());
}

function updatePlateTotal() {
  const portions = platePortions();
  const valid = portions.length > 0 && portions.every(Boolean);
  byId('log-plate').disabled = !valid;
  byId('save-plate').disabled = !valid || !plateForm.elements.name.value.trim();
  byId('plate-total').textContent = valid ? number.format(total(portions)) + ' kcal for this plate' : '';
}

function amountField(value, label) {
  const input = element('input');
  input.type = 'number';
  input.inputMode = 'decimal';
  input.min = '0.01';
  input.step = 'any';
  input.required = true;
  input.value = value;
  const caption = element('span', label);
  const field = element('label');
  field.append(caption, input);
  return { field, input, caption };
}

function plateAmountSummary(row, summary) {
  function update() {
    const item = row.portion();
    summary.textContent = item ? number.format(item.calories) + ' kcal' : '';
    updatePlateTotal();
  }
  row.node.addEventListener('input', update);
  row.node.addEventListener('change', update);
  return row;
}

function savedPlateRow(item) {
  const node = element('div', '', 'card');
  const amount = amountField(1, 'Portion multiplier for ' + item.food);
  const summary = element('p', number.format(item.calories) + ' kcal', 'small');
  node.append(element('strong', item.food), amount.field, summary);
  return plateAmountSummary({
    node,
    portion() {
      const portion = portionOf(item, amount.input.valueAsNumber);
      if (amount.input.validity.valid && validPortion(portion)) return { food: item.food, ...portion };
    },
  }, summary);
}

function describedPlateRow(phrase, foods) {
  const node = element('div', '', 'card');
  const { terms, amount, unit } = foodLookupQuery(phrase);
  const options = matchCatalogueFoods(foods, terms, unit)
    .map(food => withCatalogueUnit(food, unit)).filter(food => !unit || food.unit === unit).slice(0, 8);
  node.append(element('strong', phrase));
  if (!options.length) {
    const calories = amountField('', 'Calories for ' + phrase);
    calories.input.min = '0';
    calories.input.max = '20000';
    calories.input.step = '1';
    const summary = element('p', '', 'small');
    node.append(element('p', 'No catalogue match. Enter calories for this portion.', 'small'), calories.field, summary);
    return plateAmountSummary({
      node,
      portion() {
        if (calories.input.validity.valid) return { food: phrase.slice(0, 100), calories: calories.input.valueAsNumber, macros: {} };
      },
    }, summary);
  }

  const picker = element('select');
  picker.required = true;
  picker.append(new Option('Choose the matching food', ''), ...options.map((food, index) =>
    new Option(food.name + ' · ' + number.format(Math.round(food.kcal)) + ' kcal per 100 ' + food.unit, index)));
  const choice = element('label', 'Match for ' + phrase);
  choice.append(picker);
  const serving = amountField(amount ?? '', 'Amount');
  const summary = element('p', '', 'small');
  picker.addEventListener('change', () => {
    const selected = options[picker.value];
    serving.caption.textContent = selected ? 'Amount for ' + phrase + ' (' + selected.unit + ')' : 'Amount';
  });
  node.append(choice, serving.field, summary);
  return plateAmountSummary({
    node,
    portion() {
      const food = options[picker.value];
      if (!food || !serving.input.validity.valid) return;
      const portion = portionOf({ calories: food.kcal, macros: food }, serving.input.valueAsNumber / 100);
      if (validPortion(portion)) return { food: food.name.slice(0, 100), ...portion };
    },
  }, summary);
}

function showPlateRows(rows) {
  plateRows = rows;
  byId('plate-items').replaceChildren(...rows.map(row => row.node));
  plateForm.hidden = rows.length === 0;
  updatePlateTotal();
}

async function findDescribedFoods() {
  const request = ++plateRequest;
  const description = plateDescription.value.trim().replace(/^(?:i had|i ate)\s+/i, '');
  const phrases = description.split(/(?:\r?\n|;|,\s+|\s+and\s+|\s*\+)\s*(?=\d)|\r?\n|;/i)
    .map(value => value.trim()).filter(Boolean);
  showPlateRows([]);
  if (!phrases.length) {
    plateStatus.textContent = 'Enter a food name and its amount.';
    return;
  }
  plateStatus.textContent = 'Searching the food catalogue…';
  try {
    const foods = await loadCatalogue();
    if (request !== plateRequest || !plateDialog.open) return;
    const recipes = records('savedFoods').filter(item => item.batch).map(item => {
      const factor = 100 / item.batch.grams;
      const macros = Object.fromEntries(macroKeys.filter(key => Number.isFinite(item.batch.macros?.[key]))
        .map(key => [key, item.batch.macros[key] * factor]));
      return { name: item.food, words: searchWords(item.food), kcal: item.batch.calories * factor, unit: 'g', ...macros };
    });
    showPlateRows(phrases.map(phrase => describedPlateRow(phrase, [...recipes, ...foods])));
    plateStatus.textContent = 'Review each matching food and portion before logging.';
  } catch {
    if (request === plateRequest && plateDialog.open) plateStatus.textContent = 'Food search could not load. Try again.';
  }
}

function saveMealAsPlate(meal, entries) {
  preparePlate('Save as plate', 'save', meal);
  showPlateRows(entries.map(savedPlateRow));
  plateForm.elements.name.focus();
}

function renderSavedPlates() {
  const plates = records('savedPlates');
  byId('saved-plates').replaceChildren(...(plates.length ? plates.map(plate => {
    const card = element('article', '', 'card saved-card');
    const actions = element('div', '', 'compact-actions');
    actions.append(button('Use plate', () => {
      preparePlate('Use saved plate', 'log', meals[0], plate.name);
      showPlateRows(plate.items.map(savedPlateRow));
    }, 'Use plate ' + plate.name), button('Remove', () => {
      setRecords('savedPlates', records('savedPlates').filter(item => item.id !== plate.id), 'Saved plate removed.');
      renderSavedPlates();
    }, 'Remove plate ' + plate.name));
    card.append(element('h3', plate.name), element('p', plate.items.map(item => item.food).join(' · '), 'small'), actions);
    return card;
  }) : [element('p', 'No saved plates yet.', 'small')]));
}

byId('describe-meal').addEventListener('click', () => {
  returnToFoodEntry = true;
  foodDialog.close();
  preparePlate('Describe a meal', 'describe', foodForm.elements.meal.value);
  plateDescription.value = foodForm.elements.food.value;
  refreshSharedFoods();
  plateDescription.focus();
});
byId('close-plate').addEventListener('click', () => plateDialog.close());
plateDialog.addEventListener('close', () => {
  plateRequest++;
  foodSpeechSession?.abort();
  if (returnToFoodEntry) {
    returnToFoodEntry = false;
    foodDialog.showModal();
  }
});
plateDescription.addEventListener('input', () => {
  plateRequest++;
  plateStatus.textContent = '';
  showPlateRows([]);
});
byId('search-plate').addEventListener('click', findDescribedFoods);
speakPlate.addEventListener('click', async () => {
  speakPlate.disabled = true;
  plateStatus.textContent = 'Say the foods and how much you ate.';
  try {
    const result = nativeTools?.dictateFood ? await nativeTools.dictateFood() : await recogniseFoodInBrowser();
    if (!plateDialog.open) return;
    if (result.text?.trim()) {
      plateDescription.value = result.text.trim().slice(0, plateDescription.maxLength);
      await findDescribedFoods();
    } else {
      plateStatus.textContent = '';
    }
  } catch {
    if (plateDialog.open) plateStatus.textContent = 'Voice input is unavailable. Type your meal instead.';
  } finally {
    foodSpeechSession = undefined;
    speakPlate.disabled = false;
  }
});

plateForm.elements.name.addEventListener('input', updatePlateTotal);
byId('save-plate').addEventListener('click', () => {
  const name = plateForm.elements.name.value.trim();
  const items = platePortions();
  if (!name || !items.length || !items.every(Boolean)) return;
  const plates = records('savedPlates');
  if (plates.some(plate => plate.name.toLowerCase() === name.toLowerCase() &&
      JSON.stringify(plate.items) === JSON.stringify(items))) {
    plateStatus.textContent = 'This plate is already saved.';
    return;
  }
  const saved = save({ ...state, savedPlates: [...plates, { id: crypto.randomUUID(), name, items }] });
  plateStatus.textContent = saveMessage(saved, name + ' saved.');
  if (!byId('foods').hidden) renderSavedPlates();
});

plateForm.addEventListener('submit', event => {
  event.preventDefault();
  if (byId('log-plate').hidden) return;
  const { date, meal } = plateForm.elements;
  const items = platePortions();
  if (!validDate(date.value) || !items.length || !items.every(Boolean)) return;
  const entries = items.map(item => ({ ...item, id: crypto.randomUUID(), date: date.value, meal: meal.value }));
  const saved = save({ ...state, entries: [...state.entries, ...entries] });
  returnToFoodEntry = false;
  plateDialog.close();
  showDay(date.value);
  document.querySelector('[data-page="diary"]').click();
  focusMealButton(meal.value);
  announce(saveMessage(saved, 'Plate logged.'));
});
