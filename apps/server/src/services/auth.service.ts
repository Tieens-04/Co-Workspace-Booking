import { Role, Prisma, PrismaClient } from '@prisma/client';
import { ENV } from '../config/env.config.js';
import { CURRENT_TERMS_VERSION } from '../config/contact.config.js';
import prisma from '../utils/prisma.util.js';
import { AppError } from '../utils/error.util.js';
import { hashPassword, comparePassword, compareDummyPassword } from '../utils/password.util.js';
import { generateToken } from '../utils/jwt.util.js';
import {
  accountLockedError,
  UserRepository,
  userRepository,
} from '../repositories/user.repository.js';
import { enqueueAccountEmail } from '../repositories/email-outbox.repository.js';
import { emailOutboxService, EmailOutboxService } from './email-outbox.service.js';
import { RegisterInput, LoginInput } from '../validators/auth.validator.js';
import type { RequestUser, SessionClaims } from '../types/auth.type.js';

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  phoneNumber: string | null;
  role: Role;
  emailVerifiedAt: Date | null;
}

export interface LoginResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  user: SafeUser;
}

export interface ExtendSessionResult {
  accessToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
}

export class AuthService {
  constructor(
    private readonly userRepo: UserRepository = userRepository,
    private readonly outboxService: EmailOutboxService = emailOutboxService,
    private readonly outboxRepo: { enqueueAccountEmail: typeof enqueueAccountEmail } = {
      enqueueAccountEmail,
    },
    private readonly db: PrismaClient = prisma,
  ) {}

  async register(dto: RegisterInput, now: Date = new Date()): Promise<SafeUser> {
    const normalizedEmail = dto.email.trim().toLowerCase();

    const existingUser = await this.userRepo.findByEmail(normalizedEmail);
    if (existingUser) {
      throw new AppError('EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng', 409);
    }

    const passwordHash = await hashPassword(dto.password);

    try {
      const createdUser = await this.db.$transaction(async (tx) => {
        const user = await this.userRepo.create(
          {
            email: normalizedEmail,
            passwordHash,
            fullName: dto.fullName.trim(),
            phoneNumber: dto.phoneNumber?.trim() || null,
            role: Role.CUSTOMER,
            termsAcceptedAt: now,
            termsVersion: CURRENT_TERMS_VERSION,
          },
          tx,
        );
        await this.outboxRepo.enqueueAccountEmail(tx, 'EMAIL_VERIFICATION', user.id);
        return user;
      });

      this.outboxService.kick();

      return {
        id: createdUser.id,
        email: createdUser.email,
        fullName: createdUser.fullName,
        phoneNumber: createdUser.phoneNumber,
        role: createdUser.role,
        emailVerifiedAt: createdUser.emailVerifiedAt,
      };
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002' &&
        (err.meta?.target === 'users_email_key' ||
          (Array.isArray(err.meta?.target) &&
            err.meta.target.length === 1 &&
            err.meta.target[0] === 'email'))
      ) {
        throw new AppError('EMAIL_ALREADY_EXISTS', 'Email đã được sử dụng', 409);
      }
      throw err;
    }
  }

  async login(dto: LoginInput, now: Date = new Date()): Promise<LoginResult> {
    const normalizedEmail = dto.email.trim().toLowerCase();

    const user = await this.userRepo.findByEmail(normalizedEmail);
    // CWB-88: an anonymized account behaves exactly like an unknown email.
    if (!user || user.deletedAt) {
      await compareDummyPassword(dto.password);
      throw new AppError('INVALID_CREDENTIALS', 'Email hoặc mật khẩu không chính xác', 401);
    }

    const isMatch = await comparePassword(dto.password, user.passwordHash);
    if (!isMatch) {
      throw new AppError('INVALID_CREDENTIALS', 'Email hoặc mật khẩu không chính xác', 401);
    }

    // CWB-79: only revealed after the correct password, so the lock state does not leak.
    if (user.lockedAt) {
      throw accountLockedError();
    }

    const nowSec = Math.floor(now.getTime() / 1000);
    const accessToken = generateToken({
      sub: user.id,
      role: user.role,
      tv: user.tokenVersion,
      sa: nowSec,
      mse: nowSec + ENV.SESSION_MAX_LIFETIME_SECONDS,
      iat: nowSec,
    });

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn: ENV.JWT_EXPIRES_IN_SECONDS,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        phoneNumber: user.phoneNumber,
        role: user.role,
        emailVerifiedAt: user.emailVerifiedAt,
      },
    };
  }

  /**
   * CWB-102: Sliding session renewal bounded by the original session start (`sa`) and max lifetime
   * (`mse`). Re-checks live DB state so revoked/locked/deleted accounts cannot renew.
   */
  async extendSession(
    userIdentity: RequestUser,
    claims: SessionClaims,
    now: Date = new Date(),
  ): Promise<ExtendSessionResult> {
    const user = await this.userRepo.findById(userIdentity.sub);
    const expectedTv = claims.tv;
    if (!user || user.deletedAt || user.lockedAt || user.tokenVersion !== expectedTv) {
      throw new AppError('UNAUTHORIZED', 'Token không hợp lệ hoặc đã hết hạn', 401);
    }

    const nowSec = Math.floor(now.getTime() / 1000);
    const sessionStartedAt = claims.sa ?? claims.iat ?? nowSec;
    const envMaxExp = sessionStartedAt + ENV.SESSION_MAX_LIFETIME_SECONDS;
    const effectiveMaxExp = claims.mse !== undefined ? Math.min(claims.mse, envMaxExp) : envMaxExp;
    const remainingMaxSeconds = effectiveMaxExp - nowSec;

    if (remainingMaxSeconds <= 0) {
      throw new AppError(
        'SESSION_MAX_LIFETIME_EXCEEDED',
        'Phiên làm việc đã đạt thời gian tối đa. Vui lòng đăng nhập lại.',
        401,
      );
    }

    const expiresIn = Math.min(ENV.JWT_EXPIRES_IN_SECONDS, remainingMaxSeconds);
    const accessToken = generateToken(
      {
        sub: user.id,
        role: user.role,
        tv: user.tokenVersion,
        sa: sessionStartedAt,
        mse: effectiveMaxExp,
        iat: nowSec,
      },
      { expiresIn },
    );

    return {
      accessToken,
      tokenType: 'Bearer',
      expiresIn,
    };
  }
}

export const authService = new AuthService();
