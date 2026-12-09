(function (root) {
  const STORAGE_KEY = 'maxgym:admin-theme';

  function applySavedTheme(doc, storage) {
    let storedTheme = null;
    try {
      storedTheme = storage?.getItem(STORAGE_KEY);
    } catch {
      storedTheme = null;
    }

    const theme = storedTheme === 'dark' ? 'dark' : 'light';
    doc?.documentElement?.setAttribute('data-admin-theme', theme);
    return theme;
  }

  function setTheme(theme, doc, storage) {
    const activeTheme = theme === 'dark' ? 'dark' : 'light';
    doc?.documentElement?.setAttribute('data-admin-theme', activeTheme);
    try {
      storage?.setItem(STORAGE_KEY, activeTheme);
    } catch {
      // The selected theme remains active for this page when storage is unavailable.
    }
    return activeTheme;
  }

  const api = { applySavedTheme, setTheme };
  root.MaxGymAdminTheme = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;

  if (root.document) {
    let storage = null;
    try {
      storage = root.localStorage;
    } catch {
      storage = null;
    }
    applySavedTheme(root.document, storage);
  }
})(typeof window !== 'undefined' ? window : globalThis);
