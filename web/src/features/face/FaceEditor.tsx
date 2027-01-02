import { useState } from 'react';
import { PenIcon } from '@/app/shell/icons';
import { useAuth } from '@/features/auth/store';
import { Button, FaceButton, Sheet, useToast } from '@/ui';
import { FaceMaker } from './FaceMaker';
import { myFace, useSaveFace } from './myFace';

/** Changing your face, from anywhere: `edit()` opens it, `sheet` goes anywhere in the page. */
export function useFaceEditor() {
  const user = useAuth((s) => s.user);
  const say = useToast((s) => s.say);
  const save = useSaveFace();
  const [open, setOpen] = useState(false);
  const [face, setFace] = useState(() => myFace(user));
  const edit = () => {
    setFace(myFace(user));
    setOpen(true);
  };
  const done = () =>
    save.mutate(face, {
      onSuccess: () => {
        setOpen(false);
        say('Saved. That’s you, everywhere on Niamind.');
      },
      onError: () => say('Could not save your face just now. Try again.'),
    });
  const sheet = (
    <Sheet
      open={open}
      onClose={() => setOpen(false)}
      title="Make your face"
      size="full"
      footer={
        <div className="flex gap-3">
          <Button variant="quiet" onClick={() => setOpen(false)}>
            Cancel
          </Button>
          <Button className="flex-1" disabled={save.isPending} onClick={done}>
            {save.isPending ? 'Saving…' : 'Done'}
          </Button>
        </div>
      }
    >
      <FaceMaker value={face} onChange={setFace} />
    </Sheet>
  );
  return { edit, sheet };
}

/** Your own face: opens big like anyone's, with a pencil on it to change it. */
export function MyFaceButton({ size }: { size: number }) {
  const user = useAuth((s) => s.user);
  const { edit, sheet } = useFaceEditor();
  if (!user) return null;
  const ours = !!user.profile.avatar?.ours; // Niamind's own accounts wear the logo
  return (
    <>
      <FaceButton
        a={myFace(user)}
        label={user.display_name}
        size={size}
        {...(ours ? {} : { edit: { label: 'Change your face', icon: <PenIcon />, go: edit } })}
      />
      {sheet}
    </>
  );
}
