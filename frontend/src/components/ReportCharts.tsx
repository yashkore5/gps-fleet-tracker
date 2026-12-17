import { useMemo } from "react";
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  formatIstReadableDate,
  formatIstReadableMonth,
  isNonEmptyDailyRow,
  isNonEmptyMonthlyRow,
} from "../lib/fleet";
import type {
  HistoryTrip,
  MultiPeriodAnalyticsResponse,
  MultiPeriodVehicleReport,
} from "../types/tracking";

interface ReportChartsProps {
  report: MultiPeriodAnalyticsResponse;
  vehicles?: MultiPeriodVehicleReport[];
  hideEmptyPeriods: boolean;
  isLight: boolean;
  compact?: boolean;
  dailyTrips?: HistoryTrip[];
}

function shortAxisLabel(text: string, maxLen: number = 14): string {
  return text.length > maxLen ? `${text.slice(0, maxLen - 1)}…` : text;
}

function formatInr(val: number): string {
  return `₹${Math.round(val).toLocaleString("en-IN")}`;
}

function ChartCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="print-avoid-break rounded-xl border border-[var(--fleet-border)] bg-[var(--fleet-bg)] p-3">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="text-xs font-semibold tracking-tight text-[var(--fleet-text)]">
          {title}
        </h3>
        {subtitle ? (
          <span className="text-[10px] text-[var(--fleet-text-muted)]">
            {subtitle}
          </span>
        ) : null}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

export function ReportCharts({
  report,
  vehicles: vehiclesOverride,
  hideEmptyPeriods,
  isLight,
  compact = false,
  dailyTrips,
}: ReportChartsProps) {
  const activeVehicles = vehiclesOverride ?? report.vehicles;

  const axisColor = isLight ? "#475569" : "#94a3b8";
  const gridColor = isLight ? "#e2e8f0" : "#1e293b";
  const tooltipStyle = {
    backgroundColor: isLight ? "#ffffff" : "#0f172a",
    borderColor: isLight ? "#cbd5e1" : "#334155",
    borderRadius: "8px",
    fontSize: "11px",
    color: isLight ? "#0f172a" : "#f1f5f9",
  };

  const vehicleData = useMemo(
    () =>
      activeVehicles.map((v) => {
        const fullLabel = v.vehicleName
          ? `${v.vehicleName} (${v.vehicleNumber})`
          : v.vehicleNumber;
        return {
          shortName: shortAxisLabel(v.vehicleNumber, 12),
          fullLabel,
          distanceKm: Number(v.totals.distanceKm.toFixed(2)),
          fuelCost: Number(v.totals.fuelCost.toFixed(2)),
          maintenanceCost: Number(v.totals.maintenanceCost.toFixed(2)),
          avgKmPerLiter:
            v.totals.avgKmPerLiter !== null && v.totals.avgKmPerLiter > 0
              ? Number(v.totals.avgKmPerLiter.toFixed(2))
              : null,
        };
      }),
    [activeVehicles],
  );

  const efficiencyData = useMemo(
    () => vehicleData.filter((d) => d.avgKmPerLiter !== null),
    [vehicleData],
  );
  const missingEfficiencyCount = vehicleData.length - efficiencyData.length;

  const trendData = useMemo(() => {
    if (report.mode === "range") {
      const byDate = new Map<
        string,
        {
          rawDate: string;
          distanceKm: number;
          spendInr: number;
          hasActivity: boolean;
        }
      >();
      for (const v of activeVehicles) {
        for (const row of v.dailyRows ?? []) {
          const entry = byDate.get(row.date) ?? {
            rawDate: row.date,
            distanceKm: 0,
            spendInr: 0,
            hasActivity: false,
          };
          entry.distanceKm += row.distanceKm;
          entry.spendInr += row.fuelCost + row.maintenanceCost;
          if (isNonEmptyDailyRow(row)) {
            entry.hasActivity = true;
          }
          byDate.set(row.date, entry);
        }
      }
      return Array.from(byDate.values())
        .sort((a, b) => a.rawDate.localeCompare(b.rawDate))
        .filter((d) => !hideEmptyPeriods || d.hasActivity)
        .map((d) => ({
          label: formatIstReadableDate(d.rawDate),
          shortLabel: formatIstReadableDate(d.rawDate).slice(0, 6),
          distanceKm: Number(d.distanceKm.toFixed(2)),
          spendInr: Number(d.spendInr.toFixed(2)),
        }));
    }

    if (report.mode === "monthly") {
      const byMonth = new Map<
        string,
        {
          rawMonth: string;
          distanceKm: number;
          spendInr: number;
          hasActivity: boolean;
        }
      >();
      for (const v of activeVehicles) {
        for (const row of v.monthlyRows ?? []) {
          const entry = byMonth.get(row.month) ?? {
            rawMonth: row.month,
            distanceKm: 0,
            spendInr: 0,
            hasActivity: false,
          };
          entry.distanceKm += row.distanceKm;
          entry.spendInr += row.fuelCost + row.maintenanceCost;
          if (isNonEmptyMonthlyRow(row)) {
            entry.hasActivity = true;
          }
          byMonth.set(row.month, entry);
        }
      }
      return Array.from(byMonth.values())
        .sort((a, b) => a.rawMonth.localeCompare(b.rawMonth))
        .filter((d) => !hideEmptyPeriods || d.hasActivity)
        .map((d) => ({
          label: formatIstReadableMonth(d.rawMonth),
          shortLabel: formatIstReadableMonth(d.rawMonth),
          distanceKm: Number(d.distanceKm.toFixed(2)),
          spendInr: Number(d.spendInr.toFixed(2)),
        }));
    }

    return [];
  }, [activeVehicles, report.mode, hideEmptyPeriods]);

  const compactTripData = useMemo(() => {
    const trips = dailyTrips ?? activeVehicles[0]?.trips ?? [];
    return trips.map((t) => ({
      label: `Trip #${t.tripNumber}`,
      distanceKm: Number(t.distanceKm.toFixed(2)),
      avgSpeedKmh: Number(t.avgSpeedKmh.toFixed(1)),
    }));
  }, [dailyTrips, activeVehicles]);

  if (compact) {
    if (report.mode === "daily") {
      if (compactTripData.length === 0) return null;
      return (
        <ChartCard
          title="Trip Distance & Avg Speed"
          subtitle={`${compactTripData.length} trips`}
        >
          <div className="h-40 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={compactTripData}
                margin={{ top: 6, right: 6, left: -16, bottom: 0 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="label"
                  tick={{ fill: axisColor, fontSize: 10 }}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fill: axisColor, fontSize: 10 }}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fill: axisColor, fontSize: 10 }}
                />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar
                  yAxisId="left"
                  dataKey="distanceKm"
                  name="Distance (km)"
                  fill="#0ea5e9"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="avgSpeedKmh"
                  name="Avg Speed (km/h)"
                  stroke="#10b981"
                  strokeWidth={2}
                  dot={{ r: 3 }}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </ChartCard>
      );
    }

    if (report.mode === "range" || report.mode === "monthly") {
      return (
        <ChartCard
          title={
            report.mode === "range"
              ? "Daily Distance & Spend"
              : "Monthly Distance & Spend"
          }
          subtitle={hideEmptyPeriods ? "Empty skipped" : "All periods"}
        >
          {trendData.length === 0 ? (
            <div className="py-6 text-center text-[11px] text-[var(--fleet-text-muted)]">
              No non-empty periods to chart.
            </div>
          ) : (
            <div className="h-44 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={trendData}
                  margin={{ top: 6, right: 6, left: -14, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelFormatter={(_l, payload) =>
                      payload?.[0]?.payload?.label ?? ""
                    }
                  />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="distanceKm"
                    name="Distance (km)"
                    stroke="#0ea5e9"
                    fill="#0ea5e9"
                    fillOpacity={0.2}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="spendInr"
                    name="Fuel + Maint (₹)"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 2.5 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      );
    }

    return null;
  }

  if (activeVehicles.length === 0) {
    return null;
  }

  const hasCostData = vehicleData.some(
    (d) => d.fuelCost > 0 || d.maintenanceCost > 0,
  );

  return (
    <div className="grid grid-cols-1 gap-2.5 print:grid-cols-2">
      {/* 1. Distance by Vehicle */}
      <ChartCard
        title="Distance by Vehicle (km)"
        subtitle={`${vehicleData.length} vehicles`}
      >
        <div className="h-48 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={vehicleData}
              margin={{ top: 6, right: 8, left: -12, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
              <XAxis
                dataKey="shortName"
                tick={{ fill: axisColor, fontSize: 10 }}
                interval={0}
                angle={vehicleData.length > 5 ? -25 : 0}
                textAnchor={vehicleData.length > 5 ? "end" : "middle"}
                height={vehicleData.length > 5 ? 42 : 24}
              />
              <YAxis tick={{ fill: axisColor, fontSize: 10 }} />
              <Tooltip
                contentStyle={tooltipStyle}
                labelFormatter={(_l, payload) =>
                  payload?.[0]?.payload?.fullLabel ?? ""
                }
                formatter={(val) => [
                  `${Number(val ?? 0).toFixed(2)} km`,
                  "Distance",
                ]}
              />
              <Bar
                dataKey="distanceKm"
                name="Distance (km)"
                fill="#0ea5e9"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </ChartCard>

      {/* 2. Operating Cost Breakdown by Vehicle */}
      <ChartCard
        title="Operating Cost Breakdown (₹)"
        subtitle="Fuel vs. Maintenance"
      >
        {!hasCostData ? (
          <div className="py-8 text-center text-[11px] text-[var(--fleet-text-muted)]">
            No fuel or maintenance spend logged in this period.
          </div>
        ) : (
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={vehicleData}
                margin={{ top: 6, right: 8, left: -8, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="shortName"
                  tick={{ fill: axisColor, fontSize: 10 }}
                  interval={0}
                  angle={vehicleData.length > 5 ? -25 : 0}
                  textAnchor={vehicleData.length > 5 ? "end" : "middle"}
                  height={vehicleData.length > 5 ? 42 : 24}
                />
                <YAxis tick={{ fill: axisColor, fontSize: 10 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(_l, payload) =>
                    payload?.[0]?.payload?.fullLabel ?? ""
                  }
                  formatter={(val, name) => [
                    formatInr(Number(val ?? 0)),
                    String(name ?? ""),
                  ]}
                />
                <Legend wrapperStyle={{ fontSize: "10px" }} />
                <Bar
                  dataKey="fuelCost"
                  name="Fuel Spend (₹)"
                  stackId="spend"
                  fill="#f59e0b"
                  isAnimationActive={false}
                />
                <Bar
                  dataKey="maintenanceCost"
                  name="Maint Spend (₹)"
                  stackId="spend"
                  fill="#8b5cf6"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      {/* 3. Fuel Efficiency Comparison */}
      <ChartCard
        title="Fuel Efficiency (Avg km/L)"
        subtitle={
          missingEfficiencyCount > 0 && efficiencyData.length > 0
            ? `${missingEfficiencyCount} vehicle(s) N/A`
            : undefined
        }
      >
        {efficiencyData.length === 0 ? (
          <div className="py-8 text-center text-[11px] text-[var(--fleet-text-muted)]">
            Fuel mileage N/A — log fuel &amp; GPS distance in this period to
            compare km/L.
          </div>
        ) : (
          <div className="h-48 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={efficiencyData}
                margin={{ top: 6, right: 8, left: -12, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                <XAxis
                  dataKey="shortName"
                  tick={{ fill: axisColor, fontSize: 10 }}
                  interval={0}
                  angle={efficiencyData.length > 5 ? -25 : 0}
                  textAnchor={efficiencyData.length > 5 ? "end" : "middle"}
                  height={efficiencyData.length > 5 ? 42 : 24}
                />
                <YAxis tick={{ fill: axisColor, fontSize: 10 }} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(_l, payload) =>
                    payload?.[0]?.payload?.fullLabel ?? ""
                  }
                  formatter={(val) => [
                    `${Number(val ?? 0).toFixed(2)} km/L`,
                    "Avg Mileage",
                  ]}
                />
                <Bar
                  dataKey="avgKmPerLiter"
                  name="Avg km/L"
                  fill="#10b981"
                  radius={[4, 4, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </ChartCard>

      {/* 4. Time Trend Chart (Range & Monthly) */}
      {report.mode === "range" || report.mode === "monthly" ? (
        <ChartCard
          title={
            report.mode === "range"
              ? "Fleet Daily Trend (Distance & Spend)"
              : "Fleet Monthly Trend (Distance & Spend)"
          }
          subtitle={hideEmptyPeriods ? "Empty periods hidden" : "All periods"}
        >
          {trendData.length === 0 ? (
            <div className="py-8 text-center text-[11px] text-[var(--fleet-text-muted)]">
              No active periods to plot with current filter.
            </div>
          ) : (
            <div className="h-48 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart
                  data={trendData}
                  margin={{ top: 6, right: 8, left: -12, bottom: 8 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke={gridColor} />
                  <XAxis
                    dataKey="shortLabel"
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <YAxis
                    yAxisId="left"
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <YAxis
                    yAxisId="right"
                    orientation="right"
                    tick={{ fill: axisColor, fontSize: 10 }}
                  />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelFormatter={(_l, payload) =>
                      payload?.[0]?.payload?.label ?? ""
                    }
                    formatter={(val, name) => [
                      String(name).includes("₹")
                        ? formatInr(Number(val ?? 0))
                        : `${Number(val ?? 0).toFixed(2)} km`,
                      String(name ?? ""),
                    ]}
                  />
                  <Legend wrapperStyle={{ fontSize: "10px" }} />
                  <Area
                    yAxisId="left"
                    type="monotone"
                    dataKey="distanceKm"
                    name="Distance (km)"
                    stroke="#0ea5e9"
                    fill="#0ea5e9"
                    fillOpacity={0.18}
                    strokeWidth={2}
                    isAnimationActive={false}
                  />
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="spendInr"
                    name="Fuel + Maint (₹)"
                    stroke="#f59e0b"
                    strokeWidth={2}
                    dot={{ r: 3 }}
                    isAnimationActive={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </ChartCard>
      ) : null}
    </div>
  );
}
