import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosError, AxiosHeaders } from 'axios';
import { RegisterPage } from '../pages/RegisterPage';
import { authApi } from '../services/auth.api';

// Mock authApi
vi.mock('../services/auth.api', () => ({
  authApi: {
    register: vi.fn(),
  },
}));

describe('RegisterPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  const renderComponent = (initialEntries = ['/register']) => {
    return render(
      <MemoryRouter initialEntries={initialEntries}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<div>Mock Login Page</div>} />
        </Routes>
      </MemoryRouter>,
    );
  };

  it('renders all form fields, labels, and submit button', () => {
    renderComponent();

    expect(screen.getByLabelText(/Họ và tên/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/Số điện thoại/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Mật khẩu/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/^Xác nhận mật khẩu/i)).toBeInTheDocument();
    const consentCheckbox = screen.getByRole('checkbox', { name: /Tôi đồng ý với/i });
    expect(consentCheckbox).not.toBeChecked();
    expect(screen.getByRole('link', { name: 'Điều khoản sử dụng' })).toHaveAttribute(
      'href',
      '/terms',
    );
    expect(screen.getByRole('link', { name: 'Điều khoản sử dụng' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(screen.getByRole('link', { name: 'Chính sách bảo mật' })).toHaveAttribute(
      'href',
      '/privacy',
    );
    expect(screen.getByRole('link', { name: 'Chính sách bảo mật' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(screen.getByRole('button', { name: /^Đăng ký$/i })).toBeInTheDocument();
  });

  it('requires accepting terms and privacy policy before calling register API', async () => {
    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');
    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect(
      await screen.findByText('Bạn phải đồng ý với Điều khoản sử dụng và Chính sách bảo mật'),
    ).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it('validates required fields and display error messages on empty submit', async () => {
    renderComponent();
    const user = userEvent.setup();

    const submitBtn = screen.getByRole('button', { name: /^Đăng ký$/i });
    await user.click(submitBtn);

    expect(await screen.findByText('Họ và tên không được để trống')).toBeInTheDocument();
    expect(screen.getByText('Email không đúng định dạng')).toBeInTheDocument();
    expect(screen.getByText('Mật khẩu phải có ít nhất 8 ký tự')).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it('validates phone number format client-side and has inputMode="tel" (CWB-74)', async () => {
    renderComponent();
    const user = userEvent.setup();

    const phoneInput = screen.getByLabelText(/Số điện thoại/i);
    expect(phoneInput).toHaveAttribute('inputMode', 'tel');

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'test@example.com');
    await user.type(phoneInput, 'abc');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');

    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect(await screen.findByText('Số điện thoại không đúng định dạng')).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();

    // Verify punctuation-only input is also rejected and does not bypass validation
    await user.clear(phoneInput);
    await user.type(phoneInput, '- .');
    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));
    expect(await screen.findByText('Số điện thoại không đúng định dạng')).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it('validates password mismatch', async () => {
    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'DifferentPassword');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));

    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect(await screen.findByText('Mật khẩu xác nhận không khớp')).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it('rejects passwords exceeding 72 UTF-8 bytes', async () => {
    renderComponent();
    const user = userEvent.setup();

    // 19 emojis = 19 * 4 = 76 bytes > 72 bytes
    const longUnicodePassword = '🔒'.repeat(19);

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), longUnicodePassword);
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), longUnicodePassword);

    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect(await screen.findByText('Mật khẩu không được vượt quá 72 bytes')).toBeInTheDocument();
    expect(authApi.register).not.toHaveBeenCalled();
  });

  it('submits valid data strictly without confirmPassword or role, then navigates to /login', async () => {
    const mockRegister = vi.mocked(authApi.register).mockResolvedValueOnce({
      success: true,
      message: 'Đăng ký tài khoản thành công',
      data: {
        id: 'user-1',
        email: 'test@example.com',
        fullName: 'Nguyen Van A',
        phoneNumber: '0912345678',
        role: 'CUSTOMER',
        emailVerifiedAt: null,
      },
    });

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), '  Nguyen Van A  ');
    await user.type(screen.getByLabelText(/^Email/i), '  Test@Example.COM  ');
    await user.type(screen.getByLabelText(/Số điện thoại/i), '  0912345678  ');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));

    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    await waitFor(() => {
      expect(mockRegister).toHaveBeenCalledTimes(1);
    });

    const calledPayload = mockRegister.mock.calls[0][0];
    expect(calledPayload).toEqual({
      fullName: 'Nguyen Van A',
      email: 'test@example.com',
      phoneNumber: '0912345678',
      password: 'SecurePass123!',
      acceptedTerms: true,
    });

    // Ensure strictly no confirmPassword and no role
    expect(calledPayload).not.toHaveProperty('confirmPassword');
    expect(calledPayload).not.toHaveProperty('role');

    // Should navigate to /login
    expect(await screen.findByText('Mock Login Page')).toBeInTheDocument();
  });

  it('maps backend 409 EMAIL_ALREADY_EXISTS error to email field and preserves form data', async () => {
    const headers = new AxiosHeaders();
    const axiosError = new AxiosError(
      'Request failed with status code 409',
      '409',
      { headers } as never,
      {},
      {
        status: 409,
        statusText: 'Conflict',
        headers: {},
        config: { headers } as never,
        data: {
          success: false,
          code: 'EMAIL_ALREADY_EXISTS',
          message: 'Email đã được sử dụng',
        },
      },
    );

    vi.mocked(authApi.register).mockRejectedValueOnce(axiosError);

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'existing@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));

    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect((await screen.findAllByText('Email đã được sử dụng')).length).toBeGreaterThanOrEqual(1);
    expect(document.getElementById('reg-email-error')).toHaveTextContent('Email đã được sử dụng');

    // Verify form values are preserved
    expect(screen.getByLabelText(/Họ và tên/i)).toHaveValue('Nguyen Van A');
    expect(screen.getByLabelText(/^Email/i)).toHaveValue('existing@example.com');
  });

  it('shows the rate-limit message for 429 TOO_MANY_REQUESTS without blaming the email (CWB-78)', async () => {
    const headers = new AxiosHeaders();
    const message = 'Quá nhiều yêu cầu đăng ký từ mạng của bạn. Vui lòng thử lại sau 1 giờ.';
    const axiosError = new AxiosError(
      'Request failed with status code 429',
      '429',
      { headers } as never,
      {},
      {
        status: 429,
        statusText: 'Too Many Requests',
        headers: {},
        config: { headers } as never,
        data: { success: false, code: 'TOO_MANY_REQUESTS', message },
      },
    );
    vi.mocked(authApi.register).mockRejectedValueOnce(axiosError);

    renderComponent();
    const user = userEvent.setup();
    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'new@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));
    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(document.getElementById('reg-email-error')).toBeNull();
  });

  it('maps backend 400 VALIDATION_ERROR field errors properly', async () => {
    const headers = new AxiosHeaders();
    const axiosError = new AxiosError(
      'Request failed with status code 400',
      '400',
      { headers } as never,
      {},
      {
        status: 400,
        statusText: 'Bad Request',
        headers: {},
        config: { headers } as never,
        data: {
          success: false,
          code: 'VALIDATION_ERROR',
          message: 'Dữ liệu đầu vào không hợp lệ',
          details: [
            { field: 'email', message: 'Email không đúng định dạng từ máy chủ' },
            { field: 'fullName', message: 'Họ tên quá dài từ máy chủ' },
          ],
        },
      },
    );

    vi.mocked(authApi.register).mockRejectedValueOnce(axiosError);

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'valid@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));

    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));

    expect(await screen.findByText('Email không đúng định dạng từ máy chủ')).toBeInTheDocument();
    expect(screen.getByText('Họ tên quá dài từ máy chủ')).toBeInTheDocument();
  });

  it('prevents double submission by disabling the submit button during submission', async () => {
    let resolvePromise: (val: unknown) => void = () => {};
    const pendingPromise = new Promise((resolve) => {
      resolvePromise = resolve;
    });

    vi.mocked(authApi.register).mockReturnValueOnce(pendingPromise as never);

    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Nguyen Van A');
    await user.type(screen.getByLabelText(/^Email/i), 'test@example.com');
    await user.type(screen.getByLabelText(/^Mật khẩu/i), 'SecurePass123!');
    await user.type(screen.getByLabelText(/^Xác nhận mật khẩu/i), 'SecurePass123!');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));

    const submitBtn = screen.getByRole('button', { name: /^Đăng ký$/i });
    await user.click(submitBtn);

    expect(screen.getByRole('button', { name: /Đang tạo tài khoản.../i })).toBeDisabled();
    expect(authApi.register).toHaveBeenCalledTimes(1);

    // Try clicking again while disabled
    await user.click(submitBtn);
    expect(authApi.register).toHaveBeenCalledTimes(1);

    // Resolve
    resolvePromise({
      success: true,
      message: 'OK',
      data: {
        id: '1',
        email: 'test@example.com',
        fullName: 'A',
        phoneNumber: null,
        role: 'CUSTOMER',
      },
    });
  });

  it('toggles password and confirm password visibility', async () => {
    renderComponent();
    const user = userEvent.setup();

    const passwordInput = screen.getByLabelText(/^Mật khẩu/i);
    const confirmInput = screen.getByLabelText(/^Xác nhận mật khẩu/i);

    expect(passwordInput).toHaveAttribute('type', 'password');
    expect(confirmInput).toHaveAttribute('type', 'password');

    const togglePassBtn = screen.getByRole('button', { name: 'Hiện mật khẩu' });
    const toggleConfirmBtn = screen.getByRole('button', { name: 'Hiện mật khẩu nhập lại' });

    await user.click(togglePassBtn);
    expect(passwordInput).toHaveAttribute('type', 'text');

    await user.click(toggleConfirmBtn);
    expect(confirmInput).toHaveAttribute('type', 'text');

    await user.click(togglePassBtn);
    expect(passwordInput).toHaveAttribute('type', 'password');
  });

  it('shows live password strength indicator, blocks weak/common/email-local passwords inline, and accepts Unicode passphrases (CWB-106)', async () => {
    vi.mocked(authApi.register).mockResolvedValueOnce({
      success: true,
      message: 'OK',
      data: {
        id: 'u-passphrase',
        email: 'minhanh@example.com',
        fullName: 'Minh Anh',
        phoneNumber: null,
        role: 'CUSTOMER',
        emailVerifiedAt: null,
      },
    });
    renderComponent();
    const user = userEvent.setup();

    await user.type(screen.getByLabelText(/Họ và tên/i), 'Minh Anh');
    await user.type(screen.getByLabelText(/^Email/i), 'minhanh@example.com');
    await user.click(screen.getByRole('checkbox', { name: /Tôi đồng ý với/i }));

    const passwordInput = screen.getByLabelText(/^Mật khẩu/i);
    const confirmInput = screen.getByLabelText(/^Xác nhận mật khẩu/i);

    await user.type(passwordInput, '12345678');
    await user.type(confirmInput, '12345678');
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute('data-strength', 'weak');
    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));
    expect(document.getElementById('reg-password-error')).toHaveTextContent(/phổ biến/i);
    expect(authApi.register).not.toHaveBeenCalled();

    await user.clear(passwordInput);
    await user.clear(confirmInput);
    await user.type(passwordInput, 'MyMinhAnh2026!');
    await user.type(confirmInput, 'MyMinhAnh2026!');
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute('data-strength', 'weak');
    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));
    expect(document.getElementById('reg-password-error')).toHaveTextContent(/email/i);
    expect(authApi.register).not.toHaveBeenCalled();

    await user.clear(passwordInput);
    await user.clear(confirmInput);
    await user.type(passwordInput, 'cà phê sữa đá buổi sáng');
    await user.type(confirmInput, 'cà phê sữa đá buổi sáng');
    expect(screen.getByTestId('password-strength-meter')).toHaveAttribute(
      'data-strength',
      'strong',
    );
    await user.click(screen.getByRole('button', { name: /^Đăng ký$/i }));
    await waitFor(() => {
      expect(authApi.register).toHaveBeenCalledTimes(1);
    });
  });
});
