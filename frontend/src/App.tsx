import axios from "axios";
import { useEffect, useState } from "react";
import { MapContainer, TileLayer } from "react-leaflet";

interface HealthResponse {
  ok: boolean;
  service: string;
  timestamp: string;
}

const INDIA_CENTER: [number, number] = [20.5937, 78.9629];
const API_URL = import.meta.env.VITE_API_URL ?? "http://localhost:5000";

function formatIst(utcIso: string): string {
  return new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(utcIso));
}

export default function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    axios
      .get<HealthResponse>(`${API_URL}/api/health`, { timeout: 5000 })
      .then((res) => {
        if (active) {
          setHealth(res.data);
          setError(null);
        }
      })
      .catch(() => {
        if (active) {
          setHealth(null);
          setError("Backend unreachable");
        }
      });

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="flex h-screen flex-col bg-slate-950 text-slate-100">
      <header className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
        <h1 className="text-base font-semibold tracking-tight">
          GPS Fleet Tracker
        </h1>
        <div className="flex items-center gap-2 text-xs">
          {health?.ok ? (
            <span className="rounded-full bg-emerald-950 px-2.5 py-1 text-emerald-300 ring-1 ring-emerald-700">
              API Online · {formatIst(health.timestamp)} IST
            </span>
          ) : (
            <span className="rounded-full bg-amber-950 px-2.5 py-1 text-amber-300 ring-1 ring-amber-700">
              {error ?? "Checking API..."}
            </span>
          )}
        </div>
      </header>

      <main className="flex-1">
        <MapContainer
          center={INDIA_CENTER}
          zoom={5}
          className="h-full w-full"
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
        </MapContainer>
      </main>
    </div>
  );
}
