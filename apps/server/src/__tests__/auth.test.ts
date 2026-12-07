import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { PassThrough } from 'node:stream';
import request from 'supertest';
import express from 'express';
import { Prisma, Role, User } from '@prisma/client';
import app from '../app.js';
import authRouter from '../routes/auth.route.js';
import { AuthService } from '../services/auth.service.js';
import { userRepository } from '../repositories/user.repository.js';
import { hashPassword, comparePassword } from '../utils/password.util.js';
import { generateToken, verifyToken } from '../utils/jwt.util.js';
import { ENV } from '../config/env.config.js';
import { errorHandler } from '../middlewares/error.middleware.js';
import { createRequestLogger } from '../middlewares/request-log.middleware.js';
import { ipKeyGenerator } from 'express-rate-limit';
import {
  extendSessionIpRateLimiter,
  extendSessionUserRateLimiter,
  loginEmailRateLimiter,
  loginIpRateLimiter,
  loginRateLimiter,
  registerRateLimiter,
} from '../middlewares/rate-limit.middleware.js';

// Any accidental persistence access fails: these tests cannot connect to a real DB.
vi.mock('../utils/prisma.util.js', () => {
  const fakeTx = { emailOutbox: { create: vi.fn() } };
  return {
    default: {
      $transaction: (cb: any) => (typeof cb === 'function' ? cb(fakeTx) : Promise.all(cb)),
    },
    prisma: {
      $transaction: (cb: any) => (typeof cb === 'function' ? cb(fakeTx) : Promise.all(cb)),
    },
  };
});

const registration = {
  email: 'customer@example.com',
  password: 'Password123!',
  fullName: 'Customer',
  acceptedTerms: true as const,
};
const fixture = (passwordHash: string, role: Role = Role.CUSTOMER): User => ({
  id: 'user-id',
  email: registration.email,
  fullName: registration.fullName,
  phoneNumber: null,
  role,
  passwordHash,
  tokenVersion: 3,
  lockedAt: null,
  lockReason: null,
  emailVerifiedAt: null,
  termsAcceptedAt: new Date(),
  termsVersion: '2026-11',
  deletedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
});
const uniqueError = (target: unknown) =>
  new Prisma.PrismaClientKnownRequestError('Unique constraint', {
    code: 'P2002',
    clientVersion: '6.19.3',
    meta: { target },
  });

beforeEach(async () => {
  // Every register request from 127.0.0.1 counts toward the CWB-78 limiter; start each test fresh.
  for (const address of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) {
    const ipKey = ipKeyGenerator(address, 56);
    await registerRateLimiter.resetKey(ipKey);
    await loginIpRateLimiter.resetKey(ipKey);
    await loginRateLimiter.resetKey(`${ipKey}:${registration.email}`);
    await extendSessionIpRateLimiter.resetKey(ipKey);
  }
  await loginEmailRateLimiter.resetKey(registration.email);
  await extendSessionUserRateLimiter.resetKey('user:user-id');
  vi.spyOn(userRepository, 'findByEmail').mockResolvedValue(null);
  vi.spyOn(userRepository, 'findSessionState').mockResolvedValue(null);
  vi.spyOn(userRepository, 'findById').mockResolvedValue(null);
  vi.spyOn(userRepository, 'create').mockImplementation(async (data) => ({
    ...fixture(data.passwordHash),
    ...data,
    phoneNumber: data.phoneNumber ?? null,
  }));
});
afterEach(() => {
  vi.restoreAllMocks();
  ENV.JWT_EXPIRES_IN_SECONDS = 3600;
  ENV.SESSION_MAX_LIFETIME_SECONDS = 43200;
});

describe('Register/Login HTTP regressions (mocked repository, real bcrypt/JWT)', () => {
  it('registers a CUSTOMER, hashes the password and returns only safe fields', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...registration, email: ' CUSTOMER@EXAMPLE.COM ' });
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({
      id: 'user-id',
      email: registration.email,
      fullName: 'Customer',
      phoneNumber: null,
      role: 'CUSTOMER',
      emailVerifiedAt: null,
    });
    const saved = vi.mocked(userRepository.create).mock.calls[0][0];
    expect(saved.passwordHash).not.toBe(registration.password);
    expect(await comparePassword(registration.password, saved.passwordHash)).toBe(true);
    expect(saved.role).toBe('CUSTOMER');
    expect(saved.termsAcceptedAt).toBeInstanceOf(Date);
    expect(saved.termsVersion).toBe('2026-11');
  });

  it.each([Role.CUSTOMER, Role.ADMIN])(
    'logs in %s with valid claims and configured lifetime',
    async (role) => {
      vi.mocked(userRepository.findByEmail).mockResolvedValue(
        fixture(await hashPassword(registration.password), role),
      );
      ENV.JWT_EXPIRES_IN_SECONDS = 900;
      const res = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: ' CUSTOMER@EXAMPLE.COM ', password: registration.password });
      expect(res.status).toBe(200);
      expect(res.body.data.expiresIn).toBe(900);
      expect(res.body.data.tokenType).toBe('Bearer');
      const claims = verifyToken(res.body.data.accessToken);
      expect(claims.sub).toBe('user-id');
      expect(claims.role).toBe(role);
      expect(claims.exp! - claims.iat!).toBe(res.body.data.expiresIn);
      // CWB-77 + CWB-102: token carries token version and signed sliding-session bounds (sa, mse).
      expect(claims.tv).toBe(3);
      expect(claims.mse! - claims.sa!).toBe(ENV.SESSION_MAX_LIFETIME_SECONDS);
      expect(Object.keys(claims).sort()).toEqual(['exp', 'iat', 'mse', 'role', 'sa', 'sub', 'tv']);
      expect(res.body.data.user.passwordHash).toBeUndefined();
    },
  );

  it('gives the same 401 without a token for unknown email and wrong password', async () => {
    const missing = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: 'WrongPassword!' });
    vi.mocked(userRepository.findByEmail).mockResolvedValue(
      fixture(await hashPassword(registration.password)),
    );
    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: 'WrongPassword!' });
    expect(wrong.status).toBe(401);
    expect(missing.status).toBe(401);
    expect(wrong.body).toEqual(missing.body);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');
    expect(wrong.body.data).toBeUndefined();
  });

  it('answers 403 ACCOUNT_LOCKED without a token only after the correct password (CWB-79)', async () => {
    vi.mocked(userRepository.findByEmail).mockResolvedValue({
      ...fixture(await hashPassword(registration.password)),
      lockedAt: new Date('2026-11-06T03:00:00Z'),
      lockReason: 'Spam giữ chỗ',
    });

    const wrong = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: 'WrongPassword!' });
    expect(wrong.status).toBe(401);
    expect(wrong.body.code).toBe('INVALID_CREDENTIALS');

    const locked = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: registration.password });
    expect(locked.status).toBe(403);
    expect(locked.body.code).toBe('ACCOUNT_LOCKED');
    expect(locked.body.data).toBeUndefined();
    // The admin's reason stays internal.
    expect(JSON.stringify(locked.body)).not.toContain('Spam');
  });

  it('treats an anonymized (deleted) account like an unknown email at login (CWB-88)', async () => {
    const missing = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: registration.password });
    vi.mocked(userRepository.findByEmail).mockResolvedValue({
      ...fixture(await hashPassword(registration.password)),
      deletedAt: new Date('2026-11-10T03:00:00Z'),
    });
    const deleted = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: registration.password });
    expect(deleted.status).toBe(401);
    expect(deleted.body).toEqual(missing.body);
    expect(deleted.body.data).toBeUndefined();
  });

  it.each(['a'.repeat(72), 'é'.repeat(36)])(
    'accepts exactly 72 bytes but rejects an appended suffix at login',
    async (password) => {
      vi.mocked(userRepository.findByEmail).mockResolvedValue(
        fixture(await hashPassword(password)),
      );
      const good = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: registration.email, password });
      expect(good.status).toBe(200);
      vi.mocked(userRepository.findByEmail).mockClear();
      const bad = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: registration.email, password: password + 'x' });
      expect(bad.status).toBe(400);
      expect(bad.body.code).toBe('VALIDATION_ERROR');
      expect(userRepository.findByEmail).not.toHaveBeenCalled();
    },
  );

  it.each(['k7m9p2q4', 'ab'.repeat(36), 'éè'.repeat(18)])(
    'accepts register password boundaries',
    async (password) => {
      expect(
        (
          await request(app)
            .post('/api/v1/auth/register')
            .send({ ...registration, password })
        ).status,
      ).toBe(201);
    },
  );

  it.each([
    { password: '12345678', expected: 'phổ biến' },
    { password: 'password', expected: 'phổ biến' },
    { password: 'Password123', expected: 'phổ biến' },
    { password: '11111111', expected: 'lặp lại' },
    { password: 'éééééééé', expected: 'lặp lại' },
    { password: 'customer@example.com', expected: 'email' },
    { password: 'MyCustomer99!', expected: 'email' },
  ])(
    'rejects weak register password ($password) with field error and no persistence',
    async ({ password, expected }) => {
      const res = await request(app)
        .post('/api/v1/auth/register')
        .send({ ...registration, password });
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('VALIDATION_ERROR');
      expect(res.body.details).toEqual([
        expect.objectContaining({ field: 'password', message: expect.stringContaining(expected) }),
      ]);
      expect(res.body.details[0].message).not.toContain(password);
      expect(JSON.stringify(res.body)).not.toContain(registration.email);
      expect(userRepository.create).not.toHaveBeenCalled();
    },
  );

  it('accepts a Vietnamese Unicode passphrase on register and allows legacy weak passwords on login', async () => {
    const regRes = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...registration, password: 'cà phê sữa đá buổi sáng' });
    expect(regRes.status).toBe(201);

    vi.mocked(userRepository.findByEmail).mockResolvedValue(
      fixture(await hashPassword('12345678')),
    );
    const legacyLoginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: registration.email, password: '12345678' });
    expect(legacyLoginRes.status).toBe(200);
  });

  it.each([
    { password: '1234567' },
    { password: 'é'.repeat(37) },
    { password: 'a'.repeat(73) },
    { role: 'ADMIN' },
    { acceptedTerms: false },
    { acceptedTerms: undefined },
    { termsVersion: '2026-11' },
    { termsAcceptedAt: new Date().toISOString() },
    { password: undefined },
    { email: 'invalid' },
    { fullName: ' ' },
    { fullName: 'x'.repeat(192) },
    { phoneNumber: 'abc' },
    { phoneNumber: '1'.repeat(192) },
    { email: 'a'.repeat(64) + '@' + 'b'.repeat(63) + '.' + 'c'.repeat(63) + '.com' },
  ])('rejects invalid register data before persistence: %j', async (invalid) => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...registration, ...invalid });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
    expect(userRepository.create).not.toHaveBeenCalled();
  });

  it('accepts text fields at the schema limit', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...registration, fullName: 'x'.repeat(191) });
    expect(res.status).toBe(201);
  });

  it('normalizes phoneNumber and accepts Vietnamese formats at register (CWB-74)', async () => {
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...registration, email: 'phone-test@example.com', phoneNumber: '0912.345.678' });
    expect(res.status).toBe(201);
    expect(userRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        phoneNumber: '0912345678',
      }),
      expect.anything(),
    );
  });

  it('returns 409 for an existing email', async () => {
    vi.mocked(userRepository.findByEmail).mockResolvedValue(fixture('unused'));
    const res = await request(app).post('/api/v1/auth/register').send(registration);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it.each([['email'], 'users_email_key'])('maps email unique races to 409: %j', async (target) => {
    vi.mocked(userRepository.create).mockRejectedValue(uniqueError(target));
    const res = await request(app).post('/api/v1/auth/register').send(registration);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_ALREADY_EXISTS');
  });

  it('does not label another User unique constraint as an email conflict', async () => {
    vi.mocked(userRepository.create).mockRejectedValue(uniqueError(['id']));
    const res = await request(app).post('/api/v1/auth/register').send(registration);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RESOURCE_CONFLICT');
  });

  it('returns a generic 409 for a booking unique constraint', async () => {
    const testApp = express();
    testApp.get('/', (_req, _res, next) => next(uniqueError(['bookingCode'])));
    testApp.use(errorHandler);
    const res = await request(testApp).get('/');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('RESOURCE_CONFLICT');
    expect(JSON.stringify(res.body)).not.toContain('bookingCode');
  });

  it('rejects expired and tampered JWTs', () => {
    const expired = generateToken({ sub: 'id', role: Role.CUSTOMER }, { expiresIn: -10 });
    expect(() => verifyToken(expired)).toThrow();
    const token = generateToken({ sub: 'id', role: Role.CUSTOMER });
    const parts = token.split('.');
    parts[1] = Buffer.from(JSON.stringify({ sub: 'id', role: 'ADMIN' })).toString('base64url');
    expect(() => verifyToken(parts.join('.'))).toThrow();
  });
});

describe('POST /api/v1/auth/extend-session (CWB-102 unit)', () => {
  it('renews a valid session keeping sa/mse and capping expiresIn at remaining max lifetime', async () => {
    const activeUser = fixture('unused', Role.ADMIN);
    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    });
    vi.mocked(userRepository.findById).mockResolvedValue(activeUser);

    const nowSec = Math.floor(Date.now() / 1000);
    const sa = nowSec - 42000;
    const mse = nowSec + 1200; // only 20 minutes left before 12h cap
    const token = generateToken(
      { sub: activeUser.id, role: activeUser.role, tv: activeUser.tokenVersion, sa, mse },
      { expiresIn: 300 },
    );

    const res = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.tokenType).toBe('Bearer');
    expect(res.body.data.expiresIn).toBeGreaterThanOrEqual(1198);
    expect(res.body.data.expiresIn).toBeLessThanOrEqual(1200);
    const renewed = verifyToken(res.body.data.accessToken);
    expect(renewed.sub).toBe(activeUser.id);
    expect(renewed.role).toBe(Role.ADMIN);
    expect(renewed.tv).toBe(activeUser.tokenVersion);
    expect(renewed.sa).toBe(sa);
    expect(renewed.mse).toBe(mse);
  });

  it('rejects extra request body fields with 400 VALIDATION_ERROR', async () => {
    const activeUser = fixture('unused');
    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    });
    const token = generateToken({
      sub: activeUser.id,
      role: activeUser.role,
      tv: activeUser.tokenVersion,
    });

    const res = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({ role: 'ADMIN' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('rejects requests once the max session lifetime has been reached with 401 SESSION_MAX_LIFETIME_EXCEEDED', async () => {
    const activeUser = fixture('unused');
    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    });
    vi.mocked(userRepository.findById).mockResolvedValue(activeUser);

    const nowSec = Math.floor(Date.now() / 1000);
    const token = generateToken(
      {
        sub: activeUser.id,
        role: activeUser.role,
        tv: activeUser.tokenVersion,
        sa: nowSec - 50000,
        mse: nowSec,
      },
      { expiresIn: 300 },
    );

    const res = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(res.status).toBe(401);
    expect(res.body.code).toBe('SESSION_MAX_LIFETIME_EXCEEDED');
    expect(res.body.data).toBeUndefined();
  });

  it('rejects revoked, locked, or deleted accounts with 401 UNAUTHORIZED', async () => {
    const activeUser = fixture('unused');
    const token = generateToken({
      sub: activeUser.id,
      role: activeUser.role,
      tv: activeUser.tokenVersion,
    });

    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion + 1,
      lockedAt: null,
      deletedAt: null,
    });
    const revokedRes = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(revokedRes.status).toBe(401);
    expect(revokedRes.body.code).toBe('UNAUTHORIZED');

    // Race between verifyToken and service lookup: user becomes locked before extendSession loads user
    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    });
    vi.mocked(userRepository.findById).mockResolvedValue({
      ...activeUser,
      lockedAt: new Date(),
    });
    const lockedRes = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(lockedRes.status).toBe(401);
    expect(lockedRes.body.code).toBe('UNAUTHORIZED');

    // Race between verifyToken and service lookup: user is deleted before extendSession loads user
    vi.mocked(userRepository.findById).mockResolvedValue({
      ...activeUser,
      deletedAt: new Date(),
    });
    const deletedRes = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(deletedRes.status).toBe(401);
    expect(deletedRes.body.code).toBe('UNAUTHORIZED');
  });

  it('falls back to iat as session start for legacy tokens lacking sa/mse claims', async () => {
    const activeUser = fixture('unused');
    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    });
    vi.mocked(userRepository.findById).mockResolvedValue(activeUser);

    const nowSec = Math.floor(Date.now() / 1000);
    const legacyIat = nowSec - 42000; // 1200s remaining out of 12h (43200s)
    const legacyToken = generateToken(
      { sub: activeUser.id, role: activeUser.role, tv: activeUser.tokenVersion, iat: legacyIat },
      { expiresIn: 42600 },
    );

    const res = await request(app)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${legacyToken}`)
      .send({});

    expect(res.status).toBe(200);
    expect(res.body.data.expiresIn).toBeGreaterThanOrEqual(1198);
    expect(res.body.data.expiresIn).toBeLessThanOrEqual(1200);
    const renewed = verifyToken(res.body.data.accessToken);
    expect(renewed.sa).toBe(legacyIat);
    expect(renewed.mse).toBe(legacyIat + ENV.SESSION_MAX_LIFETIME_SECONDS);
  });

  it('keeps JWT iat aligned to single request clock so exp never exceeds mse', async () => {
    const activeUser = fixture('unused');
    vi.mocked(userRepository.findById).mockResolvedValue(activeUser);

    const service = new AuthService(userRepository);
    const now = new Date('2026-11-29T10:00:00.900Z');
    const nowSec = Math.floor(now.getTime() / 1000);
    const sa = nowSec - 42000;
    const mse = nowSec + 600;

    vi.useFakeTimers();
    vi.setSystemTime(now);
    try {
      const result = await service.extendSession(
        { sub: activeUser.id, role: activeUser.role },
        { tv: activeUser.tokenVersion, sa, mse, iat: nowSec - 1800 },
        now,
      );

      const decoded = verifyToken(result.accessToken);
      expect(decoded.iat).toBe(nowSec);
      expect(decoded.exp).toBeLessThanOrEqual(mse);
      expect(decoded.exp).toBe(mse);
    } finally {
      vi.useRealTimers();
    }
  });

  it('rate-limits invalid extend-session attempts per IP while ignoring 2xx and per-user 429s', async () => {
    const activeUser = fixture('unused');
    const secondUser = { ...fixture('unused'), id: 'user-second' };
    const tokenA = generateToken({
      sub: activeUser.id,
      role: activeUser.role,
      tv: activeUser.tokenVersion,
    });
    const tokenB = generateToken({
      sub: secondUser.id,
      role: secondUser.role,
      tv: secondUser.tokenVersion,
    });

    vi.mocked(userRepository.findSessionState).mockImplementation(async (id) => ({
      tokenVersion: id === secondUser.id ? secondUser.tokenVersion : activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    }));
    vi.mocked(userRepository.findById).mockImplementation(async (id) =>
      id === secondUser.id ? secondUser : activeUser,
    );

    try {
      // User A hits per-user 15/15m limit; user B from same IP must not be blocked by IP limiter
      for (let i = 0; i < 15; i += 1) {
        const okRes = await request(app)
          .post('/api/v1/auth/extend-session')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({});
        expect(okRes.status).toBe(200);
      }
      for (let i = 0; i < 10; i += 1) {
        const user429 = await request(app)
          .post('/api/v1/auth/extend-session')
          .set('Authorization', `Bearer ${tokenA}`)
          .send({});
        expect(user429.status).toBe(429);
      }
      const userBOk = await request(app)
        .post('/api/v1/auth/extend-session')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({});
      expect(userBOk.status).toBe(200);

      // 20 invalid-token 401 attempts exhaust IP bucket -> 21st returns 429
      for (let i = 0; i < 20; i += 1) {
        const invalidRes = await request(app)
          .post('/api/v1/auth/extend-session')
          .set('Authorization', 'Bearer invalid.jwt.token')
          .send({});
        expect(invalidRes.status).toBe(401);
      }
      const ipBlocked = await request(app)
        .post('/api/v1/auth/extend-session')
        .set('Authorization', `Bearer ${tokenB}`)
        .send({});
      expect(ipBlocked.status).toBe(429);
      expect(ipBlocked.body.code).toBe('TOO_MANY_REQUESTS');
    } finally {
      await extendSessionUserRateLimiter.resetKey(`user:${activeUser.id}`);
      await extendSessionUserRateLimiter.resetKey(`user:${secondUser.id}`);
      for (const address of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) {
        await extendSessionIpRateLimiter.resetKey(ipKeyGenerator(address, 56));
      }
    }
  });

  it('never logs Bearer tokens or renewed access tokens on POST /api/v1/auth/extend-session', async () => {
    const activeUser = fixture('unused');
    vi.mocked(userRepository.findSessionState).mockResolvedValue({
      tokenVersion: activeUser.tokenVersion,
      lockedAt: null,
      deletedAt: null,
    });
    vi.mocked(userRepository.findById).mockResolvedValue(activeUser);

    const token = generateToken({
      sub: activeUser.id,
      role: activeUser.role,
      tv: activeUser.tokenVersion,
    });

    const stream = new PassThrough();
    const lines: string[] = [];
    stream.on('data', (chunk: Buffer) => {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    });
    const loggedApp = express();
    loggedApp.use(express.json());
    const logger = createRequestLogger('production', stream);
    if (logger) loggedApp.use(logger);
    loggedApp.use('/api/v1/auth', authRouter);
    loggedApp.use(errorHandler);

    const res = await request(loggedApp)
      .post('/api/v1/auth/extend-session')
      .set('Authorization', `Bearer ${token}`)
      .send({});
    await new Promise((resolve) => setImmediate(resolve));

    expect(res.status).toBe(200);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('/api/v1/auth/extend-session');
    expect(lines[0]).not.toContain(token);
    expect(lines[0]).not.toContain(res.body.data.accessToken);
    expect(lines[0]).not.toContain('Bearer');
  });

  it('never logs plaintext passwords on /register or /reset-password in production request logger', async () => {
    const stream = new PassThrough();
    const lines: string[] = [];
    stream.on('data', (chunk: Buffer) => {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
    });
    const loggedApp = express();
    loggedApp.use(express.json());
    const logger = createRequestLogger('production', stream);
    if (logger) loggedApp.use(logger);
    loggedApp.use('/api/v1/auth', authRouter);
    loggedApp.use(errorHandler);

    const secret = 'SuperSecretPassphrase99!';
    await request(loggedApp)
      .post('/api/v1/auth/register')
      .send({ ...registration, password: secret });
    await request(loggedApp)
      .post('/api/v1/auth/reset-password')
      .send({ token: 'bad', newPassword: secret });
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line).not.toContain(secret);
      expect(line).not.toContain(registration.email);
    }
  });
});
