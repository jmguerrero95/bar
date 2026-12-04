import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";

type Theme = "light" | "dark";

interface ThemeCtx {
  theme: Theme;
  highContrast: boolean;
  setTheme: (t: Theme) => void;
  toggle: () => void;
  toggleHighContrast: () => void;
}

const Ctx = createContext<ThemeCtx>({
  theme: "dark",
  highContrast: false,
  setTheme: () => {},
  toggle: () => {},
  toggleHighContrast: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<Theme>(() => {
    const stored = localStorage.getItem("theme");
    return stored === "light" ? "light" : "dark";
  });
  const [highContrast, setHighContrast] = useState<boolean>(
    () => localStorage.getItem("nightHighContrast") === "1",
  );

  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
    localStorage.setItem("theme", theme);
  }, [theme]);

  useEffect(() => {
    const root = document.documentElement;
    if (highContrast && theme === "dark") {
      root.classList.add("night-high-contrast");
    } else {
      root.classList.remove("night-high-contrast");
    }
    localStorage.setItem("nightHighContrast", highContrast ? "1" : "0");
  }, [highContrast, theme]);

  const setTheme = (t: Theme) => setThemeState(t);
  const toggle = () => setThemeState((t) => (t === "dark" ? "light" : "dark"));
  const toggleHighContrast = () => {
    setThemeState("dark");
    setHighContrast((v) => !v);
  };

  return (
    <Ctx.Provider
      value={{ theme, highContrast, setTheme, toggle, toggleHighContrast }}
    >
      {children}
    </Ctx.Provider>
  );
}

export function useTheme() {
  return useContext(Ctx);
}