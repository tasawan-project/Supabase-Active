import React from 'react';
import { Database, HardDrive } from 'lucide-react';

interface UsageProgressBarProps {
  kind: 'database' | 'storage';
  label: string;
  usedMb: number | null;
  quotaMb: number;
  subText?: string | null;
  missingRpc?: boolean;
}

export const UsageProgressBar: React.FC<UsageProgressBarProps> = ({
  kind,
  label,
  usedMb,
  quotaMb,
  subText,
  missingRpc = false,
}) => {
  const safeQuota = quotaMb > 0 ? quotaMb : 1;
  const hasValue = usedMb !== null && Number.isFinite(usedMb);
  const clampedUsed = hasValue ? Math.max(0, usedMb) : 0;
  const remainingMb = hasValue ? Math.max(0, safeQuota - clampedUsed) : null;
  const rawPercent = hasValue ? (clampedUsed / safeQuota) * 100 : 0;
  const displayPercent = Math.min(100, Math.max(0, rawPercent));

  let barColorClass = 'bg-emerald-600 dark:bg-emerald-500';
  let percentTextClass = 'text-slate-700 dark:text-slate-200';

  if (hasValue) {
    if (rawPercent >= 90) {
      barColorClass = 'bg-red-600 dark:bg-red-500';
      percentTextClass = 'text-red-600 dark:text-red-400';
    } else if (rawPercent >= 75) {
      barColorClass = 'bg-amber-600 dark:bg-amber-500';
      percentTextClass = 'text-amber-600 dark:text-amber-400';
    }
  }

  const Icon = kind === 'database' ? Database : HardDrive;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
          <span className="text-sm font-medium text-slate-800 dark:text-slate-200 truncate">
            {label}
          </span>
          {subText && (
            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              · {subText}
            </span>
          )}
        </div>
        <span className={`text-xs font-mono font-semibold tabular-nums shrink-0 ${percentTextClass}`}>
          {hasValue ? `${rawPercent.toFixed(1)}%` : missingRpc ? 'รอติดตั้ง SQL' : '--%'}
        </span>
      </div>

      <div
        className="w-full h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden"
        role="progressbar"
        aria-label={label}
        aria-valuenow={hasValue ? Number(displayPercent.toFixed(1)) : 0}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-out ${
            hasValue ? barColorClass : 'bg-slate-300 dark:bg-slate-700'
          }`}
          style={{ width: `${hasValue ? Math.max(displayPercent, clampedUsed > 0 ? 2 : 0) : 0}%` }}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
        <span>
          ใช้ไป{' '}
          <strong className="font-medium text-slate-800 dark:text-slate-200">
            {hasValue ? `${clampedUsed.toFixed(2)} MB` : '-- MB'}
          </strong>
        </span>
        <span>
          คงเหลือ{' '}
          <strong className="font-medium text-slate-800 dark:text-slate-200">
            {remainingMb !== null ? `${remainingMb.toFixed(2)} MB` : '-- MB'}
          </strong>
        </span>
        <span>
          โควตา{' '}
          <strong className="font-medium text-slate-700 dark:text-slate-300">
            {safeQuota.toLocaleString()} MB
          </strong>
        </span>
      </div>
    </div>
  );
};
