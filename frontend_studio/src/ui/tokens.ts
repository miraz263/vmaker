export type PlatformTheme = "dark" | "light";

export const VM_TOKENS = {
  color: {
    bg: "var(--vm-bg)",
    surface: "var(--vm-surface)",
    panel: "var(--vm-panel)",
    panelHover: "var(--vm-panel-hover)",
    border: "var(--vm-border)",
    borderStrong: "var(--vm-border-strong)",
    text: "var(--vm-text)",
    textSecondary: "var(--vm-text-secondary)",
    muted: "var(--vm-muted)",
    primary: "var(--vm-primary)",
    primaryHover: "var(--vm-primary-hover)",
    success: "var(--vm-success)",
    warn: "var(--vm-warn)",
    danger: "var(--vm-danger)",
  },
  radius: {
    sm: "var(--vm-radius-sm)",
    md: "var(--vm-radius-md)",
    lg: "var(--vm-radius-lg)",
    full: "var(--vm-radius-full)",
  },
  zIndex: {
    sticky: 40,
    popover: 60,
    modal: 80,
    toast: 100,
  },
} as const;

export function getPlatformTheme(): PlatformTheme {
  if (typeof window === "undefined") return "dark";
  const saved = window.localStorage.getItem("vmaker_theme");
  return saved === "light" ? "light" : "dark";
}

export function setPlatformTheme(theme: PlatformTheme): void {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
  }
  if (typeof window !== "undefined") {
    window.localStorage.setItem("vmaker_theme", theme);
  }
}
