import { describe, it, expect, vi, beforeEach } from 'vitest';
import nodemailer from 'nodemailer';
import {
  NotificationService,
  BookingConfirmationEmailPayload,
  BookingCancellationEmailPayload,
} from '../services/notification.service.js';
import * as icsUtil from '../utils/ics.util.js';

describe('NotificationService (Unit)', () => {
  let mockSendMail: ReturnType<typeof vi.fn>;
  let mockTransporter: any;

  beforeEach(() => {
    vi.restoreAllMocks();
    mockSendMail = vi.fn().mockResolvedValue({ messageId: 'test-message-id-123' });
    mockTransporter = {
      sendMail: mockSendMail,
    };
    vi.spyOn(nodemailer, 'createTransport').mockReturnValue(mockTransporter);
  });

  it('sends booking confirmation email with sanitized details and valid format', async () => {
    const service = new NotificationService({
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'test@gmail.com',
      smtpPass: 'app-password-123',
      smtpFrom: '"Co-Space Working" <no-reply@co-space.local>',
    });

    const payload: BookingConfirmationEmailPayload = {
      recipientEmail: 'customer@example.com',
      customerName: 'Nguyen Van A',
      bookingCode: 'CS-20261013-ABCD',
      roomName: 'Creative Room 101',
      startTime: new Date('2026-10-14T09:00:00Z'),
      endTime: new Date('2026-10-14T11:00:00Z'),
      totalAmount: '200000.00',
    };

    const result = await service.sendBookingConfirmation(payload);

    expect(result).toBe(true);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const mailOptions = mockSendMail.mock.calls[0][0];
    expect(mailOptions.to).toBe('customer@example.com');
    expect(mailOptions.subject).toContain('Xác nhận đặt phòng');
    expect(mailOptions.subject).toContain('CS-20261013-ABCD');
    expect(mailOptions.html).toContain('Nguyen Van A');
    expect(mailOptions.html).toContain('Creative Room 101');
    expect(mailOptions.html).toContain('CS-20261013-ABCD');
    expect(mailOptions.html).toContain('200.000');
  });

  it.each([
    [false, 'chưa thanh toán', 'tiền mặt hoặc chuyển khoản QR tại quầy'],
    [true, 'Đơn đã được thanh toán.', null],
  ])(
    'sends a booking reminder with Vietnam time, check-in and payment guidance (paid=%s, CWB-80)',
    async (isPaid, paymentText, unpaidHint) => {
      const service = new NotificationService({
        smtpHost: 'smtp.gmail.com',
        smtpPort: 587,
        smtpUser: 'test@gmail.com',
        smtpPass: 'app-password-123',
        smtpFrom: '"Co-Space Working" <no-reply@co-space.local>',
      });

      const result = await service.sendBookingReminder({
        recipientEmail: 'customer@example.com',
        customerName: '<img src=x onerror=alert(1)>',
        bookingCode: 'CS-20261014-ABCD',
        roomName: 'Room <script>alert(1)</script>',
        startTime: new Date('2026-10-14T02:00:00Z'),
        endTime: new Date('2026-10-14T04:00:00Z'),
        totalAmount: '200000.00',
        isPaid,
      });

      expect(result).toBe(true);
      const mail = mockSendMail.mock.calls[0][0];
      expect(mail.to).toBe('customer@example.com');
      expect(mail.subject).toContain('Nhắc lịch CS-20261014-ABCD');
      // 02:00 UTC = 09:00 in Asia/Ho_Chi_Minh.
      expect(mail.html).toContain('09:00');
      expect(mail.html).toContain('11:00');
      expect(mail.html).toContain('Check-in');
      expect(mail.html).toContain(paymentText);
      if (unpaidHint) {
        expect(mail.html).toContain(unpaidHint);
        expect(mail.html).toContain('200.000');
      }
      expect(mail.html).not.toContain('<script>');
      expect(mail.html).not.toContain('<img');
      expect(mail.html).toContain('&lt;script&gt;');
    },
  );

  it('sends booking cancellation email with reason', async () => {
    const service = new NotificationService({
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'test@gmail.com',
      smtpPass: 'app-password-123',
      smtpFrom: '"Co-Space Working" <no-reply@co-space.local>',
    });

    const payload: BookingCancellationEmailPayload = {
      recipientEmail: 'customer@example.com',
      customerName: 'Nguyen Van A',
      bookingCode: 'CS-20261013-ABCD',
      roomName: 'Creative Room 101',
      startTime: new Date('2026-10-14T09:00:00Z'),
      endTime: new Date('2026-10-14T11:00:00Z'),
      reason: 'Khách yêu cầu hủy sớm trước 2 tiếng',
    };

    const result = await service.sendBookingCancellation(payload);

    expect(result).toBe(true);
    expect(mockSendMail).toHaveBeenCalledTimes(1);
    const mailOptions = mockSendMail.mock.calls[0][0];
    expect(mailOptions.to).toBe('customer@example.com');
    expect(mailOptions.subject).toContain('Thông báo hủy đặt phòng');
    expect(mailOptions.subject).toContain('CS-20261013-ABCD');
    expect(mailOptions.html).toContain('Khách yêu cầu hủy sớm trước 2 tiếng');
  });

  it('handles SMTP error gracefully without throwing, returning false and logging safely', async () => {
    const consoleErrorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mockSendMail.mockRejectedValue(new Error('Connection timeout to SMTP server'));

    const service = new NotificationService({
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: 'test@gmail.com',
      smtpPass: 'app-password-123',
      smtpFrom: '"Co-Space Working" <no-reply@co-space.local>',
    });

    const payload: BookingConfirmationEmailPayload = {
      recipientEmail: 'customer@example.com',
      customerName: 'Nguyen Van A',
      bookingCode: 'CS-20261013-ABCD',
      roomName: 'Creative Room 101',
      startTime: new Date('2026-10-14T09:00:00Z'),
      endTime: new Date('2026-10-14T11:00:00Z'),
      totalAmount: '200000.00',
    };

    // Must NOT throw
    const result = await service.sendBookingConfirmation(payload);

    expect(result).toBe(false);
    expect(consoleErrorSpy).toHaveBeenCalled();
  });

  it('runs in fallback test mode when SMTP credentials are not configured without crashing', async () => {
    const consoleWarnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const service = new NotificationService({
      smtpHost: 'smtp.gmail.com',
      smtpPort: 587,
      smtpUser: '',
      smtpPass: '',
      smtpFrom: '"Co-Space Working" <no-reply@co-space.local>',
    });

    const payload: BookingConfirmationEmailPayload = {
      recipientEmail: 'customer@example.com',
      customerName: 'Nguyen Van A',
      bookingCode: 'CS-20261013-ABCD',
      roomName: 'Creative Room 101',
      startTime: new Date('2026-10-14T09:00:00Z'),
      endTime: new Date('2026-10-14T11:00:00Z'),
      totalAmount: '200000.00',
    };

    const result = await service.sendBookingConfirmation(payload);

    expect(result).toBe(false);
    expect(mockSendMail).not.toHaveBeenCalled();
    expect(consoleWarnSpy).toHaveBeenCalledWith(
      expect.stringContaining('SMTP unconfigured; email delivery disabled'),
    );
  });

  const payload = {
    recipientEmail: 'customer@example.com',
    customerName: 'Customer',
    bookingCode: 'CS-20261013-ABCD',
    roomName: 'Room',
    startTime: '2026-10-14T09:00:00Z',
    endTime: '2026-10-14T10:00:00Z',
    totalAmount: '100000',
  };

  describe.each(['confirmation', 'cancellation'] as const)('%s HTML safety', (operation) => {
    it.each([
      ['Tiến & < > " \'', 'Tiến &amp; &lt; &gt; &quot; &#39;'],
      ['<b>Tiến</b>', '&lt;b&gt;Tiến&lt;/b&gt;'],
      [
        '</strong><a href="https://example.com">Click</a>',
        '&lt;/strong&gt;&lt;a href=&quot;https://example.com&quot;&gt;Click&lt;/a&gt;',
      ],
      ['&lt;b&gt;', '&amp;lt;b&amp;gt;'],
      ['Phòng họp Nguyễn Tiến', 'Phòng họp Nguyễn Tiến'],
    ])('renders %j as literal text without changing the payload', async (input, escaped) => {
      const service = new NotificationService({ smtpUser: 'test-user', smtpPass: 'test-pass' });
      const emailPayload = Object.freeze({
        ...payload,
        customerName: input,
        bookingCode: input,
        roomName: input,
        reason: input,
      });
      const original = { ...emailPayload };

      const result =
        operation === 'confirmation'
          ? await service.sendBookingConfirmation(emailPayload)
          : await service.sendBookingCancellation(emailPayload);

      expect(result).toBe(true);
      expect(mockSendMail).toHaveBeenCalledTimes(1);
      const mail = mockSendMail.mock.calls[0][0];
      expect(mail.html).toContain(`<strong>${escaped}</strong>`);
      expect(mail.html).toContain(`<strong>Mã đặt phòng:</strong> ${escaped}</p>`);
      expect(mail.html).toContain(`<strong>Phòng:</strong> ${escaped}</p>`);
      expect(mail.text).toContain(`Xin chào ${input},`);
      expect(mail.text).toContain(`Đơn đặt phòng ${input} tại ${input}`);
      if (operation === 'cancellation') {
        expect(mail.html).toContain(`<strong>Lý do hủy:</strong> ${escaped}</p>`);
        expect(mail.text).toContain(`Lý do hủy: ${input}`);
      }
      expect(mail.subject).toBe(
        operation === 'confirmation'
          ? `[Co-Space] Xác nhận đặt phòng ${input} - ${input}`
          : `[Co-Space] Thông báo hủy đặt phòng ${input}`,
      );
      expect(mail.to).toBe(payload.recipientEmail);
      if (input !== escaped) expect(mail.html).not.toContain(input);
      expect(emailPayload).toEqual(original);
    });
  });

  it('escapes the fallback amount only in HTML', async () => {
    const service = new NotificationService({ smtpUser: 'test-user', smtpPass: 'test-pass' });
    const totalAmount = '<b>Tiền & "phí"</b>';
    expect(await service.sendBookingConfirmation({ ...payload, totalAmount })).toBe(true);
    const mail = mockSendMail.mock.calls[0][0];
    expect(mail.html).toContain(
      '<strong>Tổng tiền:</strong> &lt;b&gt;Tiền &amp; &quot;phí&quot;&lt;/b&gt;</p>',
    );
    expect(mail.html).not.toContain(totalAmount);
    expect(mail.text).toContain(`Tổng tiền: ${totalAmount}`);
  });

  it.each([undefined, null, ''])('keeps the default cancellation reason for %j', async (reason) => {
    const service = new NotificationService({ smtpUser: 'test-user', smtpPass: 'test-pass' });
    expect(await service.sendBookingCancellation({ ...payload, reason })).toBe(true);
    const mail = mockSendMail.mock.calls[0][0];
    expect(mail.html).toContain('Theo yêu cầu của khách hàng');
    expect(mail.text).toContain('Lý do hủy: Theo yêu cầu của khách hàng');
  });

  it('disables an invalid injected configuration without creating a transport, warning only once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const service = new NotificationService({
      smtpUser: 'secret-user',
      smtpPass: 'secret-pass',
      smtpPort: 0,
    });
    expect(nodemailer.createTransport).not.toHaveBeenCalled();
    expect(await service.sendBookingConfirmation(payload)).toBe(false);
    expect(await service.sendBookingCancellation(payload)).toBe(false);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('SMTP invalid; email delivery disabled; fields=SMTP_PORT'),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-');
  });

  it.each(['confirmation', 'cancellation'] as const)(
    'redacts %s failures and allowlists error codes',
    async (operation) => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {});
      const service = new NotificationService({ smtpUser: 'secret-user', smtpPass: 'secret-pass' });
      const send = () =>
        operation === 'confirmation'
          ? service.sendBookingConfirmation(payload)
          : service.sendBookingCancellation(payload);
      for (const code of ['EAUTH', 'ETIMEDOUT', 'secret-pass']) {
        mockSendMail.mockRejectedValue(
          Object.assign(new Error('secret-user secret-pass SMTP response'), {
            code,
            response: 'secret-pass',
          }),
        );
        expect(await send()).toBe(false);
        expect(errorLog).toHaveBeenLastCalledWith(
          `[Email] ${operation} delivery failed for ${payload.bookingCode}; code=${code === 'secret-pass' ? 'UNKNOWN' : code}`,
        );
      }
      expect(JSON.stringify(errorLog.mock.calls)).not.toContain('secret-');
      mockSendMail.mockResolvedValue({ messageId: 'accepted' });
      expect(await send()).toBe(true);
    },
  );
  describe('payment receipt (CWB-89)', () => {
    const payload = {
      recipientEmail: 'customer@example.com',
      customerName: '<b>Hà</b>',
      bookingCode: 'CS-20261120-ABCD',
      roomName: 'Phòng <script>x</script>',
      startTime: new Date('2026-11-20T03:00:00Z'),
      endTime: new Date('2026-11-20T05:00:00Z'),
      totalAmount: '250000.00',
      paymentMethod: 'QR' as const,
      paidAt: new Date('2026-11-19T02:15:00Z'),
    };

    it('sends amount, method and Vietnam payment time with every value HTML-escaped', async () => {
      const service = new NotificationService({ smtpUser: 'test-user', smtpPass: 'test-pass' });

      expect(await service.sendPaymentReceipt(payload)).toBe(true);

      const mail = mockSendMail.mock.calls[0][0];
      expect(mail.to).toBe('customer@example.com');
      expect(mail.subject).toBe('[Co-Space] Biên nhận thanh toán CS-20261120-ABCD');
      expect(mail.html).toContain('250.000');
      expect(mail.html).toContain('Chuyển khoản / QR');
      expect(mail.html).toContain('09:15');
      expect(mail.html).not.toContain('<script>');
      expect(mail.html).not.toContain('<b>Hà</b>');
      expect(mail.html).toContain('&lt;b&gt;Hà&lt;/b&gt;');
      expect(mail.text).toContain('Phương thức: Chuyển khoản / QR');
    });

    it('returns false without throwing when SMTP fails', async () => {
      const service = new NotificationService({ smtpUser: 'test-user', smtpPass: 'test-pass' });
      mockSendMail.mockRejectedValue(Object.assign(new Error('boom'), { code: 'ECONNECTION' }));
      vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(await service.sendPaymentReceipt({ ...payload, paymentMethod: 'CASH' })).toBe(false);
    });
  });

  describe('venue contact footer across booking emails (CWB-101)', () => {
    it('renders escaped contact details, opening hours, and https map link in all 6 booking emails', async () => {
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        {
          address: 'Tầng 5 & <b>Quận 1</b>',
          hotline: '028 3822 8899',
          email: 'desk@cospace.example',
          mapsUrl: 'https://maps.google.com/?q=Co-Space',
        },
      );

      const base = {
        recipientEmail: 'customer@example.com',
        customerName: 'Nguyen Van A',
        bookingCode: 'CS-20261128-ABCD',
        roomName: 'Room A',
        startTime: new Date('2026-11-29T02:00:00Z'),
        endTime: new Date('2026-11-29T04:00:00Z'),
      };

      await service.sendBookingConfirmation({ ...base, totalAmount: '200000' });
      await service.sendBookingRescheduled({ ...base, totalAmount: '200000', reason: 'Đổi giờ' });
      await service.sendBookingReminder({ ...base, totalAmount: '200000', isPaid: false });
      await service.sendPaymentReceipt({
        ...base,
        totalAmount: '200000',
        paymentMethod: 'CASH',
        paidAt: new Date('2026-11-28T09:00:00Z'),
      });
      await service.sendBookingCancellation({ ...base, reason: 'Bận đột xuất' });
      await service.sendBookingRoomUnavailable({
        ...base,
        totalAmount: '200000',
        isPaid: false,
        cause: 'ROOM_MAINTENANCE',
        reason: 'Bảo trì điều hòa',
      });

      expect(mockSendMail).toHaveBeenCalledTimes(6);
      for (const [mail] of mockSendMail.mock.calls) {
        expect(mail.html).toContain('Tầng 5 &amp; &lt;b&gt;Quận 1&lt;/b&gt;');
        expect(mail.html).not.toContain('<b>Quận 1</b>');
        expect(mail.html).toContain('028 3822 8899');
        expect(mail.html).toContain('desk@cospace.example');
        expect(mail.html).toContain('07:00 – 22:00 (GMT+7)');
        expect(mail.html).toContain('https://maps.google.com/?q=Co-Space');
        expect(mail.text).toContain('Tầng 5 & <b>Quận 1</b>');
        expect(mail.text).toContain('07:00 – 22:00 (GMT+7)');
      }
    });

    it('omits map link cleanly when mapsUrl is null', async () => {
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        {
          address: '123 Nguyễn Huệ, Quận 1',
          hotline: '028 3822 8899',
          email: 'desk@cospace.example',
          mapsUrl: null,
        },
      );

      await service.sendBookingConfirmation({
        recipientEmail: 'customer@example.com',
        customerName: 'Nguyen Van A',
        bookingCode: 'CS-20261128-NOMAP',
        roomName: 'Room A',
        startTime: new Date('2026-11-29T02:00:00Z'),
        endTime: new Date('2026-11-29T04:00:00Z'),
        totalAmount: '200000',
      });

      expect(mockSendMail).toHaveBeenCalledTimes(1);
      const [mail] = mockSendMail.mock.calls[0];
      expect(mail.html).toContain('123 Nguyễn Huệ, Quận 1');
      expect(mail.html).not.toContain('Xem bản đồ');
      expect(mail.text).not.toContain('Bản đồ:');
    });
  });

  describe('ICS calendar attachments (CWB-105)', () => {
    const contact = {
      address: '123 Nguyễn Huệ, Quận 1',
      hotline: '028 3822 8899',
      email: 'desk@cospace.example',
      mapsUrl: null,
    };

    const baseBooking = {
      bookingId: '11111111-1111-4111-8111-111111111111',
      recipientEmail: 'customer@example.com',
      customerName: 'Nguyen Van A',
      bookingCode: 'CS-20261128-ICS1',
      roomName: 'Phòng Họp Alpha, Tầng 2',
      startTime: new Date('2026-11-29T02:00:00Z'),
      endTime: new Date('2026-11-29T04:00:00Z'),
    };

    it('attaches icalEvent on confirm (REQUEST seq 0), reschedule (REQUEST seq 2), and cancel (CANCEL seq 3)', async () => {
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        contact,
      );

      await service.sendBookingConfirmation({
        ...baseBooking,
        sequence: 0,
        dtStamp: new Date('2026-11-28T07:30:00Z'),
        totalAmount: '200000',
      });
      await service.sendBookingRescheduled({
        ...baseBooking,
        sequence: 2,
        totalAmount: '200000',
        reason: 'Đổi giờ',
      });
      await service.sendBookingCancellation({
        ...baseBooking,
        sequence: 3,
        reason: 'Bận đột xuất',
      });

      expect(mockSendMail).toHaveBeenCalledTimes(3);
      const [confirmMail, rescheduleMail, cancelMail] = mockSendMail.mock.calls.map(([m]) => m);

      expect(confirmMail.attachments).toBeUndefined();
      expect(confirmMail.icalEvent).toMatchObject({
        filename: 'CS-20261128-ICS1.ics',
        method: 'REQUEST',
      });
      expect(confirmMail.icalEvent.content).toContain(
        'UID:booking-11111111-1111-4111-8111-111111111111@co-space.local',
      );
      expect(confirmMail.icalEvent.content).toContain('DTSTAMP:20261128T073000Z');
      expect(confirmMail.icalEvent.content).toContain('SEQUENCE:0');
      expect(confirmMail.icalEvent.content).toContain('TZID:Asia/Ho_Chi_Minh');

      expect(rescheduleMail.icalEvent).toMatchObject({
        filename: 'CS-20261128-ICS1.ics',
        method: 'REQUEST',
      });
      expect(rescheduleMail.icalEvent.content).toContain('SEQUENCE:2');
      expect(rescheduleMail.icalEvent.content).toContain('STATUS:CONFIRMED');

      expect(cancelMail.icalEvent).toMatchObject({
        filename: 'CS-20261128-ICS1.ics',
        method: 'CANCEL',
      });
      expect(cancelMail.icalEvent.content).toContain('SEQUENCE:3');
      expect(cancelMail.icalEvent.content).toContain('STATUS:CANCELLED');
    });

    it('does not attach icalEvent to reminder, payment receipt, or room unavailable emails', async () => {
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        contact,
      );

      await service.sendBookingReminder({ ...baseBooking, totalAmount: '200000', isPaid: false });
      await service.sendPaymentReceipt({
        ...baseBooking,
        totalAmount: '200000',
        paymentMethod: 'CASH',
        paidAt: new Date('2026-11-28T09:00:00Z'),
      });
      await service.sendBookingRoomUnavailable({
        ...baseBooking,
        totalAmount: '200000',
        isPaid: false,
        cause: 'ROOM_MAINTENANCE',
        reason: 'Bảo trì',
      });

      expect(mockSendMail).toHaveBeenCalledTimes(3);
      for (const [mail] of mockSendMail.mock.calls) {
        expect(mail.icalEvent).toBeUndefined();
      }
    });

    it('still sends email normally when ICS generation throws (AC4)', async () => {
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        contact,
      );
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      vi.spyOn(icsUtil, 'buildBookingIcs').mockImplementation(() => {
        throw new Error('ICS generation failed');
      });

      const ok = await service.sendBookingConfirmation({
        ...baseBooking,
        sequence: 0,
        totalAmount: '200000',
      });

      expect(ok).toBe(true);
      expect(mockSendMail).toHaveBeenCalledTimes(1);
      const [mail] = mockSendMail.mock.calls[0];
      expect(mail.icalEvent).toBeUndefined();
      expect(mail.html).toContain('CS-20261128-ICS1');
      expect(errSpy).toHaveBeenCalled();
    });
  });

  describe('Booking Series Summary Emails & ICS (CWB-107)', () => {
    const contact = {
      address: '123 Nguyễn Huệ, Quận 1',
      hotline: '028 3822 8899',
      email: 'desk@cospace.example',
      mapsUrl: null,
    };

    const baseSeriesPayload = {
      seriesId: '22222222-2222-4222-8222-222222222222',
      recipientEmail: 'customer@example.com',
      customerName: 'Nguyen Van A',
      roomId: 'room-1',
      roomName: 'Phòng Định Kỳ Alpha',
      intervalWeeks: 1,
      requestedOccurrences: 3,
      anchorStartTime: new Date('2026-12-15T02:00:00Z'),
      anchorEndTime: new Date('2026-12-15T04:00:00Z'),
      dtStamp: new Date('2026-12-14T00:00:00Z'),
      sessions: [
        {
          bookingId: 'b1',
          bookingCode: 'CS-20261215-AA11',
          seriesIndex: 1,
          roomId: 'room-1',
          roomName: 'Phòng Định Kỳ Alpha',
          startTime: new Date('2026-12-15T02:00:00Z'),
          endTime: new Date('2026-12-15T04:00:00Z'),
          status: 'CONFIRMED' as const,
          totalAmount: '100000.15',
        },
        {
          bookingId: 'b2',
          bookingCode: 'CS-20261222-BB22',
          seriesIndex: 2,
          roomId: 'room-1',
          roomName: 'Phòng Định Kỳ Alpha',
          startTime: new Date('2026-12-22T02:00:00Z'),
          endTime: new Date('2026-12-22T04:00:00Z'),
          status: 'CANCELLED' as const,
          totalAmount: '999999.00',
        },
        {
          bookingId: 'b3',
          bookingCode: 'CS-20261229-CC33',
          seriesIndex: 3,
          roomId: 'room-1',
          roomName: 'Phòng Định Kỳ Alpha',
          startTime: new Date('2026-12-29T02:00:00Z'),
          endTime: new Date('2026-12-29T04:00:00Z'),
          status: 'CONFIRMED' as const,
          totalAmount: '200000.25',
        },
      ],
    };

    it('sends series confirmation, reschedule, and cancellation with Decimal total and RRULE/EXDATE/CANCEL ICS', async () => {
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        contact,
      );

      const cOk = await service.sendBookingSeriesConfirmation({
        ...baseSeriesPayload,
        sequence: 0,
      });
      const rOk = await service.sendBookingSeriesRescheduled({
        ...baseSeriesPayload,
        sequence: 1,
        reason: 'Chuyển lịch họp',
      });
      const xOk = await service.sendBookingSeriesCancellation({
        ...baseSeriesPayload,
        sequence: 2,
        allCancelled: true,
        reason: 'Kết thúc dự án',
      });

      expect(cOk).toBe(true);
      expect(rOk).toBe(true);
      expect(xOk).toBe(true);
      expect(mockSendMail).toHaveBeenCalledTimes(3);

      const [confirmMail, rescheduleMail, cancelMail] = mockSendMail.mock.calls.map(([m]) => m);
      // 100000.15 + 200000.25 = 300000.40 (cancelled b2 excluded, decimal preserved)
      expect(confirmMail.text).toContain('300.000');
      expect(confirmMail.icalEvent).toMatchObject({ method: 'REQUEST' });
      expect(confirmMail.icalEvent.content).toContain('RRULE:FREQ=WEEKLY;INTERVAL=1;COUNT=3');
      expect(confirmMail.icalEvent.content).toContain('EXDATE;TZID=Asia/Ho_Chi_Minh:');

      expect(rescheduleMail.html).toContain('Chuyển lịch họp');
      expect(rescheduleMail.icalEvent).toMatchObject({ method: 'REQUEST' });

      expect(cancelMail.html).toContain('Kết thúc dự án');
      expect(cancelMail.icalEvent).toMatchObject({ method: 'CANCEL' });
      expect(cancelMail.icalEvent.content).toContain('STATUS:CANCELLED');
    });

    it('returns false safely when SMTP fails on series email without throwing', async () => {
      mockSendMail.mockRejectedValueOnce(new Error('SMTP error'));
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const service = new NotificationService(
        { smtpUser: 'test-user', smtpPass: 'test-pass' },
        contact,
      );
      const ok = await service.sendBookingSeriesConfirmation({ ...baseSeriesPayload, sequence: 0 });
      expect(ok).toBe(false);
    });
  });
});
