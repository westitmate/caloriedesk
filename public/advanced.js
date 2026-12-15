'use strict';

const waterForm = byId('water-form');
const workoutForm = byId('workout-form');
const exerciseDetails = byId('exercise-details');
const exerciseToggle = byId('exercise-toggle');
const weightForm = byId('weight-form');
const savedForm = byId('saved-form');
const savedDialog = byId('saved-dialog');
const goalLimits = { protein: 2000, carbs: 2000, fat: 2000, water: 10000, weekend: 20000 };
let editingWorkout = null;
let selectedSavedFood = null;

function between(value, min, max) {
  return Number.isFinite(value) && value >= min && value <= max;
}

function records(key) {
  return state[key] ?? [];
}

function dailyRecords(key, date = selectedDate) {
  return records(key).filter(record => record.date === date);
}

function exerciseCalories(date) {
  return dailyRecords('workouts', date).reduce((sum, workout) => sum + (workout.calories ?? 0), 0);
}

function dailyAllowance(date) {
  const day = new Date(date + 'T12:00:00').getDay();
  const weekendGoal = (day === 0 || day === 6) ? state.targets?.weekend : null;
  const base = weekendGoal ?? state.goal;
  return base ? base + (state.targets?.exercise ? exerciseCalories(date) : 0) : null;
}

function setRecords(key, entries, message) {
  const saved = save({ ...state, [key]: entries });
  renderDiary();
  announce(saveMessage(saved, message));
}

function resetWorkoutForm() {
  editingWorkout = null;
  workoutForm.reset();
  workoutForm.elements.activity.setCustomValidity('');
  exerciseToggle.textContent = 'Log exercise';
  exerciseDetails.open = false;
  byId('cancel-workout').hidden = true;
}

const healthAction = byId('health-connect-action');
let loadedHealthDate;
let healthRead = 0;
let healthConnected = false;

async function renderHealthActivity(force = false) {
  if (!nativeTools || (!force && selectedDate === loadedHealthDate)) return;
  const date = selectedDate;
  loadedHealthDate = date;
  const read = ++healthRead;
  const status = byId('health-status');
  byId('health-connect-card').hidden = false;
  byId('health-steps').textContent = '—';
  byId('health-calories').textContent = '—';
  status.textContent = 'Checking Health Connect…';
  healthAction.disabled = true;
  try {
    const activity = await nativeTools.readActivity({ date });
    if (read !== healthRead) return;
    healthConnected = activity.connected === true;
    healthAction.hidden = false;
    healthAction.textContent = healthConnected ? 'Refresh' : 'Connect';
    if (!activity.available) {
      status.textContent = 'Set up or update Health Connect on this phone, then check again.';
      healthAction.textContent = 'Check again';
      healthConnected = true;
      return;
    }
    if (!healthConnected) {
      status.textContent = 'Allow read access to steps and active calories from your phone or fitness app.';
      return;
    }
    if (Number.isFinite(activity.steps)) byId('health-steps').textContent = number.format(activity.steps);
    if (Number.isFinite(activity.activeCalories)) {
      byId('health-calories').textContent = number.format(Math.round(activity.activeCalories)) + ' kcal';
    }
    status.textContent = Number.isFinite(activity.steps) && Number.isFinite(activity.activeCalories)
      ? 'From your connected health apps.'
      : 'Missing values depend on your permissions and what your health app shares for this day.';
  } catch (error) {
    if (read !== healthRead) return;
    status.textContent = error.message || 'Health data is temporarily unavailable.';
    healthAction.hidden = false;
    healthAction.textContent = 'Try again';
    healthConnected = true;
  } finally {
    if (read === healthRead) healthAction.disabled = false;
  }
}

healthAction.addEventListener('click', async () => {
  if (!healthConnected) {
    healthAction.disabled = true;
    try {
      await nativeTools.connectHealth();
    } catch (error) {
      byId('health-status').textContent = error.message || 'Could not open Health Connect.';
      healthAction.disabled = false;
      return;
    }
  }
  await renderHealthActivity(true);
});

function renderActivity() {
  renderHealthActivity();
  const water = dailyRecords('water');
  const amount = water.reduce((sum, entry) => sum + entry.amount, 0);
  const waterGoal = state.targets?.water;
  byId('water-total').textContent = number.format(amount) + (waterGoal ? ' / ' + number.format(waterGoal) : '') + ' mL';
  const meter = byId('water-meter');
  meter.hidden = !waterGoal;
  meter.max = waterGoal || 1;
  meter.value = amount;
  const waterActions = [250, 500].map(amount => button('+' + amount + ' mL', () => addWater(amount)));
  for (const control of waterActions) control.classList.add('secondary', 'water-preset');
  if (water.length) {
    waterActions.push(button('Undo last', () => {
      const last = water.at(-1);
      setRecords('water', records('water').filter(entry => entry.id !== last.id), 'Last water entry removed.');
      byId('water-actions').querySelector('button').focus();
    }));
  }
  const controls = byId('water-actions');
  const focused = [...controls.children].indexOf(document.activeElement);
  controls.replaceChildren(...waterActions);
  if (focused >= 0) waterActions[Math.min(focused, waterActions.length - 1)].focus();

  const workouts = dailyRecords('workouts');
  const minutes = workouts.reduce((sum, workout) => sum + workout.minutes, 0);
  const calories = exerciseCalories(selectedDate);
  byId('exercise-summary').textContent = number.format(calories) + ' kcal';
  byId('workout-total').textContent = number.format(minutes) + ' min';
  byId('workout-list').replaceChildren(...workouts.map(workout => {
    const row = element('li', '', 'activity-row');
    row.append(element('strong', workout.activity), element('span',
      number.format(workout.minutes) + ' min' + (workout.calories == null ? '' : ' · ' + number.format(workout.calories) + ' kcal'), 'small'));
    const actions = element('div', '', 'compact-actions');
    actions.append(button('Edit', () => {
      editingWorkout = workout.id;
      workoutForm.elements.activity.value = workout.activity;
      workoutForm.elements.minutes.value = workout.minutes;
      workoutForm.elements.calories.value = workout.calories ?? '';
      exerciseToggle.textContent = 'Edit exercise';
      exerciseDetails.open = true;
      byId('cancel-workout').hidden = false;
      workoutForm.elements.activity.focus();
    }, 'Edit ' + workout.activity), button('Remove', () => {
      if (editingWorkout === workout.id) resetWorkoutForm();
      setRecords('workouts', records('workouts').filter(item => item.id !== workout.id), 'Exercise removed.');
      exerciseToggle.focus();
    }, 'Remove ' + workout.activity));
    row.append(actions);
    return row;
  }));

  const weight = dailyRecords('weights')[0];
  byId('weight-total').textContent = weight ? grams.format(weight.weight) + ' kg' : 'No entry';
  if (document.activeElement !== weightForm.elements.weight) weightForm.elements.weight.value = weight?.weight ?? '';
  byId('remove-weight').hidden = !weight;
}

function addWater(amount) {
  setRecords('water', [...records('water'), { id: crypto.randomUUID(), date: selectedDate, amount }], 'Water recorded.');
}

waterForm.addEventListener('submit', event => {
  event.preventDefault();
  addWater(waterForm.elements.amount.valueAsNumber);
  waterForm.reset();
});
workoutForm.elements.activity.addEventListener('input', () => workoutForm.elements.activity.setCustomValidity(''));
workoutForm.addEventListener('submit', event => {
  event.preventDefault();
  const fields = workoutForm.elements;
  const activity = fields.activity.value.trim();
  if (!activity) {
    fields.activity.setCustomValidity('Enter an activity name.');
    fields.activity.reportValidity();
    return;
  }
  const workout = {
    id: editingWorkout ?? crypto.randomUUID(), date: selectedDate, activity, minutes: fields.minutes.valueAsNumber,
    calories: fields.calories.value ? fields.calories.valueAsNumber : null,
  };
  const entries = editingWorkout
    ? records('workouts').map(item => item.id === editingWorkout ? workout : item)
    : [...records('workouts'), workout];
  resetWorkoutForm();
  setRecords('workouts', entries, 'Exercise recorded.');
  exerciseToggle.focus();
});
byId('cancel-workout').addEventListener('click', () => {
  resetWorkoutForm();
  exerciseToggle.focus();
});
weightForm.addEventListener('submit', event => {
  event.preventDefault();
  const measurement = { date: selectedDate, weight: weightForm.elements.weight.valueAsNumber };
  setRecords('weights', [...records('weights').filter(item => item.date !== selectedDate), measurement], 'Weight recorded.');
});
byId('remove-weight').addEventListener('click', () => {
  setRecords('weights', records('weights').filter(item => item.date !== selectedDate), 'Weight measurement removed.');
  weightForm.elements.weight.focus();
});

function syncGoalForm() {
  goalForm.elements.calories.value = state.goal ?? '';
  for (const key of Object.keys(goalLimits)) goalForm.elements[key].value = state.targets?.[key] ?? '';
  goalForm.elements.exercise.checked = state.targets?.exercise ?? false;
}

function readTargets(targets) {
  return Object.fromEntries([
    ...Object.entries(goalLimits).flatMap(([key, max]) => between(targets?.[key], 1, max) ? [[key, targets[key]]] : []),
    ...(typeof targets?.exercise === 'boolean' ? [['exercise', targets.exercise]] : []),
  ]);
}

function saveNutritionGoals() {
  const fields = goalForm.elements;
  const goal = fields.calories.value ? fields.calories.valueAsNumber : null;
  const targets = readTargets({
    ...Object.fromEntries(Object.keys(goalLimits).map(key => [key, fields[key].valueAsNumber])),
    exercise: fields.exercise.checked,
  });
  const saved = save({ ...state, goal, targets });
  byId('goal-status').textContent = saveMessage(saved, 'Daily goals saved.');
  renderDiary();
}

function copyMeal(previous) {
  const entries = previous.map(entry => ({ ...entry, id: crypto.randomUUID(), date: selectedDate }));
  setRecords('entries', [...state.entries, ...entries], previous[0].meal + ' copied from yesterday.');
  focusMealButton(previous[0].meal);
}

function portionOf(item, servings) {
  return {
    calories: Math.round(item.calories * servings),
    macros: Object.fromEntries(macroKeys.flatMap(key => {
      const scaled = item.macros?.[key] * servings * 10;
      return Number.isFinite(scaled) ? [[key, Math.round(scaled + scaled * Number.EPSILON) / 10]] : [];
    })),
  };
}

function validPortion(portion) {
  return between(portion.calories, 0, 20000) && Object.values(portion.macros).every(value => between(value, 0, 20000));
}

function withSavedFood(item) {
  const saved = records('savedFoods');
  const signature = food => JSON.stringify([food.food.toLowerCase(), food.kind, food.calories, ...macroKeys.map(key => food.macros?.[key]), food.batch]);
  return saved.some(food => signature(food) === signature(item)) ? saved : [...saved, { ...item, id: crypto.randomUUID() }];
}

function renderSavedFoods() {
  const query = byId('saved-search').value.trim().toLowerCase();
  const foods = records('savedFoods').filter(item => item.food.toLowerCase().includes(query))
    .sort((a, b) => a.food.localeCompare(b.food));
  byId('saved-foods').replaceChildren(...(foods.length ? foods.map(item => {
    const card = element('article', '', 'card saved-card');
    const nutrition = macroKeys.flatMap(key =>
      Number.isFinite(item.macros?.[key]) ? [macroNames[key] + ' ' + grams.format(item.macros[key]) + ' g'] : []);
    card.append(element('h2', item.food), element('p', [item.kind === 'recipe' ? 'Recipe' : 'Food',
      ...(item.batch ? [grams.format(item.batch.grams) + ' g cooked batch'] : []),
      number.format(item.calories) + ' kcal per serving', ...nutrition].join(' · '), 'small'));
    const actions = element('div', '', 'compact-actions');
    actions.append(button('Log serving', () => openSavedFood(item), 'Log serving of ' + item.food),
      button('Remove', () => {
        setRecords('savedFoods', records('savedFoods').filter(food => food.id !== item.id), 'Saved food removed.');
        renderSavedFoods();
        byId('saved-search').focus();
      }, 'Remove ' + item.food));
    card.append(actions);
    return card;
  }) : [element('p', query ? 'No matching saved foods.' : 'No saved foods yet.', 'small')]));
}

function openSavedFood(item) {
  selectedSavedFood = item;
  savedForm.reset();
  savedForm.elements.servings.setCustomValidity('');
  byId('saved-measure').hidden = !item.batch;
  setSavedMeasure();
  savedForm.elements.date.value = selectedDate;
  byId('saved-title').textContent = item.food;
  byId('saved-nutrition').textContent = number.format(item.calories) + ' kcal per saved serving';
  showSavedPortion();
  savedDialog.showModal();
}

function setSavedMeasure() {
  const byWeight = savedForm.elements.measure.value === 'grams' && Boolean(selectedSavedFood.batch);
  const input = savedForm.elements.servings;
  byId('saved-amount-label').textContent = byWeight ? 'Portion eaten (g)' : 'Servings';
  input.max = byWeight ? selectedSavedFood.batch.grams : 1000;
  input.step = byWeight ? 'any' : '0.01';
  input.value = byWeight ? '' : '1';
  showSavedPortion();
}

function savedFoodPortion() {
  const { servings, measure } = savedForm.elements;
  const batch = measure.value === 'grams' && selectedSavedFood.batch;
  return batch ? portionOf(batch, servings.valueAsNumber / batch.grams)
    : portionOf(selectedSavedFood, servings.valueAsNumber);
}

function showSavedPortion() {
  const { servings } = savedForm.elements;
  const portion = savedFoodPortion();
  servings.setCustomValidity(Number.isFinite(portion.calories) && !validPortion(portion) ? 'This portion exceeds the diary limit.' : '');
  byId('saved-total').textContent = servings.validity.valid ? number.format(portion.calories) + ' kcal for this portion' : '';
}

savedForm.elements.meal.replaceChildren(...meals.map(meal => new Option(meal, meal)));
savedForm.elements.servings.addEventListener('input', showSavedPortion);
savedForm.elements.measure.addEventListener('change', setSavedMeasure);
byId('saved-search').addEventListener('input', renderSavedFoods);
byId('close-saved').addEventListener('click', () => savedDialog.close());
savedForm.addEventListener('submit', event => {
  event.preventDefault();
  const date = savedForm.elements.date.value;
  if (!validDate(date)) return;
  const entry = {
    ...savedFoodPortion(),
    id: crypto.randomUUID(), date, meal: savedForm.elements.meal.value, food: selectedSavedFood.food,
  };
  const saved = save({ ...state, entries: [...state.entries, entry] });
  showDay(date);
  savedDialog.close();
  announce(saveMessage(saved, entry.food + ' logged.'));
  document.querySelector('[data-page="diary"]').click();
  byId('add-food').focus();
});

function renderTrends(period, today) {
  const first = stepDate(today, 1 - period);
  const inPeriod = item => item.date >= first && item.date <= today;
  const weights = records('weights').filter(inPeriod).sort((a, b) => a.date.localeCompare(b.date));
  const chart = byId('weight-chart');
  chart.replaceChildren();
  const summary = byId('weight-summary');
  if (!weights.length) {
    summary.textContent = 'Log your weight to see changes over time.';
  } else {
    renderWeightChart(chart, weights, first, period);
    const latest = weights.at(-1).weight;
    const change = Math.round((latest - weights[0].weight) * 10) / 10;
    summary.textContent = grams.format(latest) + ' kg latest' + (weights.length > 1
      ? ' · ' + (change > 0 ? '+' : '') + grams.format(change) + ' kg since first measurement in this period' : '');
  }
  const foodDays = new Map();
  for (const entry of state.entries.filter(inPeriod)) {
    if (!foodDays.has(entry.date)) foodDays.set(entry.date, []);
    foodDays.get(entry.date).push(entry);
  }
  const nutrients = macroKeys.map(key => {
    const values = [...foodDays.values()].filter(day => day.every(entry => Number.isFinite(entry.macros?.[key])))
      .map(day => day.reduce((sum, entry) => sum + entry.macros[key], 0));
    const mean = values.length ? grams.format(values.reduce((sum, value) => sum + value, 0) / values.length) + ' g' : '—';
    return metric('Avg ' + macroNames[key].toLowerCase(), mean);
  });
  const water = records('water').filter(inPeriod);
  const workouts = records('workouts').filter(inPeriod);
  const waterAmount = water.reduce((sum, item) => sum + item.amount, 0);
  byId('activity-metrics').replaceChildren(...nutrients,
    metric('Water logged', grams.format(waterAmount / 1000) + ' L'),
    metric('Exercise time', number.format(workouts.reduce((sum, item) => sum + item.minutes, 0)) + ' min'),
    metric('Exercise logged', number.format(workouts.length)));
}

function renderWeightChart(chart, weights, first, period) {
  const low = Math.min(...weights.map(item => item.weight));
  const high = Math.max(...weights.map(item => item.weight));
  const svgNode = (tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  };
  const points = weights.map(({ date, weight }) => [
    14 + 292 * (Date.parse(date) - Date.parse(first)) / (86400000 * (period - 1)),
    86 - 72 * (weight - low + 0.25) / (high - low + 0.5),
  ]);
  const svg = svgNode('svg', { viewBox: '0 0 320 100', 'aria-hidden': 'true' });
  svg.append(svgNode('polyline', { points: points.map(point => point.join(',')).join(' '), fill: 'none', class: 'weight-line' }));
  for (const [cx, cy] of points) svg.append(svgNode('circle', { cx, cy, r: 3, class: 'weight-point' }));
  const details = element('details', '', 'weight-details');
  details.append(element('summary', 'View measurements'));
  const list = element('ul', '', 'entries');
  for (const { date, weight } of [...weights].reverse()) {
    list.append(element('li', shortDate.format(new Date(date + 'T12:00:00')) + ' · ' + grams.format(weight) + ' kg'));
  }
  details.append(list);
  chart.append(svg, details);
}

const trackingFields = {
  water: { identity: 'id', fields: ['id', 'date', 'amount'],
    valid: item => validDate(item.date) && Number.isInteger(item.amount) && between(item.amount, 1, 10000) },
  weights: { identity: 'date', fields: ['date', 'weight'],
    valid: item => validDate(item.date) && between(item.weight, 20, 700) },
  workouts: { identity: 'id', fields: ['id', 'date', 'activity', 'minutes', 'calories'],
    valid: item => validDate(item.date) && validName(item.activity) && Number.isInteger(item.minutes) && between(item.minutes, 1, 1440)
      && (item.calories == null || (Number.isInteger(item.calories) && between(item.calories, 0, 20000))) },
  savedFoods: { identity: 'id', fields: ['id', 'food', 'calories', 'macros', 'kind', 'batch'],
    valid: item => validName(item.food) && Number.isInteger(item.calories) && between(item.calories, 0, 20000)
      && ['food', 'recipe'].includes(item.kind)
      && (item.batch == null || (item.kind === 'recipe' && between(item.batch.grams, 1, Number.MAX_SAFE_INTEGER)
        && between(item.batch.calories, 0, Number.MAX_SAFE_INTEGER))) },
  savedPlates: { identity: 'id', fields: ['id', 'name', 'items'],
    valid: item => validName(item.name) && Array.isArray(item.items) && item.items.length > 0
      && item.items.every(food => food && validName(food.food) && Number.isInteger(food.calories)
        && between(food.calories, 0, 20000)) },
};

function validName(name) {
  return typeof name === 'string' && name.trim().length > 0 && name.length <= 100;
}

function backupMacros(macros, limit = 20000) {
  return Object.fromEntries(macroKeys.flatMap(key => between(macros?.[key], 0, limit) ? [[key, macros[key]]] : []));
}

function mergeTrackingBackup(data, existing) {
  if (data.version === 1) return { next: existing, count: 0 };
  const next = { ...existing, targets: { ...readTargets(data.targets), ...existing.targets } };
  let count = 0;
  for (const [key, { identity, fields, valid }] of Object.entries(trackingFields)) {
    if (data[key] === undefined) continue;
    if (!Array.isArray(data[key])) throw new Error('Invalid backup records.');
    const merged = new Map((existing[key] ?? []).map(item => [item[identity], item]));
    for (const item of data[key]) {
      if (!item || !validName(item[identity]) || !valid(item)) throw new Error('Invalid backup record.');
      if (merged.has(item[identity])) continue;
      const clean = Object.fromEntries(fields.map(field => [field, item[field]]));
      if (key === 'savedFoods') {
        clean.macros = backupMacros(item.macros);
        if (item.batch) clean.batch = { grams: item.batch.grams, calories: item.batch.calories,
          macros: backupMacros(item.batch.macros, Number.MAX_SAFE_INTEGER) };
      }
      if (key === 'savedPlates') {
        clean.items = item.items.map(food => ({ food: food.food, calories: food.calories, macros: backupMacros(food.macros) }));
      }
      merged.set(item[identity], clean);
      count++;
    }
    next[key] = [...merged.values()];
  }
  return { next, count };
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

byId('export-csv').addEventListener('click', () => {
  const rows = [['Date', 'Meal', 'Food', 'Calories (kcal)', 'Protein (g)', 'Carbs (g)', 'Fat (g)']];
  for (const entry of [...state.entries].sort((a, b) => a.date.localeCompare(b.date))) {
    rows.push([entry.date, entry.meal, entry.food, entry.calories, ...macroKeys.map(key => entry.macros?.[key])]);
  }
  const content = '\uFEFF' + rows.map(row => row.map(csvCell).join(',')).join('\r\n');
  exportFile('CalorieDesk-' + dateKey(new Date()) + '.csv', 'text/csv', content);
});

syncGoalForm();
renderDiary();
