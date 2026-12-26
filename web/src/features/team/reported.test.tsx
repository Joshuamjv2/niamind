import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';

it('a photo they deleted: blurred until you look, and can be deleted for good', async () => {
  const calls: string[] = [];
  let open = [
    {
      kind: 'post',
      id: 'p1',
      reasons: ['Sexual or unwanted'],
      danger: false,
      count: 1,
      excerpt: '(a photo or recording)',
      place: 'Night owls',
      person: { id: 'k1', name: 'Kito', handle: '@kito' },
      notes: [],
      held: false,
      first_at: '2026-12-26T10:00:00Z',
      reporters: [],
      voice: null,
      pictures: [{ url: 'https://media.test/reported/a.webp', width: 1200, height: 900 }],
      gone: true,
    },
  ];
  server.use(
    ...signedInHandlers({ is_staff: true }),
    http.get(`${API}/v1/admin/reports`, () => HttpResponse.json(open)),
    http.get(`${API}/v1/admin/reports/handled`, () => HttpResponse.json([])),
    http.post(`${API}/v1/admin/reports/:kind/:id/:how`, ({ params }) => {
      calls.push(`${String(params.how)} ${String(params.id)}`);
      open = [];
      return new HttpResponse(null, { status: 204 });
    }),
  );
  renderApp('/team/reports');
  expect(await screen.findByText('Deleted by them')).toBeInTheDocument();
  expect(screen.queryByText('(a photo or recording)')).toBeNull(); // the picture says it better
  expect(screen.getByRole('button', { name: 'It broke the rules' })).toBeInTheDocument();
  const pictures = within(screen.getByRole('list', { name: 'Pictures' }));
  await userEvent.click(pictures.getByRole('button', { name: 'Show picture 1' }));
  await userEvent.click(pictures.getByRole('button', { name: 'Open picture 1' }));
  expect(await screen.findByRole('img', { name: 'Reported picture 1' })).toBeInTheDocument();
  await userEvent.keyboard('{Escape}');

  await userEvent.click(screen.getByRole('button', { name: 'Delete for good', hidden: true }));
  expect(calls).toEqual([]);
  await userEvent.click(screen.getByRole('button', { name: 'Yes, delete for good', hidden: true }));
  await waitFor(() => expect(calls).toEqual(['wipe p1']));
  expect(await screen.findByText('Nothing reported')).toBeInTheDocument();
});
