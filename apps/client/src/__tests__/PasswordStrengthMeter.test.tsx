import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PasswordStrengthMeter } from '../components/auth/PasswordStrengthMeter';
import { PASSWORD_POLICY_MESSAGES } from '../utils/passwordPolicy';

describe('PasswordStrengthMeter (CWB-106)', () => {
  it('renders nothing when empty, shows all 4 strength tiers, and hides duplicate feedback when hideFeedback is true', () => {
    const { container, rerender } = render(<PasswordStrengthMeter password="" />);
    expect(container).toBeEmptyDOMElement();

    rerender(<PasswordStrengthMeter id="strength-id" password="k7m9p2q4" />);
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute('data-strength', 'fair');
    expect(screen.getByText('Trung bình')).toBeInTheDocument();
    expect(screen.getByText(/Hợp lệ\./)).toBeInTheDocument();

    rerender(<PasswordStrengthMeter id="strength-id" password="correct horse" />);
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute('data-strength', 'good');
    expect(screen.getByText('Khá')).toBeInTheDocument();

    rerender(<PasswordStrengthMeter id="strength-id" password="cà phê sữa đá buổi sáng" />);
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute(
      'data-strength',
      'strong',
    );
    expect(screen.getByText('Mạnh')).toBeInTheDocument();

    rerender(<PasswordStrengthMeter id="strength-id" password="password" hideFeedback={true} />);
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute('data-strength', 'weak');
    expect(screen.getByText('Yếu')).toBeInTheDocument();
    expect(screen.queryByText(PASSWORD_POLICY_MESSAGES.commonPassword)).not.toBeInTheDocument();
  });
});
