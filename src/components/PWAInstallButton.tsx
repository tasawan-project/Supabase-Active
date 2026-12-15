import React, { useMemo, useState } from 'react';
import { ExternalLink, MonitorDown, MoreVertical, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { SupaPulseLogo } from './SupaPulseLogo';

export const PWAInstallButton: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);

  const isInIframe = useMemo(() => {
    try {
      return window.self !== window.top;
    } catch {
      return true;
    }
  }, []);

  if (isInstalled) {
    return null;
  }

  const handleClick = () => {
    if (isInstallable) {
      void install();
    } else {
      setShowGuideModal(true);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label="ติดตั้ง SupaPulse เป็นแอป"
        title="ติดตั้ง SupaPulse เป็นแอปบน Google Chrome / อุปกรณ์ของคุณ"
        className="inline-flex items-center gap-2 px-3 py-2 text-xs sm:text-sm font-medium rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <MonitorDown className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">ติดตั้งแอป</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4"
          onClick={() => setShowGuideModal(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 shadow-xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <SupaPulseLogo className="w-11 h-11 shrink-0" />
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    ติดตั้ง SupaPulse เป็นแอป
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    เพิ่มไอคอนลงบนเดสก์ท็อปหรือหน้าจอโฮม
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                aria-label="ปิดหน้าต่าง"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {isIOS ? (
              <ol className="space-y-2.5 text-sm text-slate-600 dark:text-slate-300">
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    1.
                  </span>
                  <span>
                    แตะปุ่ม{' '}
                    <strong className="inline-flex items-center gap-1">
                      <Share className="w-3.5 h-3.5" /> Share
                    </strong>{' '}
                    ที่แถบเครื่องมือของ Safari
                  </span>
                </li>
                <li className="flex items-start gap-2">
                  <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                    2.
                  </span>
                  <span>
                    เลื่อนลงแล้วเลือก <strong>Add to Home Screen</strong> (เพิ่มไปยังหน้าจอโฮม)
                  </span>
                </li>
              </ol>
            ) : (
              <div className="space-y-3 text-sm text-slate-600 dark:text-slate-300">
                {isInIframe && (
                  <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/60 p-3 text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                    หน้าเว็บกำลังเปิดอยู่ในกรอบพรีวิว (iframe) ซึ่ง Chrome ไม่อนุญาตให้ติดตั้งแอปโดยตรง
                    กรุณาเปิดหน้าเว็บในแท็บใหม่ก่อนเพื่อกดติดตั้ง
                  </div>
                )}

                <ol className="space-y-2.5">
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      1.
                    </span>
                    <span>
                      เปิดหน้าเว็บในแท็บปกติของ Google Chrome แล้วคลิกไอคอนติดตั้งที่แถบ URL
                      หรือกดเมนู{' '}
                      <strong className="inline-flex items-center gap-0.5">
                        <MoreVertical className="w-3.5 h-3.5" />
                      </strong>{' '}
                      มุมขวาบน
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">
                      2.
                    </span>
                    <span>
                      เลือก <strong>Cast, save, and share</strong> →{' '}
                      <strong>Install page as app...</strong> (ติดตั้งหน้าเว็บเป็นแอป)
                    </span>
                  </li>
                </ol>

                {isInIframe && typeof window !== 'undefined' && (
                  <a
                    href={window.location.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 py-2.5 px-4 text-sm font-semibold text-white transition-colors"
                  >
                    <ExternalLink className="w-4 h-4" />
                    เปิดในแท็บใหม่เพื่อติดตั้ง
                  </a>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              className="w-full rounded-lg bg-slate-100 dark:bg-slate-800 py-2 text-sm font-medium text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
            >
              ปิด
            </button>
          </div>
        </div>
      )}
    </>
  );
};
