-- CreateTable
CREATE TABLE "cashback_orders" (
    "id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "tracking_id" TEXT,
    "order_id" TEXT NOT NULL,
    "item_id" BIGINT,
    "product_name" TEXT,
    "product_url" TEXT,
    "affiliate_url" TEXT,
    "cashback_amount" DECIMAL(12,2) NOT NULL,
    "commission_raw" DECIMAL(12,2),
    "is_xtra" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cashback_orders_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "cashback_orders_order_id_key" ON "cashback_orders"("order_id");

-- CreateIndex
CREATE INDEX "cashback_orders_user_id_status_idx" ON "cashback_orders"("user_id", "status");

-- AddForeignKey
ALTER TABLE "cashback_orders" ADD CONSTRAINT "cashback_orders_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

