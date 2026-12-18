'use client';

interface CapacityMeterProps {
  label: string;
  used: number;
  max: number;
  unit: string;
  physicalLimit?: number;
  accent?: 'cpu' | 'ram';
}

export function CapacityMeter({
  label,
  used,
  max,
  unit,
  physicalLimit,
  accent = 'cpu',
}: CapacityMeterProps) {
  const pct = max > 0 ? Math.min(100, (used / max) * 100) : 0;
  const barColor =
    pct >= 90
      ? 'bg-rose-500'
      : pct >= 75
        ? 'bg-amber-400'
        : accent === 'cpu'
          ? 'bg-sky-400'
          : 'bg-indigo-400';

  const physicalMarkerPct =
    physicalLimit && max > physicalLimit ? (physicalLimit / max) * 100 : null;

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="font-medium text-slate-300">{label}</span>
        <span className="font-mono tabular-nums text-slate-200">
          {used} / {max} {unit}{' '}
          <span className="text-slate-400">({pct.toFixed(1)}%)</span>
        </span>
      </div>
      <div className="relative h-2 w-full overflow-hidden rounded-full bg-surface3">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${pct}%` }}
        />
        {physicalMarkerPct !== null && (
          <div
            title={`Physical core baseline (${physicalLimit} ${unit}) — 1.5x overcommit above this mark`}
            className="absolute inset-y-0 w-0.5 bg-amber-300/70"
            style={{ left: `${physicalMarkerPct}%` }}
          />
        )}
      </div>
    </div>
  );
}
