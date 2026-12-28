// Runs before the page draws, so the theme shows without a flash.
// Dark unless the user picked light or "system" (follow the device).
// The colors match THEME_COLORS in src/theme.js.
(function () {
  var theme = 'dark';
  try {
    var saved = localStorage.getItem('atlas.theme');
    if (saved === 'light' || saved === 'system') theme = saved;
  } catch (error) { /* storage blocked, stay dark */ }
  if (theme === 'system') return;
  document.documentElement.setAttribute('data-theme', theme);
  var color = theme === 'dark' ? '#000000' : '#f2f2f7';
  document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) { meta.setAttribute('content', color); });
})();
