import { useQuery } from '@tanstack/react-query';
import { api, qk } from '@/data/api';
import { Avatar, DidNotLoad, PersonName, Sheet, Waiting } from '@/ui';
import { usePersonSheet } from '@/features/people/personSheetStore';
import { useFriendsHere } from './friendsHereStore';

/** Everyone behind "Sam and others are here". Tapping someone opens their card. */
export function FriendsHereSheet() {
  const { space, close } = useFriendsHere();
  const openPerson = usePersonSheet((s) => s.open);
  const { data, isPending, isError, error, refetch } = useQuery({
    queryKey: qk.friendsIn(space ?? ''),
    queryFn: () => api.friendsIn(space!),
    enabled: !!space,
  });
  return (
    <Sheet open={!!space} onClose={close} title="Friends here">
      {isPending ? <Waiting as="list" /> : null}
      {isError ? <DidNotLoad error={error} again={refetch} className="" /> : null}
      <ul className="m-0 list-none p-0">
        {data?.map((p) => (
          <li key={p.id} className="border-t border-dashed border-line/60 first:border-t-0">
            <button
              type="button"
              onClick={() => {
                close();
                openPerson(p.id);
              }}
              className="flex min-h-14 w-full items-center gap-3 bg-transparent p-0 text-left text-ink"
            >
              <Avatar a={p.avatar} size={38} />
              <span className="min-w-0 truncate font-bold">
                <PersonName p={p} />
              </span>
            </button>
          </li>
        ))}
      </ul>
    </Sheet>
  );
}
