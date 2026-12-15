'use strict';

const meals = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
const storageKey = 'calorie-diary-v1';
const number = new Intl.NumberFormat('en-AU');
const macroNames = { protein: 'Protein', carbs: 'Carbs', fat: 'Fat' };
const macroKeys = Object.keys(macroNames);
const grams = new Intl.NumberFormat('en-AU', { maximumFractionDigits: 1 });
const shortDate = new Intl.DateTimeFormat('en-AU', { month: 'short', day: 'numeric' });
const dayLabel = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric' });
const byId = id => document.getElementById(id);
const nativeApp = window.Capacitor?.isNativePlatform?.() === true;
const nativeTools = nativeApp ? window.Capacitor.Plugins.CalorieDeskNative : undefined;
const apiUrl = path => nativeApp ? new URL(path, 'https://caloriedesk.caredesk-labs.workers.dev').href : path;
const foodForm = byId('food-form');
const foodDialog = byId('food-dialog');
const goalForm = byId('goal-form');

function readState() {
  try {
    return JSON.parse(localStorage.getItem(storageKey)) ?? { goal: null, entries: [] };
  } catch {
    return { goal: null, entries: [] };
  }
}

let state = readState();
let selectedDate = dateKey(new Date());
let editingId = null;
let openedFromQuickLog = false;
let estimate = null;

let featuresRequest;
function optionalFeatures() {
  featuresRequest ??= fetch(apiUrl('/api/features'))
    .then(response => {
      if (!response.ok) throw new Error('Feature status is unavailable.');
      return response.json();
    })
    .catch(() => {
      featuresRequest = undefined;
      return {};
    });
  return featuresRequest;
}

function dateKey(date) {
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

function stepDate(key, step) {
  const date = new Date(key + 'T12:00:00');
  date.setDate(date.getDate() + step);
  return dateKey(date);
}

function announce(message) {
  byId('announcement').textContent = message;
}

function save(nextState) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(nextState));
    state = nextState;
    return true;
  } catch {
    state = nextState;
    byId('announcement').classList.remove('sr');
    byId('announcement').classList.add('small');
    return false;
  }
}

function saveMessage(saved, message) {
  return saved ? message : message + ' Browser storage is unavailable. This change will last until you close or reload the page.';
}

function total(entries) {
  return entries.reduce((sum, entry) => sum + entry.calories, 0);
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  node.textContent = text;
  if (className) node.className = className;
  return node;
}

function button(label, action, accessibleLabel) {
  const node = element('button', label, 'text-button');
  node.type = 'button';
  if (accessibleLabel) node.setAttribute('aria-label', accessibleLabel);
  node.addEventListener('click', action);
  return node;
}

function glyph(name) {
  const icon = element('span', '', 'glyph glyph-' + name);
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

function metric(label, value) {
  const card = element('div', '', 'metric');
  card.append(element('span', label), element('strong', value));
  return card;
}

function renderMacros(entries) {
  const coverage = byId('macro-coverage');
  const targets = state.targets ?? {};
  const tracked = entries.filter(entry => macroKeys.some(key => Number.isFinite(entry.macros?.[key])));
  const incomplete = entries.some(entry => macroKeys.some(key => !Number.isFinite(entry.macros?.[key])));
  coverage.textContent = incomplete
    ? (tracked.length === entries.length ? 'Some values are missing' : `${tracked.length} of ${entries.length} entries include macros`)
    : '';
  byId('daily-macros').replaceChildren(...macroKeys.map(key => {
    const known = tracked.flatMap(entry => Number.isFinite(entry.macros[key]) ? [entry.macros[key]] : []);
    const amount = known.reduce((sum, value) => sum + value, 0);
    const card = metric(macroNames[key], known.length || entries.length === 0 ? grams.format(amount) + ' g' : '—');
    if (targets[key]) {
      card.append(element('span', 'Goal ' + grams.format(targets[key]) + ' g'));
      const meter = document.createElement('progress');
      meter.max = targets[key];
      meter.value = amount;
      meter.setAttribute('aria-label', macroNames[key] + ' goal recorded');
      card.append(meter);
    }
    return card;
  }));
}

function setFormMacros(values = {}) {
  for (const key of macroKeys) foodForm.elements[key].value = values[key] ?? '';
  byId('food-macros').open = macroKeys.some(key => Number.isFinite(values[key]));
}

function renderDiary() {
  byId('diary-date').value = selectedDate;
  byId('today').hidden = selectedDate === dateKey(new Date());
  const entries = state.entries.filter(entry => entry.date === selectedDate);
  renderMacros(entries);
  const logged = total(entries);
  const goal = dailyAllowance(selectedDate);
  byId('logged').textContent = number.format(logged);
  byId('target').textContent = goal ? number.format(goal) : '—';
  const difference = goal - logged;
  byId('remaining').textContent = number.format(goal ? Math.abs(difference) : logged);
  byId('set-calorie-goal').hidden = Boolean(goal);
  byId('logged-stat').hidden = !goal;
  byId('allowance-stat').hidden = !goal;
  byId('calorie-ring').hidden = !goal;
  byId('summary').classList.toggle('no-goal', !goal);
  byId('remaining-label').textContent = goal
    ? (difference < 0 ? 'kcal above goal' : 'kcal left')
    : 'kcal logged';
  const progress = byId('calorie-meter');
  progress.hidden = !goal;
  progress.max = goal || 1;
  progress.value = Math.min(logged, progress.max);
  const percent = goal ? Math.round(100 * logged / goal) : 0;
  byId('calorie-ring').style.setProperty('--fill', Math.min(100, percent) + '%');
  byId('summary').classList.toggle('above-goal', difference < 0 && Boolean(goal));
  byId('calorie-percent').textContent = goal ? number.format(percent) + '%' : number.format(logged);
  byId('calorie-ring-label').textContent = goal ? 'of allowance' : 'kcal logged';

  renderActivity();
  byId('meals').replaceChildren(...meals.map(meal => {
    const mealEntries = entries.filter(entry => entry.meal === meal);
    const card = element('section', '', 'card meal-card');
    const header = element('div', '', 'meal-heading');
    card.dataset.meal = meal.toLowerCase();
    const title = element('h3', '', 'titled-icon');
    title.append(glyph(card.dataset.meal), meal);
    header.append(title);
    if (mealEntries.length) header.append(element('span', number.format(total(mealEntries)) + ' kcal', 'meal-calories'));
    card.append(header);
    const nutrition = macroKeys.flatMap(key => {
      if (!mealEntries.length || !mealEntries.every(entry => Number.isFinite(entry.macros?.[key]))) return [];
      return [macroNames[key] + ' ' + grams.format(mealEntries.reduce((sum, entry) => sum + entry.macros[key], 0)) + ' g'];
    });
    if (nutrition.length) card.append(element('p', nutrition.join(' · '), 'small'));
    if (mealEntries.length) {
      const list = element('ul', '', 'entries');
      for (const entry of mealEntries) {
        const row = element('li', '', 'entry');
        const actions = element('div', '', 'entry-actions');
        actions.append(
          button('Edit', () => openFood(meal, entry), 'Edit ' + entry.food),
          button('Remove', () => removeFood(entry), 'Remove ' + entry.food)
        );
        row.append(element('span', entry.food, 'entry-name'), element('span', number.format(entry.calories) + ' kcal', 'entry-calories'), actions);
        list.append(row);
      }
      card.append(list);
    }
    const actions = element('div', '', 'meal-actions');
    const add = button('Add food', () => openFood(meal), 'Add food to ' + meal);
    add.classList.add('action-button');
    add.prepend(glyph('plus'));
    actions.append(add);
    if (mealEntries.length) actions.append(button('Save as plate', () => saveMealAsPlate(meal, mealEntries), 'Save ' + meal + ' as plate'));
    const previous = state.entries.filter(entry => entry.date === stepDate(selectedDate, -1) && entry.meal === meal);
    if (!mealEntries.length && previous.length) {
      actions.append(button('Copy yesterday', () => copyMeal(previous), 'Copy ' + meal + ' from yesterday'));
    }
    card.append(actions);
    return card;
  }));
}

function focusMealButton(meal) {
  byId('meals').querySelector('[data-meal="' + meal.toLowerCase() + '"] .meal-actions button').focus();
}

function openFood(meal, entry = null, fromQuickLog = false) {
  foodForm.reset();
  openedFromQuickLog = fromQuickLog;
  foodForm.elements.food.setCustomValidity('');
  byId('food-tools').hidden = Boolean(entry);
  byId('describe-meal').hidden = Boolean(entry);
  byId('favourite-label').hidden = Boolean(entry);
  editingId = entry?.id ?? null;
  byId('food-title').textContent = entry ? 'Edit food' : 'Log food';
  foodForm.elements.meal.value = meal;
  foodForm.elements.food.value = entry?.food ?? '';
  foodForm.elements.calories.value = entry?.calories ?? '';
  setFormMacros(entry?.macros);

  const recent = foodForm.elements.recent;
  recent.replaceChildren(new Option('Choose a recent entry', ''));
  const added = new Set();
  for (const item of [...state.entries].reverse()) {
    const key = JSON.stringify([item.food.toLowerCase(), item.calories, item.macros]);
    if (added.has(key)) continue;
    added.add(key);
    recent.add(new Option(`${item.food} · ${number.format(item.calories)} kcal`, item.id));
    if (added.size === 12) break;
  }
  byId('recent-label').hidden = Boolean(entry) || added.size === 0;
  foodDialog.showModal();
  foodDialog.scrollTop = 0;
  const firstField = entry ? foodForm.elements.food : byId('food-title');
  firstField.focus({ preventScroll: true });
}

function removeFood(entry) {
  const saved = save({ ...state, entries: state.entries.filter(item => item.id !== entry.id) });
  renderDiary();
  focusMealButton(entry.meal);
  announce(saveMessage(saved, entry.food + ' removed.'));
}

function showDay(date) {
  if (selectedDate !== date) {
    resetWorkoutForm();
    waterForm.reset();
  }
  selectedDate = date;
  renderDiary();
}

function renderProgress() {
  const period = Number(byId('progress-period').value);
  const today = dateKey(new Date());
  const totals = new Map();
  for (const entry of state.entries) totals.set(entry.date, (totals.get(entry.date) ?? 0) + entry.calories);
  const days = Array.from({ length: period }, (_, index) => {
    const date = stepDate(today, index + 1 - period);
    const label = (period === 7 ? dayLabel : shortDate).format(new Date(date + 'T12:00:00'));
    return { label, total: totals.get(date) ?? 0, logged: totals.has(date), goal: dailyAllowance(date) };
  });
  const logged = days.filter(day => day.logged);
  const sum = logged.reduce((running, day) => running + day.total, 0);
  const scale = Math.max(1, ...days.map(day => Math.max(day.total, day.goal ?? 0)));
  byId('progress-metrics').replaceChildren(
    metric('Days logged', `${logged.length} / ${period}`),
    metric('Daily average', logged.length ? number.format(Math.round(sum / logged.length)) + ' kcal' : '—'),
    metric('Total logged', number.format(sum) + ' kcal')
  );
  byId('chart').replaceChildren(...days.map(day => {
    const row = element('div', '', 'chart-row');
    const track = element('div', '', 'track');
    track.setAttribute('aria-hidden', 'true');
    const bar = element('span', '', 'bar');
    bar.style.width = (100 * day.total / scale) + '%';
    track.append(bar);
    if (day.goal) {
      const marker = element('span', '', 'goal-marker');
      marker.style.left = (100 * day.goal / scale) + '%';
      track.append(marker);
    }
    row.append(element('span', day.label), track, element('strong', day.logged ? number.format(day.total) + ' kcal' : '—'));
    return row;
  }));
  byId('week-summary').textContent = logged.length
    ? 'Markers show each day’s allowance under your current settings. The average uses days with food entries.'
    : 'Log a meal to start seeing your totals here.';
  renderTrends(period, today);
}

function validDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T12:00:00');
  return Number.isFinite(date.getTime()) && dateKey(date) === value;
}

function validEntry(entry) {
  return entry && typeof entry.id === 'string' && entry.id.length > 0 && entry.id.length <= 100
    && validDate(entry.date) && meals.includes(entry.meal)
    && typeof entry.food === 'string' && entry.food.trim().length > 0 && entry.food.length <= 100
    && Number.isInteger(entry.calories) && entry.calories >= 0 && entry.calories <= 20000;
}

function mergeBackup(data, existing) {
  if (data?.format !== 'caloriedesk' || ![1, 2].includes(data.version) || !Array.isArray(data.entries) || !data.entries.every(validEntry)) {
    throw new Error('Choose a valid Calorie Desk backup JSON file.');
  }
  const seen = new Set(existing.entries.map(entry => entry.id));
  const newEntries = [];
  for (const { id, date, meal, food, calories, macros } of data.entries) {
    if (seen.has(id)) continue;
    seen.add(id);
    const known = Object.fromEntries(macroKeys.flatMap(key => {
      const value = macros?.[key];
      return Number.isFinite(value) && value >= 0 && value <= 20000 ? [[key, Math.round(value * 10) / 10]] : [];
    }));
    newEntries.push({ id, date, meal, food, calories, ...(Object.keys(known).length ? { macros: known } : {}) });
  }
  const backupGoal = Number.isInteger(data.goal) && data.goal > 0 && data.goal <= 20000 ? data.goal : null;
  return { next: { ...existing, goal: existing.goal ?? backupGoal, entries: [...existing.entries, ...newEntries] }, count: newEntries.length };
}

async function exportFile(name, mimeType, content) {
  if (nativeTools) {
    const status = byId('backup-status');
    try {
      const { saved } = await nativeTools.exportFile({ name, mimeType, text: content });
      if (saved) status.textContent = 'Export saved.';
    } catch (error) {
      status.textContent = error.message || 'Could not save the export.';
    }
    return;
  }
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

byId('export-diary').addEventListener('click', () => {
  const content = JSON.stringify({ ...state, format: 'caloriedesk', version: 2 }, null, 2);
  exportFile('CalorieDesk-' + dateKey(new Date()) + '.json', 'application/json', content);
});

if (nativeApp) {
  byId('storage-note').textContent = 'Your records are saved on this device.';
  byId('backup-description').textContent = 'Download a backup of your diary, goals, exercise, water, weight, saved foods and plates. Import a backup to merge its records into this app.';
}

byId('import-diary').addEventListener('change', async event => {
  const input = event.target;
  const file = input.files[0];
  const status = byId('backup-status');
  input.value = '';
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    status.textContent = 'Choose a backup smaller than 5 MB.';
    return;
  }
  try {
    const backup = JSON.parse(await file.text());
    const { next, count } = mergeBackup(backup, state);
    const merged = mergeTrackingBackup(backup, next);
    const saved = save(merged.next);
    syncGoalForm();
    renderDiary();
    const added = count + merged.count;
    status.textContent = saveMessage(saved, added ? `Added ${number.format(added)} ${added === 1 ? 'record' : 'records'} and restored any missing goals.` : 'Backup merged. Your existing records and goals took priority.');
  } catch {
    status.textContent = 'Choose a valid Calorie Desk backup JSON file.';
  }
});

byId('progress-period').addEventListener('change', renderProgress);

for (const nav of document.querySelectorAll('[data-page]')) {
  nav.addEventListener('click', () => {
    const changed = !nav.hasAttribute('aria-current');
    for (const item of document.querySelectorAll('[data-page]')) {
      const active = item === nav;
      byId(item.dataset.page).hidden = !active;
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    if (nav.dataset.page === 'progress') renderProgress();
    if (nav.dataset.page === 'foods') {
      renderSavedFoods();
      renderSavedPlates();
    }
    if (changed) {
      const heading = byId(nav.dataset.page).querySelector('h1');
      heading.tabIndex = -1;
      heading.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  });
}

foodForm.elements.meal.replaceChildren(...meals.map(meal => new Option(meal, meal)));
byId('set-calorie-goal').addEventListener('click', () => {
  document.querySelector('nav [data-page="goals"]').click();
  goalForm.elements.calories.focus();
});
byId('add-food').addEventListener('click', () => openFood(meals[0], null, true));
byId('close-dialog').addEventListener('click', () => foodDialog.close());
byId('previous-day').addEventListener('click', () => showDay(stepDate(selectedDate, -1)));
byId('next-day').addEventListener('click', () => showDay(stepDate(selectedDate, 1)));
byId('today').addEventListener('click', () => {
  showDay(dateKey(new Date()));
  byId('diary-date').focus({ preventScroll: true });
});
byId('diary-date').addEventListener('change', event => {
  if (event.target.value) showDay(event.target.value);
  else event.target.value = selectedDate;
});
foodForm.elements.recent.addEventListener('change', event => {
  const recent = state.entries.find(entry => entry.id === event.target.value);
  if (!recent) return;
  foodForm.elements.food.value = recent.food;
  foodForm.elements.calories.value = recent.calories;
  setFormMacros(recent.macros);
});
foodForm.elements.food.addEventListener('input', event => event.target.setCustomValidity(''));
foodForm.addEventListener('submit', event => {
  event.preventDefault();
  const input = foodForm.elements.food;
  const food = input.value.trim();
  if (!food) {
    input.setCustomValidity('Enter a food or drink.');
    input.reportValidity();
    return;
  }
  const macros = Object.fromEntries(macroKeys.flatMap(key => {
    const value = foodForm.elements[key].valueAsNumber;
    return Number.isFinite(value) ? [[key, value]] : [];
  }));
  const entry = {
    id: editingId ?? crypto.randomUUID(),
    date: selectedDate,
    meal: foodForm.elements.meal.value,
    food,
    calories: foodForm.elements.calories.valueAsNumber,
    ...(Object.keys(macros).length ? { macros } : {}),
  };
  const entries = editingId
    ? state.entries.map(item => item.id === editingId ? entry : item)
    : [...state.entries, entry];
  const savedFoods = foodForm.elements.favourite.checked
    ? withSavedFood({ food, calories: entry.calories, macros, kind: 'food' })
    : state.savedFoods;
  const saved = save({ ...state, entries, savedFoods });
  foodDialog.close();
  renderDiary();
  if (openedFromQuickLog) byId('add-food').focus();
  else focusMealButton(entry.meal);
  announce(saveMessage(saved, food + ' saved.'));
});

function saveGoal(goal) {
  const saved = save({ ...state, goal });
  goalForm.elements.calories.value = goal;
  byId('goal-status').textContent = saveMessage(saved, `Daily goal set to ${number.format(goal)} kcal.`);
  renderDiary();
}
goalForm.addEventListener('submit', event => {
  event.preventDefault();
  saveNutritionGoals();
});
const estimateForm = byId('estimate-form');
estimateForm.addEventListener('input', () => {
  estimate = null;
  byId('estimate-result').hidden = true;
  estimateForm.elements.weight.setCustomValidity('');
});
estimateForm.addEventListener('submit', event => {
  event.preventDefault();
  const inputs = new FormData(estimateForm);
  const resting = 10 * Number(inputs.get('weight')) + 6.25 * Number(inputs.get('height'))
    - 5 * Number(inputs.get('age')) + Number(inputs.get('sex'));
  if (resting <= 0) {
    estimateForm.elements.weight.setCustomValidity('Check the measurements and age.');
    estimateForm.elements.weight.reportValidity();
    return;
  }
  estimate = Math.round(resting * Number(inputs.get('activity')));
  byId('estimate-result').hidden = false;
  byId('estimate-copy').textContent = `Estimated maintenance: ${number.format(estimate)} kcal/day. Estimated at rest: ${number.format(Math.round(resting))} kcal/day.`;
});
byId('use-estimate').addEventListener('click', () => {
  if (estimate !== null) saveGoal(estimate);
});
