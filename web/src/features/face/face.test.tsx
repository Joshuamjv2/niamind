import { useState } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/server';
import { API, USER, signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { FaceMaker } from './FaceMaker';
import { START_FACE, drawFace, shuffleFace, toFace, FACE_CHOICES, type Face } from '@/ui/face';
import { ME } from '@/mocks/data';

function Maker({ start = START_FACE }: { start?: Face }) {
  const [face, setFace] = useState(start);
  return (
    <>
      <FaceMaker value={face} onChange={setFace} />
      <output data-testid="face">{JSON.stringify(face)}</output>
    </>
  );
}
const current = () => JSON.parse(screen.getByTestId('face').textContent!) as Face;

describe('the face', () => {
  it('draws every choice of every part', () => {
    for (const [part, opts] of Object.entries(FACE_CHOICES)) {
      for (const [id] of opts) expect(drawFace({ ...START_FACE, [part]: id }).length).toBeGreaterThan(5);
    }
  });

  it('keeps only real choices from whatever it is given', () => {
    const f = toFace({ hair: 'locs_up', bg: '#cbeae4', top: 'url(javascript:x)', shirt: '#000000', beard: '<b>' });
    expect(f.hair).toBe('locs_up');
    expect(f.bg).toBe('#cbeae4');
    expect(f.top).toBe(START_FACE.top);
    expect(f.beard).toBe('none');
    expect(Object.keys(f).sort()).toEqual(Object.keys(START_FACE).sort());
    // an avatar in the old shape still draws: its colours are kept where they fit
    expect(toFace({ bg: '#F5C242', skin: '#8D5524', hair: '#1B1B1B', shirt: '#E5533D' }).skin).toBe('#8D5524');
  });

  it('shuffles into a valid face', () => {
    for (let i = 0; i < 30; i++) {
      const f = shuffleFace();
      expect(toFace(f)).toEqual(f);
    }
  });
});

describe('the face maker', () => {
  it('each option shows your face with that one thing changed, and tapping it picks it', async () => {
    render(<Maker />);
    await userEvent.click(screen.getByRole('tab', { name: 'Hair' }));
    const locs = screen.getByRole('button', { name: 'Short locs' });
    expect(locs).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(locs);
    expect(current().hair).toBe('locs_short');
    expect(screen.getByRole('button', { name: 'Short locs' })).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Auburn' }));
    expect(current().hair_colour).toBe('#A0461F');
  });

  it('a hijab asks for its colour and hides earrings', async () => {
    render(<Maker />);
    await userEvent.click(screen.getByRole('tab', { name: 'Hair' }));
    await userEvent.click(screen.getByRole('button', { name: 'Hijab' }));
    expect(screen.getByText('Hijab colour')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Extras' }));
    expect(screen.queryByText('Earrings')).not.toBeInTheDocument();
    expect(screen.getByText('Facial hair')).toBeInTheDocument();
  });

  it('Undo takes back a shuffle', async () => {
    render(<Maker />);
    expect(screen.queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Shuffle' }));
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(current()).toEqual(START_FACE);
  });
});

describe('saving your face', () => {
  afterEach(() => localStorage.clear());

  it('from Settings, sends only real choices to the server', async () => {
    let sent: unknown = null;
    server.use(
      ...signedInHandlers(),
      http.patch(`${API}/v1/me/profile`, async ({ request }) => {
        sent = await request.json();
        const face = (sent as { avatar_drawn: Face }).avatar_drawn;
        return HttpResponse.json({ ...USER, profile: { ...USER.profile, avatar_drawn: face, avatar: face } });
      }),
    );
    renderApp('/settings');
    await userEvent.click(await screen.findByRole('button', { name: 'Change your face' }));
    const sheet = screen.getByRole('dialog', { name: 'Make your face' });
    await userEvent.click(within(sheet).getByRole('tab', { name: 'Extras' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Beard' }));
    await userEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(sent).not.toBeNull());
    const face = (sent as { avatar_drawn: Face }).avatar_drawn;
    expect(face.beard).toBe('beard');
    expect(toFace(face)).toEqual(face);
    expect(await screen.findByText('Saved. That’s you, everywhere on Niamind.')).toBeInTheDocument();
    expect(ME.avatar.beard).toBe('beard'); // your sample posts show it too
  });

  it('on your profile, your face opens big with a pencil that goes to changing it', async () => {
    server.use(...signedInHandlers());
    renderApp('/profile');
    await userEvent.click(await screen.findByRole('button', { name: /face bigger$/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Change your face' }));
    expect(screen.getByRole('dialog', { name: 'Make your face' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: /^Photo/ })).toBeNull();
  });

  it('in the welcome, This is me saves it and moves on to spaces', async () => {
    let saved = false;
    server.use(
      ...signedInHandlers(),
      http.patch(`${API}/v1/me/profile`, async ({ request }) => {
        saved = true;
        const face = ((await request.json()) as { avatar_drawn: Face }).avatar_drawn;
        return HttpResponse.json({ ...USER, profile: { ...USER.profile, avatar_drawn: face, avatar: face } });
      }),
    );
    renderApp('/welcome');
    await userEvent.click(await screen.findByRole('button', { name: 'Make my face' }));
    expect(screen.getByRole('heading', { name: 'Now, your face.' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'This is me' }));
    expect(await screen.findByText('Step 3 of 5')).toBeInTheDocument();
    expect(saved).toBe(true);
  });
});
