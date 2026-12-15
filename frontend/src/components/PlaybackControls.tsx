import { Pause, Play, RotateCcw } from "lucide-react";
import { formatIstTime } from "../lib/fleet";
import type { HistoryPoint, TimeFormat } from "../types/tracking";

export type PlaybackSpeed = 1 | 2 | 5 | 10 | 20;

const PLAYBACK_SPEEDS: readonly PlaybackSpeed[] = [1, 2, 5, 10, 20];

interface PlaybackControlsProps {
  pointsCount: number;
  currentIndex: number;
  isPlaying: boolean;
  speedMultiplier: PlaybackSpeed;
  currentPoint: HistoryPoint | null;
  distanceKm: number;
  totalDistanceKm: number;
  timeFormat: TimeFormat;
  onTogglePlay: () => void;
  onReset: () => void;
  onSeek: (index: number) => void;
  onSpeedChange: (speed: PlaybackSpeed) => void;
}

export function PlaybackControls({
  pointsCount,
  currentIndex,
  isPlaying,
  speedMultiplier,
  currentPoint,
  distanceKm,
  totalDistanceKm,
  timeFormat,
  onTogglePlay,
  onReset,
  onSeek,
  onSpeedChange,
}: PlaybackControlsProps) {
  if (pointsCount === 0 || !currentPoint) {
    return null;
  }

  const maxIndex = Math.max(0, pointsCount - 1);

  return (
    <div className="pointer-events-auto absolute right-4 bottom-4 left-4 z-[1000] mx-auto max-w-3xl rounded-2xl border border-[var(--fleet-border)] bg-[var(--fleet-surface)]/95 px-4 py-3 text-[var(--fleet-text)] shadow-2xl backdrop-blur-md">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? "Pause playback" : "Play route"}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--fleet-accent)] text-white transition hover:bg-[var(--fleet-accent-hover)]"
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" />
            ) : (
              <Play className="h-4 w-4 translate-x-0.5" />
            )}
          </button>
          <button
            type="button"
            onClick={onReset}
            aria-label="Reset playback"
            title="Reset to start"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-[var(--fleet-border)] bg-[var(--fleet-surface-alt)] text-[var(--fleet-text)] transition hover:opacity-90"
          >
            <RotateCcw className="h-3.5 w-3.5" />
          </button>
        </div>

        <input
          type="range"
          min={0}
          max={maxIndex}
          value={currentIndex}
          onChange={(e) => onSeek(Number(e.target.value))}
          disabled={maxIndex === 0}
          aria-label="Route playback timeline"
          className="h-1.5 min-w-32 flex-1 cursor-pointer accent-[var(--fleet-accent)] disabled:cursor-default"
        />

        <div
          role="group"
          aria-label="Playback speed"
          className="flex items-center gap-1 rounded-lg bg-[var(--fleet-bg)] p-1 ring-1 ring-[var(--fleet-border)]"
        >
          {PLAYBACK_SPEEDS.map((speed) => (
            <button
              key={speed}
              type="button"
              onClick={() => onSpeedChange(speed)}
              className={`rounded-md px-2 py-0.5 text-[11px] font-semibold transition ${
                speedMultiplier === speed
                  ? "bg-[var(--fleet-accent)] text-white"
                  : "text-[var(--fleet-text-muted)] hover:text-[var(--fleet-text)]"
              }`}
            >
              {speed}x
            </button>
          ))}
        </div>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-[var(--fleet-border)] pt-2 text-xs text-[var(--fleet-text-muted)]">
        <div className="flex items-center gap-4">
          <span>
            <span>Time:</span>{" "}
            <span className="font-mono font-medium text-[var(--fleet-text)]">
              {formatIstTime(currentPoint.deviceTimestamp, timeFormat)} IST
            </span>
          </span>
          <span>
            <span>Speed:</span>{" "}
            <span className="font-semibold text-[var(--fleet-accent)]">
              {Math.round(currentPoint.speed)} km/h
            </span>
          </span>
          <span>
            <span>Distance:</span>{" "}
            <span className="font-semibold text-emerald-400">
              {distanceKm.toFixed(2)}
            </span>
            <span> / {totalDistanceKm.toFixed(2)} km</span>
          </span>
        </div>
        <span className="text-[11px]">
          Point {currentIndex + 1} / {pointsCount}
        </span>
      </div>
    </div>
  );
}
