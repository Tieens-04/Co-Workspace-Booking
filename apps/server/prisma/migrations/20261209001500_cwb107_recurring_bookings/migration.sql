-- CWB-107: Add booking_series table, series fields on bookings, and series email support on email_outbox
-- CreateTable
CREATE TABLE `booking_series` (
    `id` VARCHAR(191) NOT NULL,
    `user_id` VARCHAR(191) NULL,
    `guest_name` VARCHAR(191) NULL,
    `guest_phone` VARCHAR(191) NULL,
    `room_id` VARCHAR(191) NOT NULL,
    `interval_weeks` INTEGER NOT NULL,
    `requested_occurrences` INTEGER NOT NULL,
    `anchor_start_time` DATETIME(3) NOT NULL,
    `anchor_end_time` DATETIME(3) NOT NULL,
    `idempotency_scope` VARCHAR(191) NULL,
    `idempotency_key` VARCHAR(64) NULL,
    `idempotency_hash` CHAR(64) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `booking_series_idempotency_scope_key_key`(`idempotency_scope`, `idempotency_key`),
    INDEX `booking_series_user_id_created_at_idx`(`user_id`, `created_at`),
    INDEX `booking_series_room_id_idx`(`room_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AlterTable
ALTER TABLE `bookings`
    ADD COLUMN `series_id` VARCHAR(191) NULL,
    ADD COLUMN `series_index` INTEGER NULL;

-- CreateIndex
CREATE INDEX `bookings_series_id_series_index_idx` ON `bookings`(`series_id`, `series_index`);

-- AlterTable
ALTER TABLE `email_outbox`
    MODIFY COLUMN `kind` ENUM(
        'BOOKING_CONFIRMATION',
        'BOOKING_CANCELLATION',
        'BOOKING_REMINDER',
        'BOOKING_RESCHEDULED',
        'EMAIL_VERIFICATION',
        'PAYMENT_RECEIPT',
        'BOOKING_ROOM_UNAVAILABLE',
        'BOOKING_SERIES_CONFIRMATION',
        'BOOKING_SERIES_CANCELLATION',
        'BOOKING_SERIES_RESCHEDULED'
    ) NOT NULL,
    ADD COLUMN `series_id` VARCHAR(191) NULL AFTER `booking_id`;

-- CreateIndex
CREATE UNIQUE INDEX `email_outbox_kind_series_event_key` ON `email_outbox`(`kind`, `series_id`, `event_key`);

-- CreateIndex
CREATE INDEX `email_outbox_series_id_idx` ON `email_outbox`(`series_id`);

-- AddForeignKey
ALTER TABLE `booking_series` ADD CONSTRAINT `booking_series_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `booking_series` ADD CONSTRAINT `booking_series_room_id_fkey` FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_series_id_fkey` FOREIGN KEY (`series_id`) REFERENCES `booking_series`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE `email_outbox` ADD CONSTRAINT `email_outbox_series_id_fkey` FOREIGN KEY (`series_id`) REFERENCES `booking_series`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
