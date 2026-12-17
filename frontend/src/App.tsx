import axios from "axios";
import { Bell, Clock, Navigation } from "lucide-react";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import toast, { Toaster } from "react-hot-toast";
import {
  createTrackingSocket,
  fetchAlerts,
  fetchGeofences,
  fetchLiveFleet,
  fetchVehicleHistory,
  renameDevice,
} from "./api/tracking";
import {
  FleetMap,
  type FocusTarget,
  type SelectedDailyRouteOverlay,
  type ZoneFocusTarget,
} from "./components/FleetMap";
import {
  FleetSidebar,
  type ConnectionState,
  type SidebarSection,
} from "./components/FleetSidebar";
import { HistoryMap, type StopFocusTarget } from "./components/HistoryMap";
import { HistoryPanel } from "./components/HistoryPanel";
import { ManageFleetPanel } from "./components/ManageFleetPanel";
import { OperationsPanel } from "./components/OperationsPanel";
import { ReportsPanel } from "./components/ReportsPanel";
import { SettingsPanel } from "./components/SettingsPanel";
import { TripsPanel } from "./components/TripsPanel";
import { VehicleDailyPanel } from "./components/VehicleDailyPanel";
import { ZonesPanel } from "./components/ZonesPanel";
import {
  computeVehicleStatus,
  getIstDateString,
  istDateTimeToIso,
  mergeLocationUpdate,
  seedVehicleTrackFromHistory,
  updateVehicleTracks,
  type VehicleTrack,
} from "./lib/fleet";
import {
  ACCENT_PRESETS,
  DEFAULT_SETTINGS,
  THEME_OPTIONS,
  loadSettings,
  saveSettings,
} from "./lib/settings";
import type {
  AlertItem,
  AppSettings,
  Geofence,
  LiveVehicle,
  TimeFormat,
  VehicleHistoryResponse,
} from "./types/tracking";

const STATUS_REFRESH_INTERVAL_MS = 5000;
const LIVE_TRAIL_MAX_POINTS = 5000;

function extractErrorMessage(err: unknown, fallback: string): string {
  if (axios.isAxiosError(err)) {
    const apiError = (err.response?.data as { error?: unknown } | undefined)
      ?.error;
    if (typeof apiError === "string" && apiError.trim()) {
      return apiError;
    }
  }
  return err instanceof Error ? err.message : fallback;
}

export default function App() {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [section, setSection] = useState<SidebarSection>("vehicles");

  const [vehicles, setVehicles] = useState<LiveVehicle[]>([]);
  const [tracks, setTracks] = useState<Record<string, VehicleTrack>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");

  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null,
  );
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const focusNonceRef = useRef(0);

  // Per-vehicle daily report state (drives VehicleDailyPanel + full-day live trail seeding)
  const [dailyDate, setDailyDate] = useState<string>(() => getIstDateString(0));
  const [dailyReport, setDailyReport] =
    useState<VehicleHistoryResponse | null>(null);
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyError, setDailyError] = useState<string | null>(null);
  const dailyRequestSeqRef = useRef(0);
  const routeFitNonceRef = useRef(0);
  const [routeFitNonce, setRouteFitNonce] = useState(0);
  const pendingRouteFitRef = useRef<{ vehicleId: string; date: string } | null>(
    null,
  );

  // History & Playback tab state
  const [historyVehicleId, setHistoryVehicleId] = useState<string>("");
  const [historyDate, setHistoryDate] = useState<string>(() =>
    getIstDateString(0),
  );
  const [historyFromTime, setHistoryFromTime] = useState<string>("");
  const [historyToTime, setHistoryToTime] = useState<string>("");
  const [historyData, setHistoryData] =
    useState<VehicleHistoryResponse | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [selectedStopIndex, setSelectedStopIndex] = useState<number | null>(
    null,
  );
  const [stopFocusTarget, setStopFocusTarget] =
    useState<StopFocusTarget | null>(null);
  const stopFocusNonceRef = useRef(0);

  // Geofences & Alerts state
  const [geofences, setGeofences] = useState<Geofence[]>([]);
  const [totalFleetCount, setTotalFleetCount] = useState(0);
  const [alerts, setAlerts] = useState<AlertItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [zoneFocusTarget, setZoneFocusTarget] =
    useState<ZoneFocusTarget | null>(null);
  const zoneFocusNonceRef = useRef(0);
  const [pickCoordsActive, setPickCoordsActive] = useState(false);
  const [pickedCoords, setPickedCoords] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [draftRadiusMeters, setDraftRadiusMeters] = useState(300);

  const vehiclesRef = useRef(vehicles);
  vehiclesRef.current = vehicles;

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const resetSettings = useCallback(() => {
    setSettings(DEFAULT_SETTINGS);
    saveSettings(DEFAULT_SETTINGS);
  }, []);

  const handleTimeFormatChange = useCallback(
    (next: TimeFormat) => {
      updateSettings({ timeFormat: next });
    },
    [updateSettings],
  );

  const loadFleet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchLiveFleet();
      const nowMs = Date.now();
      const normalized = data.map((vehicle) => ({
        ...vehicle,
        status: computeVehicleStatus(vehicle.receivedAt, nowMs),
      }));
      setVehicles(normalized);
      setTracks((prev) => updateVehicleTracks(prev, normalized));
      setSelectedVehicleId((prevId) =>
        prevId && normalized.some((v) => v.vehicleId === prevId) ? prevId : null,
      );
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to load live fleet data"));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshGeofences = useCallback(async () => {
    try {
      const data = await fetchGeofences();
      setGeofences(data.geofences);
      setTotalFleetCount(data.totalVehicles);
    } catch {
      // Non-fatal background fetch; zones panel handles explicit actions.
    }
  }, []);

  const refreshAlerts = useCallback(async () => {
    try {
      const data = await fetchAlerts({ limit: 100 });
      setAlerts(data.alerts);
      setUnreadCount(data.unreadCount);
    } catch {
      // Non-fatal background fetch.
    }
  }, []);

  useEffect(() => {
    void loadFleet();
    void refreshGeofences();
    void refreshAlerts();
  }, [loadFleet, refreshGeofences, refreshAlerts]);

  useEffect(() => {
    if (section === "zones") {
      void refreshGeofences();
      void refreshAlerts();
    } else if (pickCoordsActive) {
      setPickCoordsActive(false);
    }
  }, [section, pickCoordsActive, refreshGeofences, refreshAlerts]);

  useEffect(() => {
    const socket = createTrackingSocket();

    socket.on("connect", () => {
      setConnectionState("connected");
    });

    socket.on("disconnect", () => {
      setConnectionState("disconnected");
    });

    socket.on("connect_error", () => {
      setConnectionState("disconnected");
    });

    socket.on("location:update", (payload) => {
      setVehicles((prev) => {
        const next = mergeLocationUpdate(prev, payload);
        const updatedVehicle = next.find(
          (v) => v.vehicleId === payload.vehicleId,
        );
        if (updatedVehicle) {
          setTracks((prevTracks) =>
            updateVehicleTracks(prevTracks, [updatedVehicle]),
          );
        }
        return next;
      });
    });

    socket.on("alert:new", (alert) => {
      setAlerts((prev) => [alert, ...prev.filter((a) => a.id !== alert.id)].slice(0, 100));
      setUnreadCount((c) => c + 1);
      void refreshGeofences();
      toast(alert.message, {
        icon: alert.type === "zone_enter" ? "📍" : "🚚",
        duration: 4500,
      });
    });

    return () => {
      socket.disconnect();
    };
  }, [refreshGeofences]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const nowMs = Date.now();
      setVehicles((prev) => {
        let changed = false;
        const next = prev.map((vehicle) => {
          const nextStatus = computeVehicleStatus(vehicle.receivedAt, nowMs);
          if (nextStatus === vehicle.status) {
            return vehicle;
          }
          changed = true;
          return { ...vehicle, status: nextStatus };
        });
        return changed ? next : prev;
      });
    }, STATUS_REFRESH_INTERVAL_MS);

    return () => {
      window.clearInterval(timer);
    };
  }, []);

  const loadDailyReport = useCallback(
    async (vehicleId: string, date: string) => {
      const seq = ++dailyRequestSeqRef.current;
      setDailyLoading(true);
      setDailyError(null);

      try {
        const report = await fetchVehicleHistory(vehicleId, {
          date,
          minStopSec: settings.minStopSec,
          minTripBreakSec: settings.minTripBreakSec,
          maxPoints: LIVE_TRAIL_MAX_POINTS,
        });
        if (seq !== dailyRequestSeqRef.current) {
          return;
        }
        setDailyReport(report);

        const pending = pendingRouteFitRef.current;
        if (pending && pending.vehicleId === vehicleId && pending.date === date) {
          pendingRouteFitRef.current = null;
          routeFitNonceRef.current += 1;
          setRouteFitNonce(routeFitNonceRef.current);
        }

        // Seed today's persisted points as the Live Map base trail and preserve newer live coordinates.
        if (date === getIstDateString(0)) {
          const liveVehicle = vehiclesRef.current.find(
            (v) => v.vehicleId === vehicleId,
          );
          setTracks((prev) => ({
            ...prev,
            [vehicleId]: seedVehicleTrackFromHistory(
              prev[vehicleId],
              report.points,
              liveVehicle,
            ),
          }));
        }
      } catch (err) {
        if (seq !== dailyRequestSeqRef.current) {
          return;
        }
        setDailyError(
          extractErrorMessage(err, "Failed to load daily vehicle report"),
        );
        setDailyReport(null);
      } finally {
        if (seq === dailyRequestSeqRef.current) {
          setDailyLoading(false);
        }
      }
    },
    [settings.minStopSec, settings.minTripBreakSec],
  );

  useEffect(() => {
    if (!selectedVehicleId || !dailyDate) {
      setDailyReport(null);
      setDailyError(null);
      return;
    }
    void loadDailyReport(selectedVehicleId, dailyDate);
  }, [selectedVehicleId, dailyDate, loadDailyReport]);

  const handleSelectVehicle = useCallback((vehicleId: string, fly: boolean) => {
    setSelectedVehicleId(vehicleId);
    if (fly) {
      focusNonceRef.current += 1;
      setFocusTarget({ vehicleId, nonce: focusNonceRef.current });
    }
  }, []);

  useEffect(() => {
    if (vehicles.length === 0) {
      return;
    }
    setHistoryVehicleId((prev) => {
      if (prev && vehicles.some((v) => v.vehicleId === prev)) {
        return prev;
      }
      if (
        selectedVehicleId &&
        vehicles.some((v) => v.vehicleId === selectedVehicleId)
      ) {
        return selectedVehicleId;
      }
      return vehicles[0].vehicleId;
    });
  }, [vehicles, selectedVehicleId]);

  const handleLoadTrip = useCallback(async () => {
    if (!historyVehicleId || !historyDate) {
      return;
    }

    const hasFrom = historyFromTime.trim().length > 0;
    const hasTo = historyToTime.trim().length > 0;
    if (hasFrom && hasTo && historyFromTime > historyToTime) {
      setHistoryError("From time must be earlier than or equal to To time.");
      return;
    }

    setHistoryLoading(true);
    setHistoryError(null);
    setSelectedStopIndex(null);

    try {
      const data = await fetchVehicleHistory(
        historyVehicleId,
        hasFrom || hasTo
          ? {
              from: istDateTimeToIso(
                historyDate,
                hasFrom ? historyFromTime : "00:00",
                "00",
              ),
              to: istDateTimeToIso(
                historyDate,
                hasTo ? historyToTime : "23:59",
                "59",
              ),
              minStopSec: settings.minStopSec,
              minTripBreakSec: settings.minTripBreakSec,
              maxPoints: LIVE_TRAIL_MAX_POINTS,
            }
          : {
              date: historyDate,
              minStopSec: settings.minStopSec,
              minTripBreakSec: settings.minTripBreakSec,
              maxPoints: LIVE_TRAIL_MAX_POINTS,
            },
      );
      setHistoryData(data);
    } catch (err) {
      setHistoryError(
        extractErrorMessage(err, "Failed to load vehicle history"),
      );
      setHistoryData(null);
    } finally {
      setHistoryLoading(false);
    }
  }, [
    historyVehicleId,
    historyDate,
    historyFromTime,
    historyToTime,
    settings.minStopSec,
    settings.minTripBreakSec,
  ]);

  const handlePlayDayRoute = useCallback(() => {
    if (!selectedVehicleId || !dailyReport) {
      return;
    }
    setHistoryVehicleId(selectedVehicleId);
    setHistoryDate(dailyDate);
    setHistoryFromTime("");
    setHistoryToTime("");
    setHistoryData(dailyReport);
    setHistoryError(null);
    setSelectedStopIndex(null);
    setSection("history");
  }, [selectedVehicleId, dailyDate, dailyReport]);

  const handleSelectStop = useCallback((stopIndex: number) => {
    setSelectedStopIndex(stopIndex);
    stopFocusNonceRef.current += 1;
    setStopFocusTarget({ stopIndex, nonce: stopFocusNonceRef.current });
  }, []);

  const handleViewVehicleRouteFromReport = useCallback(
    (vehicleId: string, date: string) => {
      pendingRouteFitRef.current = { vehicleId, date };
      setSection("vehicles");
      if (selectedVehicleId === vehicleId && dailyDate === date) {
        void loadDailyReport(vehicleId, date);
      } else {
        setDailyDate(date);
        handleSelectVehicle(vehicleId, true);
      }
    },
    [selectedVehicleId, dailyDate, loadDailyReport, handleSelectVehicle],
  );

  const handleLocateStopFromReport = useCallback(
    async (vehicleId: string, date: string, stopIndex: number) => {
      setHistoryVehicleId(vehicleId);
      setHistoryDate(date);
      setHistoryFromTime("");
      setHistoryToTime("");
      setHistoryLoading(true);
      setHistoryError(null);
      setSection("history");

      try {
        const data = await fetchVehicleHistory(vehicleId, {
          date,
          minStopSec: settings.minStopSec,
          minTripBreakSec: settings.minTripBreakSec,
          maxPoints: LIVE_TRAIL_MAX_POINTS,
        });
        setHistoryData(data);
        handleSelectStop(stopIndex);
      } catch (err) {
        setHistoryError(
          extractErrorMessage(err, "Failed to load vehicle route for stop"),
        );
      } finally {
        setHistoryLoading(false);
      }
    },
    [settings.minStopSec, settings.minTripBreakSec, handleSelectStop],
  );

  const handleRenameDevice = useCallback(
    async (deviceId: string, deviceName: string) => {
      try {
        const updated = await renameDevice(deviceId, deviceName);
        setVehicles((prev) =>
          prev.map((v) =>
            v.deviceId === updated.deviceId
              ? { ...v, deviceName: updated.deviceName }
              : v,
          ),
        );
      } catch (err) {
        throw new Error(
          extractErrorMessage(err, "Failed to rename controller"),
        );
      }
    },
    [],
  );

  const selectedVehicle = useMemo(
    () => vehicles.find((v) => v.vehicleId === selectedVehicleId) ?? null,
    [vehicles, selectedVehicleId],
  );

  const selectedDailyRoute = useMemo<SelectedDailyRouteOverlay | null>(() => {
    if (!selectedVehicleId || !dailyReport || dailyReport.vehicle.vehicleId !== selectedVehicleId) {
      return null;
    }
    if (dailyReport.points.length === 0 && dailyReport.stops.length === 0) {
      return null;
    }
    return {
      vehicleId: selectedVehicleId,
      points: dailyReport.points,
      stops: dailyReport.stops,
      fitNonce: routeFitNonce,
    };
  }, [selectedVehicleId, dailyReport, routeFitNonce]);

  const accentPreset = ACCENT_PRESETS[settings.accent];
  const isLight =
    THEME_OPTIONS.find((t) => t.id === settings.theme)?.isLight ?? false;

  const rootStyle = {
    "--fleet-accent": accentPreset.hex,
    "--fleet-accent-hover": accentPreset.hoverHex,
    "--fleet-accent-soft": accentPreset.softBg,
    "--fleet-accent-ring": accentPreset.ringHex,
  } as CSSProperties;

  return (
    <div
      data-theme={settings.theme}
      style={rootStyle}
      className="print-app-shell flex h-screen w-screen flex-col overflow-hidden bg-[var(--fleet-bg)] text-[var(--fleet-text)]"
    >
      <Toaster
        position="top-right"
        toastOptions={{
          style: {
            background: "var(--fleet-surface)",
            color: "var(--fleet-text)",
            border: "1px solid var(--fleet-border)",
            fontSize: "12px",
          },
        }}
      />

      <header className="print:hidden flex h-12 shrink-0 items-center justify-between border-b border-[var(--fleet-border)] bg-[var(--fleet-surface)] px-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--fleet-accent-soft)] text-[var(--fleet-accent)] ring-1 ring-[var(--fleet-accent-ring)]">
            <Navigation className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold tracking-tight">
            GPS Fleet Tracker
          </span>
          <span className="hidden text-xs text-[var(--fleet-text-muted)] sm:inline">
            2G Telemetry &amp; Fleet Operations
          </span>
        </div>

        <div className="flex items-center gap-2.5">
          {unreadCount > 0 ? (
            <button
              type="button"
              onClick={() => setSection("zones")}
              className="inline-flex items-center gap-1 rounded-full bg-rose-500/15 px-2.5 py-1 text-[11px] font-semibold text-rose-400 ring-1 ring-rose-500/30 transition hover:bg-rose-500/25"
            >
              <Bell className="h-3 w-3" />
              {unreadCount} Alert{unreadCount > 1 ? "s" : ""}
            </button>
          ) : null}

          <span className="hidden items-center gap-1 text-[11px] text-[var(--fleet-text-muted)] sm:inline-flex">
            <Clock className="h-3.5 w-3.5" />
            IST
          </span>
          <div
            role="group"
            aria-label="Time format"
            className="inline-flex rounded-lg bg-[var(--fleet-bg)] p-0.5 ring-1 ring-[var(--fleet-border)]"
          >
            <button
              type="button"
              onClick={() => handleTimeFormatChange("12h")}
              aria-pressed={settings.timeFormat === "12h"}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                settings.timeFormat === "12h"
                  ? "bg-[var(--fleet-accent)] text-white"
                  : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              }`}
            >
              12h
            </button>
            <button
              type="button"
              onClick={() => handleTimeFormatChange("24h")}
              aria-pressed={settings.timeFormat === "24h"}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                settings.timeFormat === "24h"
                  ? "bg-[var(--fleet-accent)] text-white"
                  : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              }`}
            >
              24h
            </button>
          </div>
        </div>
      </header>

      <div className="print-main-row flex min-h-0 flex-1 overflow-hidden">
        <FleetSidebar
          section={section}
          onSectionChange={setSection}
          vehicles={vehicles}
          selectedVehicleId={selectedVehicleId}
          connectionState={connectionState}
          loading={loading}
          error={error}
          isLight={isLight}
          unreadAlertsCount={unreadCount}
          onSelectVehicle={(id) => handleSelectVehicle(id, true)}
          onRenameDevice={handleRenameDevice}
          onRetryFetch={() => void loadFleet()}
          dailyPanelContent={
            selectedVehicle ? (
              <VehicleDailyPanel
                vehicle={selectedVehicle}
                date={dailyDate}
                onDateChange={setDailyDate}
                report={dailyReport}
                loading={dailyLoading}
                error={dailyError}
                timeFormat={settings.timeFormat}
                isLight={isLight}
                geofences={geofences}
                minStopSec={settings.minStopSec}
                minTripBreakSec={settings.minTripBreakSec}
                onRefresh={() =>
                  void loadDailyReport(selectedVehicle.vehicleId, dailyDate)
                }
                onPlayDayRoute={handlePlayDayRoute}
                onClose={() => setSelectedVehicleId(null)}
              />
            ) : null
          }
          historyContent={
            <HistoryPanel
              vehicles={vehicles}
              selectedVehicleId={historyVehicleId}
              onSelectVehicleId={setHistoryVehicleId}
              date={historyDate}
              onDateChange={setHistoryDate}
              fromTime={historyFromTime}
              onFromTimeChange={setHistoryFromTime}
              toTime={historyToTime}
              onToTimeChange={setHistoryToTime}
              onLoadTrip={() => void handleLoadTrip()}
              loading={historyLoading}
              error={historyError}
              history={historyData}
              timeFormat={settings.timeFormat}
              selectedStopIndex={selectedStopIndex}
              onSelectStop={handleSelectStop}
            />
          }
          reportsContent={
            <ReportsPanel
              vehicles={vehicles}
              date={dailyDate}
              onDateChange={setDailyDate}
              minStopSec={settings.minStopSec}
              minTripBreakSec={settings.minTripBreakSec}
              timeFormat={settings.timeFormat}
              isLight={isLight}
              geofences={geofences}
              onViewVehicleRoute={handleViewVehicleRouteFromReport}
              onLocateStop={(vId, dt, stopIdx) =>
                void handleLocateStopFromReport(vId, dt, stopIdx)
              }
            />
          }
          zonesContent={
            <ZonesPanel
              geofences={geofences}
              totalVehicles={totalFleetCount || vehicles.length}
              alerts={alerts}
              unreadCount={unreadCount}
              timeFormat={settings.timeFormat}
              isLight={isLight}
              pickCoordsActive={pickCoordsActive}
              pickedCoords={pickedCoords}
              draftRadiusMeters={draftRadiusMeters}
              onDraftRadiusChange={setDraftRadiusMeters}
              onTogglePickCoords={setPickCoordsActive}
              onClearPickedCoords={() => setPickedCoords(null)}
              onFocusZone={(fence) => {
                zoneFocusNonceRef.current += 1;
                setZoneFocusTarget({
                  latitude: fence.latitude,
                  longitude: fence.longitude,
                  radiusMeters: fence.radiusMeters,
                  nonce: zoneFocusNonceRef.current,
                });
              }}
              onFocusVehicle={(vId) => {
                setSection("vehicles");
                handleSelectVehicle(vId, true);
              }}
              onRefreshZones={refreshGeofences}
              onRefreshAlerts={refreshAlerts}
            />
          }
          tripsContent={
            <TripsPanel
              vehicles={vehicles}
              geofences={geofences}
              timeFormat={settings.timeFormat}
              isLight={isLight}
            />
          }
          operationsContent={
            <OperationsPanel
              vehicles={vehicles}
              timeFormat={settings.timeFormat}
              isLight={isLight}
            />
          }
          manageContent={
            <ManageFleetPanel
              isLight={isLight}
              onFleetChanged={async () => {
                await Promise.all([loadFleet(), refreshGeofences()]);
              }}
            />
          }
          settingsContent={
            <SettingsPanel
              settings={settings}
              onUpdateSettings={updateSettings}
              onResetSettings={resetSettings}
            />
          }
        />

        <div className="flex h-full min-w-0 flex-1 print:hidden">
          {section === "history" ? (
            <HistoryMap
              history={historyData}
              timeFormat={settings.timeFormat}
              accentHex={accentPreset.hex}
              darkMapTiles={settings.darkMapTiles}
              showMapLabels={settings.showMapLabels}
              stopFocusTarget={stopFocusTarget}
              onSelectStop={handleSelectStop}
            />
          ) : (
            <FleetMap
              vehicles={vehicles}
              tracks={tracks}
              selectedVehicleId={selectedVehicleId}
              focusTarget={focusTarget}
              geofences={geofences}
              zoneFocusTarget={zoneFocusTarget}
              zonePicker={{
                active: pickCoordsActive,
                latitude: pickedCoords?.latitude ?? null,
                longitude: pickedCoords?.longitude ?? null,
                radiusMeters: draftRadiusMeters,
                onPickCoordinates: (latitude, longitude) => {
                  setPickedCoords({ latitude, longitude });
                  setPickCoordsActive(false);
                },
              }}
              selectedDailyRoute={selectedDailyRoute}
              timeFormat={settings.timeFormat}
              accentHex={accentPreset.hex}
              darkMapTiles={settings.darkMapTiles}
              showMapLabels={settings.showMapLabels}
              trailVisibility={settings.trailVisibility}
              followSelected={settings.followSelected}
              onSelectVehicle={(id) => handleSelectVehicle(id, false)}
            />
          )}
        </div>
      </div>
    </div>
  );
}
