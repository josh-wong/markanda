/* global document, localStorage */
// A classic script that blocks parsing on purpose: it sets the saved theme and colour theme before the
// first paint, which the deferred app bundle cannot. The Content Security Policy bans an inline script, so
// this is a file. Keep the keys and values in step with src/theme.ts and src/palette.ts; theme-init.test.ts checks.
(function applySavedTheme() {
  var root = document.documentElement;
  try {
    var savedTheme = localStorage.getItem('markanda.theme');
    if (['system', 'light', 'dark'].indexOf(savedTheme) !== -1) {
      root.dataset.theme = savedTheme;
    }
    var savedPalette = localStorage.getItem('markanda.palette');
    if (['petrol', 'slate', 'paper', 'classic'].indexOf(savedPalette) !== -1) {
      root.dataset.palette = savedPalette;
    }
  } catch {
    // Blocked storage: the stylesheet's defaults (system scheme, Petrol) apply until the app starts.
  }
})();
