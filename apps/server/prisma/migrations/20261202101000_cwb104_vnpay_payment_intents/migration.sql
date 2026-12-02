-- CWB-104: Add VNPAY payment method and payment_intents table for online checkout reconciliation
-- AlterTable
ALTER TABLE `bookings` MODIFY COLUMN `payment_method` ENUM('CASH', 'QR', 'VNPAY') NULL;

-- AlterTable
ALTER TABLE `refunds` MODIFY COLUMN `method` ENUM('CASH', 'QR', 'VNPAY') NOT NULL;

-- CreateTable
CREATE TABLE `payment_intents` (
    `id` VARCHAR(191) NOT NULL,
    `booking_id` VARCHAR(191) NOT NULL,
    `provider` VARCHAR(32) NOT NULL DEFAULT 'VNPAY',
    `txn_ref` VARCHAR(64) NOT NULL,
    `amount` DECIMAL(12, 2) NOT NULL,
    `status` ENUM('PENDING', 'SUCCEEDED', 'FAILED', 'CANCELLED') NOT NULL DEFAULT 'PENDING',
    `expires_at` DATETIME(3) NOT NULL,
    `provider_txn_no` VARCHAR(64) NULL,
    `bank_code` VARCHAR(32) NULL,
    `response_code` VARCHAR(16) NULL,
    `paid_at` DATETIME(3) NULL,
    `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updated_at` DATETIME(3) NOT NULL,

    UNIQUE INDEX `payment_intents_txn_ref_key`(`txn_ref`),
    INDEX `payment_intents_booking_id_status_expires_at_idx`(`booking_id`, `status`, `expires_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

-- AddForeignKey
ALTER TABLE `payment_intents` ADD CONSTRAINT `payment_intents_booking_id_fkey` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE;
