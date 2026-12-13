/** The date on a postmark: "10 Dec". */
export const postmarkOf = (d: Date) => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
