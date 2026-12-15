import { divIcon, latLngBounds, type DivIcon } from "leaflet";
import { useEffect, useMemo, useRef } from "react";
import {
  Circle,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  Tooltip,
  useMap,
  useMapEvents,
} from "react-leaflet";
import {
  formatDuration,
  formatIst,
  getDisplayVehicleStatus,
  getVehicleDisplayLabel,
  hasValidCoordinates,
  isValidCoordinate,
  type VehicleTrack,
} from "../lib/fleet";
import { createLabeledVehicleIcon } from "../lib/mapIcons";
import type {
  DisplayVehicleStatus,
  Geofence,
  GeofenceCategory,
  HistoryPoint,
  HistoryStop,
  LiveVehicle,
  TimeFormat,
  TrailVisibility,
} from "../types/tracking";

const INDIA_CENTER: [number, number] = [20.5937, 78.9629];

const MARKER_COLORS: Record<
  DisplayVehicleStatus,
  { stroke: string; fill: string; textClass: string; label: string }
> = {
  moving: {
    stroke: "#047857",
    fill: "#10b981",
    textClass: "text-emerald-700",
    label: "Moving",
  },
  stopped: {
    stroke: "#0369a1",
    fill: "#0ea5e9",
    textClass: "text-sky-700",
    label: "Stopped",
  },
  delayed: {
    stroke: "#b45309",
    fill: "#f59e0b",
    textClass: "text-amber-700",
    label: "Delayed",
  },
  offline: {
    stroke: "#b91c1c",
    fill: "#ef4444",
    textClass: "text-rose-700",
    label: "Offline",
  },
};

export interface FocusTarget {
  vehicleId: string;
  nonce: number;
}

export interface ZoneFocusTarget {
  latitude: number;
  longitude: number;
  radiusMeters: number;
  nonce: number;
}

export interface SelectedDailyRouteOverlay {
  vehicleId: string;
  points: HistoryPoint[];
  stops: HistoryStop[];
  fitNonce: number;
}

export interface ZonePickerConfig {
  active: boolean;
  latitude: number | null;
  longitude: number | null;
  radiusMeters: number;
  onPickCoordinates: (lat: number, lng: number) => void;
}

const GEOFENCE_COLORS: Record<GeofenceCategory, string> = {
  home: "#10b981",
  customer: "#8b5cf6",
  fuel: "#f59e0b",
  other: "#0ea5e9",
};

function createStopPinIcon(index: number): DivIcon {
  return divIcon({
    className: "bg-transparent border-0",
    html: `<div style="display:flex;align-items:center;justify-content:center;width:24px;height:24px;border-radius:9999px;background:#d97706;color:#ffffff;font-size:10px;font-weight:700;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.4);">P${index + 1}</div>`,
    iconSize: [24, 24],
    iconAnchor: [12, 12],
    popupAnchor: [0, -12],
  });
}

interface FleetMapProps {
  vehicles: LiveVehicle[];
  tracks: Record<string, VehicleTrack>;
  selectedVehicleId: string | null;
  focusTarget: FocusTarget | null;
  geofences?: Geofence[];
  zoneFocusTarget?: ZoneFocusTarget | null;
  zonePicker?: ZonePickerConfig;
  selectedDailyRoute?: SelectedDailyRouteOverlay | null;
  timeFormat: TimeFormat;
  accentHex: string;
  darkMapTiles: boolean;
  showMapLabels: boolean;
  trailVisibility: TrailVisibility;
  followSelected: boolean;
  onSelectVehicle: (vehicleId: string) => void;
}

function MapClickPicker({
  zonePicker,
}: {
  zonePicker?: ZonePickerConfig;
}) {
  useMapEvents({
    click: (e) => {
      if (zonePicker?.active) {
        zonePicker.onPickCoordinates(
          Number(e.latlng.lat.toFixed(6)),
          Number(e.latlng.lng.toFixed(6)),
        );
      }
    },
  });
  return null;
}

function MapViewportController({
  mappableVehicles,
  focusTarget,
  zoneFocusTarget,
  selectedDailyRoute,
  selectedVehicleId,
  followSelected,
}: {
  mappableVehicles: Array<LiveVehicle & { latitude: number; longitude: number }>;
  focusTarget: FocusTarget | null;
  zoneFocusTarget?: ZoneFocusTarget | null;
  selectedDailyRoute?: SelectedDailyRouteOverlay | null;
  selectedVehicleId: string | null;
  followSelected: boolean;
}) {
  const map = useMap();
  const hasFittedInitial = useRef(false);
  const lastRouteNonceRef = useRef(0);
  const vehiclesRef = useRef(mappableVehicles);
  vehiclesRef.current = mappableVehicles;

  useEffect(() => {
    if (hasFittedInitial.current || mappableVehicles.length === 0) {
      return;
    }
    const bounds = latLngBounds(
      mappableVehicles.map((v) => [v.latitude, v.longitude] as [number, number]),
    );
    map.fitBounds(bounds, { padding: [48, 48], maxZoom: 14 });
    hasFittedInitial.current = true;
  }, [map, mappableVehicles]);

  useEffect(() => {
    if (!focusTarget) {
      return;
    }
    const target = vehiclesRef.current.find(
      (v) => v.vehicleId === focusTarget.vehicleId,
    );
    if (!target) {
      return;
    }
    map.flyTo(
      [target.latitude, target.longitude],
      Math.max(map.getZoom(), 15),
      { duration: 0.6 },
    );
  }, [focusTarget, map]);

  useEffect(() => {
    if (!zoneFocusTarget) {
      return;
    }
    const zoom =
      zoneFocusTarget.radiusMeters <= 300
        ? 16
        : zoneFocusTarget.radiusMeters <= 1200
          ? 14
          : 12;
    map.flyTo([zoneFocusTarget.latitude, zoneFocusTarget.longitude], zoom, {
      duration: 0.6,
    });
  }, [zoneFocusTarget, map]);

  useEffect(() => {
    if (
      !selectedDailyRoute ||
      selectedDailyRoute.fitNonce === 0 ||
      selectedDailyRoute.fitNonce === lastRouteNonceRef.current
    ) {
      return;
    }
    const validPts = selectedDailyRoute.points.filter((p) =>
      isValidCoordinate(p.latitude, p.longitude),
    );
    if (validPts.length >= 2) {
      const bounds = latLngBounds(
        validPts.map((p) => [p.latitude, p.longitude] as [number, number]),
      );
      map.fitBounds(bounds, { padding: [52, 52], maxZoom: 15 });
      lastRouteNonceRef.current = selectedDailyRoute.fitNonce;
    } else if (validPts.length === 1) {
      map.flyTo([validPts[0].latitude, validPts[0].longitude], 15, {
        duration: 0.6,
      });
      lastRouteNonceRef.current = selectedDailyRoute.fitNonce;
    }
  }, [selectedDailyRoute, map]);

  useEffect(() => {
    if (!followSelected || !selectedVehicleId) {
      return;
    }
    const target = mappableVehicles.find(
      (v) => v.vehicleId === selectedVehicleId,
    );
    if (!target) {
      return;
    }
    if (!map.getBounds().pad(-0.15).contains([target.latitude, target.longitude])) {
      map.panTo([target.latitude, target.longitude], { animate: true });
    }
  }, [followSelected, selectedVehicleId, mappableVehicles, map]);

  return null;
}

export function FleetMap({
  vehicles,
  tracks,
  selectedVehicleId,
  focusTarget,
  geofences = [],
  zoneFocusTarget = null,
  zonePicker,
  selectedDailyRoute = null,
  timeFormat,
  accentHex,
  darkMapTiles,
  showMapLabels,
  trailVisibility,
  followSelected,
  onSelectVehicle,
}: FleetMapProps) {
  const mappableVehicles = vehicles.filter(
    (v): v is LiveVehicle & { latitude: number; longitude: number } =>
      hasValidCoordinates(v),
  );

  const selectedRoutePositions = useMemo(() => {
    if (!selectedDailyRoute || selectedDailyRoute.vehicleId !== selectedVehicleId) {
      return [];
    }
    return selectedDailyRoute.points
      .filter((p) => isValidCoordinate(p.latitude, p.longitude))
      .map((p) => [p.latitude, p.longitude] as [number, number]);
  }, [selectedDailyRoute, selectedVehicleId]);

  const selectedRouteStops = useMemo(() => {
    if (!selectedDailyRoute || selectedDailyRoute.vehicleId !== selectedVehicleId) {
      return [];
    }
    return selectedDailyRoute.stops.filter((s) =>
      isValidCoordinate(s.latitude, s.longitude),
    );
  }, [selectedDailyRoute, selectedVehicleId]);

  const stopIcons = useMemo(
    () => selectedRouteStops.map((_, idx) => createStopPinIcon(idx)),
    [selectedRouteStops],
  );

  return (
    <main
      className={`relative h-full flex-1 ${
        zonePicker?.active ? "[&_.leaflet-container]:!cursor-crosshair" : ""
      }`}
    >
      {zonePicker?.active ? (
        <div className="pointer-events-none absolute top-3 left-1/2 z-[1000] -translate-x-1/2 rounded-full bg-slate-900/90 px-3.5 py-1.5 text-xs font-medium text-white shadow-lg ring-1 ring-white/20">
          Click anywhere on the map to set zone center coordinates
        </div>
      ) : null}

      <MapContainer
        center={INDIA_CENTER}
        zoom={5}
        className={`h-full w-full ${darkMapTiles ? "fleet-map-dark-tiles" : ""}`}
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapClickPicker zonePicker={zonePicker} />

        <MapViewportController
          mappableVehicles={mappableVehicles}
          focusTarget={focusTarget}
          zoneFocusTarget={zoneFocusTarget}
          selectedDailyRoute={selectedDailyRoute}
          selectedVehicleId={selectedVehicleId}
          followSelected={followSelected}
        />

        {geofences.map((fence) => {
          const color = GEOFENCE_COLORS[fence.category] ?? "#0ea5e9";
          return (
            <Circle
              key={`fence-${fence.id}`}
              center={[fence.latitude, fence.longitude]}
              radius={fence.radiusMeters}
              pathOptions={{
                color,
                fillColor: color,
                fillOpacity: 0.14,
                weight: 2,
              }}
            >
              <Tooltip direction="center" opacity={0.9}>
                <span className="text-[11px] font-semibold">
                  {fence.name} ({fence.insideVehicles.length} inside)
                </span>
              </Tooltip>
              <Popup>
                <div className="min-w-40 space-y-1 text-xs text-slate-800">
                  <div className="text-sm font-semibold text-slate-950">
                    {fence.name}
                  </div>
                  <div className="text-[11px] capitalize text-slate-600">
                    Category: {fence.category} · Radius: {fence.radiusMeters}m
                  </div>
                  <div className="text-[11px] font-medium text-slate-700">
                    Vehicles inside: {fence.insideVehicles.length}
                  </div>
                </div>
              </Popup>
            </Circle>
          );
        })}

        {zonePicker?.active &&
        zonePicker.latitude !== null &&
        zonePicker.longitude !== null &&
        isValidCoordinate(zonePicker.latitude, zonePicker.longitude) ? (
          <Circle
            center={[zonePicker.latitude, zonePicker.longitude]}
            radius={zonePicker.radiusMeters}
            pathOptions={{
              color: accentHex,
              fillColor: accentHex,
              fillOpacity: 0.2,
              weight: 2,
              dashArray: "6 4",
            }}
          />
        ) : null}

        {selectedRoutePositions.length >= 2 ? (
          <Polyline
            key={`daily-route-${selectedDailyRoute?.vehicleId}`}
            positions={selectedRoutePositions}
            pathOptions={{
              color: accentHex,
              weight: 4.5,
              opacity: 0.9,
            }}
          />
        ) : null}

        {selectedRouteStops.map((stop, idx) => (
          <Marker
            key={`daily-stop-${stop.startTime}-${idx}`}
            position={[stop.latitude, stop.longitude]}
            icon={stopIcons[idx]}
          >
            <Popup>
              <div className="min-w-44 space-y-1 text-xs text-slate-800">
                <div className="font-semibold text-amber-700">
                  Stop P{idx + 1}
                </div>
                <div>In: {formatIst(stop.startTime, timeFormat)}</div>
                <div>Out: {formatIst(stop.endTime, timeFormat)}</div>
                <div>Duration: {formatDuration(stop.durationSec)}</div>
              </div>
            </Popup>
          </Marker>
        ))}

        {trailVisibility !== "off" &&
          mappableVehicles.map((vehicle) => {
            const isSelected = vehicle.vehicleId === selectedVehicleId;
            if (trailVisibility === "selected" && !isSelected) {
              return null;
            }
            if (isSelected && selectedRoutePositions.length >= 2) {
              return null;
            }
            const track = tracks[vehicle.vehicleId];
            if (!track || track.points.length < 2) {
              return null;
            }
            const displayStatus = getDisplayVehicleStatus(vehicle);
            const style = MARKER_COLORS[displayStatus];

            return (
              <Polyline
                key={`trail-${vehicle.vehicleId}`}
                positions={track.points}
                pathOptions={{
                  color: isSelected ? accentHex : style.fill,
                  weight: isSelected ? 4.5 : 2.5,
                  opacity: isSelected ? 0.9 : 0.45,
                  dashArray: isSelected ? undefined : "6 6",
                }}
              />
            );
          })}

        {mappableVehicles.map((vehicle) => {
          const displayStatus = getDisplayVehicleStatus(vehicle);
          const style = MARKER_COLORS[displayStatus];
          const isSelected = vehicle.vehicleId === selectedVehicleId;
          const bearing = tracks[vehicle.vehicleId]?.bearing ?? 0;
          const { primary, secondary } = getVehicleDisplayLabel(vehicle);

          return (
            <Marker
              key={vehicle.vehicleId}
              position={[vehicle.latitude, vehicle.longitude]}
              icon={createLabeledVehicleIcon({
                primaryLabel: primary,
                secondaryLabel: secondary,
                fillHex: style.fill,
                strokeHex: style.stroke,
                bearingDeg: bearing,
                isSelected,
                showLabel: showMapLabels,
                size: 32,
              })}
              zIndexOffset={isSelected ? 500 : 0}
              eventHandlers={{
                click: () => onSelectVehicle(vehicle.vehicleId),
              }}
            >
              <Popup>
                <div className="min-w-44 space-y-1 text-xs text-slate-800">
                  <div className="text-sm font-semibold text-slate-950">
                    {primary}
                  </div>
                  {secondary ? (
                    <div className="text-[11px] font-medium text-slate-500">
                      Vehicle: {secondary}
                    </div>
                  ) : null}
                  <div>
                    <span className="font-medium text-slate-600">
                      Controller:
                    </span>{" "}
                    {vehicle.deviceName ?? vehicle.deviceId ?? "Unassigned"}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Speed:</span>{" "}
                    {vehicle.speed !== null
                      ? `${Math.round(vehicle.speed)} km/h`
                      : "N/A"}
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">Status:</span>{" "}
                    <span className={`font-semibold ${style.textClass}`}>
                      {style.label}
                    </span>
                  </div>
                  <div>
                    <span className="font-medium text-slate-600">
                      Last Update:
                    </span>{" "}
                    {formatIst(
                      vehicle.deviceTimestamp ?? vehicle.receivedAt,
                      timeFormat,
                    )}
                  </div>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
    </main>
  );
}
