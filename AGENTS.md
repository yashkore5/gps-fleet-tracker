# GPS Fleet Tracker — Engineering Rules

Architecture and implementation rules for the 30-vehicle 2G MQTT GPS Vehicle Tracking monorepo (`backend/` + `frontend/`).

## TypeScript & Code Standards
- Enforce TypeScript `strict: true` in both `backend/tsconfig.json` and `frontend/tsconfig.json`.
- Keep backend and frontend dependencies strictly separated (no Node/Express/Mongoose packages in `frontend/`, no UI packages in `backend/`).

## Geospatial & Data Model Rules
- Store all coordinates as GeoJSON `Point` with `[longitude, latitude]` ordering (`[lng, lat]`).
- Maintain `2dsphere` indexes alongside compound indexes (e.g., `{ vehicleId: 1, deviceTimestamp: -1 }`) on telemetry/location collections.
- Store all timestamps in **UTC** (`Date` / ISO-8601) in MongoDB and backend APIs; convert to **IST (`Asia/Kolkata`)** only at the UI display layer.

## 2G MQTT Ingestion & Real-Time Pipeline
- **Backend-only MQTT:** Only `backend/` connects to the MQTT broker using `MQTT.js` (`mqtt`). Never connect browsers directly to MQTT.
- **Out-of-order 2G safety:** Perform atomic conditional updates on `latestLocations` using `deviceTimestamp: { $lt: incomingTimestamp }` so delayed 2G packets never overwrite newer telemetry.
- **QoS 1 deduplication:** Deduplicate repeated QoS 1 deliveries before persisting telemetry or emitting updates.
- **Browser real-time updates:** Push live fleet telemetry and status changes from backend to browser via `Socket.IO` (`socket.io` / `socket.io-client`).
- **v1 scope:** Do not introduce Redis or Kafka in v1.

## Vehicle Heartbeat Thresholds
Compute connection status from elapsed time since the latest telemetry/heartbeat timestamp:
- **Online:** `< 30s`
- **Delayed:** `30s – 60s`
- **Offline:** `> 60s`

## Mapping & UI
- Use **React Leaflet + OpenStreetMap (OSM)** tiles only. Do not use Google Maps.
