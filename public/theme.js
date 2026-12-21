// Runs before the page draws, so a saved theme shows without a flash.
// No saved choice, the page follows the device light or dark setting.
// The colors match THEME_COLORS in src/theme.js.
(function () {
  try {
    var theme = localStorage.getItem('atlas.theme');
    if (theme === 'light' || theme === 'dark') {
      document.documentElement.setAttribute('data-theme', theme);
      var color = theme === 'dark' ? '#000000' : '#f2f2f7';
      document.querySelectorAll('meta[name="theme-color"]').forEach(function (meta) { meta.setAttribute('content', color); });
    }
  } catch (error) { /* storage blocked, follow the device */ }
})();
