export const selectedThemeStorageKey = "tldrastro:theme";

export function applyReaderTheme(theme: "light" | "dark") {
  document.documentElement.dataset.theme = theme;
  try {
    window.localStorage.setItem(selectedThemeStorageKey, theme);
  } catch { /* The current theme still works if storage is unavailable. */ }
}
