/** Your circle: friends, requests, letters and stamps, on the pretend server. */
import { ME, PEOPLE } from '@/mocks/data';
import { STAMPS_PER_WEEK } from '../types';
import type { Circle, Letter, PersonCard, Relation, Stamps, SendLetterInput } from '../types';
import { db, wait, person, letterOut, nextMonday } from './state';

export const circleMock = {
  circle: (): Promise<Circle> =>
    wait({
      friends: db.friends.map(person),
      requests: db.requests.map((r) => ({ ...r, person: person(r.personId) })),
      asked: db.asked.map(person),
    }),
  personCard: async (id: string): Promise<PersonCard | null> => {
    if (![...PEOPLE, ME].some((p) => p.id === id) || db.blocked.includes(id)) return wait(null);
    const req = db.requests.find((r) => r.personId === id);
    const relation: Relation =
      id === 'me'
        ? 'me'
        : db.friends.includes(id)
          ? 'friends'
          : db.asked.includes(id)
            ? 'asked'
            : req
              ? 'asking'
              : 'none';
    return wait({
      person: person(id),
      relation,
      ...(req ? { requestId: req.id } : {}),
      shared: id === 'me' ? [] : ['Night owls'],
    });
  },
  askFriend: async (id: string): Promise<Relation> => {
    if (db.friends.includes(id)) return wait('friends');
    const req = db.requests.find((r) => r.personId === id);
    if (req) {
      db.requests = db.requests.filter((r) => r !== req);
      db.friends.push(id);
      return wait('friends');
    }
    if (!db.asked.includes(id)) db.asked.push(id);
    return wait('asked');
  },
  declineRequest: (id: string) => {
    db.requests = db.requests.filter((x) => x.id !== id);
    return wait(true);
  },
  acceptRequest: (id: string) => {
    const r = db.requests.find((x) => x.id === id);
    if (r) {
      db.requests = db.requests.filter((x) => x.id !== id);
      db.friends.push(r.personId);
    }
    return wait(true);
  },
  unfriend: (id: string) => {
    db.friends = db.friends.filter((f) => f !== id);
    return wait(true);
  },
  // like the server: a letter you sent leaves your side once it has arrived (unless it came back)
  letters: (): Promise<Letter[]> =>
    wait(db.letters.filter((l) => !(l.dir === 'out' && l.status === 'delivered')).map(letterOut)),
  letter: (id: string): Promise<Letter | null> => {
    const l = db.letters.find((x) => x.id === id);
    return wait(l ? letterOut(l) : null);
  },
  markOpened: (id: string) => {
    const l = db.letters.find((x) => x.id === id);
    if (l) l.opened = true;
    return wait(true, 30);
  },
  stamps: (): Promise<Stamps> => wait({ left: db.stamps, perWeek: STAMPS_PER_WEEK, resetsAt: nextMonday() }),
  sendLetter: (input: SendLetterInput) => {
    if (db.stamps < 1) return Promise.reject(new Error('no_stamps'));
    if (!db.friends.includes(input.to)) return Promise.reject(new Error('not_friends'));
    db.stamps -= 1;
    db.nextId += 1;
    db.letters.unshift({
      id: 'l' + db.nextId,
      dir: 'out',
      personId: input.to,
      body: input.body,
      paper: input.paper,
      style: input.style,
      signature: input.signature,
      when: 'Sealed',
      status: 'sealed',
      opened: true,
    });
    return wait(true);
  },
};
