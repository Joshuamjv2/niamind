/** "3 here", or "Nobody here yet": an empty room invites, it doesn't count. */
export const howMany = (n: number) => (n ? `${n} here` : 'Nobody here yet');
