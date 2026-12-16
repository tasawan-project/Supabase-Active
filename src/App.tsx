import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Database,
  Download,
  HardDrive,
  LayoutGrid,
  Loader2,
  Menu,
  Moon,
  Plus,
  RefreshCw,
  ScrollText,
  Search,
  Sun,
  Terminal,
  Timer,
  Upload,
  X,
} from 'lucide-react';
import { ActivityLogPanel } from './components/ActivityLogPanel';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { ProjectCard } from './components/ProjectCard';
import { ProjectFormModal } from './components/ProjectFormModal';
import { SetupGuideModal } from './components/SetupGuideModal';
import { SupaPulseLogo } from './components/SupaPulseLogo';
import { pingAndCheckProject } from './services/supabaseChecker';
import {
  ActivityLogEntry,
  AutoPingIntervalMinutes,
  SupabaseProject,
  SupabaseProjectFormValues,
} from './types/supabaseMonitor';
import {
  buildExportBundle,
  createProjectRecord,
  generateId,
  loadActivityLogs,
  loadProjects,
  loadSettings,
  normalizeSupabaseUrl,
  parseImportedProjects,
  saveActivityLogs,
  saveProjects,
  saveSettings,
} from './utils/storage';

type ActiveView = 'dashboard' | 'logs';
type StatusFilter = 'all' | 'online' | 'error' | 'idle';

function formatCountdown(secondsLeft: number): string {
  const safe = Math.max(0, Math.floor(secondsLeft));
  const days = Math.floor(safe / 86400);
  const hrs = Math.floor((safe % 86400) / 3600);
  const mins = Math.floor((safe % 3600) / 60);
  const secs = safe % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  if (days > 0) {
    return `${days} วัน ${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }
  return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`;
}

export default function App() {
  const [projects, setProjects] = useState<SupabaseProject[]>(() => loadProjects());
  const [logs, setLogs] = useState<ActivityLogEntry[]>(() => loadActivityLogs());
  const [settings, setSettings] = useState(() => loadSettings());

  const [activeView, setActiveView] = useState<ActiveView>('dashboard');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<SupabaseProject | null>(null);
  const [setupGuideOpen, setSetupGuideOpen] = useState(false);

  const [isCheckingAll, setIsCheckingAll] = useState(false);
  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const [secondsUntilNextPing, setSecondsUntilNextPing] = useState<number>(() => {
    if (settings.autoPingMinutes <= 0) return 0;
    if (settings.nextAutoPingAt && settings.nextAutoPingAt > Date.now()) {
      return Math.ceil((settings.nextAutoPingAt - Date.now()) / 1000);
    }
    return settings.autoPingMinutes * 60;
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const projectsRef = useRef<SupabaseProject[]>(projects);
  projectsRef.current = projects;
  const nextAutoPingAtRef = useRef<number | null>(settings.nextAutoPingAt ?? null);
  nextAutoPingAtRef.current = settings.nextAutoPingAt ?? null;

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (settings.theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveSettings(settings);
  }, [settings]);

  // Persist projects and logs
  useEffect(() => {
    saveProjects(projects);
  }, [projects]);

  useEffect(() => {
    saveActivityLogs(logs);
  }, [logs]);

  const showToast = useCallback((type: 'success' | 'error', text: string) => {
    setBannerMessage({ type, text });
  }, []);

  useEffect(() => {
    if (!bannerMessage) return;
    const timer = window.setTimeout(() => setBannerMessage(null), 5000);
    return () => window.clearTimeout(timer);
  }, [bannerMessage]);

  const appendLog = useCallback((entry: Omit<ActivityLogEntry, 'id' | 'timestamp'>) => {
    const newEntry: ActivityLogEntry = {
      ...entry,
      id: generateId(),
      timestamp: new Date().toISOString(),
    };
    setLogs((prev) => [newEntry, ...prev].slice(0, 120));
  }, []);

  const handlePingSingle = useCallback(
    async (projectId: string, source: 'manual_ping' | 'auto_ping' = 'manual_ping') => {
      const target = projectsRef.current.find((p) => p.id === projectId);
      if (!target) return;

      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? {
                ...p,
                metrics: {
                  ...p.metrics,
                  status: 'checking',
                  errorMessage: null,
                },
              }
            : p
        )
      );

      const nextMetrics = await pingAndCheckProject(target);

      setProjects((prev) =>
        prev.map((p) => (p.id === projectId ? { ...p, metrics: nextMetrics } : p))
      );

      const logStatus =
        nextMetrics.status === 'error'
          ? 'error'
          : nextMetrics.missingRpcFunction || nextMetrics.missingStorageRpcFunction
            ? 'warning'
            : 'online';

      const summaryParts: string[] = [];
      if (nextMetrics.authOnline) {
        summaryParts.push(`JWKS OK (${nextMetrics.latencyMs ?? 0}ms)`);
      }
      if (nextMetrics.dbUsedMb !== null) {
        summaryParts.push(`DB ${nextMetrics.dbUsedMb.toFixed(2)} MB`);
      } else if (nextMetrics.missingRpcFunction) {
        summaryParts.push('ยังไม่ได้ติดตั้ง RPC get_db_size_mb()');
      }
      if (nextMetrics.storageUsedMb !== null) {
        summaryParts.push(
          `Storage ${nextMetrics.storageUsedMb.toFixed(2)} MB (${nextMetrics.bucketCount ?? 0} Buckets)`
        );
      }
      if (nextMetrics.missingStorageRpcFunction) {
        summaryParts.push('ยังไม่ได้ติดตั้ง RPC get_storage_usage()');
      }
      if (nextMetrics.errorMessage) {
        summaryParts.push(nextMetrics.errorMessage);
      }

      appendLog({
        projectId: target.id,
        projectName: target.name,
        type: source,
        status: logStatus,
        latencyMs: nextMetrics.latencyMs,
        dbUsedMb: nextMetrics.dbUsedMb,
        storageUsedMb: nextMetrics.storageUsedMb,
        message: summaryParts.join(' · ') || 'ตรวจสอบเสร็จสิ้น',
      });
    },
    [appendLog]
  );

  const handlePingAll = useCallback(
    async (source: 'manual_ping' | 'auto_ping' = 'manual_ping') => {
      const currentList = projectsRef.current;
      if (currentList.length === 0) return;

      setIsCheckingAll(true);
      try {
        await Promise.all(currentList.map((project) => handlePingSingle(project.id, source)));
      } finally {
        setIsCheckingAll(false);
        if (settings.autoPingMinutes > 0) {
          const nextAt = Date.now() + settings.autoPingMinutes * 60 * 1000;
          nextAutoPingAtRef.current = nextAt;
          setSettings((prev) => ({ ...prev, nextAutoPingAt: nextAt }));
          setSecondsUntilNextPing(settings.autoPingMinutes * 60);
        }
      }
    },
    [handlePingSingle, settings.autoPingMinutes]
  );

  // Auto-Ping Countdown Timer (wall-clock persisted across reloads & background tabs)
  useEffect(() => {
    if (settings.autoPingMinutes <= 0) {
      nextAutoPingAtRef.current = null;
      setSecondsUntilNextPing(0);
      return;
    }

    const targetAt =
      settings.nextAutoPingAt && settings.nextAutoPingAt > 0
        ? settings.nextAutoPingAt
        : Date.now() + settings.autoPingMinutes * 60 * 1000;
    nextAutoPingAtRef.current = targetAt;
    setSecondsUntilNextPing(Math.max(0, Math.ceil((targetAt - Date.now()) / 1000)));
  }, [settings.autoPingMinutes, settings.nextAutoPingAt]);

  useEffect(() => {
    if (settings.autoPingMinutes <= 0 || projects.length === 0) return;

    const tick = () => {
      const targetAt =
        nextAutoPingAtRef.current && nextAutoPingAtRef.current > 0
          ? nextAutoPingAtRef.current
          : Date.now() + settings.autoPingMinutes * 60 * 1000;
      const remaining = Math.ceil((targetAt - Date.now()) / 1000);

      if (remaining <= 0) {
        const nextAt = Date.now() + settings.autoPingMinutes * 60 * 1000;
        nextAutoPingAtRef.current = nextAt;
        setSettings((prev) => ({ ...prev, nextAutoPingAt: nextAt }));
        setSecondsUntilNextPing(settings.autoPingMinutes * 60);
        void handlePingAll('auto_ping');
      } else {
        setSecondsUntilNextPing(remaining);
      }
    };

    tick();
    const intervalId = window.setInterval(tick, 1000);

    return () => window.clearInterval(intervalId);
  }, [settings.autoPingMinutes, projects.length, handlePingAll]);

  // CRUD handlers
  const handleOpenAddModal = () => {
    setEditingProject(null);
    setFormModalOpen(true);
  };

  const handleOpenEditModal = (project: SupabaseProject) => {
    setEditingProject(project);
    setFormModalOpen(true);
  };

  const handleSubmitProjectForm = (values: SupabaseProjectFormValues) => {
    if (editingProject) {
      const updatedUrl = normalizeSupabaseUrl(values.supabaseUrl);
      setProjects((prev) =>
        prev.map((p) =>
          p.id === editingProject.id
            ? {
                ...p,
                name: values.name,
                supabaseUrl: updatedUrl,
                publishableKey: values.publishableKey,
                secretKey: values.secretKey,
                jwksUrl: values.jwksUrl,
                dbQuotaMb: values.dbQuotaMb,
                storageQuotaMb: values.storageQuotaMb,
                updatedAt: new Date().toISOString(),
              }
            : p
        )
      );
      appendLog({
        projectId: editingProject.id,
        projectName: values.name,
        type: 'config',
        status: 'info',
        latencyMs: null,
        dbUsedMb: null,
        storageUsedMb: null,
        message: 'อัปเดตการตั้งค่าโปรเจกต์เรียบร้อยแล้ว',
      });
      showToast('success', `บันทึกการแก้ไข "${values.name}" เรียบร้อย`);
    } else {
      const created = createProjectRecord(values);
      setProjects((prev) => [created, ...prev]);
      appendLog({
        projectId: created.id,
        projectName: created.name,
        type: 'config',
        status: 'info',
        latencyMs: null,
        dbUsedMb: null,
        storageUsedMb: null,
        message: 'เพิ่มโปรเจกต์ใหม่เข้าสู่รายการตรวจสอบ',
      });
      showToast('success', `เพิ่มโปรเจกต์ "${created.name}" เรียบร้อย`);
    }
    setFormModalOpen(false);
    setEditingProject(null);
  };

  const handleDeleteProject = (projectId: string) => {
    const target = projects.find((p) => p.id === projectId);
    setProjects((prev) => prev.filter((p) => p.id !== projectId));
    if (target) {
      appendLog({
        projectId: target.id,
        projectName: target.name,
        type: 'config',
        status: 'info',
        latencyMs: null,
        dbUsedMb: null,
        storageUsedMb: null,
        message: 'ลบโปรเจกต์ออกจากระบบตรวจสอบ',
      });
      showToast('success', `ลบโปรเจกต์ "${target.name}" แล้ว`);
    }
  };

  // Export & Import JSON
  const handleExportJson = () => {
    if (projects.length === 0) {
      showToast('error', 'ยังไม่มีโปรเจกต์สำหรับ Export');
      return;
    }
    const bundle = buildExportBundle(projects);
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.download = `supapulse-projects-${dateStamp}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    appendLog({
      projectId: null,
      projectName: 'All Projects',
      type: 'backup',
      status: 'info',
      latencyMs: null,
      dbUsedMb: null,
      storageUsedMb: null,
      message: `Export การตั้งค่าทั้งหมด ${projects.length} โปรเจกต์เป็นไฟล์ JSON`,
    });
    showToast('success', `Export ข้อมูล ${projects.length} โปรเจกต์สำเร็จ`);
  };

  const handleImportFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const content = await file.text();
      const imported = parseImportedProjects(content);

      setProjects((prev) => {
        const existingByUrl = new Map(prev.map((p) => [p.supabaseUrl, p]));
        const nextList = [...prev];

        for (const item of imported) {
          const match = existingByUrl.get(item.supabaseUrl);
          if (match) {
            const idx = nextList.findIndex((p) => p.id === match.id);
            if (idx !== -1) {
              nextList[idx] = {
                ...item,
                id: match.id,
                metrics: match.metrics,
              };
            }
          } else {
            nextList.unshift(item);
          }
        }
        return nextList;
      });

      appendLog({
        projectId: null,
        projectName: 'Backup Import',
        type: 'backup',
        status: 'info',
        latencyMs: null,
        dbUsedMb: null,
        storageUsedMb: null,
        message: `Import ข้อมูลโปรเจกต์จำนวน ${imported.length} รายการจากไฟล์ ${file.name}`,
      });
      showToast('success', `นำเข้าโปรเจกต์ ${imported.length} รายการสำเร็จ`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'ไม่สามารถอ่านไฟล์ JSON ได้';
      showToast('error', msg);
    }
  };

  // Aggregated Metrics
  const summary = useMemo(() => {
    let onlineCount = 0;
    let errorCount = 0;
    let totalDbUsed = 0;
    let totalDbQuota = 0;
    let totalStorageUsed = 0;
    let totalStorageQuota = 0;
    let latencySum = 0;
    let latencyCount = 0;

    for (const p of projects) {
      totalDbQuota += p.dbQuotaMb;
      totalStorageQuota += p.storageQuotaMb;
      if (p.metrics.status === 'online') onlineCount += 1;
      if (p.metrics.status === 'error') errorCount += 1;
      if (p.metrics.dbUsedMb !== null) totalDbUsed += p.metrics.dbUsedMb;
      if (p.metrics.storageUsedMb !== null) totalStorageUsed += p.metrics.storageUsedMb;
      if (p.metrics.latencyMs !== null) {
        latencySum += p.metrics.latencyMs;
        latencyCount += 1;
      }
    }

    return {
      total: projects.length,
      onlineCount,
      errorCount,
      totalDbUsed,
      totalDbQuota,
      totalStorageUsed,
      totalStorageQuota,
      avgLatencyMs: latencyCount > 0 ? Math.round(latencySum / latencyCount) : null,
    };
  }, [projects]);

  const missingRpcProjects = useMemo(
    () =>
      projects.filter(
        (p) => p.metrics.missingRpcFunction || p.metrics.missingStorageRpcFunction
      ),
    [projects]
  );

  const filteredProjects = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return projects.filter((p) => {
      if (statusFilter !== 'all' && p.metrics.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.supabaseUrl.toLowerCase().includes(q)
      );
    });
  }, [projects, statusFilter, searchQuery]);

  const sidebarContent = (
    <div className="flex flex-col h-full justify-between p-4">
      <div className="space-y-6">
        {/* Brand Wordmark */}
        <div className="flex items-center justify-between px-2 pt-1">
          <div className="flex items-center gap-2.5">
            <SupaPulseLogo className="w-8 h-8 shrink-0" />
            <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap">
              SupaPulse
            </span>
          </div>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            aria-label="ปิดเมนู"
            className="lg:hidden p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Links */}
        <nav className="space-y-1" aria-label="เมนูหลัก">
          <button
            type="button"
            onClick={() => {
              setActiveView('dashboard');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              activeView === 'dashboard'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
              <LayoutGrid className="w-4 h-4 shrink-0" />
              Dashboard
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {projects.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveView('logs');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
              activeView === 'logs'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
              <ScrollText className="w-4 h-4 shrink-0" />
              Activity Log
            </span>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {logs.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              setSetupGuideOpen(true);
              setMobileMenuOpen(false);
            }}
            className="w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100 transition-colors cursor-pointer"
          >
            <span className="inline-flex items-center gap-2.5 whitespace-nowrap">
              <Terminal className="w-4 h-4 shrink-0" />
              SQL Setup Guide
            </span>
            {missingRpcProjects.length > 0 && (
              <span className="text-xs font-mono font-semibold text-amber-600 dark:text-amber-400">
                {missingRpcProjects.length}
              </span>
            )}
          </button>
        </nav>

        {/* Backup & Restore */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
          <p className="px-3 text-xs font-semibold text-slate-500 dark:text-slate-400">
            สำรองและกู้คืนข้อมูล
          </p>
          <button
            type="button"
            onClick={handleExportJson}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-4 h-4 shrink-0" />
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-4 h-4 shrink-0" />
            Import JSON
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleImportFileChange}
            className="hidden"
          />
        </div>
      </div>

      {/* Bottom Theme Toggle & LocalStorage Note */}
      <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
        <button
          type="button"
          onClick={() =>
            setSettings((prev) => ({
              ...prev,
              theme: prev.theme === 'dark' ? 'light' : 'dark',
            }))
          }
          className="w-full flex items-center justify-between px-3 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <span className="inline-flex items-center gap-2">
            {settings.theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4 text-slate-500" />
            )}
            {settings.theme === 'dark' ? 'โหมดสว่าง' : 'โหมดมืด'}
          </span>
          <span className="text-xs text-slate-400 font-mono">
            {settings.theme === 'dark' ? 'Dark' : 'Light'}
          </span>
        </button>

        <p className="px-2 text-[11px] leading-relaxed text-slate-400 dark:text-slate-500">
          ข้อมูลการตั้งค่าทั้งหมดจัดเก็บแบบ LocalStorage บนเบราว์เซอร์ของคุณโดยตรง
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full z-50">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on left + 1-2 primary actions on right */}
        <header className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 lg:px-8 py-3.5">
          <div className="max-w-[1360px] mx-auto flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                aria-label="เปิดเมนู"
                className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Menu className="w-5 h-5" />
              </button>
              <SupaPulseLogo className="w-7 h-7 shrink-0 lg:hidden" />
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                  Supabase Monitor
                </span>
                <span className="text-slate-300 dark:text-slate-700 hidden sm:inline">/</span>
                <h1 className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {activeView === 'dashboard' ? 'Multi-Project Overview' : 'Activity Log'}
                </h1>
              </div>
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <PWAInstallButton />
              {projects.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handlePingAll('manual_ping')}
                  disabled={isCheckingAll}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs sm:text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isCheckingAll ? (
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                  ) : (
                    <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  )}
                  <span className="hidden sm:inline">Ping &amp; Check All</span>
                  <span className="sm:hidden">Ping All</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenAddModal}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs sm:text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                เพิ่มโปรเจกต์
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6">
          <div className="max-w-[1360px] mx-auto space-y-6">
            {/* Feedback Toast Banner */}
            {bannerMessage && (
              <div
                className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl border text-sm ${
                  bannerMessage.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                    : 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {bannerMessage.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{bannerMessage.text}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBannerMessage(null)}
                  className="p-1 rounded hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer"
                  aria-label="ปิดการแจ้งเตือน"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {/* Missing SQL Setup Guide Alert Banner */}
            {missingRpcProjects.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/70">
                <div className="flex items-start sm:items-center gap-3">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5 sm:mt-0" />
                  <div className="text-sm text-amber-950 dark:text-amber-100">
                    <span className="font-semibold">
                      พบ {missingRpcProjects.length} โปรเจกต์ที่ยังไม่ได้ติดตั้งฟังก์ชัน SQL (
                      <code className="font-mono">get_db_size_mb()</code> /{' '}
                      <code className="font-mono">get_storage_usage()</code>)
                    </span>{' '}
                    <span className="text-amber-800 dark:text-amber-200">
                      ({missingRpcProjects.map((p) => p.name).join(', ')})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSetupGuideOpen(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-amber-600 hover:bg-amber-700 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Terminal className="w-3.5 h-3.5" />
                  เปิด Setup Guide &amp; คัดลอก SQL
                </button>
              </div>
            )}

            {activeView === 'dashboard' ? (
              <>
                {/* 4-Column KPI Summary Strip */}
                <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800">
                  <div className="p-5 space-y-1">
                    <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                      โปรเจกต์ทั้งหมด
                    </p>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {summary.total}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                        {summary.onlineCount} Online
                      </span>
                      {' · '}
                      <span
                        className={
                          summary.errorCount > 0
                            ? 'text-red-600 dark:text-red-400 font-medium'
                            : ''
                        }
                      >
                        {summary.errorCount} Error
                      </span>
                    </p>
                  </div>

                  <div className="p-5 space-y-1">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Database ใช้ไปรวม
                      </p>
                      <Database className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    </div>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {summary.totalDbUsed.toFixed(1)}{' '}
                      <span className="text-sm font-normal text-slate-500">MB</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      จากโควตารวม {summary.totalDbQuota.toLocaleString()} MB
                    </p>
                  </div>

                  <div className="p-5 space-y-1">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Storage ใช้ไปรวม
                      </p>
                      <HardDrive className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    </div>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {summary.totalStorageUsed.toFixed(1)}{' '}
                      <span className="text-sm font-normal text-slate-500">MB</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      จากโควตารวม {summary.totalStorageQuota.toLocaleString()} MB
                    </p>
                  </div>

                  <div className="p-5 space-y-1">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        ค่าเฉลี่ย JWKS Latency
                      </p>
                      <Timer className="w-4 h-4 text-slate-400" aria-hidden="true" />
                    </div>
                    <p className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {summary.avgLatencyMs !== null ? summary.avgLatencyMs : '--'}{' '}
                      <span className="text-sm font-normal text-slate-500">ms</span>
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      {settings.autoPingMinutes > 0 && projects.length > 0
                        ? `Auto-Ping ถัดไปใน ${formatCountdown(secondsUntilNextPing)}`
                        : 'Auto-Ping ปิดอยู่'}
                    </p>
                  </div>
                </section>

                {/* Workspace Toolbar: Filters + Search + Auto-Ping Timer */}
                <section className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3">
                  <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                      {(
                        [
                          { id: 'all', label: 'ทั้งหมด' },
                          { id: 'online', label: 'Online' },
                          { id: 'error', label: 'Error' },
                          { id: 'idle', label: 'รอตรวจสอบ' },
                        ] as const
                      ).map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setStatusFilter(tab.id)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                            statusFilter === tab.id
                              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="ค้นหาชื่อหรือ URL..."
                        className="pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 w-52"
                      />
                    </div>
                  </div>

                  {/* Auto-Ping Timer Control */}
                  <div className="flex flex-wrap items-center gap-2.5">
                    <label
                      htmlFor="auto-ping-select"
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 whitespace-nowrap"
                    >
                      <Timer className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      Auto-Ping Timer:
                    </label>
                    <select
                      id="auto-ping-select"
                      value={settings.autoPingMinutes}
                      onChange={(e) => {
                        const nextMinutes = Number(e.target.value) as AutoPingIntervalMinutes;
                        const nextAt =
                          nextMinutes > 0 ? Date.now() + nextMinutes * 60 * 1000 : null;
                        nextAutoPingAtRef.current = nextAt;
                        setSettings((prev) => ({
                          ...prev,
                          autoPingMinutes: nextMinutes,
                          nextAutoPingAt: nextAt,
                        }));
                      }}
                      className="px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/30 cursor-pointer"
                    >
                      <option value={0}>ปิดใช้งาน</option>
                      <option value={15}>ทุก 15 นาที</option>
                      <option value={30}>ทุก 30 นาที</option>
                      <option value={60}>ทุก 1 ชั่วโมง (แนะนำ)</option>
                      <option value={360}>ทุก 6 ชั่วโมง</option>
                      <option value={1440}>ทุก 24 ชั่วโมง</option>
                      <option value={4320}>3 วัน 1 ครั้ง</option>
                      <option value={10080}>สัปดาห์ละครั้ง</option>
                    </select>
                    {settings.autoPingMinutes > 0 && projects.length > 0 && (
                      <span className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium whitespace-nowrap">
                        {formatCountdown(secondsUntilNextPing)}
                      </span>
                    )}
                  </div>
                </section>

                {/* Project Cards Grid or Empty State */}
                {projects.length === 0 ? (
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center max-w-2xl mx-auto my-6 space-y-5">
                    <div className="w-12 h-12 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                      <Database className="w-6 h-6" />
                    </div>
                    <div className="space-y-2">
                      <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
                        เริ่มต้นตรวจสอบโปรเจกต์ Supabase ของคุณ
                      </h2>
                      <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-lg mx-auto">
                        เพิ่มโปรเจกต์เพื่อกระตุ้น Auth Service (JWKS) ป้องกันการเข้าสู่โหมดพัก
                        พร้อมติดตามปริมาณการใช้ Database และ Storage Bucket แบบเรียลไทม์จากเบราว์เซอร์
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={handleOpenAddModal}
                        className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition-colors cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        เพิ่มโปรเจกต์แรก
                      </button>
                      <button
                        type="button"
                        onClick={() => setSetupGuideOpen(true)}
                        className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                      >
                        <Terminal className="w-4 h-4" />
                        ดูคู่มือ SQL Setup (DB &amp; Storage)
                      </button>
                    </div>
                  </section>
                ) : filteredProjects.length === 0 ? (
                  <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-10 text-center text-sm text-slate-500 dark:text-slate-400">
                    ไม่พบโปรเจกต์ที่ตรงกับเงื่อนไขการค้นหาหรือตัวกรอง
                  </section>
                ) : (
                  <section className="grid grid-cols-1 xl:grid-cols-2 gap-5">
                    {filteredProjects.map((project) => (
                      <ProjectCard
                        key={project.id}
                        project={project}
                        onPing={(id) => void handlePingSingle(id, 'manual_ping')}
                        onEdit={handleOpenEditModal}
                        onDelete={handleDeleteProject}
                        onOpenSetupGuide={() => setSetupGuideOpen(true)}
                      />
                    ))}
                  </section>
                )}

                {/* Compact Activity Log under Dashboard */}
                <ActivityLogPanel
                  logs={logs}
                  onClearLogs={() => setLogs([])}
                  compact
                />
              </>
            ) : (
              <ActivityLogPanel logs={logs} onClearLogs={() => setLogs([])} />
            )}
          </div>
        </main>
      </div>

      {/* Modals */}
      <ProjectFormModal
        isOpen={formModalOpen}
        editingProject={editingProject}
        onClose={() => {
          setFormModalOpen(false);
          setEditingProject(null);
        }}
        onSubmit={handleSubmitProjectForm}
      />

      <SetupGuideModal
        isOpen={setupGuideOpen}
        onClose={() => setSetupGuideOpen(false)}
        missingProjects={missingRpcProjects}
      />

      <OfflineIndicator />
    </div>
  );
}
