'use strict';

(() => {
  const key = 'caloriedesk-theme';
  const systemTheme = matchMedia('(prefers-color-scheme: dark)');
  const root = document.documentElement;
  const choices = ['system', 'light', 'dark'];
  let preference = 'system';
  let select;

  function readPreference() {
    try {
      const saved = localStorage.getItem(key);
      return choices.includes(saved) ? saved : 'system';
    } catch {
      return 'system';
    }
  }

  function apply() {
    const dark = preference === 'system' ? systemTheme.matches : preference === 'dark';
    root.dataset.theme = dark ? 'dark' : 'light';
    if (select) select.value = preference;
    if (document.readyState === 'loading') return;
    const themeColor = document.querySelector('meta[name="theme-color"]');
    if (themeColor) themeColor.content = getComputedStyle(root).getPropertyValue('--surface').trim();
    const bars = window.Capacitor?.Plugins?.SystemBars;
    if (bars) bars.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
  }

  preference = readPreference();
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    select = document.getElementById('app-theme');
    select?.addEventListener('change', () => {
      preference = select.value;
      try {
        localStorage.setItem(key, preference);
      } catch {
        // The preference still applies for this session.
      }
      apply();
    });
    apply();
  });
  systemTheme.addEventListener('change', apply);
  window.addEventListener('storage', event => {
    if (event.key !== key && event.key !== null) return;
    preference = readPreference();
    apply();
  });
})();
