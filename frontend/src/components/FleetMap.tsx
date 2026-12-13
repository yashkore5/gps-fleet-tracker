import { divIcon, latLngBounds, type DivIcon } from "leaflet";
import { useEffect, useRef, useState } from "react";
import {
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from "react-leaflet";
import {
  formatIst,
  hasValidCoordinates,
  updateVehicleTracks,
  type VehicleTrack,
} from "../lib/fleet";
import type { LiveVehicle, VehicleStatus } from "../types/tracking";

const INDIA_CENTER: [number, number] = [20.5937, 78.9629];

const MARKER_COLORS: Record<
  VehicleStatus,
  { stroke: string; fill: string; textClass: string; label: string }
> = {
  online: {
    stroke: "#047857",
    fill: "#10b981",
    textClass: "text-emerald-700",
    label: "Online",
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

interface FleetMapProps {
  vehicles: LiveVehicle[];
  selectedVehicleId: string | null;
  focusTarget: FocusTarget | null;
  onSelectVehicle: (vehicleId: string) => void;
}

function createVehicleIcon(
  status: VehicleStatus,
  bearingDeg: number,
  isSelected: boolean,
): DivIcon {
  const { fill, stroke } = MARKER_COLORS[status];
  const angle = Math.round(bearingDeg);
  const halo = isSelected
    ? `<circle cx="16" cy="16" r="14" fill="${fill}" fill-opacity="0.22" stroke="#ffffff" stroke-width="2" />`
    : "";

  const html = `
    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32" style="display:block;">
      ${halo}
      <g transform="rotate(${angle} 16 16)">
        <path d="M16 4 L24 25 L16 20.5 L8 25 Z" fill="${fill}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" />
        <circle cx="16" cy="16" r="2.2" fill="${stroke}" />
      </g>
    </svg>
  `;

  return divIcon({
    className: "bg-transparent border-0",
    html,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -16],
  });
}

function MapViewportController({
  mappableVehicles,
  focusTarget,
}: {
  mappableVehicles: Array<LiveVehicle & { latitude: number; longitude: number }>;
  focusTarget: FocusTarget | null;
}) {
  const map = useMap();
  const hasFittedInitial = useRef(false);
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

  return null;
}

export function FleetMap({
  vehicles,
  selectedVehicleId,
  focusTarget,
  onSelectVehicle,
}: FleetMapProps) {
  const [tracks, setTracks] = useState<Record<string, VehicleTrack>>(() =>
    updateVehicleTracks({}, vehicles),
  );

  useEffect(() => {
    setTracks((prev) => updateVehicleTracks(prev, vehicles));
  }, [vehicles]);

  const mappableVehicles = vehicles.filter(
    (v): v is LiveVehicle & { latitude: number; longitude: number } =>
      hasValidCoordinates(v),
  );

  return (
    <main className="relative h-full flex-1">
      <MapContainer center={INDIA_CENTER} zoom={5} className="h-full w-full">
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />

        <MapViewportController
          mappableVehicles={mappableVehicles}
          focusTarget={focusTarget}
        />

        {mappableVehicles.map((vehicle) => {
          const track = tracks[vehicle.vehicleId];
          if (!track || track.points.length < 2) {
            return null;
          }
          const isSelected = vehicle.vehicleId === selectedVehicleId;
          const style = MARKER_COLORS[vehicle.status];

          return (
            <Polyline
              key={`trail-${vehicle.vehicleId}`}
              positions={track.points}
              pathOptions={{
                color: style.fill,
                weight: isSelected ? 4 : 2.5,
                opacity: isSelected ? 0.85 : 0.45,
                dashArray: isSelected ? undefined : "6 6",
              }}
            />
          );
        })}

        {mappableVehicles.map((vehicle) => {
          const style = MARKER_COLORS[vehicle.status];
          const isSelected = vehicle.vehicleId === selectedVehicleId;
          const bearing = tracks[vehicle.vehicleId]?.bearing ?? 0;

          return (
            <Marker
              key={vehicle.vehicleId}
              position={[vehicle.latitude, vehicle.longitude]}
              icon={createVehicleIcon(vehicle.status, bearing, isSelected)}
              zIndexOffset={isSelected ? 500 : 0}
              eventHandlers={{
                click: () => onSelectVehicle(vehicle.vehicleId),
              }}
            >
              <Popup>
                <div className="min-w-44 space-y-1 text-xs text-slate-800">
                  <div className="text-sm font-semibold text-slate-950">
                    {vehicle.vehicleNumber}
                  </div>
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
                    {formatIst(vehicle.deviceTimestamp ?? vehicle.receivedAt)}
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
