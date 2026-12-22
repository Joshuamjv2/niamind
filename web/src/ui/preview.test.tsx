import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FaceButton } from './FaceButton';
import { SpacePhotos } from '@/features/spaces/SpacePhotos';
import { PEOPLE } from '@/mocks/data';
import type { PostPhoto } from '@/data/api';

const photo = (id: string): PostPhoto =>
  ({
    id,
    width: 800,
    height: 600,
    placeholder: '#ccc',
    alt_text: null,
    variants: [{ url: `https://x/${id}.jpg`, width: 800, height: 600 }],
  }) as unknown as PostPhoto;

describe('every picture opens big', () => {
  it('a face', async () => {
    const amina = PEOPLE.find((p) => p.id === 'amina')!;
    render(<FaceButton a={amina.avatar} label="Amina" size={56} />);
    await userEvent.click(screen.getByRole('button', { name: 'See Amina’s face bigger' }));
    const big = await screen.findByRole('dialog');
    expect(within(big).getByRole('img', { name: 'Amina' })).toBeInTheDocument();
  });

  it('a space’s photos, one after another', async () => {
    render(<SpacePhotos photos={[photo('a'), photo('b')]} title="Night owls" />);
    await userEvent.click(screen.getByRole('button', { name: 'Open Night owls, photo 2 of 2' }));
    const big = await screen.findByRole('dialog', { name: 'Photo 2 of 2' });
    expect(within(big).getByRole('img', { name: 'Night owls, photo 2 of 2' })).toHaveAttribute(
      'src',
      'https://x/b.jpg',
    );
  });
});
