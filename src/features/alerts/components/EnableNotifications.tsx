'use client';
import { useEffect, useState } from 'react';

/** Optional desktop/mobile pop-up while the system is open in the browser. */
export function EnableNotifications() {
  const [state, setState] = useState<NotificationPermission | 'unsupported' | null>(null);
  useEffect(() => {
    setState(typeof Notification === 'undefined' ? 'unsupported' : Notification.permission);
  }, []);
  if (state === null || state === 'unsupported') return null;
  if (state === 'granted') return <span className="badge bg-emerald-100">إشعارات المتصفح مفعّلة</span>;
  if (state === 'denied') return <span className="text-xs text-stone-500">الإشعارات مقفولة من إعدادات المتصفح</span>;
  return (
    <button type="button" className="btn btn-sm" onClick={() => Notification.requestPermission().then(setState)}>
      🔔 تفعيل إشعارات المتصفح
    </button>
  );
}
