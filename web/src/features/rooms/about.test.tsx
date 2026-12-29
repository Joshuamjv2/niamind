import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { api, type Room } from '@/data/api';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

it('with a full room, the table keeps its size and the rest are a tap away', async () => {
  server.use(...signedInHandlers());
  await api.joinRoom('r1');
  const real = (await api.roomView('r1'))!;
  const face = real.room.faces[0]!;
  const faces = Array.from({ length: 20 }, (_, i) => ({ ...face, id: `p${i}`, name: `Person ${i}` }));
  const room: Room = { ...real.room, faces, hosts: [faces[19]!], here: 23 };
  vi.spyOn(api, 'roomView').mockResolvedValue({ ...real, room });
  renderApp('/rooms/r1');
  await userEvent.click(await screen.findByRole('button', { name: 'About' }));
  const table = within(await screen.findByRole('region', { name: 'At the table' }));
  expect(table.getByRole('button', { name: /Person 19/ })).toHaveTextContent('Host'); // the host always has a chair
  expect(table.getAllByRole('button', { name: /^(Host)?Person/ })).toHaveLength(5);
  expect(table.getByText('3 listening')).toBeInTheDocument();
  await userEvent.click(table.getByRole('button', { name: /\+15/ }));
  const all = within(await screen.findByRole('dialog', { name: 'At the table' }));
  expect(all.getAllByRole('button', { name: /Person/ })).toHaveLength(20);
  await api.leaveRoom();
});
