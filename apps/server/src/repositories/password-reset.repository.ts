import { Prisma } from '@prisma/client';
import prisma from '../utils/prisma.util.js';

export type ConsumeResetTokenResult =
  | { status: 'CONSUMED'; userId: string }
  | { status: 'INVALID_TOKEN' }
  | { status: 'POLICY_VIOLATION'; message: string };

export class PasswordResetRepository {
  /**
   * Issues a reset token under the user row-lock, removing only already-expired tokens for this
   * user so a transient SMTP failure on a later request cannot break a valid earlier link.
   * Returns false when the user does not exist, was deleted, or is currently locked.
   */
  async replaceToken(
    userId: string,
    tokenHash: string,
    expiresAt: Date,
    now: Date = new Date(),
  ): Promise<boolean> {
    return prisma.$transaction(async (tx) => {
      const [user] = await tx.$queryRaw<Array<{ deleted_at: Date | null; locked_at: Date | null }>>(
        Prisma.sql`SELECT deleted_at, locked_at FROM users WHERE id = ${userId} FOR UPDATE`,
      );
      if (!user || user.deleted_at || user.locked_at) return false;

      await tx.passwordResetToken.deleteMany({
        where: { userId, expiresAt: { lte: now } },
      });
      await tx.passwordResetToken.create({ data: { userId, tokenHash, expiresAt } });
      return true;
    });
  }

  async deleteByHash(tokenHash: string): Promise<void> {
    await prisma.passwordResetToken.deleteMany({ where: { tokenHash } });
  }

  /**
   * Atomically consumes a valid token and stores the new password hash. Locks the user row first
   * (consistent locking order: users -> password_reset_tokens) and rejects deleted/locked accounts.
   * Policy validation against user email runs only after the token and account are verified, so an
   * invalid/locked token never leaks account emails and a policy rejection preserves the link.
   */
  async consumeAndSetPassword(
    tokenHash: string,
    passwordHash: string,
    now: Date,
    validateForEmail?: (email: string) => string | null,
  ): Promise<ConsumeResetTokenResult> {
    return prisma.$transaction(async (tx) => {
      const token = await tx.passwordResetToken.findUnique({
        where: { tokenHash },
        select: { userId: true, usedAt: true, expiresAt: true },
      });
      if (!token || token.usedAt !== null || token.expiresAt <= now) {
        return { status: 'INVALID_TOKEN' };
      }

      // Lock user row first (consistent locking order: users -> password_reset_tokens)
      const [user] = await tx.$queryRaw<
        Array<{ id: string; email: string; deleted_at: Date | null; locked_at: Date | null }>
      >(
        Prisma.sql`SELECT id, email, deleted_at, locked_at FROM users WHERE id = ${token.userId} FOR UPDATE`,
      );
      if (!user || user.deleted_at || user.locked_at) return { status: 'INVALID_TOKEN' };

      const [lockedToken] = await tx.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT id FROM password_reset_tokens WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > ${now} FOR UPDATE`,
      );
      if (!lockedToken) return { status: 'INVALID_TOKEN' };

      const policyError = validateForEmail?.(user.email);
      if (policyError) return { status: 'POLICY_VIOLATION', message: policyError };

      await tx.passwordResetToken.update({
        where: { id: lockedToken.id },
        data: { usedAt: now },
      });

      // Bumping the token version revokes every JWT issued before the reset (CWB-77).
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash, tokenVersion: { increment: 1 } },
      });
      // Any other outstanding link for this account stops working too.
      await tx.passwordResetToken.deleteMany({
        where: { userId: user.id, usedAt: null },
      });
      return { status: 'CONSUMED', userId: user.id };
    });
  }
}

export const passwordResetRepository = new PasswordResetRepository();
