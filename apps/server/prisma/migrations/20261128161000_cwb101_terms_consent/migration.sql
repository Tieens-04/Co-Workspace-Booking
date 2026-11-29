-- CWB-101: Store server-stamped terms/privacy consent timestamp and policy version.
ALTER TABLE `users`
  ADD COLUMN `terms_accepted_at` DATETIME(3) NULL,
  ADD COLUMN `terms_version` VARCHAR(32) NULL;

-- Backfill active legacy accounts with a distinct 'legacy' marker; anonymized accounts stay NULL.
UPDATE `users`
SET `terms_accepted_at` = `created_at`,
    `terms_version` = 'legacy'
WHERE `deleted_at` IS NULL
  AND `terms_accepted_at` IS NULL;
