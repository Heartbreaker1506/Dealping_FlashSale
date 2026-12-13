const crypto = require("node:crypto");
const axios = require("axios");
const ApiError = require("../utils/ApiError");
const { isBlockedHost, resolveMarketplaceReferer } = require("../utils/networkSecurity");

const DEFAULT_REPLICATE_IDM_VTON_VERSION =
  process.env.REPLICATE_IDM_VTON_VERSION ||
  "0513734a452173b8173e907e3a59d19a36266e55b48528559432bd21c7d7e985";
const DEFAULT_FASHN_MODEL_NAME = process.env.FASHN_MODEL_NAME || "tryon-v1.6";

const MAX_TRYON_IMAGE_BYTES = 12 * 1024 * 1024;
const TRYON_CACHE_TTL_MS = 30 * 60 * 1000;
const MAX_TRYON_CACHE_ITEMS = 25;
const POLL_INTERVAL_MS = 1500;
const MAX_POLL_WAIT_MS = 55000;

const tryOnCache = new Map();
const inFlightTryOn = new Map();

function normalizeCategoryForFashn(cat = "") {
  const lower = String(cat || "").toLowerCase().trim();
  if (["bottom", "bottoms", "lower_body", "pants", "quan", "skirt", "vay"].includes(lower)) {
    return "bottoms";
  }
  if (["one-pieces", "one_piece", "dress", "dresses", "dam", "set"].includes(lower)) {
    return "one-pieces";
  }
  if (["auto"].includes(lower)) return "auto";
  return "tops";
}

function normalizeCategoryForReplicate(cat = "") {
  const fashn = normalizeCategoryForFashn(cat);
  if (fashn === "bottoms") return "lower_body";
  if (fashn === "one-pieces") return "dresses";
  return "upper_body";
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Kiểm tra & chuẩn hóa ảnh đầu vào (hỗ trợ URL https:// hoặc data:image/...;base64,...).
 * Riêng URL từ Shopee/TikTok/Lazada CDN sẽ tự tải qua server kèm Referer -> base64 data URI
 * để Fashn.ai / Replicate không bị chặn 403 khi tải ảnh.
 */
async function prepareImageForVton(rawInput, fieldLabel = "image", { inlineHotlink = false } = {}) {
  const raw = String(rawInput || "").trim();
  if (!raw) {
    throw new ApiError(400, `Thiếu dữ liệu ${fieldLabel}`);
  }

  if (raw.startsWith("data:image/")) {
    const match = raw.match(/^data:(image\/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      throw new ApiError(400, `${fieldLabel} base64 không đúng định dạng ảnh (hỗ trợ PNG/JPG/WEBP)`);
    }
    const approxBytes = Math.floor((match[2].replace(/\s+/g, "").length * 3) / 4);
    if (approxBytes > MAX_TRYON_IMAGE_BYTES) {
      throw new ApiError(413, `${fieldLabel} vượt quá giới hạn 12MB`);
    }
    return `data:${match[1].toLowerCase()};base64,${match[2].replace(/\s+/g, "")}`;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(raw);
  } catch {
    throw new ApiError(400, `${fieldLabel} không phải URL hoặc data URI hợp lệ`);
  }

  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new ApiError(400, `${fieldLabel} chỉ hỗ trợ http/https hoặc base64 data URI`);
  }

  if (isBlockedHost(parsedUrl.hostname)) {
    throw new ApiError(403, `Không được phép truy cập địa chỉ nội bộ ở ${fieldLabel}`);
  }

  const hostLower = parsedUrl.hostname.toLowerCase();
  const isProtectedMarketplaceCdn =
    inlineHotlink ||
    hostLower.includes("shopee") ||
    hostLower.includes("susercontent") ||
    hostLower.includes("tiktok") ||
    hostLower.includes("ibyteimg") ||
    hostLower.includes("byteoversea") ||
    hostLower.includes("lazada") ||
    hostLower.includes("slatic");

  if (!isProtectedMarketplaceCdn) {
    return parsedUrl.toString();
  }

  try {
    const response = await axios.get(parsedUrl.toString(), {
      responseType: "arraybuffer",
      timeout: 10000,
      maxContentLength: MAX_TRYON_IMAGE_BYTES,
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
        Accept: "image/avif,image/webp,image/apng,image/*,*/*;q=0.8",
        Referer: resolveMarketplaceReferer(hostLower),
      },
    });
    const contentType = String(response.headers["content-type"] || "image/jpeg")
      .split(";")[0]
      .trim()
      .toLowerCase();
    if (!contentType.startsWith("image/")) {
      throw new ApiError(415, `${fieldLabel} không trỏ tới tệp hình ảnh hợp lệ`);
    }
    const base64 = Buffer.from(response.data).toString("base64");
    return `data:${contentType};base64,${base64}`;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    console.warn(`[AR Try-On] Không tải inline được ${fieldLabel}, fallback truyền URL trực tiếp:`, err.message);
    return parsedUrl.toString();
  }
}

async function runViaFashnAi({ modelImage, garmentImage, category }) {
  const apiKey = (process.env.FASHN_API_KEY || "").trim();
  if (!apiKey) {
    throw new Error("FASHN_API_KEY chưa được cấu hình");
  }

  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json",
  };

  const runRes = await axios.post(
    "https://api.fashn.ai/v1/run",
    {
      model_name: DEFAULT_FASHN_MODEL_NAME,
      inputs: {
        model_image: modelImage,
        garment_image: garmentImage,
        category: normalizeCategoryForFashn(category),
        mode: "balanced",
        num_samples: 1,
        output_format: "png",
      },
    },
    { headers, timeout: 15000 }
  );

  const jobId = runRes.data?.id;
  if (!jobId) {
    throw new Error(runRes.data?.error || "Fashn.ai không trả về job id");
  }

  if (runRes.data?.status === "completed" && Array.isArray(runRes.data?.output) && runRes.data.output[0]) {
    return {
      resultImageUrl: runRes.data.output[0],
      predictionId: jobId,
      provider: "fashn",
    };
  }

  const deadline = Date.now() + MAX_POLL_WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const statusRes = await axios.get(`https://api.fashn.ai/v1/status/${encodeURIComponent(jobId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 10000,
    });
    const body = statusRes.data || {};
    if (body.status === "completed" && Array.isArray(body.output) && body.output[0]) {
      return {
        resultImageUrl: body.output[0],
        predictionId: jobId,
        provider: "fashn",
      };
    }
    if (body.status === "failed") {
      throw new Error(body.error?.message || body.error || "Fashn.ai xử lý thất bại");
    }
  }

  throw new Error("Fashn.ai vượt quá thời gian chờ phản hồi");
}

async function runViaReplicateIdmVton({
  humanImage,
  garmentImage,
  garmentDescription,
  category,
}) {
  const token = (process.env.REPLICATE_API_TOKEN || "").trim();
  if (!token) {
    throw new Error("REPLICATE_API_TOKEN chưa được cấu hình");
  }

  const headers = {
    Authorization: `Bearer ${token}`,
    "Content-Type": "application/json",
    Prefer: "wait=60",
  };

  const createRes = await axios.post(
    "https://api.replicate.com/v1/predictions",
    {
      version: DEFAULT_REPLICATE_IDM_VTON_VERSION,
      input: {
        human_img: humanImage,
        garm_img: garmentImage,
        garment_des: garmentDescription || "Fashion garment top wear",
        category: normalizeCategoryForReplicate(category),
        steps: 30,
        crop: true,
      },
    },
    { headers, timeout: 65000 }
  );

  let prediction = createRes.data || {};
  const extractOutputUrl = (out) => (Array.isArray(out) ? out[0] : typeof out === "string" ? out : null);

  if (prediction.status === "succeeded") {
    const outUrl = extractOutputUrl(prediction.output);
    if (outUrl) {
      return {
        resultImageUrl: outUrl,
        predictionId: prediction.id || null,
        provider: "replicate",
      };
    }
  }
  if (prediction.status === "failed" || prediction.status === "canceled") {
    throw new Error(prediction.error || "Replicate IDM-VTON xử lý thất bại");
  }

  const getUrl = prediction.urls?.get;
  if (!getUrl) {
    throw new Error("Replicate không trả về polling URL");
  }

  const deadline = Date.now() + MAX_POLL_WAIT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    const pollRes = await axios.get(getUrl, {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 10000,
    });
    prediction = pollRes.data || {};
    if (prediction.status === "succeeded") {
      const outUrl = extractOutputUrl(prediction.output);
      if (outUrl) {
        return {
          resultImageUrl: outUrl,
          predictionId: prediction.id || null,
          provider: "replicate",
        };
      }
    }
    if (prediction.status === "failed" || prediction.status === "canceled") {
      throw new Error(prediction.error || "Replicate IDM-VTON xử lý thất bại");
    }
  }

  throw new Error("Replicate IDM-VTON vượt quá thời gian chờ phản hồi");
}

function resolveProviderOrder(requestedProvider) {
  const reqP = String(requestedProvider || process.env.AR_TRYON_PROVIDER || "auto")
    .toLowerCase()
    .trim();
  const hasFashn = Boolean((process.env.FASHN_API_KEY || "").trim());
  const hasReplicate = Boolean((process.env.REPLICATE_API_TOKEN || "").trim());

  if (reqP === "fashn") return hasFashn ? ["fashn"] : [];
  if (reqP === "replicate") return hasReplicate ? ["replicate"] : [];

  const order = [];
  if (hasFashn) order.push("fashn");
  if (hasReplicate) order.push("replicate");
  return order;
}

/**
 * Chạy AI Virtual Try-On qua Fashn.ai hoặc Replicate IDM-VTON với auto-fallback & RAM cache
 */
async function generateVirtualTryOn({
  personImage,
  garmentImage,
  garmentDescription = "Fashion shirt",
  category = "tops",
  provider = "auto",
} = {}) {
  const startedAt = Date.now();
  const preparedPerson = await prepareImageForVton(personImage, "personImage");
  const preparedGarment = await prepareImageForVton(garmentImage, "garmentImage", {
    inlineHotlink: true,
  });

  const providerOrder = resolveProviderOrder(provider);
  if (providerOrder.length === 0) {
    throw new ApiError(
      503,
      "Chưa cấu hình FASHN_API_KEY hoặc REPLICATE_API_TOKEN cho AI Try-On. Vui lòng thêm key vào biến môi trường Backend."
    );
  }

  const cacheHash = crypto
    .createHash("sha256")
    .update(`${providerOrder.join(",")}|${category}|${preparedPerson.slice(0, 2000)}|${preparedPerson.length}|${preparedGarment.slice(0, 2000)}|${preparedGarment.length}`)
    .digest("hex");

  const cached = tryOnCache.get(cacheHash);
  if (cached && Date.now() - cached.createdAt < TRYON_CACHE_TTL_MS) {
    return {
      resultImageUrl: cached.resultImageUrl,
      provider: cached.provider,
      predictionId: cached.predictionId,
      cached: true,
      elapsedMs: Date.now() - startedAt,
    };
  }

  if (inFlightTryOn.has(cacheHash)) {
    return inFlightTryOn.get(cacheHash);
  }

  const jobPromise = (async () => {
    let lastError = null;
    for (const p of providerOrder) {
      try {
        const result =
          p === "fashn"
            ? await runViaFashnAi({
                modelImage: preparedPerson,
                garmentImage: preparedGarment,
                category,
              })
            : await runViaReplicateIdmVton({
                humanImage: preparedPerson,
                garmentImage: preparedGarment,
                garmentDescription,
                category,
              });

        if (tryOnCache.size >= MAX_TRYON_CACHE_ITEMS) {
          const oldestKey = tryOnCache.keys().next().value;
          if (oldestKey) tryOnCache.delete(oldestKey);
        }
        tryOnCache.set(cacheHash, {
          ...result,
          createdAt: Date.now(),
        });

        return {
          ...result,
          cached: false,
          elapsedMs: Date.now() - startedAt,
        };
      } catch (err) {
        lastError = err;
        console.warn(`[AR Try-On] Provider ${p} lỗi, thử fallback tiếp theo:`, err.message);
      }
    }

    throw new ApiError(
      502,
      `Không thể xử lý AI Try-On lúc này: ${lastError?.message || "Lỗi kết nối API Try-On"}`
    );
  })();

  inFlightTryOn.set(cacheHash, jobPromise);
  try {
    return await jobPromise;
  } finally {
    inFlightTryOn.delete(cacheHash);
  }
}

module.exports = {
  generateVirtualTryOn,
  prepareImageForVton,
  normalizeCategoryForFashn,
  normalizeCategoryForReplicate,
  runViaFashnAi,
  runViaReplicateIdmVton,
};
