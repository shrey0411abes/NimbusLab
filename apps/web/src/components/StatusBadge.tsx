'use client';

interface StatusBadgeProps {
  value: string;
  size?: 'sm' | 'md';
}

const STYLE_MAP: Record<string, string> = {
  RUNNING: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  ONLINE: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400',
  STOPPED: 'border-slate-600/50 bg-slate-800/70 text-slate-300',
  TERMINATED: 'border-rose-500/30 bg-rose-500/10 text-rose-400',
  MAINTENANCE: 'border-amber-500/30 bg-amber-500/10 text-amber-400',
  BEST_FIT: 'border-sky-500/30 bg-sky-500/10 text-sky-300',
  FIRST_FIT: 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300',
  GLOBAL_ADMIN: 'border-amber-500/40 bg-amber-500/15 text-amber-300',
};

export function StatusBadge({ value, size = 'sm' }: StatusBadgeProps) {
  const style =
    STYLE_MAP[value] ?? 'border-borderSubtle bg-surface2 text-slate-300';
  const padding = size === 'sm' ? 'px-2 py-0.5 text-[11px]' : 'px-2.5 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded border font-mono font-medium tracking-wide ${padding} ${style}`}
    >
      {(value === 'RUNNING' || value === 'ONLINE') && (
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
      )}
      {value}
    </span>
  );
}
