'use strict';

const adminForm = document.getElementById('catalogue-admin-form');
const statusMessage = document.getElementById('catalogue-admin-status');
const submitFood = adminForm.querySelector('button[type=submit]');

adminForm.addEventListener('submit', async event => {
  event.preventDefault();
  const fields = adminForm.elements;
  const key = fields.key.value;
  const food = {
    name: fields.name.value,
    unit: fields.unit.value,
    energyUnit: fields.energyUnit.value,
    energy: fields.energy.valueAsNumber,
    source: fields.source.value.trim(),
  };
  for (const nutrient of ['protein', 'carbs', 'fat']) {
    if (fields[nutrient].value) food[nutrient] = fields[nutrient].valueAsNumber;
  }
  submitFood.disabled = true;
  statusMessage.textContent = 'Saving…';
  try {
    const response = await fetch('/api/admin/catalogue', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Catalogue-Key': key },
      body: JSON.stringify(food),
    });
    const result = await response.json();
    if (!response.ok) {
      statusMessage.textContent = result.error;
      return;
    }
    adminForm.reset();
    fields.key.value = key;
    statusMessage.textContent = result.name + ' was added to the shared catalogue.';
    fields.name.focus();
  } catch {
    statusMessage.textContent = 'Could not confirm the save. Check the connection and try again.';
  } finally {
    submitFood.disabled = false;
  }
});
