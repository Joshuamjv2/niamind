import { Avatar, type DrawnAvatar } from './Avatar';
import { usePhotoViewer } from './usePhotoViewer';

/** Someone's face that opens big when tapped, like a photo does. */
export function FaceButton({ a, label, size }: { a: DrawnAvatar; label: string; size: number }) {
  const { open, viewer } = usePhotoViewer([{ key: 'face', src: '', alt: label, node: <Avatar a={a} size={560} /> }]);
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
