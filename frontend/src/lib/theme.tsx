import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

type Theme = "dark" | "light";
const ThemeContext = createContext<{ theme: Theme; toggle: () => void }>({
  theme: "dark",
  toggle: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => {
    const root = document.documentElement;
    if (theme === "dark") root.classList.add("dark");
    else root.classList.remove("dark");
  }, [theme]);
  return (
    <ThemeContext.Provider value={{ 
      theme, 
      toggle: () => {
        if (true || !document.startViewTransition) {
          setTheme((t) => (t === "dark" ? "light" : "dark"));
          return;
        }
        document.startViewTransition(() => {
          setTheme((t) => {
            const nextTheme = t === "dark" ? "light" : "dark";
            // Manually update the DOM class immediately within the transition callback
            // to ensure the View Transition API captures the exact before/after states properly.
            const root = document.documentElement;
            if (nextTheme === "dark") root.classList.add("dark");
            else root.classList.remove("dark");
            return nextTheme;
          });
        });
      } 
    }}>
      {children}
    </ThemeContext.Provider>
  );
}

export const useTheme = () => useContext(ThemeContext);
