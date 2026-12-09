import { AppError } from '../utils/error.util.js';
import { hashOpaqueToken, OPAQUE_TOKEN_PATTERN } from '../utils/token.util.js';
import {
  emailVerificationRepository,
  EmailVerificationRepository,
} from '../repositories/email-verification.repository.js';
import { emailOutboxService, EmailOutboxService } from './email-outbox.service.js';

export class EmailVerificationService {
  constructor(
    private readonly repo: EmailVerificationRepository = emailVerificationRepository,
    private readonly outboxService: EmailOutboxService = emailOutboxService,
  ) {}

  async verifyEmail(token: string, now = new Date()): Promise<{ userId: string }> {
    if (!token || !OPAQUE_TOKEN_PATTERN.test(token)) {
      throw new AppError(
        'INVALID_VERIFICATION_TOKEN',
        'Liên kết xác thực không hợp lệ hoặc đã hết hạn',
        400,
      );
    }

    const result = await this.repo.consumeToken(hashOpaqueToken(token), now);
    if (!result) {
      throw new AppError(
        'INVALID_VERIFICATION_TOKEN',
        'Liên kết xác thực không hợp lệ hoặc đã hết hạn',
        400,
      );
    }

    return result;
  }

  async resendVerification(userId: string): Promise<void> {
    const enqueued = await this.repo.enqueueResendIfEligible(userId);
    if (enqueued) {
      this.outboxService.kick();
    }
  }
}

export const emailVerificationService = new EmailVerificationService();
