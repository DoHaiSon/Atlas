// Runs before the page draws, so the theme shows without a flash.
// Light unless the user picked dark or "system" (follow the device).
// The colors match THEME_COLORS in src/theme.js.
(function () {
  var theme = 'light';
  try {
    var saved = localStorage.getItem('atlas.theme');
    if (saved === 'dark' || saved === 'system') theme = saved;
  } catch (error) { /* storage blocked, stay light */ }
  if (theme === 'system') return;
  document.documentElement.setAttribute('data-theme', theme);
  var color = theme === 'dark' ? '#000000' : '#f2f2f7';
  document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) { meta.setAttribute('content', color); });
})();
