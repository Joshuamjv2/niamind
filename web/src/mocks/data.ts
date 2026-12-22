import { toFace } from '@/ui/face';
import type { Letter, Person, Post, PostPhoto, Space } from '@/data/api/types';

const picture = (w: number, h: number, colour: string) =>
  `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="${colour}"/><circle cx="70%" cy="30%" r="14%" fill="#fff" opacity=".55"/><path d="M0 ${h} L${w * 0.35} ${h * 0.5} L${w * 0.6} ${h * 0.8} L${w * 0.75} ${h * 0.65} L${w} ${h}z" fill="#1B2240" opacity=".35"/></svg>`)}`;

/** A plain coloured picture, shaped like a photo the server prepared. */
const sample = (name: string, width = 1200, height = 900, placeholder = '#c9b48f'): PostPhoto => ({
  id: name,
  width,
  height,
  placeholder,
  alt_text: null,
  variants: [{ width, height, url: picture(width, height, placeholder) }],
});

/** A face from just the parts that matter; the rest are plain. */
const face = (parts: Record<string, string>) => toFace({ brows: 'soft', ...parts });

export const ME: Person = {
  id: 'me',
  name: 'You',
  handle: '@you',
  avatar: face({ bg: '#CBEAE4', skin: '#D9A06F', hair: 'short', hair_colour: '#3B2416', top: '#C2410C' }),
};

export const PEOPLE: Person[] = [
  {
    id: 'sam',
    name: 'Sam',
    handle: '@sam',
    avatar: face({
      bg: '#F5C242',
      skin: '#C17E4E',
      hair: 'locs_short',
      top: '#E5533D',
      beard: 'stubble',
      face: 'square',
    }),
  },
  {
    id: 'amara',
    name: 'Amara',
    handle: '@amara',
    avatar: face({ bg: '#FBD8C4', skin: '#7E4A2A', hair: 'curly', top: '#1C8174', earrings: 'hoops', eyes: 'happy' }),
  },
  {
    id: 'ruth',
    name: 'Ruth',
    handle: '@ruth',
    avatar: face({
      bg: '#E4DDF5',
      skin: '#C17E4E',
      hair: 'bun',
      hair_colour: '#6B4226',
      top: '#7A5FC4',
      glasses: 'round',
    }),
  },
  {
    id: 'amber',
    name: 'Amber',
    handle: '@amber',
    avatar: face({
      bg: '#D8ECF7',
      skin: '#F6D7C0',
      hair: 'long',
      hair_colour: '#A0461F',
      top: '#1B2240',
      cheeks: 'freckles',
      face: 'oval',
    }),
  },
  {
    id: 'amina',
    name: 'Amina',
    handle: '@amina',
    avatar: face({ bg: '#CBEAE4', skin: '#5E3620', hair: 'hijab', wrap: '#7A5FC4', top: '#F5C242', face: 'oval' }),
  },
  {
    id: 'kito',
    name: 'Kito',
    handle: '@kito',
    avatar: face({ bg: '#FFF1C7', skin: '#5E3620', hair: 'locs', top: '#1C8174', beard: 'beard' }),
  },
  {
    id: 'team',
    name: 'Niamind team',
    handle: '@niamind',
    avatar: face({ bg: '#F5C242', skin: '#A0623A', hair: 'afro', top: '#1B2240', mouth: 'grin' }),
  },
  {
    id: 'wanjiru',
    name: 'Wanjiru',
    handle: '@wanjiru',
    avatar: face({ bg: '#F3E6CF', skin: '#7E4A2A', hair: 'wrap', wrap: '#C2410C', top: '#1C8174', earrings: 'studs' }),
  },
];

const ABOUT: Record<string, string> = {
  night: 'For the hours when everyone else is asleep. Slow talk, or none.',
  scared: 'Starting something new and a bit afraid of it. Small steps count here.',
  grief: 'Missing someone. Gentle, always. No advice unless asked.',
  work: 'When work weighs more than it should. Vent, then breathe.',
  walks: 'Walking slowly and noticing things. Photos welcome.',
  garden: 'Small gardens, pots on windowsills, things that grow.',
  creative: 'Making things for no reason other than making them.',
  parents: 'Tired parents, honest about it.',
  pets: 'The animals who keep us going.',
  moving: 'New city, new everything. Finding your feet.',
};

export const SPACES: Space[] = [
  {
    id: 'night',
    title: 'Night owls',
    initial: 'N',
    colour: '#CBEAE4',
    status: 'open',
    joined: true,
    about: ABOUT.night,
    live: true,
    activity: 'A few people are up',
  },
  {
    id: 'scared',
    title: 'Starting something, scared',
    initial: 'S',
    colour: '#E4DDF5',
    status: 'open',
    joined: true,
    about: ABOUT.scared,
    live: false,
    activity: 'Quiet today',
  },
  {
    id: 'grief',
    title: 'Missing someone',
    initial: 'M',
    colour: '#F3E6CF',
    status: 'open',
    joined: true,
    about: ABOUT.grief,
    live: false,
    activity: 'Gentle, as always',
  },
  {
    id: 'work',
    title: 'Work is heavy',
    initial: 'W',
    colour: '#FFF1C7',
    status: 'open',
    joined: true,
    about: ABOUT.work,
    live: false,
    fresh: true,
    activity: 'Two new posts',
  },
  {
    id: 'walks',
    title: 'Slow walks',
    initial: 'S',
    colour: '#D8ECF7',
    status: 'open',
    joined: true,
    about: ABOUT.walks,
    live: true,
    activity: 'A walk is on',
  },
  {
    id: 'garden',
    title: 'Small gardens',
    initial: 'G',
    colour: '#CBEAE4',
    status: 'open',
    joined: true,
    about: ABOUT.garden,
    live: false,
    activity: 'Quiet today',
  },
  {
    id: 'creative',
    title: 'Making things',
    initial: 'M',
    colour: '#FBD8C4',
    status: 'open',
    joined: true,
    about: ABOUT.creative,
    live: false,
    fresh: true,
    activity: 'One new post',
  },
  {
    id: 'parents',
    title: 'Tired parents',
    initial: 'T',
    colour: '#E4DDF5',
    status: 'open',
    joined: true,
    about: ABOUT.parents,
    live: false,
    activity: 'Quiet today',
  },
  {
    id: 'pets',
    title: 'Animals',
    initial: 'A',
    colour: '#F3E6CF',
    status: 'open',
    joined: true,
    about: ABOUT.pets,
    live: false,
    activity: 'Quiet today',
  },
  {
    id: 'moving',
    title: 'New city',
    initial: 'N',
    colour: '#D8ECF7',
    status: 'open',
    joined: true,
    about: ABOUT.moving,
    live: false,
    activity: 'Quiet today',
  },
];

/** Spaces you are not in yet: all open. */
export const DISCOVER: Space[] = [
  {
    id: 'morning',
    title: 'Slow mornings',
    initial: 'S',
    colour: '#FFF1C7',
    status: 'open',
    joined: false,
    about: 'Coffee, quiet, and starting the day gently.',
    live: false,
    activity: '',
  },
  {
    id: 'heavy',
    title: 'Heavy hearts',
    initial: 'H',
    colour: '#E4DDF5',
    status: 'open',
    joined: false,
    about: 'For days that feel heavier than usual.',
    live: false,
    activity: '',
  },
  {
    id: 'empty',
    title: 'Running on empty',
    initial: 'R',
    colour: '#FBD8C4',
    status: 'open',
    joined: false,
    about: 'Burnout, exhaustion, and getting back slowly.',
    live: false,
    activity: '',
  },
  {
    id: 'home',
    title: 'Far from home',
    initial: 'F',
    colour: '#D8ECF7',
    status: 'open',
    joined: false,
    about: 'Living away from where you grew up.',
    live: false,
    activity: '',
  },
  {
    id: 'money',
    title: 'Money worries',
    initial: 'M',
    colour: '#CBEAE4',
    status: 'open',
    joined: false,
    about: 'Talking about money without shame.',
    live: false,
    activity: 'Quiet today',
  },
  {
    id: 'faith',
    title: 'Faith and doubt',
    initial: 'F',
    colour: '#F3E6CF',
    status: 'open',
    joined: false,
    about: 'Believing, not believing, and everything between.',
    live: false,
    activity: 'Quiet today',
  },
];

export const POSTS: Omit<Post, 'commentCount' | 'author'>[] = [
  {
    id: 'p1',
    spaceId: 'night',
    authorId: 'amara',
    kind: 'words',
    mood: 'Tired',
    text: 'Some nights the quiet is a kindness. Tonight it is just heavy, and that is also allowed.',
    words: { bg: '#F5C242', fg: '#1B2240', font: 'hand' },
    ago: '12 min ago',
  },
  {
    id: 'p2',
    spaceId: 'night',
    authorId: 'amina',
    kind: 'photo',
    mood: 'Okay',
    text: '3 a.m. It has not stopped raining. Made coffee and sat with it.',
    photos: [sample('coffee')],
    ago: '1 h ago',
  },
  {
    id: 'p3',
    spaceId: 'garden',
    authorId: 'ruth',
    kind: 'photo',
    text: 'The first flower on the plant I nearly gave up on.',
    photos: [sample('flower', 900, 1200, '#8a9a5b'), sample('butterfly')],
    ago: '3 h ago',
  },
  {
    id: 'p4',
    spaceId: 'scared',
    authorId: 'sam',
    kind: 'list',
    list: {
      title: 'Small things that helped this week',
      items: ['Wrote the first line, only the first', 'Told one person out loud', 'Went to bed on time once'],
    },
    ago: 'Yesterday',
  },
  {
    id: 'p5',
    spaceId: 'walks',
    authorId: 'amber',
    kind: 'photo',
    text: 'Starry night over the hill. Walked home slowly.',
    photos: [sample('starry', 1200, 900, '#1b2240')],
    ago: 'Yesterday',
  },
  {
    id: 'p6',
    spaceId: 'grief',
    authorId: 'ruth',
    kind: 'words',
    text: 'It has been a year. I still set two cups out, then put one back.',
    words: { bg: '#E4DDF5', fg: '#1B2240', font: 'plain' },
    ago: '2 days ago',
  },
  {
    id: 'p7',
    spaceId: 'night',
    authorId: 'me',
    mine: true,
    kind: 'words',
    mood: 'Okay',
    text: 'Could not sleep, so I made tea and wrote this. Small wins count.',
    words: { bg: '#CBEAE4', fg: '#1B2240', font: 'hand' },
    ago: '2 h ago',
  },
  {
    id: 'p8',
    spaceId: 'scared',
    authorId: 'me',
    mine: true,
    kind: 'list',
    list: {
      title: 'Before the interview',
      items: ['Water', 'Breathe out longer than in', 'Remember they need someone too'],
    },
    ago: 'Yesterday',
  },
  {
    id: 'p9',
    spaceId: 'walks',
    authorId: 'wanjiru',
    kind: 'words',
    text: 'Took the long way round the lake today. Nobody needed me for an hour.',
    words: { bg: '#D8ECF7', fg: '#1B2240', font: 'plain' },
    ago: '3 days ago',
  },
];

/** Who liked your posts (only you see this), and what you had already seen. */
export const LIKES_ON: Record<string, string[]> = { p7: ['amara', 'amina', 'sam'], p8: ['ruth'] };
export const SEEN: Record<string, { likes: number; comments: number }> = {
  p7: { likes: 2, comments: 0 },
  p8: { likes: 1, comments: 0 },
};

/** Comments: a root has no parent; replies point at their root. */
export const COMMENTS: { id: string; postId: string; authorId: string; text: string; ago: string; parent?: string }[] =
  [
    {
      id: 'c1',
      postId: 'p2',
      authorId: 'ruth',
      text: 'Rain at 3 a.m. has its own kind of company. Glad you sat with it.',
      ago: '50m',
    },
    {
      id: 'c2',
      postId: 'p2',
      authorId: 'amara',
      text: 'This is exactly the night I had too.',
      ago: '40m',
      parent: 'c1',
    },
    {
      id: 'c3',
      postId: 'p2',
      authorId: 'amina',
      text: 'Gone cold, but I kept it. Thank you both.',
      ago: '32m',
      parent: 'c1',
    },
    { id: 'c4', postId: 'p2', authorId: 'sam', text: 'Coffee at 3 is brave.', ago: '20m', parent: 'c1' },
    {
      id: 'c5',
      postId: 'p2',
      authorId: 'amber',
      text: 'Sending a warm cup across the city.',
      ago: '12m',
      parent: 'c1',
    },
    { id: 'c6', postId: 'p2', authorId: 'sam', text: 'What were you listening to?', ago: '8m' },
    { id: 'c7', postId: 'p7', authorId: 'amara', text: 'Tea and words. Good choice.', ago: '1h' },
    { id: 'c8', postId: 'p4', authorId: 'amber', text: 'Telling one person out loud is huge.', ago: 'Yesterday' },
  ];

export const FRIENDS = ['sam', 'amara', 'ruth', 'amber'];
export const REQUESTS = [
  {
    id: 'r1',
    personId: 'wanjiru',
    via: 'Night owls',
    spaces: [
      { id: 'night', title: 'Night owls' },
      { id: 'walks', title: 'Slow walks' },
      { id: 'garden', title: 'Small gardens' },
    ],
  },
];

export const LETTERS: Omit<Letter, 'person' | 'postmark'>[] = [
  {
    id: 'l1',
    dir: 'in',
    personId: 'sam',
    paper: 'blush',
    style: 'hand',
    signature: 'M8 44 C14 20 20 18 24 36 C27 48 30 22 38 24 C44 26 40 44 50 38 C58 33 62 26 70 30 C78 36 84 40 96 28',
    when: 'Delivered at 4:00 pm',
    status: 'delivered',
    opened: false,
    body: 'Hi.\n\nI thought of you when I heard this song on the way home. No need to write back tonight. Just wanted you to know someone was thinking of you.',
  },
  {
    id: 'l2',
    dir: 'in',
    personId: 'amara',
    paper: 'sage',
    style: 'hand',
    signature:
      'M10 40 C16 16 24 14 26 34 C28 48 34 20 44 22 C52 24 46 42 58 40 C70 38 74 20 86 28 C94 34 100 38 112 26',
    when: 'Delivered yesterday',
    status: 'delivered',
    opened: true,
    body: 'Dear you,\n\nThe market was loud and I did not mind it for once. I bought you a small thing and then forgot to send it. Next time.',
  },
];

/** Rooms, from the design: the porch is always open; one is full; one starts later. */
export const ROOMS = [
  {
    id: 'r0',
    spaceId: 'open',
    title: 'The porch',
    topic: 'Drop in, say hi, leave whenever you like',
    hosts: ['team'],
    cap: 20,
    faces: ['team', 'amina', 'amber'],
    here: 6,
    endsIn: 0,
  },
  {
    id: 'r1',
    spaceId: 'night',
    title: 'Late night, no talking required',
    topic: 'What a slow week looks like for each of us',
    hosts: ['kito'],
    cap: 12,
    faces: ['kito', 'amber', 'ruth'],
    here: 7,
    endsIn: 40,
  },
  {
    id: 'r2',
    spaceId: 'scared',
    title: 'Pitch practice',
    topic: 'Pitch in 60 seconds, then kind feedback',
    hosts: ['ruth', 'kito'],
    cap: 4,
    faces: ['ruth', 'kito', 'amber', 'sam'],
    here: 4,
    endsIn: 7,
  },
  {
    id: 'r3',
    spaceId: 'night',
    title: 'Write-it-out hour',
    topic: 'Writing quietly, then sharing one line',
    hosts: ['amber'],
    cap: 8,
    faces: ['amber', 'ruth'],
    here: 0,
    startsAt: '9 pm',
    going: true,
    endsIn: 0,
  },
];
export const ROOM_PINS: Record<string, { author: string; text: string }[]> = {
  r0: [{ author: 'team', text: 'Welcome in. No need to say anything. Stay as long as you like.' }],
  r1: [{ author: 'kito', text: 'House rule: no advice unless someone asks for it.' }],
  r2: [{ author: 'ruth', text: 'Order: Kito, Amber, then anyone who wants a turn.' }],
  r3: [],
};
export const ROOM_NOTES: Record<string, { author: string; text: string }[]> = {
  r1: [
    {
      author: 'kito',
      text: 'Tonight I am writing down three things that went fine this week. @Amber you reminded me to.',
    },
  ],
  r3: [{ author: 'amber', text: 'Prompt: the thing I keep not saying. Write it badly, then fold the paper.' }],
};
/** What people say while you are in a room (the pretend server cycles through these). */
export const ROOM_CHATTER: Record<string, { author: string; text: string }[]> = {
  r0: [
    { author: 'amina', text: 'Hi all. Just passing through.' },
    { author: 'amber', text: 'Kettle is on, if anyone wants a virtual cup.' },
    { author: 'team', text: 'Glad you are here.' },
  ],
  r1: [
    { author: 'amber', text: 'Mine was slow in a good way for once.' },
    { author: 'kito', text: 'Anyone else just listening tonight? That is fine.' },
    { author: 'ruth', text: 'Long week. Glad this room exists.' },
  ],
  r2: [
    { author: 'kito', text: 'Okay, my turn. Sixty seconds, go.' },
    { author: 'amber', text: 'That opening line was really strong.' },
  ],
  r3: [{ author: 'amber', text: 'Ten more minutes of quiet writing.' }],
};
