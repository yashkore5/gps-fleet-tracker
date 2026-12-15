import type { AccentColor, AppSettings, ThemeMode } from "../types/tracking";
import { loadTimeFormat, saveTimeFormat } from "./fleet";

export const SETTINGS_STORAGE_KEY = "gps-fleet-settings-v1";

export interface AccentPreset {
  id: AccentColor;
  label: string;
  hex: string;
  hoverHex: string;
  softBg: string;
  ringHex: string;
}

export const ACCENT_PRESETS: Record<AccentColor, AccentPreset> = {
  sky: {
    id: "sky",
    label: "Sky Blue",
    hex: "#0284c7",
    hoverHex: "#0ea5e9",
    softBg: "rgba(14, 165, 233, 0.16)",
    ringHex: "rgba(56, 189, 248, 0.55)",
  },
  emerald: {
    id: "emerald",
    label: "Emerald",
    hex: "#059669",
    hoverHex: "#10b981",
    softBg: "rgba(16, 185, 129, 0.16)",
    ringHex: "rgba(52, 211, 153, 0.55)",
  },
  indigo: {
    id: "indigo",
    label: "Indigo",
    hex: "#4f46e5",
    hoverHex: "#6366f1",
    softBg: "rgba(99, 102, 241, 0.18)",
    ringHex: "rgba(129, 140, 248, 0.55)",
  },
  amber: {
    id: "amber",
    label: "Amber",
    hex: "#d97706",
    hoverHex: "#f59e0b",
    softBg: "rgba(245, 158, 11, 0.16)",
    ringHex: "rgba(251, 191, 36, 0.55)",
  },
  rose: {
    id: "rose",
    label: "Rose",
    hex: "#e11d48",
    hoverHex: "#f43f5e",
    softBg: "rgba(244, 63, 94, 0.16)",
    ringHex: "rgba(251, 113, 133, 0.55)",
  },
  violet: {
    id: "violet",
    label: "Violet",
    hex: "#7c3aed",
    hoverHex: "#8b5cf6",
    softBg: "rgba(139, 92, 246, 0.18)",
    ringHex: "rgba(167, 139, 250, 0.55)",
  },
};

export interface ThemeTokens {
  id: ThemeMode;
  label: string;
  description: string;
  isLight: boolean;
}

export const THEME_OPTIONS: ThemeTokens[] = [
  {
    id: "slate",
    label: "Slate Dark",
    description: "Balanced dark cockpit",
    isLight: false,
  },
  {
    id: "midnight",
    label: "Midnight OLED",
    description: "Deep high-contrast black",
    isLight: false,
  },
  {
    id: "light",
    label: "Daylight",
    description: "Crisp bright workspace",
    isLight: true,
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "slate",
  accent: "sky",
  darkMapTiles: false,
  showMapLabels: true,
  trailVisibility: "all",
  followSelected: true,
  timeFormat: "12h",
  minStopSec: 120,
  minTripBreakSec: 300,
};

export function loadSettings(): AppSettings {
  const fallbackTimeFormat = loadTimeFormat();
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_SETTINGS, timeFormat: fallbackTimeFormat };
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const theme: ThemeMode =
      parsed.theme === "midnight" || parsed.theme === "light"
        ? parsed.theme
        : "slate";
    const accent: AccentColor =
      parsed.accent && parsed.accent in ACCENT_PRESETS
        ? parsed.accent
        : DEFAULT_SETTINGS.accent;
    const trailVisibility =
      parsed.trailVisibility === "selected" || parsed.trailVisibility === "off"
        ? parsed.trailVisibility
        : "all";

    return {
      theme,
      accent,
      darkMapTiles:
        typeof parsed.darkMapTiles === "boolean"
          ? parsed.darkMapTiles
          : DEFAULT_SETTINGS.darkMapTiles,
      showMapLabels:
        typeof parsed.showMapLabels === "boolean"
          ? parsed.showMapLabels
          : DEFAULT_SETTINGS.showMapLabels,
      trailVisibility,
      followSelected:
        typeof parsed.followSelected === "boolean"
          ? parsed.followSelected
          : DEFAULT_SETTINGS.followSelected,
      timeFormat:
        parsed.timeFormat === "12h" || parsed.timeFormat === "24h"
          ? parsed.timeFormat
          : fallbackTimeFormat,
      minStopSec:
        typeof parsed.minStopSec === "number" && parsed.minStopSec >= 30
          ? parsed.minStopSec
          : DEFAULT_SETTINGS.minStopSec,
      minTripBreakSec:
        typeof parsed.minTripBreakSec === "number" &&
        parsed.minTripBreakSec >= 60
          ? parsed.minTripBreakSec
          : DEFAULT_SETTINGS.minTripBreakSec,
    };
  } catch {
    return { ...DEFAULT_SETTINGS, timeFormat: fallbackTimeFormat };
  }
}

export function saveSettings(settings: AppSettings): void {
  saveTimeFormat(settings.timeFormat);
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota/privacy mode failures.
  }
}
