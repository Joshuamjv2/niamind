import { screen } from '@testing-library/react';
import { api } from '@/data/api';
import { PEOPLE } from '@/mocks/data';
import { signedInHandlers } from '@/test/api';
import { renderApp } from '@/test/renderApp';
import { server } from '@/test/server';

describe('an email on someone’s profile', () => {
  const sam = PEOPLE.find((p) => p.id === 'sam')!;
  const card = { person: sam, relation: 'friends' as const, shared: [] };
  beforeEach(() => server.use(...signedInHandlers()));

  it('shows when the server sends it, and nothing in its place when it doesn’t', async () => {
    const asked = vi.spyOn(api, 'personCard').mockResolvedValue({ ...card, email: 'sam@example.com' });
    const { unmount } = renderApp('/people/sam');
    expect(await screen.findByText('sam@example.com')).toBeInTheDocument();
    unmount();
    asked.mockResolvedValue(card);
    renderApp('/people/sam');
    expect(await screen.findByRole('heading', { name: /Sam/ })).toBeInTheDocument();
    expect(screen.queryByText(/@example.com/)).toBeNull();
  });
});
