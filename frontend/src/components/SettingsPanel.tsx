import { Check, Map, Palette, RotateCcw, SlidersHorizontal } from "lucide-react";
import {
  ACCENT_PRESETS,
  DEFAULT_SETTINGS,
  THEME_OPTIONS,
} from "../lib/settings";
import type {
  AccentColor,
  AppSettings,
  TrailVisibility,
} from "../types/tracking";

interface SettingsPanelProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onResetSettings: () => void;
}

const ACCENT_LIST = Object.values(ACCENT_PRESETS);

const MIN_STOP_OPTIONS = [
  { value: 60, label: "1 min (60s)" },
  { value: 120, label: "2 min (default)" },
  { value: 180, label: "3 min (180s)" },
  { value: 300, label: "5 min (300s)" },
];

const MIN_TRIP_BREAK_OPTIONS = [
  { value: 180, label: "3 min (180s)" },
  { value: 300, label: "5 min (default)" },
  { value: 600, label: "10 min (600s)" },
  { value: 900, label: "15 min (900s)" },
];

export function SettingsPanel({
  settings,
  onUpdateSettings,
  onResetSettings,
}: SettingsPanelProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex items-center justify-between border-b border-[var(--fleet-border)] p-4">
        <div>
          <h1 className="text-base font-semibold tracking-tight">Settings</h1>
          <p className="text-xs text-[var(--fleet-text-muted)]">
            Theme, colors, map &amp; report rules
          </p>
        </div>
        <button
          type="button"
          onClick={onResetSettings}
          title="Reset to defaults"
          className="inline-flex items-center gap-1 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] px-2.5 py-1 text-[11px] font-medium text-[var(--fleet-text-muted)] transition hover:text-[var(--fleet-text)]"
        >
          <RotateCcw className="h-3 w-3" />
          Reset
        </button>
      </div>

      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        <section className="space-y-2.5">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
            <Palette className="h-3.5 w-3.5" />
            Theme &amp; Accent Color
          </div>

          <div className="grid grid-cols-3 gap-2">
            {THEME_OPTIONS.map((theme) => {
              const active = settings.theme === theme.id;
              return (
                <button
                  key={theme.id}
                  type="button"
                  onClick={() => onUpdateSettings({ theme: theme.id })}
                  className={`rounded-xl border p-2 text-left transition ${
                    active
                      ? "border-[var(--fleet-accent)] bg-[var(--fleet-accent-soft)]"
                      : "border-[var(--fleet-border)] bg-[var(--fleet-bg)] hover:bg-[var(--fleet-surface-alt)]"
                  }`}
                >
                  <div className="text-xs font-semibold">{theme.label}</div>
                  <div className="mt-0.5 text-[10px] text-[var(--fleet-text-muted)]">
                    {theme.description}
                  </div>
                </button>
              );
            })}
          </div>

          <div className="pt-1">
            <div className="mb-2 text-xs font-medium">Accent Color</div>
            <div className="grid grid-cols-3 gap-2">
              {ACCENT_LIST.map((preset) => {
                const active = settings.accent === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({ accent: preset.id as AccentColor })
                    }
                    className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                      active
                        ? "border-[var(--fleet-accent)] bg-[var(--fleet-accent-soft)]"
                        : "border-[var(--fleet-border)] bg-[var(--fleet-bg)] hover:bg-[var(--fleet-surface-alt)]"
                    }`}
                  >
                    <span
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-white"
                      style={{ backgroundColor: preset.hex }}
                    >
                      {active ? <Check className="h-2.5 w-2.5" /> : null}
                    </span>
                    <span className="truncate">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </section>

        <section className="space-y-2.5 border-t border-[var(--fleet-border)] pt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
            <Map className="h-3.5 w-3.5" />
            Map &amp; Live Trails
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-3 py-2">
            <div>
              <div className="text-xs font-medium">Dark OSM Map Style</div>
              <div className="text-[10px] text-[var(--fleet-text-muted)]">
                High-contrast night filter on OSM tiles
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.darkMapTiles}
              onChange={(e) =>
                onUpdateSettings({ darkMapTiles: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--fleet-accent)]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-3 py-2">
            <div>
              <div className="text-xs font-medium">Vehicle Name Labels</div>
              <div className="text-[10px] text-[var(--fleet-text-muted)]">
                Show floating name pills on map markers
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.showMapLabels}
              onChange={(e) =>
                onUpdateSettings({ showMapLabels: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--fleet-accent)]"
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-3 py-2">
            <div>
              <div className="text-xs font-medium">Follow Selected Vehicle</div>
              <div className="text-[10px] text-[var(--fleet-text-muted)]">
                Auto-pan map when selected vehicle moves
              </div>
            </div>
            <input
              type="checkbox"
              checked={settings.followSelected}
              onChange={(e) =>
                onUpdateSettings({ followSelected: e.target.checked })
              }
              className="h-4 w-4 accent-[var(--fleet-accent)]"
            />
          </label>

          <div>
            <div className="mb-1.5 text-xs font-medium">Live Trail Lines</div>
            <div className="grid grid-cols-3 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
              {(
                [
                  { id: "all", label: "All" },
                  { id: "selected", label: "Selected" },
                  { id: "off", label: "Off" },
                ] as Array<{ id: TrailVisibility; label: string }>
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ trailVisibility: opt.id })}
                  className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                    settings.trailVisibility === opt.id
                      ? "bg-[var(--fleet-accent)] text-white"
                      : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="space-y-2.5 border-t border-[var(--fleet-border)] pt-4">
          <div className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-[var(--fleet-text-muted)] uppercase">
            <SlidersHorizontal className="h-3.5 w-3.5" />
            IST Clock &amp; Trip Segmentation
          </div>

          <div>
            <div className="mb-1.5 text-xs font-medium">IST Time Format</div>
            <div className="grid grid-cols-2 gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]">
              <button
                type="button"
                onClick={() => onUpdateSettings({ timeFormat: "12h" })}
                className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                  settings.timeFormat === "12h"
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                }`}
              >
                12-Hour (AM/PM)
              </button>
              <button
                type="button"
                onClick={() => onUpdateSettings({ timeFormat: "24h" })}
                className={`rounded-md px-2 py-1 text-xs font-medium transition ${
                  settings.timeFormat === "24h"
                    ? "bg-[var(--fleet-accent)] text-white"
                    : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
                }`}
              >
                24-Hour
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="settings-min-stop"
              className="mb-1 block text-xs font-medium"
            >
              Minimum Stoppage Threshold
            </label>
            <select
              id="settings-min-stop"
              value={settings.minStopSec}
              onChange={(e) =>
                onUpdateSettings({
                  minStopSec: Number(e.target.value) || DEFAULT_SETTINGS.minStopSec,
                })
              }
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
            >
              {MIN_STOP_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-min-trip-break"
              className="mb-1 block text-xs font-medium"
            >
              New Trip Break Threshold
            </label>
            <select
              id="settings-min-trip-break"
              value={settings.minTripBreakSec}
              onChange={(e) =>
                onUpdateSettings({
                  minTripBreakSec:
                    Number(e.target.value) || DEFAULT_SETTINGS.minTripBreakSec,
                })
              }
              className="w-full rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-bg)] px-2.5 py-1.5 text-xs text-[var(--fleet-text)] focus:outline-none"
            >
              {MIN_TRIP_BREAK_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </section>
      </div>
    </div>
  );
}
