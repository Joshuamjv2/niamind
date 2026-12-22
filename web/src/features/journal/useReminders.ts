import { useEffect } from 'react';
import { useToast } from '@/ui';
import { book, todoRepo } from '@/data/journal/book';
import { dueKey } from './dates';
import { systemNotify } from './notify';

/** While Niamind is open: every half minute, say any to-do whose reminder time has come (once each). */
export async function checkReminders(now = new Date()) {
  const todos = book.todos.toArray();
  for (const t of todos) {
    if (t.done || !t.rem) continue;
    const key = dueKey(t.rem, now);
    if (!key || key === t.firedKey) continue;
    await todoRepo.markFired(t.id, key);
    useToast.getState().say(`Reminder: ${t.text}`);
    systemNotify(t.text);
  }
}

export function useReminders() {
  useEffect(() => {
    void checkReminders();
    const id = setInterval(() => void checkReminders(), 30_000);
    const onVisible = () => document.visibilityState === 'visible' && void checkReminders();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);
}
