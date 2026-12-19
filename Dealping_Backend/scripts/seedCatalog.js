#!/usr/bin/env node
/**
 * Bộ Import Catalog & Data Thời Trang 4.9 - 5.0⭐ cho AI Bé Ping (seedCatalog.js)
 * Hỗ trợ nhận đầu vào từ:
 *   1. File Excel (.xlsx / .xls): node scripts/seedCatalog.js ./phuc_thoi_trang_100sp.xlsx --replace
 *   2. File JSON: node scripts/seedCatalog.js ./phuc_catalog.json --replace
 *   3. File CSV/TSV: node scripts/seedCatalog.js ./phuc_catalog.csv --replace
 *   4. Link Google Sheet: node scripts/seedCatalog.js "https://docs.google.com/spreadsheets/d/.../export?format=csv" --replace
 *   5. Mặc định (không truyền tham số): nạp catalog sạch từ src/data/sampleCatalog.json & đồng bộ PostgreSQL
 */

const fs = require("fs");
const path = require("path");
const axios = require("axios");
let XLSX = null;
try {
  XLSX = require("xlsx");
} catch (_) {
  XLSX = null;
}

const SAMPLE_CATALOG_PATH = path.resolve(__dirname, "../src/data/sampleCatalog.json");

// Các hash ảnh mẫu/lọ Vitamin cũ từng bị gắn nhầm sang quần áo thời trang -> phải chặn tuyệt đối
const LEGACY_PLACEHOLDER_IMAGE_HASHES = new Set([
  "49119e891a44fa135f5f6f5fd4cfc747",
  "vn-11134207-7r98o-lpg62kjcq15n6b",
  "vn-11134207-7r98o-lmiegtowj8infd",
  "sg-11134201-22100-mgovp2ruplivd5",
]);

function isPlaceholderImageUrl(url) {
  if (!url || typeof url !== "string") return false;
  const trimmed = url.trim().toLowerCase();
  for (const h of LEGACY_PLACEHOLDER_IMAGE_HASHES) {
    if (trimmed.includes(h)) return true;
  }
  return false;
}

const NON_FASHION_BLOCK_TERMS = [
  "cong tac",
  "o cam",
  "bong den",
  "thiet bi dien",
  "noi chien",
  "binh giu nhiet",
  "may say toc",
  "tai nghe",
  "chuot gaming",
  "ban phim co",
  "pin sac du phong",
  "cu sac",
  "cap sac",
  "kem chong nang",
  "nuoc tay trang",
  "sua rua mat",
];

function stripVietnameseTones(str = "") {
  return String(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D")
    .toLowerCase();
}

function isCleanFashionRecord(item) {
  if (!item) return false;
  const blob = stripVietnameseTones(
    `${item.category || ""} ${item.productName || ""} ${(item.tags || []).join(" ")}`
  );
  return !NON_FASHION_BLOCK_TERMS.some((term) => blob.includes(term));
}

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
    pick(
      "productName",
      "name",
      "title",
      "Tên sản phẩm",
      "Tên SP",
      "Ten san pham",
      "ten_sp",
      "Sản phẩm"
    ) || ""
  ).trim();
  if (!productName) return null;

  const parsePriceNum = (v) => {
    if (v === null || v === undefined || v === "") return 0;
    if (typeof v === "number") return Math.round(v);
    const rawStr = String(v).trim().toLowerCase();
    if (/^\d+([.,]\d+)?k$/.test(rawStr)) {
      return Math.round(parseFloat(rawStr.replace(",", ".")) * 1000);
    }
    const digitsOnly = rawStr.replace(/[^\d]/g, "");
    return Number(digitsOnly) || 0;
  };

  const salePrice = parsePriceNum(
    pick(
      "Giá sau Voucher/Sale (VNĐ)",
      "price",
      "currentPrice",
      "Giá",
      "Giá bán",
      "Gia",
      "gia_ban"
    )
  );
  const listPrice = parsePriceNum(
    pick(
      "Giá niêm yết thật từng phân loại (VNĐ)",
      "originalPrice",
      "Giá gốc",
      "Giá niêm yết",
      "Gia goc",
      "gia_goc"
    )
  );

  const price = salePrice > 0 ? salePrice : listPrice;
  if (price <= 0) return null;

  const originalPrice = listPrice >= price ? listPrice : Math.round(price * 1.25);

  const ratingRaw = parseFloat(
    String(
      pick("rating", "ratingStar", "Sao", "Đánh giá", "Đánh giá Shop (★)", "danh_gia") || "4.95"
    ).replace(",", ".")
  );
  const rating = isNaN(ratingRaw) ? 4.95 : ratingRaw;

  // Chỉ giữ các sản phẩm đạt chuẩn 4.9 - 5.0 sao theo quy tắc AI Bé Ping
  if (rating < 4.9) return null;

  const productUrl = String(
    pick(
      "productUrl",
      "url",
      "link",
      "shopeeUrl",
      "Link sản phẩm",
      "Link Shopee",
      "Link SP",
      "Link"
    ) || `https://shopee.vn/product/407338006/${10000000000 + index}`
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

  const notesText = String(pick("Ghi chú đối soát", "Ghi chú", "notes") || "").trim();
  let parsedCategoryFromNotes = null;
  let parsedSalesFromNotes = 0;
  if (notesText) {
    const firstPart = notesText.split("|")[0]?.replace(/\(.*?\)/g, "").trim();
    if (firstPart) parsedCategoryFromNotes = firstPart;
    const salesMatch = notesText.match(/Đã bán:\s*([\d.,]+)\s*(k)?\+?/i);
    if (salesMatch) {
      const baseNum = parseFloat(salesMatch[1].replace(/,/g, ".")) || 0;
      parsedSalesFromNotes = salesMatch[2] ? Math.round(baseNum * 1000) : Math.round(baseNum);
    }
  }

  let normalizedImage = pick(
    "imageUrl",
    "image",
    "pngUrl",
    "Ảnh PNG",
    "Anh PNG",
    "Link ảnh",
    "Hình ảnh",
    "Ảnh sản phẩm",
    "Image"
  );
  if (normalizedImage) {
    normalizedImage = String(normalizedImage).trim();
    if (/^[a-z0-9-]+$/i.test(normalizedImage) && !normalizedImage.startsWith("http")) {
      normalizedImage = `https://down-vn.img.susercontent.com/file/${normalizedImage}`;
    }
  } else {
    const imgIdMatch = productUrl.match(/[?&]image_ids=([^&#]+)/i);
    if (imgIdMatch) {
      const firstId = decodeURIComponent(imgIdMatch[1]).split(",")[0].trim();
      if (firstId && /^[a-z0-9_-]+$/i.test(firstId)) {
        normalizedImage = `https://down-vn.img.susercontent.com/file/${firstId}`;
      }
    }
  }

  // Tuyệt đối không giữ lại hash ảnh lọ Vitamin / ảnh mẫu dùng chung cũ
  if (isPlaceholderImageUrl(normalizedImage)) {
    normalizedImage = null;
  }

  const parsedCommRaw = pick("commissionRate", "Hoa hồng", "% Hoa hồng Xtra", "hoa_hong");
  let commissionRate = parseFloat(parsedCommRaw);
  if (isNaN(commissionRate) || commissionRate <= 0) {
    commissionRate = platform === "TIKTOK" ? 0.2 : 0.12;
  } else if (commissionRate > 1) {
    commissionRate = commissionRate / 100;
  }

  const resolvedSales =
    parsePriceNum(pick("sales", "Đã bán", "Lượt bán", "Da ban")) ||
    parsedSalesFromNotes ||
    5000;

  return {
    itemId,
    shopId,
    platform,
    category: String(
      pick("category", "Danh mục", "Ngành hàng", "Loại", "Danh muc", "nganh_hang") ||
        parsedCategoryFromNotes ||
        "Thời trang 5⭐ Official Mall"
    ).trim(),
    productName,
    shopName: String(
      pick("shopName", "Tên shop", "Tên Shop", "Shop", "Ten shop", "shop") ||
        (platform === "TIKTOK" ? "TikTok Shop Official Mall" : "Shopee Mall Official Store")
    ).trim(),
    isMall: true,
    rating: Number(Math.min(5.0, Math.max(4.9, rating)).toFixed(2)),
    price,
    originalPrice,
    min90dPrice,
    median90dPrice,
    max90dPrice,
    sales: resolvedSales,
    commissionRate: Number(commissionRate.toFixed(4)),
    imageUrl: normalizedImage || null,
    productUrl,
    tags,
  };
}

/**
 * Tự động dò dòng tiêu đề thật trong sheet Excel (bỏ qua dòng banner / KPI phía trên nếu có)
 */
function parseSheetWithAutoHeader(worksheet) {
  if (!XLSX || !worksheet) return [];
  const matrix = XLSX.utils.sheet_to_json(worksheet, { header: 1, defval: "" });
  if (!Array.isArray(matrix) || matrix.length === 0) return [];

  const headerSignals = ["ten san pham", "productname", "link shopee", "link san pham", "ten shop", "gia"];
  let headerIdx = 0;

  for (let i = 0; i < Math.min(12, matrix.length); i++) {
    const row = Array.isArray(matrix[i]) ? matrix[i] : [];
    const normalizedCells = row.map((cell) => stripVietnameseTones(String(cell || "")).trim());
    let hits = 0;
    for (const sig of headerSignals) {
      if (normalizedCells.some((c) => c === sig || c.includes(sig))) {
        hits++;
      }
    }
    if (hits >= 2) {
      headerIdx = i;
      break;
    }
  }

  const headers = (matrix[headerIdx] || []).map((h, idx) =>
    String(h || "").trim() || `__COL_${idx}`
  );
  const records = [];
  for (let r = headerIdx + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!Array.isArray(row) || row.every((c) => String(c || "").trim() === "")) continue;
    const obj = {};
    headers.forEach((h, idx) => {
      obj[h] = row[idx] !== undefined && row[idx] !== null ? row[idx] : "";
    });
    records.push(obj);
  }
  return records;
}

/**
 * Bổ sung ảnh thật & metadata từ AddLiveTag batch API cho các SP Excel chưa có cột ảnh
 */
async function enrichCatalogFromAddLiveTag(items) {
  const apiKey = (process.env.ADDLIVETAG_API_KEY || "").trim();
  if (!apiKey || !Array.isArray(items) || items.length === 0) return items;

  const missingImageIds = items
    .filter((it) => !it.imageUrl || isPlaceholderImageUrl(it.imageUrl))
    .map((it) => it.itemId)
    .filter(Boolean);

  if (missingImageIds.length === 0) return items;

  const metaMap = new Map();
  const chunkSize = 45;
  for (let i = 0; i < missingImageIds.length; i += chunkSize) {
    const batch = missingImageIds.slice(i, i + chunkSize);
    try {
      const res = await axios.post(
        "https://data.addlivetag.com/product-data/product-data-batch.php",
        { item_ids: batch },
        {
          headers: { "X-API-Key": apiKey, "Content-Type": "application/json" },
          params: { key: apiKey },
          timeout: 15000,
        }
      );
      const list = res.data?.products || res.data?.data || res.data || [];
      if (Array.isArray(list)) {
        for (const entry of list) {
          const info = entry?.productInfo || entry;
          const id = String(entry?.itemId || info?.itemId || "");
          if (id && info) metaMap.set(id, info);
        }
      }
    } catch (err) {
      console.warn("[Seed Catalog] Bỏ qua enrich AddLiveTag batch:", err.message);
    }
  }

  for (const item of items) {
    const info = metaMap.get(String(item.itemId));
    if (!info) continue;
    const apiImg = info.imageUrl || info.image || info.image_url || null;
    if (apiImg && !isPlaceholderImageUrl(apiImg)) {
      item.imageUrl = String(apiImg).trim();
    }
    if (Array.isArray(info.catPath) && info.catPath.length > 0) {
      const tagSet = new Set(item.tags || []);
      for (const c of info.catPath) {
        if (c) tagSet.add(String(c).toLowerCase().trim());
      }
      if (info.catName) tagSet.add(String(info.catName).toLowerCase().trim());
      item.tags = Array.from(tagSet).slice(0, 12);
    }
    if (Number(info.sales) > Number(item.sales)) {
      item.sales = Number(info.sales);
    }
  }

  // Fallback sang BeeCost cho các SP AddLiveTag chưa có ảnh
  const stillMissing = items.filter((it) => (!it.imageUrl || isPlaceholderImageUrl(it.imageUrl)) && it.productUrl);
  for (const item of stillMissing) {
    try {
      const bcRes = await axios.get(
        `https://apiv3.beecost.vn/search/product?product_url=${encodeURIComponent(item.productUrl)}`,
        { timeout: 3000 }
      );
      const pb = bcRes.data?.data?.product_base;
      const bcImg = pb?.url_thumbnail || (Array.isArray(pb?.url_images) ? pb.url_images[0] : null);
      if (bcImg && !isPlaceholderImageUrl(bcImg)) {
        item.imageUrl = String(bcImg).trim();
      }
    } catch {}
  }

  return items;
}

/**
 * Đọc danh sách sản phẩm từ nguồn đầu vào (Excel .xlsx/.xls, JSON file, CSV file, hoặc URL Google Sheet)
 */
async function loadRawRecordsFromSource(sourcePathOrUrl) {
  if (!sourcePathOrUrl) {
    if (!fs.existsSync(SAMPLE_CATALOG_PATH)) {
      throw new Error(
        "Cần truyền đường dẫn file (.xlsx/.csv/.json) hoặc link Google Sheet để nạp Catalog lên Supabase"
      );
    }
    const rawJson = fs.readFileSync(SAMPLE_CATALOG_PATH, "utf8");
    return JSON.parse(rawJson);
  }

  if (/^https?:\/\//i.test(sourcePathOrUrl)) {
    let fetchUrl = sourcePathOrUrl.trim();
    const sheetMatch = fetchUrl.match(/https:\/\/docs\.google\.com\/spreadsheets\/d\/([^/]+)/i);
    if (sheetMatch && !fetchUrl.includes("export?format=csv")) {
      const gidMatch = fetchUrl.match(/gid=(\d+)/i);
      const gidParam = gidMatch ? `&gid=${gidMatch[1]}` : "";
      fetchUrl = `https://docs.google.com/spreadsheets/d/${sheetMatch[1]}/export?format=csv${gidParam}`;
    }
    const res = await axios.get(fetchUrl, { timeout: 15000 });
    if (typeof res.data === "object" && Array.isArray(res.data)) {
      return res.data;
    }
    return parseCsvContent(String(res.data));
  }

  const resolvedPath = path.resolve(process.cwd(), sourcePathOrUrl);
  if (!fs.existsSync(resolvedPath)) {
    throw new Error(`Không tìm thấy file dữ liệu tại: ${resolvedPath}`);
  }

  const lowerPath = resolvedPath.toLowerCase();
  if (lowerPath.endsWith(".xlsx") || lowerPath.endsWith(".xls")) {
    if (!XLSX) {
      throw new Error("Thiếu thư viện 'xlsx'. Chạy: npm install xlsx");
    }
    const workbook = XLSX.readFile(resolvedPath);
    const preferredSheet = workbook.SheetNames.find((name) =>
      /100|thoi.?trang|catalog|fashion/i.test(name)
    );
    const candidateNames = preferredSheet
      ? [preferredSheet, ...workbook.SheetNames.filter((n) => n !== preferredSheet)]
      : workbook.SheetNames;

    for (const sheetName of candidateNames) {
      const parsedRows = parseSheetWithAutoHeader(workbook.Sheets[sheetName]);
      if (parsedRows.length > 0) return parsedRows;
    }
    return [];
  }

  const content = fs.readFileSync(resolvedPath, "utf8");
  if (lowerPath.endsWith(".json")) {
    const parsed = JSON.parse(content);
    return Array.isArray(parsed) ? parsed : parsed.products || parsed.items || [];
  }

  return parseCsvContent(content);
}

/**
 * Hàm chạy import chính: chuẩn hóa data 4.9 - 5.0 sao, lưu vào sampleCatalog.json & đồng bộ DB Prisma (nếu có kết nối DB)
 * Mặc định replaceExisting = true để dọn sạch data thập cẩm/cũ không thuộc tập thời trang chuẩn.
 */
async function seedCatalog(
  sourcePathOrUrl = null,
  { syncDb = true, saveJson = false, replaceExisting = true, fashionOnly = true, enrichImages = true } = {}
) {
  const rawRecords = await loadRawRecordsFromSource(sourcePathOrUrl);
  const normalized = [];
  const seenIds = new Set();

  for (let i = 0; i < rawRecords.length; i++) {
    const item = normalizeCatalogItem(rawRecords[i], i);
    if (!item || seenIds.has(item.itemId)) continue;
    if (fashionOnly && !isCleanFashionRecord(item)) continue;
    seenIds.add(item.itemId);
    normalized.push(item);
  }

  if (enrichImages && normalized.length > 0) {
    await enrichCatalogFromAddLiveTag(normalized);
  }

  if (saveJson && normalized.length > 0) {
    fs.writeFileSync(SAMPLE_CATALOG_PATH, JSON.stringify(normalized, null, 2), "utf8");
  }

  let dbSyncedCount = 0;
  let dbRemovedCount = 0;
  if (syncDb && process.env.DATABASE_URL) {
    try {
      const prisma = require("../src/config/prisma");
      if (prisma && prisma.productCatalog) {
        if (replaceExisting && normalized.length > 0) {
          const validIds = normalized.map((item) => item.itemId);
          const removed = await prisma.productCatalog.deleteMany({
            where: { itemId: { notIn: validIds } },
          });
          dbRemovedCount = removed?.count || 0;
        }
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
    dbRemovedCount,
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
  require("dotenv").config({ path: path.resolve(__dirname, "../.env") });
  const args = process.argv.slice(2);
  const replaceExisting = !args.includes("--no-replace");
  const fashionOnly = !args.includes("--all-categories");
  const saveJson = args.includes("--save-json");
  const inputSource = args.find((a) => !a.startsWith("--")) || null;
  seedCatalog(inputSource, { replaceExisting, fashionOnly, saveJson })
    .then((res) => {
      console.log(
        `✅ [Seed Catalog AI Bé Ping] Đã nạp ${res.importedCount}/${res.totalInput} SP thời trang 4.9 - 5.0⭐ & Mall (DB synced: ${res.dbSyncedCount}, removed stale: ${res.dbRemovedCount})`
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
  parseSheetWithAutoHeader,
  enrichCatalogFromAddLiveTag,
  isCleanFashionRecord,
  isPlaceholderImageUrl,
  LEGACY_PLACEHOLDER_IMAGE_HASHES,
};

