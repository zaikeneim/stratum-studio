// Theme manager for Stratum Studio: light, dark, or system preference (persisted in localStorage).

export type ThemeMode = "light" | "dark" | "system";

const KEY = "stratum-theme";

export const THEME_LABEL: Record<ThemeMode, string> = {
  light: "Chiaro",
  dark: "Scuro",
  system: "Sistema",
};

export function loadTheme(): ThemeMode {
  try {
    const v = localStorage.getItem(KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    // storage unavailable
  }
  return "light";
}

export function resolveDark(mode: ThemeMode, prefersDark: boolean): boolean {
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return prefersDark;
}

export function nextTheme(mode: ThemeMode): ThemeMode {
  return mode === "light" ? "dark" : mode === "dark" ? "system" : "light";
}

export function applyTheme(mode: ThemeMode): boolean {
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // ignore
  }
  const prefersDark = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-color-scheme: dark)").matches
    : false;
  const dark = resolveDark(mode, prefersDark);
  if (typeof document !== "undefined") {
    document.documentElement.classList.toggle("dark", dark);
    document.documentElement.style.colorScheme = dark ? "dark" : "light";
  }
  return dark;
}
