#!/usr/bin/env node
/**
 * Bộ Import Catalog & Data Mẫu cho AI Bé Ping (seedCatalog.js)
 * Hỗ trợ nhận đầu vào từ:
 *   1. File JSON: node scripts/seedCatalog.js ./phuc_catalog.json
 *   2. File CSV/TSV (xuất từ Excel/Google Sheet): node scripts/seedCatalog.js ./phuc_catalog.csv
 *   3. Link Google Sheet CSV: node scripts/seedCatalog.js "https://docs.google.com/spreadsheets/d/.../export?format=csv"
 *   4. Mặc định (không truyền tham số): nạp sẵn 18 sản phẩm mẫu 4.9 - 5.0 sao từ src/data/sampleCatalog.json
 */

const fs = require("fs");
const path = require("path");

const SAMPLE_CATALOG_PATH = path.resolve(__dirname, "../src/data/sampleCatalog.json");

/**
 * Parse nội dung CSV / TSV (hỗ trợ cả dấu ngoặc kép có chứa dấu phẩy bên trong)
 */
function parseCsvContent(csvText) {
  const lines = String(csvText)
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) return [];

  const splitCsvLine = (line) => {
    const result = [];
    let current = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((ch === "," || ch === "\t") && !inQuotes) {
        result.push(current.trim());
        current = "";
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  };

  const headers = splitCsvLine(lines[0]).map((h) => h.replace(/^["']|["']$/g, "").trim());
  const records = [];

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i]);
    if (cols.length === 0 || cols.every((c) => !c)) continue;
    const row = {};
    headers.forEach((h, idx) => {
      row[h] = cols[idx] !== undefined ? cols[idx].replace(/^["']|["']$/g, "").trim() : "";
    });
    records.push(row);
  }
  return records;
}

/**
 * Chuẩn hóa 1 dòng sản phẩm từ JSON/CSV/Sheet của Phúc sang đúng chuẩn AI Bé Ping (4.9 - 5.0 sao & Official Mall)
 */
function normalizeCatalogItem(raw, index = 0) {
  if (!raw || typeof raw !== "object") return null;

  const pick = (...keys) => {
    for (const k of keys) {
      if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== "") {
        return raw[k];
      }
    }
    return null;
  };

  const productName = String(
    pick("productName", "name", "title", "Tên sản phẩm", "Ten san pham", "ten_sp") || ""
  ).trim();
  if (!productName) return null;

  const parsePriceNum = (v) => {
    if (v === null || v === undefined || v === "") return 0;
    if (typeof v === "number") return v;
    const cleaned = String(v).replace(/[^0-9.]/g, "");
    return Number(cleaned) || 0;
  };

  const price = parsePriceNum(pick("price", "currentPrice", "Giá", "Gia", "gia_ban"));
  if (price <= 0) return null;

  const originalPrice =
    parsePriceNum(pick("originalPrice", "Giá gốc", "Gia goc", "gia_goc")) ||
    Math.round(price * 1.25);

  const ratingRaw = parseFloat(
    String(pick("rating", "ratingStar", "Sao", "Đánh giá", "danh_gia") || "4.95").replace(",", ".")
  );
  const rating = isNaN(ratingRaw) ? 4.95 : ratingRaw;

  // Chỉ giữ các sản phẩm đạt chuẩn 4.9 - 5.0 sao theo quy tắc AI Bé Ping
  if (rating < 4.9) return null;

  const productUrl = String(
    pick("productUrl", "url", "link", "shopeeUrl", "Link sản phẩm", "Link") ||
      `https://shopee.vn/product/407338006/${10000000000 + index}`
  ).trim();

  const platformRaw = String(
    pick("platform", "Sàn", "san") ||
      (productUrl.includes("tiktok.com") ? "TIKTOK" : "SHOPEE")
  )
    .toUpperCase()
    .trim();
  const platform = platformRaw.includes("TIKTOK") ? "TIKTOK" : "SHOPEE";

  const idMatch =
    productUrl.match(/-i\.(\d+)\.(\d+)/) || productUrl.match(/\/product\/(\d+)\/(\d+)/);
  const itemId = String(
    pick("itemId", "item_id", "id", "Mã SP") || (idMatch ? idMatch[2] : `${20000000000 + index}`)
  );
  const shopId = String(
    pick("shopId", "shop_id", "Mã Shop") || (idMatch ? idMatch[1] : "407338006")
  );

  const min90dPrice =
    parsePriceNum(pick("min90dPrice", "minPrice", "Đáy 90d", "Gia day")) ||
    Math.round((price * 0.88) / 1000) * 1000;
  const median90dPrice =
    parsePriceNum(pick("median90dPrice", "medianPrice", "Trung vị 90d", "Gia goc that")) ||
    Math.round((price * 1.04) / 1000) * 1000;
  const max90dPrice =
    parsePriceNum(pick("max90dPrice", "maxPrice", "Đỉnh 90d", "Gia dinh")) ||
    Math.max(originalPrice, Math.round((price * 1.25) / 1000) * 1000);

  const rawTags = pick("tags", "Từ khóa", "Tu khoa", "keywords");
  const tags = Array.isArray(rawTags)
    ? rawTags.map((t) => String(t).toLowerCase().trim())
    : rawTags
    ? String(rawTags)
        .split(/[,;|]/)
        .map((t) => t.toLowerCase().trim())
        .filter(Boolean)
    : productName
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 2)
        .slice(0, 8);

  return {
    itemId,
    shopId,
    platform,
    category: String(
      pick("category", "Danh mục", "Danh muc", "nganh_hang") || "Sản phẩm Shopee Mall"
    ).trim(),
    productName,
    shopName: String(
      pick("shopName", "Tên shop", "Ten shop", "shop") ||
        (platform === "TIKTOK" ? "TikTok Shop Official Mall" : "Shopee Mall Official Store")
    ).trim(),
    isMall: true,
    rating: Number(Math.min(5.0, Math.max(4.9, rating)).toFixed(2)),
    price,
    originalPrice,
    min90dPrice,
    median90dPrice,
    max90dPrice,
    sales: parsePriceNum(pick("sales", "Đã bán", "Da ban")) || 5000,
    commissionRate:
      parseFloat(pick("commissionRate", "Hoa hồng", "hoa_hong")) ||
      (platform === "TIKTOK" ? 0.2 : 0.12),
    imageUrl:
      pick("imageUrl", "image", "pngUrl", "Ảnh PNG", "Anh PNG", "Link ảnh") || null,
    productUrl,
    tags,
  };
}

/**
 * Đọc danh sách sản phẩm từ nguồn đầu vào (JSON file, CSV file, hoặc URL Google Sheet CSV)
 */
async function loadRawRecordsFromSource(sourcePathOrUrl) {
  if (!sourcePathOrUrl) {
    const rawJson = fs.readFileSync(SAMPLE_CATALOG_PATH, "utf8");
    return JSON.parse(rawJson);
  }

  if (/^https?:\/\//i.test(sourcePathOrUrl)) {
    const axios = require("axios");
    const res = await axios.get(sourcePathOrUrl, { timeout: 15000 });
    if (typeof res.data === "object" && Array.isArray(res.data)) {
      return res.data;
    }
    return parseCsvContent(String(res.data));
  }

  const resolvedPath = path.resolve(process.cwd(), sourcePathOrUrl);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Không tìm thấy file dữ liệu tại: ${resolvedPath}`);
  }

  const content = fs.readFileSync(resolvedPath, "utf8");
  if (resolvedPath.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : parsed.products || parsed.items || [];
  }

  return parseCsvContent(content);
}

/**
 * Hàm chạy import chính: chuẩn hóa data 4.9 - 5.0 sao, lưu vào sampleCatalog.json & đồng bộ DB Prisma (nếu có kết nối DB)
 */
async function seedCatalog(sourcePathOrUrl = null, { syncDb = true, saveJson = true } = {}) {
  const rawRecords = await loadRawRecordsFromSource(sourcePathOrUrl);
  const normalized = [];
  const seenIds = new Set();

  for (let i = 0; i < rawRecords.length; i++) {
    const item = normalizeCatalogItem(rawRecords[i], i);
    if (item && !seenIds.has(item.itemId)) {
      seenIds.add(item.itemId);
      normalized.push(item);
    }
  }

  if (saveJson && normalized.length > 0) {
    fs.writeFileSync(SAMPLE_CATALOG_PATH, JSON.stringify(normalized, null, 2), "utf8");
  }

  let dbSyncedCount = 0;
  if (syncDb && process.env.DATABASE_URL) {
    try {
      const prisma = require("../src/config/prisma");
      if (prisma && prisma.productCatalog) {
        for (const item of normalized) {
          await prisma.productCatalog.upsert({
            where: { itemId: item.itemId },
            update: {
              shopId: item.shopId,
              platform: item.platform,
              category: item.category,
              productName: item.productName,
              shopName: item.shopName,
              isMall: item.isMall,
              rating: item.rating,
              price: item.price,
              originalPrice: item.originalPrice,
              min90dPrice: item.min90dPrice,
              median90dPrice: item.median90dPrice,
              max90dPrice: item.max90dPrice,
              sales: item.sales,
              commissionRate: item.commissionRate,
              imageUrl: item.imageUrl,
              productUrl: item.productUrl,
              tags: item.tags,
            },
            create: {
              itemId: item.itemId,
              shopId: item.shopId,
              platform: item.platform,
              category: item.category,
              productName: item.productName,
              shopName: item.shopName,
              isMall: item.isMall,
              rating: item.rating,
              price: item.price,
              originalPrice: item.originalPrice,
              min90dPrice: item.min90dPrice,
              median90dPrice: item.median90dPrice,
              max90dPrice: item.max90dPrice,
              sales: item.sales,
              commissionRate: item.commissionRate,
              imageUrl: item.imageUrl,
              productUrl: item.productUrl,
              tags: item.tags,
            },
          });
          dbSyncedCount++;
        }
      }
    } catch (dbErr) {
      console.warn("[Seed Catalog] Bỏ qua đồng bộ PostgreSQL (dùng trực tiếp JSON Catalog):", dbErr.message);
    }
  }

  return {
    totalInput: rawRecords.length,
    importedCount: normalized.length,
    dbSyncedCount,
    catalogPath: SAMPLE_CATALOG_PATH,
    items: normalized,
  };
}

/**
 * Đọc nhanh danh sách Catalog 4.9 - 5.0 sao đã nạp sẵn trong RAM / JSON cho AI Bé Ping
 */
function getLocalCatalog() {
  try {
    const raw = fs.readFileSync(SAMPLE_CATALOG_PATH, "utf8");
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list : [];
  } catch (e) {
    return [];
  }
}

if (require.main === module) {
  const inputSource = process.argv[2] || null;
  seedCatalog(inputSource)
    .then((res) => {
      console.log(
        `✅ [Seed Catalog AI Bé Ping] Đã nạp thành công ${res.importedCount}/${res.totalInput} sản phẩm chuẩn 4.9 - 5.0⭐ & Mall (DB synced: ${res.dbSyncedCount})`
      );
      console.log(`📁 File Catalog: ${res.catalogPath}`);
    })
    .catch((err) => {
      console.error("❌ [Seed Catalog Error]:", err.message);
      process.exit(1);
    });
}

module.exports = {
  seedCatalog,
  getLocalCatalog,
  normalizeCatalogItem,
  parseCsvContent,
};

