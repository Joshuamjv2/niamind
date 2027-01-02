import type { ReactNode } from 'react';
import { Avatar, type DrawnAvatar } from './Avatar';
import { usePhotoViewer } from './usePhotoViewer';

type Props = {
  a: DrawnAvatar;
  label: string;
  size: number;
  /** your own: a button on the big face, to change it */
  edit?: { label: string; icon: ReactNode; go: () => void };
};

/** Someone's face that opens big when tapped, like a photo does. */
export function FaceButton({ a, label, size, edit }: Props) {
  const { open, viewer } = usePhotoViewer([
    {
      key: 'face',
      src: '',
      alt: label,
      node: <Avatar a={a} size={560} />,
      ...(edit
        ? {
            corner: (close: () => void) => (
              <button
                type="button"
                aria-label={edit.label}
                title={edit.label}
                onClick={() => {
                  close();
                  edit.go();
                }}
                className="grid size-14 place-items-center rounded-full border-2 border-ink bg-mustard text-ink"
              >
                {edit.icon}
              </button>
            ),
          }
        : {}),
    },
  ]);
  return (
    <>
      <button
        type="button"
        onClick={() => open(0)}
        aria-label={`See ${label}’s face bigger`}
        className="flex-none rounded-full bg-transparent p-0"
      >
        <Avatar a={a} label={label} size={size} />
      </button>
      {viewer}
    </>
  );
}
