import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Search,
  Trash2,
} from 'lucide-react';
import { ActivityLogEntry, ActivityStatus } from '../types/supabaseMonitor';

interface ActivityLogPanelProps {
  logs: ActivityLogEntry[];
  onClearLogs: () => void;
  compact?: boolean;
}

function formatLogTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('th-TH', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function getTypeLabel(type: ActivityLogEntry['type']): string {
  switch (type) {
    case 'manual_ping':
      return 'Manual Ping';
    case 'auto_ping':
      return 'Auto-Ping';
    case 'backup':
      return 'Export / Import';
    case 'config':
      return 'Config';
  }
}

export const ActivityLogPanel: React.FC<ActivityLogPanelProps> = ({
  logs,
  onClearLogs,
  compact = false,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | ActivityStatus>('all');
  const [query, setQuery] = useState('');

  const filteredLogs = useMemo(() => {
    const q = query.trim().toLowerCase();
    return logs.filter((entry) => {
      if (statusFilter !== 'all' && entry.status !== statusFilter) return false;
      if (!q) return true;
      return (
        entry.projectName.toLowerCase().includes(q) ||
        entry.message.toLowerCase().includes(q) ||
        getTypeLabel(entry.type).toLowerCase().includes(q)
      );
    });
  }, [logs, statusFilter, query]);

  const displayedLogs = compact ? filteredLogs.slice(0, 12) : filteredLogs;

  const renderStatus = (status: ActivityStatus) => {
    switch (status) {
      case 'online':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            Online
          </span>
        );
      case 'warning':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400 whitespace-nowrap">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Setup SQL
          </span>
        );
      case 'error':
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 dark:text-red-400 whitespace-nowrap">
            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
            Error
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
            <Info className="w-3.5 h-3.5 shrink-0" />
            Info
          </span>
        );
    }
  };

  return (
    <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Activity Log
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            ประวัติการกระตุ้น (Keep-Alive), ตรวจสอบโควตา และจัดการการตั้งค่าล่าสุด
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="ค้นหาโปรเจกต์หรือข้อความ..."
              className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 w-48"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(['all', 'online', 'warning', 'error'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusFilter(tab)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  statusFilter === tab
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tab === 'all'
                  ? 'ทั้งหมด'
                  : tab === 'online'
                    ? 'Online'
                    : tab === 'warning'
                      ? 'Warning'
                      : 'Error'}
              </button>
            ))}
          </div>

          {logs.length > 0 && (
            <button
              type="button"
              onClick={onClearLogs}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:border-red-200 dark:hover:border-red-900 transition-colors whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              ล้าง Log
            </button>
          )}
        </div>
      </div>

      {displayedLogs.length === 0 ? (
        <div className="px-5 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
          ยังไม่มีประวัติการทำงานในหมวดหมู่นี้ กด &ldquo;Ping &amp; Check Now&rdquo; เพื่อเริ่มบันทึกข้อมูล
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50/70 dark:bg-slate-950/50">
                <th className="py-2.5 px-4 whitespace-nowrap">เวลา</th>
                <th className="py-2.5 px-4 whitespace-nowrap">โปรเจกต์</th>
                <th className="py-2.5 px-4 whitespace-nowrap">ประเภท</th>
                <th className="py-2.5 px-4 whitespace-nowrap">สถานะ</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">Latency</th>
                <th className="py-2.5 px-4 text-right whitespace-nowrap">DB / Storage</th>
                <th className="py-2.5 px-4">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {displayedLogs.map((entry) => (
                <tr
                  key={entry.id}
                  className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                >
                  <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                    {formatLogTime(entry.timestamp)}
                  </td>
                  <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {entry.projectName}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-400 whitespace-nowrap">
                    {getTypeLabel(entry.type)}
                  </td>
                  <td className="py-2.5 px-4 whitespace-nowrap">{renderStatus(entry.status)}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {entry.latencyMs !== null ? `${entry.latencyMs} ms` : '--'}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {entry.dbUsedMb !== null || entry.storageUsedMb !== null
                      ? `${entry.dbUsedMb !== null ? `${entry.dbUsedMb.toFixed(1)}M` : '--'} / ${
                          entry.storageUsedMb !== null ? `${entry.storageUsedMb.toFixed(1)}M` : '--'
                        }`
                      : '--'}
                  </td>
                  <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 max-w-md truncate" title={entry.message}>
                    {entry.message}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};
