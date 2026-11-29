import { readFileSync } from 'node:fs';
import { afterAll, expect, it } from 'vitest';
import { LEGACY_TERMS_VERSION } from '../config/contact.config.js';
import prisma from '../utils/prisma.util.js';

afterAll(async () => {
  await prisma.$disconnect();
});

it('CWB-101 terms consent migration backfills active legacy users and leaves deleted/new users null', async () => {
  const migration = readFileSync(
    new URL(
      '../../prisma/migrations/20261128161000_cwb101_terms_consent/migration.sql',
      import.meta.url,
    ),
    'utf8',
  );

  const statements = migration
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);

  const alterStatement = statements.find((s) => s.startsWith('ALTER TABLE `users`'))!;
  const updateStatement = statements.find((s) => s.startsWith('UPDATE `users`'))!;

  expect(alterStatement).toBeDefined();
  expect(updateStatement).toBeDefined();

  const testAlter = alterStatement.replaceAll('`users`', '`cwb101_users_migration_test`');
  const testUpdate = updateStatement.replaceAll('`users`', '`cwb101_users_migration_test`');

  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe(
      'CREATE TEMPORARY TABLE `cwb101_users_migration_test` (`id` VARCHAR(191) PRIMARY KEY, `email` VARCHAR(191) NOT NULL, `deleted_at` DATETIME(3) NULL, `created_at` DATETIME(3) NOT NULL)',
    );

    try {
      await tx.$executeRawUnsafe(
        "INSERT INTO `cwb101_users_migration_test` VALUES ('legacy-active', 'active@example.com', NULL, '2026-10-01 08:30:00.000'), ('legacy-deleted', 'deleted-1@deleted.invalid', '2026-10-20 10:00:00.000', '2026-10-02 09:00:00.000')",
      );

      await tx.$executeRawUnsafe(testAlter);
      await tx.$executeRawUnsafe(testUpdate);

      const rows = await tx.$queryRawUnsafe<
        Array<{
          id: string;
          terms_accepted_at: Date | null;
          terms_version: string | null;
          created_at: Date;
        }>
      >(
        'SELECT id, terms_accepted_at, terms_version, created_at FROM `cwb101_users_migration_test` ORDER BY id',
      );

      expect(rows).toHaveLength(2);
      const activeRow = rows.find((r) => r.id === 'legacy-active')!;
      const deletedRow = rows.find((r) => r.id === 'legacy-deleted')!;

      expect(activeRow.terms_version).toBe(LEGACY_TERMS_VERSION);
      expect(activeRow.terms_accepted_at).toEqual(activeRow.created_at);
      expect(deletedRow.terms_version).toBeNull();
      expect(deletedRow.terms_accepted_at).toBeNull();

      await tx.$executeRawUnsafe(
        "INSERT INTO `cwb101_users_migration_test` (`id`, `email`, `deleted_at`, `created_at`) VALUES ('new-raw', 'new@example.com', NULL, NOW(3))",
      );

      const newRows = await tx.$queryRawUnsafe<
        Array<{ terms_accepted_at: Date | null; terms_version: string | null }>
      >(
        "SELECT terms_accepted_at, terms_version FROM `cwb101_users_migration_test` WHERE id = 'new-raw'",
      );
      expect(newRows[0]).toEqual({ terms_accepted_at: null, terms_version: null });
    } finally {
      await tx.$executeRawUnsafe('DROP TEMPORARY TABLE IF EXISTS `cwb101_users_migration_test`');
    }
  });
});
