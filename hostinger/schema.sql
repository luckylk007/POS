-- OmniPOS MySQL / MariaDB Schema for Hostinger
-- Import this file once via Hostinger hPanel -> Databases -> phpMyAdmin

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

CREATE TABLE IF NOT EXISTS `products` (
  `id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `categories` LONGTEXT NULL COMMENT 'JSON array of category tags',
  `brand` VARCHAR(128) NULL DEFAULT '',
  `hsn_code` VARCHAR(32) NULL DEFAULT '',
  `tax_rate` DECIMAL(6,2) NOT NULL DEFAULT 0.00,
  `tax_mode` VARCHAR(16) NOT NULL DEFAULT 'inclusive',
  `base_unit` VARCHAR(32) NOT NULL DEFAULT 'Pcs',
  `uom_conversions` LONGTEXT NULL COMMENT 'JSON array of {unit, factor}',
  `track_batch_expiry` TINYINT(1) NOT NULL DEFAULT 0,
  `track_serial` TINYINT(1) NOT NULL DEFAULT 0,
  `custom_metadata` LONGTEXT NULL COMMENT 'JSON array of {key, value}',
  `min_stock_threshold` DECIMAL(12,3) NOT NULL DEFAULT 5.000,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` VARCHAR(40) NULL,
  `updated_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_products_name` (`name`(120)),
  INDEX `idx_products_active` (`is_active`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `variants` (
  `id` VARCHAR(64) NOT NULL,
  `product_id` VARCHAR(64) NOT NULL,
  `variant_name` VARCHAR(255) NOT NULL DEFAULT 'Standard',
  `attributes` LONGTEXT NULL COMMENT 'JSON object',
  `sku` VARCHAR(64) NULL DEFAULT '',
  `barcode` VARCHAR(64) NULL DEFAULT '',
  `extra_barcodes` LONGTEXT NULL COMMENT 'JSON array of alternate barcodes',
  `cost_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `retail_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `wholesale_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `vip_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `stock` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `min_stock_threshold` DECIMAL(12,3) NULL DEFAULT 5.000,
  `updated_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_variants_product` (`product_id`),
  INDEX `idx_variants_sku` (`sku`),
  INDEX `idx_variants_barcode` (`barcode`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `batches` (
  `id` VARCHAR(64) NOT NULL,
  `product_id` VARCHAR(64) NOT NULL,
  `variant_id` VARCHAR(64) NOT NULL,
  `batch_number` VARCHAR(64) NOT NULL DEFAULT '',
  `mfg_date` VARCHAR(20) NULL DEFAULT '',
  `expiry_date` VARCHAR(20) NULL DEFAULT '',
  `cost_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `quantity` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `initial_quantity` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `purchase_id` VARCHAR(64) NULL DEFAULT '',
  `created_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_batches_variant` (`variant_id`),
  INDEX `idx_batches_expiry` (`expiry_date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `serials` (
  `id` VARCHAR(64) NOT NULL,
  `product_id` VARCHAR(64) NOT NULL,
  `variant_id` VARCHAR(64) NOT NULL,
  `serial_number` VARCHAR(128) NOT NULL,
  `status` VARCHAR(24) NOT NULL DEFAULT 'in_stock',
  `purchase_id` VARCHAR(64) NULL DEFAULT '',
  `sale_id` VARCHAR(64) NULL DEFAULT '',
  `cost_price` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `created_at` VARCHAR(40) NULL,
  `updated_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_serials_variant` (`variant_id`),
  INDEX `idx_serials_number` (`serial_number`),
  INDEX `idx_serials_status` (`status`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sales` (
  `id` VARCHAR(64) NOT NULL,
  `invoice_number` VARCHAR(64) NOT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  `customer_id` VARCHAR(64) NULL DEFAULT '',
  `customer_name` VARCHAR(255) NOT NULL DEFAULT 'Walk-in Customer',
  `customer_phone` VARCHAR(32) NULL DEFAULT '',
  `price_tier` VARCHAR(24) NOT NULL DEFAULT 'retail',
  `cashier_id` VARCHAR(64) NULL DEFAULT '',
  `cashier_name` VARCHAR(128) NULL DEFAULT '',
  `items` LONGTEXT NOT NULL COMMENT 'JSON array of line items',
  `subtotal` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `item_discount_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cart_discount_type` VARCHAR(16) NOT NULL DEFAULT 'flat',
  `cart_discount_value` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cart_discount_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `tax_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `tax_breakdown` LONGTEXT NULL COMMENT 'JSON object of tax slabs',
  `grand_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `payments` LONGTEXT NOT NULL COMMENT 'JSON array of split payments',
  `paid_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `credit_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `change_given` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `status` VARCHAR(24) NOT NULL DEFAULT 'completed',
  `notes` TEXT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_sales_invoice` (`invoice_number`),
  INDEX `idx_sales_created` (`created_at`),
  INDEX `idx_sales_customer` (`customer_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `sale_returns` (
  `id` VARCHAR(64) NOT NULL,
  `return_number` VARCHAR(64) NOT NULL,
  `sale_id` VARCHAR(64) NOT NULL,
  `invoice_number` VARCHAR(64) NOT NULL,
  `customer_id` VARCHAR(64) NULL DEFAULT '',
  `customer_name` VARCHAR(255) NULL DEFAULT '',
  `items` LONGTEXT NOT NULL COMMENT 'JSON array',
  `total_refund` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `refund_mode` VARCHAR(32) NOT NULL DEFAULT 'Cash',
  `reason` TEXT NULL,
  `processed_by` VARCHAR(128) NULL DEFAULT '',
  `created_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_returns_sale` (`sale_id`),
  INDEX `idx_returns_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `held_carts` (
  `id` VARCHAR(64) NOT NULL,
  `label` VARCHAR(255) NOT NULL,
  `customer_id` VARCHAR(64) NULL DEFAULT '',
  `price_tier` VARCHAR(24) NOT NULL DEFAULT 'retail',
  `items` LONGTEXT NOT NULL COMMENT 'JSON array',
  `cart_discount_type` VARCHAR(16) NOT NULL DEFAULT 'flat',
  `cart_discount_value` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `notes` TEXT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `purchases` (
  `id` VARCHAR(64) NOT NULL,
  `po_number` VARCHAR(64) NOT NULL,
  `supplier_id` VARCHAR(64) NULL DEFAULT '',
  `supplier_name` VARCHAR(255) NOT NULL DEFAULT '',
  `invoice_ref` VARCHAR(128) NULL DEFAULT '',
  `status` VARCHAR(24) NOT NULL DEFAULT 'received',
  `items` LONGTEXT NOT NULL COMMENT 'JSON array',
  `total_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `paid_amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `balance_due` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `payment_mode` VARCHAR(32) NOT NULL DEFAULT 'Cash',
  `created_at` VARCHAR(40) NOT NULL,
  `created_by` VARCHAR(128) NULL DEFAULT '',
  PRIMARY KEY (`id`),
  INDEX `idx_purchases_po` (`po_number`),
  INDEX `idx_purchases_supplier` (`supplier_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `stock_adjustments` (
  `id` VARCHAR(64) NOT NULL,
  `product_id` VARCHAR(64) NOT NULL,
  `variant_id` VARCHAR(64) NOT NULL,
  `product_name` VARCHAR(255) NOT NULL DEFAULT '',
  `variant_name` VARCHAR(255) NOT NULL DEFAULT '',
  `adjustment_type` VARCHAR(16) NOT NULL,
  `quantity` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `reason_code` VARCHAR(64) NOT NULL,
  `notes` TEXT NULL,
  `batch_id` VARCHAR(64) NULL DEFAULT '',
  `serial_numbers` LONGTEXT NULL COMMENT 'JSON array',
  `previous_stock` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `new_stock` DECIMAL(12,3) NOT NULL DEFAULT 0.000,
  `user_id` VARCHAR(64) NULL DEFAULT '',
  `user_name` VARCHAR(128) NULL DEFAULT '',
  `created_at` VARCHAR(40) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_adj_variant` (`variant_id`),
  INDEX `idx_adj_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `customers` (
  `id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(32) NULL DEFAULT '',
  `email` VARCHAR(255) NULL DEFAULT '',
  `address` TEXT NULL,
  `gstin` VARCHAR(32) NULL DEFAULT '',
  `price_tier` VARCHAR(24) NOT NULL DEFAULT 'retail',
  `credit_balance` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `store_credit` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `created_at` VARCHAR(40) NULL,
  `updated_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_customers_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `suppliers` (
  `id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(255) NOT NULL,
  `phone` VARCHAR(32) NULL DEFAULT '',
  `email` VARCHAR(255) NULL DEFAULT '',
  `address` TEXT NULL,
  `gstin` VARCHAR(32) NULL DEFAULT '',
  `payable_balance` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `created_at` VARCHAR(40) NULL,
  `updated_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_suppliers_phone` (`phone`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `khata_ledger` (
  `id` VARCHAR(64) NOT NULL,
  `party_type` VARCHAR(16) NOT NULL,
  `party_id` VARCHAR(64) NOT NULL,
  `party_name` VARCHAR(255) NOT NULL DEFAULT '',
  `type` VARCHAR(32) NOT NULL,
  `amount` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `balance_after` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `payment_mode` VARCHAR(32) NULL DEFAULT '',
  `reference_id` VARCHAR(64) NULL DEFAULT '',
  `reference_number` VARCHAR(64) NULL DEFAULT '',
  `notes` TEXT NULL,
  `created_at` VARCHAR(40) NOT NULL,
  `created_by` VARCHAR(128) NULL DEFAULT '',
  PRIMARY KEY (`id`),
  INDEX `idx_khata_party` (`party_type`, `party_id`),
  INDEX `idx_khata_created` (`created_at`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `eod_registers` (
  `id` VARCHAR(64) NOT NULL,
  `date` VARCHAR(16) NOT NULL,
  `opening_cash` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cash_sales` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cash_refunds` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cash_khata_in` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `cash_supplier_out` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `expenses` LONGTEXT NULL COMMENT 'JSON array',
  `expenses_total` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `expected_cash` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `actual_counted_cash` DECIMAL(12,2) NULL,
  `discrepancy` DECIMAL(12,2) NOT NULL DEFAULT 0.00,
  `status` VARCHAR(16) NOT NULL DEFAULT 'open',
  `notes` TEXT NULL,
  `closed_by` VARCHAR(128) NULL DEFAULT '',
  `opened_at` VARCHAR(40) NULL,
  `closed_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`),
  INDEX `idx_eod_date` (`date`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `users` (
  `id` VARCHAR(64) NOT NULL,
  `name` VARCHAR(128) NOT NULL,
  `role` VARCHAR(24) NOT NULL DEFAULT 'cashier',
  `pin` VARCHAR(32) NOT NULL,
  `is_active` TINYINT(1) NOT NULL DEFAULT 1,
  `created_at` VARCHAR(40) NULL,
  PRIMARY KEY (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `settings` (
  `setting_key` VARCHAR(64) NOT NULL,
  `setting_value` LONGTEXT NULL COMMENT 'JSON-encoded value',
  PRIMARY KEY (`setting_key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

SET FOREIGN_KEY_CHECKS = 1;
