"use client";

import { useSyncExternalStore } from "react";

import { IconMoon, IconSun } from "./Icons";

type Theme = "dark" | "light";

const STORAGE_KEY = "wtc-theme";

function readTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function subscribe(onChange: () => void): () => void {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => observer.disconnect();
}

/** The server renders dark-first; the pre-paint script has already set the real theme before hydration. */
const serverTheme = (): Theme => "dark";

export function ThemeToggle({ withLabel = false }: { withLabel?: boolean }) {
  const theme = useSyncExternalStore(subscribe, readTheme, serverTheme);
  const next: Theme = theme === "dark" ? "light" : "dark";

  function toggle() {
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_KEY, next);
    } catch {
      // Private mode: the theme still applies for this page view.
    }
  }

  return (
    <button
      type="button"
      className={`theme-toggle press${withLabel ? " with-label" : ""}`}
      onClick={toggle}
      aria-label={`Switch to ${next} mode`}
      title={`Switch to ${next} mode`}
    >
      {theme === "dark" ? <IconMoon size={16} /> : <IconSun size={16} />}
      {withLabel ? <span aria-hidden="true">{theme === "dark" ? "Dark" : "Light"}</span> : null}
    </button>
  );
}
