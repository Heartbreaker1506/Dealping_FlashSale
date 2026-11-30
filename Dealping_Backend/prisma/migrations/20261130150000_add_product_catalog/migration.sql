-- CreateTable
CREATE TABLE "product_catalog" (
    "id" TEXT NOT NULL,
    "item_id" TEXT NOT NULL,
    "shop_id" TEXT,
    "platform" TEXT NOT NULL DEFAULT 'SHOPEE',
    "category" TEXT,
    "product_name" TEXT NOT NULL,
    "shop_name" TEXT NOT NULL,
    "is_mall" BOOLEAN NOT NULL DEFAULT true,
    "rating" DOUBLE PRECISION NOT NULL DEFAULT 4.95,
    "price" DECIMAL(12,2) NOT NULL,
    "original_price" DECIMAL(12,2),
    "min_90d_price" DECIMAL(12,2),
    "median_90d_price" DECIMAL(12,2),
    "max_90d_price" DECIMAL(12,2),
    "sales" INTEGER NOT NULL DEFAULT 0,
    "commission_rate" DOUBLE PRECISION NOT NULL DEFAULT 0.12,
    "image_url" TEXT,
    "product_url" TEXT NOT NULL,
    "tags" TEXT[],
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_catalog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "product_catalog_item_id_key" ON "product_catalog"("item_id");

-- CreateIndex
CREATE INDEX "product_catalog_category_rating_idx" ON "product_catalog"("category", "rating");

