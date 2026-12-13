import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  createTrackingSocket,
  fetchLiveFleet,
  renameDevice,
} from "./api/tracking";
import { FleetMap, type FocusTarget } from "./components/FleetMap";
import {
  FleetSidebar,
  type ConnectionState,
} from "./components/FleetSidebar";
import { computeVehicleStatus, mergeLocationUpdate } from "./lib/fleet";
import type { LiveVehicle } from "./types/tracking";

const STATUS_REFRESH_INTERVAL_MS = 5000;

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
  const [vehicles, setVehicles] = useState<LiveVehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(
    null,
  );
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const focusNonceRef = useRef(0);

  const loadFleet = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchLiveFleet();
      const nowMs = Date.now();
      setVehicles(
        data.map((vehicle) => ({
          ...vehicle,
          status: computeVehicleStatus(vehicle.receivedAt, nowMs),
        })),
      );
      setError(null);
    } catch (err) {
      setError(extractErrorMessage(err, "Unable to load live fleet data"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadFleet();
  }, [loadFleet]);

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
      setVehicles((prev) => mergeLocationUpdate(prev, payload));
    });

    return () => {
      socket.disconnect();
    };
  }, []);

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

  const handleSelectFromSidebar = useCallback((vehicleId: string) => {
    setSelectedVehicleId(vehicleId);
    focusNonceRef.current += 1;
    setFocusTarget({ vehicleId, nonce: focusNonceRef.current });
  }, []);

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

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-slate-950 text-slate-100">
      <FleetSidebar
        vehicles={vehicles}
        selectedVehicleId={selectedVehicleId}
        connectionState={connectionState}
        loading={loading}
        error={error}
        onSelectVehicle={handleSelectFromSidebar}
        onRenameDevice={handleRenameDevice}
        onRetryFetch={() => void loadFleet()}
      />
      <FleetMap
        vehicles={vehicles}
        selectedVehicleId={selectedVehicleId}
        focusTarget={focusTarget}
        onSelectVehicle={setSelectedVehicleId}
      />
    </div>
  );
}
