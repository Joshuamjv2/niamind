import { useState } from 'react';
import { useRouter } from '@tanstack/react-router';
import { Button } from '@/ui';
import { AuthLayout } from '../AuthLayout';
import { useAuth } from '../store';

/** The server could not be reached when the app started. Not the same as being signed out. */
export function OfflineScreen() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  async function again() {
    setBusy(true);
    await useAuth.getState().retry();
    setBusy(false);
    const s = useAuth.getState().status;
    if (s === 'signedIn') router.history.push('/');
    else if (s === 'signedOut') router.history.push('/auth/login');
  }

  return (
    <AuthLayout
      title="We can't reach Niamind"
      intro="Your phone may be offline, or we are having a moment. Nothing is lost."
    >
      <Button className="mt-5 w-full" onClick={again} disabled={busy}>
        {busy ? 'Trying…' : 'Try again'}
      </Button>
    </AuthLayout>
  );
}
