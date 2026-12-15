import {
  divIcon,
  latLngBounds,
  type DivIcon,
  type Marker as LeafletMarker,
} from "leaflet";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import {
  computeBearingDeg,
  computeCumulativeDistancesKm,
  formatDuration,
  formatIst,
  getVehicleDisplayLabel,
  isValidCoordinate,
} from "../lib/fleet";
import { createLabeledVehicleIcon } from "../lib/mapIcons";
import type {
  HistoryPoint,
  HistoryStop,
  TimeFormat,
  VehicleHistoryResponse,
} from "../types/tracking";
import { PlaybackControls, type PlaybackSpeed } from "./PlaybackControls";

const INDIA_CENTER: [number, number] = [20.5937, 78.9629];
const BASE_STEP_INTERVAL_MS = 500;

export interface StopFocusTarget {
  stopIndex: number;
  nonce: number;
}

interface HistoryMapProps {
  history: VehicleHistoryResponse | null;
  timeFormat: TimeFormat;
  accentHex: string;
  darkMapTiles: boolean;
  showMapLabels: boolean;
  stopFocusTarget: StopFocusTarget | null;
  onSelectStop: (stopIndex: number) => void;
}

function createPinIcon(label: string, bgHex: string): DivIcon {
  return divIcon({
    className: "bg-transparent border-0",
    html: `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bgHex};color:#ffffff;font-size:11px;font-weight:700;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.4);">${label}</div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
    popupAnchor: [0, -14],
  });
}

const START_ICON = createPinIcon("A", "#059669");
const END_ICON = createPinIcon("B", "#e11d48");

function createStopIcon(index: number): DivIcon {
  return createPinIcon(`P${index + 1}`, "#d97706");
}

function getBearingAt(points: HistoryPoint[], index: number): number {
  if (points.length < 2) {
    return 0;
  }
  const current = points[index];
  for (let i = index - 1; i >= 0; i--) {
    const prev = points[i];
    if (
      prev.latitude !== current.latitude ||
      prev.longitude !== current.longitude
    ) {
      return computeBearingDeg(
        prev.latitude,
        prev.longitude,
        current.latitude,
        current.longitude,
      );
    }
  }
  for (let i = index + 1; i < points.length; i++) {
    const next = points[i];
    if (
      next.latitude !== current.latitude ||
      next.longitude !== current.longitude
    ) {
      return computeBearingDeg(
        current.latitude,
        current.longitude,
        next.latitude,
        next.longitude,
      );
    }
  }
  return 0;
}

function HistoryViewportController({
  points,
  stops,
  tripKey,
  stopFocusTarget,
  stopMarkerRefs,
}: {
  points: HistoryPoint[];
  stops: HistoryStop[];
  tripKey: string;
  stopFocusTarget: StopFocusTarget | null;
  stopMarkerRefs: React.MutableRefObject<Record<number, LeafletMarker | null>>;
}) {
  const map = useMap();
  const lastFittedKeyRef = useRef<string>("");

  useEffect(() => {
    if (!tripKey || tripKey === lastFittedKeyRef.current || points.length === 0) {
      return;
    }
    const coords = points.map((p) => [p.latitude, p.longitude] as [number, number]);
    const bounds = latLngBounds(coords);
    map.fitBounds(bounds, { padding: [56, 56], maxZoom: 16 });
    lastFittedKeyRef.current = tripKey;
  }, [map, points, tripKey]);

  useEffect(() => {
    if (!stopFocusTarget) {
      return;
    }
    const stop = stops[stopFocusTarget.stopIndex];
    if (!stop) {
      return;
    }
    map.flyTo(
      [stop.latitude, stop.longitude],
      Math.max(map.getZoom(), 16),
      { duration: 0.55 },
    );
    const marker = stopMarkerRefs.current[stopFocusTarget.stopIndex];
    if (marker) {
      marker.openPopup();
    }
  }, [map, stopFocusTarget, stops, stopMarkerRefs]);

  return null;
}

export function HistoryMap({
  history,
  timeFormat,
  accentHex,
  darkMapTiles,
  showMapLabels,
  stopFocusTarget,
  onSelectStop,
}: HistoryMapProps) {
  const [playbackIndex, setPlaybackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [speedMultiplier, setSpeedMultiplier] = useState<PlaybackSpeed>(1);
  const stopMarkerRefs = useRef<Record<number, LeafletMarker | null>>({});

  const validPoints = useMemo(
    () =>
      (history?.points ?? []).filter((p) =>
        isValidCoordinate(p.latitude, p.longitude),
      ),
    [history],
  );

  const validStops = useMemo(
    () =>
      (history?.stops ?? []).filter((s) =>
        isValidCoordinate(s.latitude, s.longitude),
      ),
    [history],
  );

  const cumulativeDistancesKm = useMemo(
    () => computeCumulativeDistancesKm(validPoints),
    [validPoints],
  );

  const stopIcons = useMemo(
    () => validStops.map((_, idx) => createStopIcon(idx)),
    [validStops],
  );

  const tripKey = history
    ? `${history.vehicle.vehicleId}:${history.range.from}:${history.range.to}:${validPoints.length}`
    : "";

  useEffect(() => {
    setPlaybackIndex(0);
    setIsPlaying(false);
  }, [tripKey]);

  useEffect(() => {
    if (!isPlaying || validPoints.length <= 1) {
      return;
    }
    const intervalMs = Math.max(
      25,
      Math.round(BASE_STEP_INTERVAL_MS / speedMultiplier),
    );
    const timer = window.setInterval(() => {
      setPlaybackIndex((prev) => {
        if (prev >= validPoints.length - 1) {
          setIsPlaying(false);
          return prev;
        }
        const next = prev + 1;
        if (next >= validPoints.length - 1) {
          setIsPlaying(false);
        }
        return next;
      });
    }, intervalMs);

    return () => {
      window.clearInterval(timer);
    };
  }, [isPlaying, speedMultiplier, validPoints.length]);

  const safeIndex =
    validPoints.length > 0
      ? Math.min(playbackIndex, validPoints.length - 1)
      : 0;
  const currentPoint = validPoints[safeIndex] ?? null;
  const currentBearing = currentPoint ? getBearingAt(validPoints, safeIndex) : 0;

  const fullRoutePositions = useMemo(
    () => validPoints.map((p) => [p.latitude, p.longitude] as [number, number]),
    [validPoints],
  );

  const traveledPositions = useMemo(
    () => fullRoutePositions.slice(0, safeIndex + 1),
    [fullRoutePositions, safeIndex],
  );

  const handleTogglePlay = () => {
    if (validPoints.length <= 1) {
      return;
    }
    if (!isPlaying && safeIndex >= validPoints.length - 1) {
      setPlaybackIndex(0);
      setIsPlaying(true);
      return;
    }
    setIsPlaying((prev) => !prev);
  };

  const handleReset = () => {
    setIsPlaying(false);
    setPlaybackIndex(0);
  };

  const handleSeek = (index: number) => {
    setPlaybackIndex(Math.max(0, Math.min(index, validPoints.length - 1)));
  };

  const totalDistanceKm =
    history?.summary.totalDistanceKm ??
    cumulativeDistancesKm[cumulativeDistancesKm.length - 1] ??
    0;

  const vehicleLabels = history
    ? getVehicleDisplayLabel(history.vehicle)
    : { primary: "", secondary: null };

  return (
    <main className="relative h-full flex-1">
      <MapContainer
        center={INDIA_CENTER}
        zoom={5}
        className={`h-full w-full ${darkMapTiles ? "fleet-map-dark-tiles" : ""}`}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <HistoryViewportController
          points={validPoints}
          stops={validStops}
          tripKey={tripKey}
          stopFocusTarget={stopFocusTarget}
          stopMarkerRefs={stopMarkerRefs}
        />

        {fullRoutePositions.length >= 2 ? (
          <Polyline
            key="full-route"
            positions={fullRoutePositions}
            pathOptions={{
              color: darkMapTiles ? "#94a3b8" : "#334155",
              weight: 5,
              opacity: 0.5,
              dashArray: "6 6",
            }}
          />
        ) : null}

        {traveledPositions.length >= 2 ? (
          <Polyline
            key="traveled-route"
            positions={traveledPositions}
            pathOptions={{
              color: accentHex,
              weight: 5,
              opacity: 0.95,
            }}
          />
        ) : null}

        {validPoints.length >= 1 ? (
          <Marker
            position={[validPoints[0].latitude, validPoints[0].longitude]}
            icon={START_ICON}
          >
            <Popup>
              <div className="space-y-1 text-xs text-slate-800">
                <div className="font-semibold text-emerald-700">
                  Trip Start (A)
                </div>
                <div>
                  <span className="font-medium text-slate-600">Time:</span>{" "}
                  {formatIst(validPoints[0].deviceTimestamp, timeFormat)}
                </div>
              </div>
            </Popup>
          </Marker>
        ) : null}

        {validPoints.length >= 2 ? (
          <Marker
            position={[
              validPoints[validPoints.length - 1].latitude,
              validPoints[validPoints.length - 1].longitude,
            ]}
            icon={END_ICON}
          >
            <Popup>
              <div className="space-y-1 text-xs text-slate-800">
                <div className="font-semibold text-rose-700">Trip End (B)</div>
                <div>
                  <span className="font-medium text-slate-600">Time:</span>{" "}
                  {formatIst(
                    validPoints[validPoints.length - 1].deviceTimestamp,
                    timeFormat,
                  )}
                </div>
              </div>
            </Popup>
          </Marker>
        ) : null}

        {validStops.map((stop, idx) => (
          <Marker
            key={`${stop.startTime}-${idx}`}
            ref={(instance) => {
              stopMarkerRefs.current[idx] = instance;
            }}
            position={[stop.latitude, stop.longitude]}
            icon={stopIcons[idx]}
            eventHandlers={{
              click: () => onSelectStop(idx),
            }}
          >
            <Popup>
              <div className="min-w-48 space-y-1 text-xs text-slate-800">
                <div className="text-sm font-semibold text-amber-700">
                  Stop P{idx + 1}
                </div>
                <div>
                  <span className="font-medium text-slate-600">Arrival:</span>{" "}
                  {formatIst(stop.startTime, timeFormat)}
                </div>
                <div>
                  <span className="font-medium text-slate-600">
                    Departure:
                  </span>{" "}
                  {formatIst(stop.endTime, timeFormat)}
                </div>
                <div>
                  <span className="font-medium text-slate-600">
                    Halt Duration:
                  </span>{" "}
                  <span className="font-semibold text-slate-950">
                    {formatDuration(stop.durationSec)}
                  </span>
                </div>
              </div>
            </Popup>
          </Marker>
        ))}

        {currentPoint ? (
          <Marker
            position={[currentPoint.latitude, currentPoint.longitude]}
            icon={createLabeledVehicleIcon({
              primaryLabel: vehicleLabels.primary,
              secondaryLabel: vehicleLabels.secondary,
              fillHex: accentHex,
              strokeHex: "#0f172a",
              bearingDeg: currentBearing,
              isSelected: true,
              showLabel: showMapLabels,
              size: 36,
            })}
            zIndexOffset={1000}
          />
        ) : null}
      </MapContainer>

      <PlaybackControls
        pointsCount={validPoints.length}
        currentIndex={safeIndex}
        isPlaying={isPlaying}
        speedMultiplier={speedMultiplier}
        currentPoint={currentPoint}
        distanceKm={cumulativeDistancesKm[safeIndex] ?? 0}
        totalDistanceKm={totalDistanceKm}
        timeFormat={timeFormat}
        onTogglePlay={handleTogglePlay}
        onReset={handleReset}
        onSeek={handleSeek}
        onSpeedChange={setSpeedMultiplier}
      />
    </main>
  );
}
