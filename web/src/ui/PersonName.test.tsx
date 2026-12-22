import { render, screen } from '@testing-library/react';
import { Avatar, PersonName, START_FACE } from '.';

it('marks Niamind’s own accounts in words and with our icon, and nobody else', () => {
  const { rerender } = render(
    <>
      <Avatar a={{ ...START_FACE, ours: true }} label="Niamind" />
      <PersonName p={{ name: 'Niamind', avatar: { ...START_FACE, ours: true } }} />
    </>,
  );
  expect(screen.getByText('Team')).toHaveTextContent('Niamind Team'); // read out in full
  expect(screen.getByRole('img', { name: 'Niamind' })).toHaveAttribute('viewBox', '0 0 64 64');
  rerender(
    <>
      <Avatar a={START_FACE} label="Amara" />
      <PersonName p={{ name: 'Amara', avatar: START_FACE }} />
    </>,
  );
  expect(screen.queryByText('Team')).toBeNull();
  expect(screen.getByRole('img', { name: 'Amara' })).toHaveAttribute('viewBox', '0 0 200 200');
});
