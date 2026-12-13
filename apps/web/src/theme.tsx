import { useState } from "react";

type Theme = "light" | "dark";

/** Switches between light and dark. The page starts in the right theme thanks to /theme.js. */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(() => (document.documentElement.dataset.theme === "dark" ? "dark" : "light"));

  const toggle = () => {
    const next: Theme = theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem("chatswarm-theme", next);
    } catch {
      // Not remembered; it still applies until the page is closed.
    }
    setTheme(next);
  };

  return (
    <button onClick={toggle} aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} mode`}>
      {theme === "dark" ? "Light mode" : "Dark mode"}
    </button>
  );
}
