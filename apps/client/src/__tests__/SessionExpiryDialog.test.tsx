import { useRef, useState } from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { SessionExpiryDialog } from '../components/auth/SessionExpiryDialog';

function DialogKeyboardHarness({ canExtend = true }: { canExtend?: boolean }) {
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  return (
    <div>
      <input ref={inputRef} aria-label="Ghi chú đang nhập" />
      <button
        type="button"
        onClick={() => {
          inputRef.current?.focus();
          setOpen(true);
        }}
      >
        Mở cảnh báo
      </button>
      <SessionExpiryDialog
        open={open}
        remainingSeconds={295}
        canExtend={canExtend}
        isExtending={false}
        error={null}
        onExtend={vi.fn()}
        onDismiss={() => setOpen(false)}
        onRelogin={vi.fn()}
      />
    </div>
  );
}

describe('SessionExpiryDialog (CWB-102)', () => {
  it('renders extendable warning with autofocused extend button, live countdown, and no logout button', () => {
    const onExtend = vi.fn();
    const onDismiss = vi.fn();

    render(
      <SessionExpiryDialog
        open={true}
        remainingSeconds={295}
        canExtend={true}
        isExtending={false}
        error={null}
        onExtend={onExtend}
        onDismiss={onDismiss}
        onRelogin={vi.fn()}
      />,
    );

    const dialog = screen.getByRole('dialog', { name: /Phiên đăng nhập sắp hết hạn/i });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByTestId('session-expiry-countdown')).toHaveTextContent('04:55');
    expect(screen.getByTestId('session-extend-btn')).toHaveFocus();
    expect(screen.queryByRole('button', { name: /Đăng xuất/i })).not.toBeInTheDocument();
  });

  it('switches to max-session-lifetime notice when canExtend is false', () => {
    render(
      <SessionExpiryDialog
        open={true}
        remainingSeconds={120}
        canExtend={false}
        isExtending={false}
        error={null}
        onExtend={vi.fn()}
        onDismiss={vi.fn()}
        onRelogin={vi.fn()}
      />,
    );

    expect(
      screen.getByRole('dialog', { name: /Phiên làm việc sắp đạt giới hạn tối đa/i }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('session-extend-btn')).not.toBeInTheDocument();
    expect(screen.getByTestId('session-max-ack-btn')).toBeInTheDocument();
    expect(screen.getByTestId('session-relogin-btn')).toBeInTheDocument();
  });

  it('restores keyboard focus to the active form element when dismissed with Escape', async () => {
    const user = userEvent.setup();
    render(<DialogKeyboardHarness />);

    const input = screen.getByLabelText('Ghi chú đang nhập');
    const trigger = screen.getByRole('button', { name: 'Mở cảnh báo' });
    await user.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(input).toHaveFocus();
  });

  it('disables actions, blocks Escape, and renders error when isExtending or error is set', async () => {
    const user = userEvent.setup();
    const onDismiss = vi.fn();

    const { rerender } = render(
      <SessionExpiryDialog
        open={true}
        remainingSeconds={180}
        canExtend={true}
        isExtending={true}
        error={null}
        onExtend={vi.fn()}
        onDismiss={onDismiss}
        onRelogin={vi.fn()}
      />,
    );

    expect(screen.getByTestId('session-extend-btn')).toBeDisabled();
    expect(screen.getByTestId('session-extend-btn')).toHaveTextContent('Đang gia hạn...');
    expect(screen.getByTestId('session-dismiss-btn')).toBeDisabled();

    await user.keyboard('{Escape}');
    expect(onDismiss).not.toHaveBeenCalled();

    rerender(
      <SessionExpiryDialog
        open={true}
        remainingSeconds={180}
        canExtend={true}
        isExtending={false}
        error="Không thể gia hạn phiên lúc này."
        onExtend={vi.fn()}
        onDismiss={onDismiss}
        onRelogin={vi.fn()}
      />,
    );

    expect(screen.getByTestId('session-extend-error')).toHaveTextContent(
      'Không thể gia hạn phiên lúc này.',
    );
  });
});
