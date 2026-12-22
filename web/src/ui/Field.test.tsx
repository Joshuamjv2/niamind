import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Field, PasswordField } from './Field';

function Form() {
  const [handle, setHandle] = useState('');
  const [password, setPassword] = useState('');
  return (
    <>
      <Field label="Handle" value={handle} onChange={(e) => setHandle(e.target.value)} hint="3 to 20 letters." />
      <PasswordField
        label="Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        hint="At least 10 characters."
        error={password === 'bad' ? 'Too short.' : undefined}
      />
    </>
  );
}

describe('form fields', () => {
  it('are named by their placeholder, still labelled for screen readers', () => {
    render(<Form />);
    expect(screen.getByLabelText('Handle')).toHaveAttribute('placeholder', 'Handle');
    expect(screen.getByLabelText('Password')).toHaveAttribute('placeholder', 'Password');
  });

  it('show a hint only while you are in the field or it has something in it; errors always', async () => {
    const user = userEvent.setup();
    render(<Form />);
    expect(screen.queryByText('3 to 20 letters.')).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Handle'));
    expect(screen.getByText('3 to 20 letters.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Handle'), 'josh');
    await user.click(screen.getByLabelText('Password'));
    expect(screen.getByText('3 to 20 letters.')).toBeInTheDocument(); // it has something in it
    await user.type(screen.getByLabelText('Password'), 'bad');
    await user.tab();
    expect(screen.getByRole('alert')).toHaveTextContent('Too short.');
  });
});
