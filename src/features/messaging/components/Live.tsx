'use client';
// Shows the latest message, marks the conversation as read, and reloads it while a connection is on.
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { markRead } from '@/features/messaging/actions';

export function Live({ unreadIds, refresh, count }: { unreadIds: string[]; refresh: boolean; count: number }) {
  const router = useRouter();
  const unread = unreadIds.join(',');
  // The newest message is at the bottom: show it first, and again when another one arrives.
  useEffect(() => {
    const thread = document.getElementById('thread');
    if (thread) thread.scrollTop = thread.scrollHeight;
  }, [count]);
  useEffect(() => {
    for (const id of unread ? unread.split(',') : []) void markRead(id);
  }, [unread]);
  useEffect(() => {
    if (!refresh) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') router.refresh(); }, 20_000);
    return () => clearInterval(timer);
  }, [refresh, router]);
  return null;
}
