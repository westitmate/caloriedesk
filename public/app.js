'use strict';

const meals = ['Breakfast', 'Lunch', 'Dinner', 'Snacks'];
const storageKey = 'calorie-diary-v1';
const number = new Intl.NumberFormat('en-AU');
const dayLabel = new Intl.DateTimeFormat('en-AU', { weekday: 'short', day: 'numeric' });
const byId = id => document.getElementById(id);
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
let estimate = null;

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

function renderDiary() {
  byId('diary-date').value = selectedDate;
  const entries = state.entries.filter(entry => entry.date === selectedDate);
  const logged = total(entries);
  const goal = state.goal;
  byId('logged').textContent = number.format(logged);
  byId('target').textContent = goal ? number.format(goal) : '—';
  const difference = goal - logged;
  byId('remaining').textContent = goal ? number.format(Math.abs(difference)) : '—';
  byId('remaining-label').textContent = goal
    ? (difference < 0 ? 'kcal above goal' : 'kcal left')
    : 'Set a goal to see calories left';
  const progress = byId('calorie-meter');
  progress.hidden = !goal;
  progress.max = goal || 1;
  progress.value = Math.min(logged, progress.max);

  byId('meals').replaceChildren(...meals.map(meal => {
    const mealEntries = entries.filter(entry => entry.meal === meal);
    const card = element('section', '', 'card');
    const header = element('div', '', 'meal-heading');
    header.append(element('h3', meal), element('span', number.format(total(mealEntries)) + ' kcal'));
    card.append(header);
    if (mealEntries.length) {
      const list = element('ul', '', 'entries');
      for (const entry of mealEntries) {
        const row = element('li', '', 'entry');
        const actions = element('div', '', 'entry-actions');
        actions.append(
          button('Edit', () => openFood(meal, entry), 'Edit ' + entry.food),
          button('Remove', () => removeFood(entry), 'Remove ' + entry.food)
        );
        row.append(element('span', entry.food, 'entry-name'), element('span', number.format(entry.calories)), actions);
        list.append(row);
      }
      card.append(list);
    } else {
      card.append(element('p', 'No foods logged', 'empty'));
    }
    const actions = element('div', '', 'meal-actions');
    actions.append(button('+ Add food', () => openFood(meal), 'Add food to ' + meal));
    card.append(actions);
    return card;
  }));
}

function openFood(meal, entry = null) {
  foodForm.reset();
  foodForm.elements.food.setCustomValidity('');
  byId('food-tools').hidden = Boolean(entry);
  editingId = entry?.id ?? null;
  byId('food-title').textContent = entry ? 'Edit food' : 'Log food';
  foodForm.elements.meal.value = meal;
  foodForm.elements.food.value = entry?.food ?? '';
  foodForm.elements.calories.value = entry?.calories ?? '';

  const recent = foodForm.elements.recent;
  recent.replaceChildren(new Option('Choose a recent entry', ''));
  const added = new Set();
  for (const item of [...state.entries].reverse()) {
    const key = JSON.stringify([item.food.toLowerCase(), item.calories]);
    if (added.has(key)) continue;
    added.add(key);
    recent.add(new Option(`${item.food} · ${number.format(item.calories)} kcal`, item.id));
    if (added.size === 12) break;
  }
  byId('recent-label').hidden = Boolean(entry) || added.size === 0;
  foodDialog.showModal();
  foodForm.elements.food.focus();
}

function removeFood(entry) {
  const saved = save({ ...state, entries: state.entries.filter(item => item.id !== entry.id) });
  renderDiary();
  byId('add-food').focus();
  announce(saveMessage(saved, entry.food + ' removed.'));
}

function showDay(date) {
  selectedDate = date;
  renderDiary();
}

function renderProgress() {
  const today = dateKey(new Date());
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = stepDate(today, index - 6);
    const entries = state.entries.filter(entry => entry.date === date);
    return { label: dayLabel.format(new Date(date + 'T12:00:00')), total: total(entries), logged: entries.length > 0 };
  });
  const scale = Math.max(1, ...days.map(day => day.total));
  byId('chart').replaceChildren(...days.map(day => {
    const row = element('div', '', 'chart-row');
    const track = element('div', '', 'track');
    track.setAttribute('aria-hidden', 'true');
    const bar = element('span', '', 'bar');
    bar.style.width = (100 * day.total / scale) + '%';
    track.append(bar);
    row.append(element('span', day.label), track, element('strong', day.logged ? number.format(day.total) + ' kcal' : '—'));
    return row;
  }));
  const logged = days.filter(day => day.logged);
  byId('week-summary').textContent = logged.length
    ? `${logged.length} of 7 days logged · ${number.format(Math.round(logged.reduce((sum, day) => sum + day.total, 0) / logged.length))} kcal average on logged days`
    : 'Log a meal to start seeing your totals here.';
}

for (const nav of document.querySelectorAll('[data-page]')) {
  nav.addEventListener('click', () => {
    for (const item of document.querySelectorAll('[data-page]')) {
      const active = item === nav;
      byId(item.dataset.page).hidden = !active;
      if (active) item.setAttribute('aria-current', 'page');
      else item.removeAttribute('aria-current');
    }
    if (nav.dataset.page === 'progress') renderProgress();
  });
}

foodForm.elements.meal.replaceChildren(...meals.map(meal => new Option(meal, meal)));
byId('add-food').addEventListener('click', () => openFood(meals[0]));
byId('close-dialog').addEventListener('click', () => foodDialog.close());
byId('previous-day').addEventListener('click', () => showDay(stepDate(selectedDate, -1)));
byId('next-day').addEventListener('click', () => showDay(stepDate(selectedDate, 1)));
byId('today').addEventListener('click', () => showDay(dateKey(new Date())));
byId('diary-date').addEventListener('change', event => {
  if (event.target.value) showDay(event.target.value);
  else event.target.value = selectedDate;
});
foodForm.elements.recent.addEventListener('change', event => {
  const recent = state.entries.find(entry => entry.id === event.target.value);
  if (!recent) return;
  foodForm.elements.food.value = recent.food;
  foodForm.elements.calories.value = recent.calories;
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
  const entry = {
    id: editingId ?? crypto.randomUUID(),
    date: selectedDate,
    meal: foodForm.elements.meal.value,
    food,
    calories: foodForm.elements.calories.valueAsNumber,
  };
  const entries = editingId
    ? state.entries.map(item => item.id === editingId ? entry : item)
    : [...state.entries, entry];
  const saved = save({ ...state, entries });
  foodDialog.close();
  renderDiary();
  byId('add-food').focus();
  announce(saveMessage(saved, food + ' saved.'));
});

function saveGoal(goal) {
  const saved = save({ ...state, goal });
  goalForm.elements.calories.value = goal;
  byId('goal-status').textContent = saveMessage(saved, `Daily goal set to ${number.format(goal)} kcal.`);
  renderDiary();
}
goalForm.elements.calories.value = state.goal ?? '';
goalForm.addEventListener('submit', event => {
  event.preventDefault();
  saveGoal(goalForm.elements.calories.valueAsNumber);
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
renderDiary();
