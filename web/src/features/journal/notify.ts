/** Reminders show inside Niamind while it is open, and as a system notification if the person allowed those. */
export async function askToNotify() {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'default')
      await Notification.requestPermission();
  } catch {
    /* some browsers refuse to ask outside a tap; the in-app reminder still works */
  }
}

export function systemNotify(text: string) {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted')
      new Notification('Niamind', { body: text });
  } catch {
    /* ignore */
  }
}
