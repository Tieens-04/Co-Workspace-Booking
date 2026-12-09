import { randomInt, randomUUID } from 'node:crypto';
import { test as base, expect } from '@playwright/test';
import { PrismaClient, Prisma, type User, type Room } from '@prisma/client';
import bcrypt from 'bcryptjs';
import { testDatabaseUrl } from './env.js';

export const PASSWORD = 'BrowserTest49!';
export const HOUR = 3_600_000;
export const HALF_HOUR = HOUR / 2;
const BOOKING_CODE_ALPHABET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function randomBookingCodeSuffix(length = 4): string {
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += BOOKING_CODE_ALPHABET[randomInt(0, BOOKING_CODE_ALPHABET.length)];
  }
  return out;
}

/** Wall-clock input values are always Vietnam time, independently of the runner timezone. */
export function localInput(at: Date): string {
  return new Date(at.getTime() + 7 * HOUR).toISOString().slice(0, 16);
}

export function tomorrowAt(hour = 10): Date {
  const tomorrow = new Date(Date.now() + 7 * HOUR + 24 * HOUR);
  return new Date(
    `${tomorrow.toISOString().slice(0, 10)}T${String(hour).padStart(2, '0')}:00:00+07:00`,
  );
}

export class Scenario {
  readonly prefix = `e2e-${randomUUID()}`;
  readonly db = new PrismaClient({ datasources: { db: { url: testDatabaseUrl() } } });
  readonly users: User[] = [];
  readonly rooms: Room[] = [];
  readonly registeredEmails: string[] = [];
  customer!: User;
  otherCustomer!: User;
  admin!: User;
  room!: Room;

  async initialize() {
    this.customer = await this.user('CUSTOMER');
    this.otherCustomer = await this.user('CUSTOMER');
    this.admin = await this.user('ADMIN');
    this.room = await this.createRoom();
  }

  async user(role: 'CUSTOMER' | 'ADMIN') {
    const user = await this.db.user.create({
      data: {
        email: `${this.prefix}-${this.users.length}@example.com`,
        fullName: `Browser ${role} ${this.users.length}`,
        passwordHash: await bcrypt.hash(PASSWORD, 10),
        role,
        emailVerifiedAt: new Date(),
      },
    });
    this.users.push(user);
    return user;
  }

  async createRoom() {
    const room = await this.db.room.create({
      data: {
        name: `${this.prefix}-${this.rooms.length}`,
        capacity: 6,
        pricePerHour: new Prisma.Decimal('100000.00'),
        statusHistory: {
          create: { status: 'AVAILABLE', effectiveAt: new Date(Date.now() - 48 * HOUR) },
        },
      },
    });
    this.rooms.push(room);
    return room;
  }

  async booking(overrides: Partial<Prisma.BookingUncheckedCreateInput> = {}) {
    const start = tomorrowAt();
    const dateSegment = localInput(start).slice(0, 10).replaceAll('-', '');
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const bookingCode =
        overrides.bookingCode ?? `CS-${dateSegment}-${randomBookingCodeSuffix(4)}`;
      try {
        return await this.db.booking.create({
          data: {
            id: randomUUID(),
            userId: this.customer.id,
            roomId: this.room.id,
            startTime: start,
            endTime: new Date(start.getTime() + 2 * HOUR),
            totalAmount: new Prisma.Decimal('200000.00'),
            ...overrides,
            bookingCode,
          },
        });
      } catch (error) {
        if (
          !overrides.bookingCode &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }
    throw new Error('Unable to generate a unique E2E bookingCode after 10 attempts');
  }

  async dispose() {
    // Revalidate before deletion, including setup-failure cleanup. Never clear unrelated rows.
    testDatabaseUrl();
    try {
      const roomIds = this.rooms.map((room) => room.id);
      const userIds = this.users.map((user) => user.id);
      await this.db.closure.deleteMany({
        where: { OR: [{ roomId: { in: roomIds } }, { createdById: { in: userIds } }] },
      });
      await this.db.booking.deleteMany({
        where: { OR: [{ roomId: { in: roomIds } }, { userId: { in: userIds } }] },
      });
      await this.db.bookingSeries.deleteMany({
        where: { OR: [{ roomId: { in: roomIds } }, { userId: { in: userIds } }] },
      });
      await this.db.room.deleteMany({ where: { id: { in: roomIds } } });
      await this.db.user.deleteMany({
        where: { OR: [{ id: { in: userIds } }, { email: { in: this.registeredEmails } }] },
      });
    } finally {
      await this.db.$disconnect();
    }
  }
}

export const test = base.extend<{ scenario: Scenario }>({
  scenario: async ({}, use) => {
    const scenario = new Scenario();
    try {
      await scenario.initialize();
      await use(scenario);
    } finally {
      await scenario.dispose();
    }
  },
});
export { expect };
