import { divIcon, type DivIcon } from "leaflet";
import { escapeHtml } from "./fleet";

export interface LabeledVehicleIconOptions {
  primaryLabel: string;
  secondaryLabel?: string | null;
  fillHex: string;
  strokeHex: string;
  bearingDeg: number;
  isSelected?: boolean;
  showLabel?: boolean;
  size?: 32 | 36;
}

export function createLabeledVehicleIcon({
  primaryLabel,
  secondaryLabel,
  fillHex,
  strokeHex,
  bearingDeg,
  isSelected = false,
  showLabel = true,
  size = 32,
}: LabeledVehicleIconOptions): DivIcon {
  const half = size / 2;
  const angle = Math.round(bearingDeg);
  const halo = isSelected
    ? `<circle cx="${half}" cy="${half}" r="${half - 2}" fill="${fillHex}" fill-opacity="0.24" stroke="#ffffff" stroke-width="2" />`
    : "";

  const arrowPath =
    size === 36
      ? `<path d="M18 5 L27 28 L18 23 L9 28 Z" fill="${fillHex}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" />`
      : `<path d="M16 4 L24 25 L16 20.5 L8 25 Z" fill="${fillHex}" stroke="#ffffff" stroke-width="2" stroke-linejoin="round" />`;

  const secondaryHtml =
    secondaryLabel && secondaryLabel !== primaryLabel
      ? `<span style="color:#94a3b8;font-weight:500;">· ${escapeHtml(secondaryLabel)}</span>`
      : "";

  const labelHtml = showLabel
    ? `<div style="position:absolute;left:50%;top:${size + 3}px;transform:translateX(-50%);pointer-events:none;white-space:nowrap;display:inline-flex;align-items:center;gap:4px;padding:2px 7px;border-radius:9999px;background:${isSelected ? "#0f172a" : "rgba(15,23,42,0.88)"};color:#f8fafc;border:1px solid ${isSelected ? fillHex : "rgba(148,163,184,0.45)"};box-shadow:0 2px 6px rgba(0,0,0,0.35);font-family:system-ui,-apple-system,sans-serif;font-size:10px;line-height:1.25;font-weight:600;letter-spacing:0.01em;">
        <span style="width:6px;height:6px;border-radius:9999px;background:${fillHex};flex-shrink:0;"></span>
        <span>${escapeHtml(primaryLabel)}</span>
        ${secondaryHtml}
      </div>`
    : "";

  const html = `
    <div style="position:relative;width:${size}px;height:${size}px;overflow:visible;">
      <svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" style="display:block;">
        ${halo}
        <g transform="rotate(${angle} ${half} ${half})">
          ${arrowPath}
          <circle cx="${half}" cy="${half}" r="${size === 36 ? 2.5 : 2.2}" fill="${strokeHex}" />
        </g>
      </svg>
      ${labelHtml}
    </div>
  `;

  return divIcon({
    className: "bg-transparent border-0",
    html,
    iconSize: [size, size],
    iconAnchor: [half, half],
    popupAnchor: [0, -half],
  });
}
