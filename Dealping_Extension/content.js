(function () {
  const oldWidget = document.getElementById("dealping-live-widget");
  if (oldWidget) oldWidget.remove();

  function parseVndPrice(rawText) {
    if (!rawText) return null;
    const match = rawText.toString().match(/(\d{1,3}(?:\.\d{3})+)/);
    if (!match) {
      const digitsOnly = rawText.toString().replace(/[^\d]/g, "");
      if (digitsOnly) {
        const val = parseInt(digitsOnly, 10);
        return val >= 1000 && val <= 500000000 ? val : null;
      }
      return null;
    }
    const numeric = parseInt(match[1].replace(/\./g, ""), 10);
    return numeric >= 1000 && numeric <= 500000000 ? numeric : null;
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function formatVnd(num) {
    if (!num) return "---";
    return Number(num).toLocaleString("vi-VN") + "₫";
  }

  // Bóc dữ liệu trực tiếp trên trang TikTok Shop (shop.tiktok.com)
  function extractTikTokProductData() {
    const url = window.location.href;
    const idMatch =
      url.match(/(?:pdp|product)\/(?:[^/?#]+\/)?(\d{15,25})/) ||
      url.match(/product_id=(\d{15,25})/) ||
      url.match(/\/(\d{15,25})(?:[/?#]|$)/);
    if (!idMatch) return null;

    const itemId = idMatch[1];
    let detectedPrice = null;
    let originalStrikePrice = null;
    let productName = null;
    let imageUrl = null;

    // 1. Đọc từ __MODERN_ROUTER_DATA__ có sẵn trong DOM TikTok Shop
    const routerEl = document.getElementById("__MODERN_ROUTER_DATA__");
    if (routerEl && routerEl.textContent) {
      try {
        const routerJson = JSON.parse(routerEl.textContent);
        const walk = (obj) => {
          if (!obj || typeof obj !== "object") return;
          if (obj.product_info && obj.product_info.product_id) {
            const pInfo = obj.product_info;
            if (pInfo.title && !productName) productName = pInfo.title;
            if (
              pInfo.images &&
              pInfo.images[0] &&
              pInfo.images[0].url_list &&
              pInfo.images[0].url_list[0] &&
              !imageUrl
            ) {
              imageUrl = pInfo.images[0].url_list[0];
            }
            if (pInfo.price) {
              const p =
                parseVndPrice(pInfo.price.real_price) ||
                parseVndPrice(pInfo.price.min_sku_price);
              if (p && !detectedPrice) detectedPrice = p;
              const orig = parseVndPrice(pInfo.price.original_price);
              if (orig && !originalStrikePrice) originalStrikePrice = orig;
            }
          }
          if (!detectedPrice && obj.sale_price_decimal) {
            const p = parseInt(obj.sale_price_decimal, 10);
            if (p >= 1000) detectedPrice = p;
          }
          for (const k in obj) {
            if (typeof obj[k] === "object") walk(obj[k]);
          }
        };
        walk(routerJson);
      } catch (e) { }
    }

    // 2. Dự phòng đọc trực tiếp từ chữ giá to trên giao diện TikTok Shop
    if (!detectedPrice) {
      const spans = Array.from(document.querySelectorAll("span, div"));
      let bestFontSize = 0;
      for (const el of spans) {
        if (el.childElementCount === 0) {
          const txt = (el.textContent || "").trim();
          if (/^\d{1,3}(?:\.\d{3})+$/.test(txt) || /^\d{1,3}(?:\.\d{3})+\s*₫$/.test(txt)) {
            const style = window.getComputedStyle(el);
            const fontSize = parseFloat(style.fontSize) || 0;
            if (fontSize >= 24 && fontSize > bestFontSize) {
              const p = parseVndPrice(txt);
              if (p) {
                bestFontSize = fontSize;
                detectedPrice = p;
              }
            }
          }
        }
      }
    }

    if (!productName) {
      const h1 = document.querySelector("h1");
      productName = h1
        ? h1.textContent.trim()
        : document.title.replace(/\s*-\s*TikTok Shop.*$/i, "").trim();
    }

    let variantName = "";
    const tkVar = document.querySelector(
      '[aria-checked="true"], [aria-selected="true"], button[class*="selected"]'
    );
    if (tkVar) {
      variantName = (tkVar.innerText || tkVar.textContent || "").trim();
    }

    if (!detectedPrice) return null;

    const tier1 = Math.round((detectedPrice * 0.9) / 1000) * 1000;
    const tier2 = Math.round((detectedPrice * 0.72) / 1000) * 1000;

    return {
      platform: "TIKTOK",
      shopId: "tiktok",
      itemId,
      url: url.split("?")[0],
      productName,
      variantName,
      imageUrl,
      detectedPrice,
      isVoucherPrice: true,
      originalStrikePrice: originalStrikePrice || detectedPrice,
      shopVouchers: [],
      tier1,
      tier2,
      capturedAt: new Date().toLocaleTimeString("vi-VN"),
      timestamp: Date.now()
    };
  }

  function extractShopeeProductData() {
    const url = window.location.href;
    if (url.includes("tiktok.com")) {
      return extractTikTokProductData();
    }

    const idMatch =
      url.match(/-i\.(\d+)\.(\d+)/) || url.match(/\/product\/(\d+)\/(\d+)/);
    if (!idMatch) return null;

    const shopId = idMatch[1];
    const itemId = idMatch[2];

    let detectedPrice = null;
    let isVoucherPrice = false;
    let originalStrikePrice = null;
    let shopVouchers = [];

    // Lấy ảnh sản phẩm từ meta tag og:image
    const ogImg = document.querySelector('meta[property="og:image"]');
    const imageUrl = ogImg ? ogImg.getAttribute("content") : null;

    const allElements = Array.from(document.querySelectorAll("div, span, section"));

    // 1. Tìm nhãn "Giá Sau Voucher"
    for (const el of allElements) {
      if (
        el.childElementCount === 0 &&
        el.textContent &&
        el.textContent.trim().toLowerCase().includes("giá sau voucher")
      ) {
        let parent = el.parentElement;
        for (let depth = 0; depth < 4 && parent; depth++) {
          const text = parent.innerText || "";
          const priceMatches = text.match(/\d{1,3}(?:\.\d{3})+\s*₫|₫\s*\d{1,3}(?:\.\d{3})+/g);
          if (priceMatches && priceMatches.length > 0) {
            const firstPrice = parseVndPrice(priceMatches[0]);
            if (firstPrice) {
              detectedPrice = firstPrice;
              isVoucherPrice = true;
              break;
            }
          }
          parent = parent.parentElement;
        }
        if (detectedPrice) break;
      }
    }

    // 2. Nếu không có "Giá Sau Voucher", tìm chữ giá to nhất (font >= 22px)
    if (!detectedPrice) {
      let bestFontSize = 0;
      for (const el of allElements) {
        if (el.childElementCount <= 2) {
          const txt = (el.textContent || "").trim();
          if (/^(\d{1,3}(?:\.\d{3})+\s*₫|₫\s*\d{1,3}(?:\.\d{3})+)$/.test(txt)) {
            const rect = el.getBoundingClientRect();
            if (rect.top > 80 && rect.top < 750 && rect.width > 0) {
              const style = window.getComputedStyle(el);
              const fontSize = parseFloat(style.fontSize) || 0;
              if (fontSize >= 22 && fontSize > bestFontSize) {
                const p = parseVndPrice(txt);
                if (p) {
                  bestFontSize = fontSize;
                  detectedPrice = p;
                }
              }
            }
          }
        }
      }
    }

    // Tìm giá gạch ngang kế bên nếu chưa có để biết Giá Gốc ban đầu là bao nhiêu
    if (!originalStrikePrice) {
      for (const el of allElements) {
        if (el.childElementCount <= 1) {
          const style = window.getComputedStyle(el);
          if (
            (style.textDecorationLine &&
              style.textDecorationLine.includes("line-through")) ||
            (style.textDecoration &&
              style.textDecoration.includes("line-through"))
          ) {
            const p = parseVndPrice(el.textContent);
            if (p && (!detectedPrice || p > detectedPrice)) {
              originalStrikePrice = p;
              break;
            }
          }
        }
      }
    }

    // 3. Quét các thẻ "Mã Giảm Giá Của Shop"
    for (const el of allElements) {
      if (
        el.childElementCount === 0 &&
        el.textContent &&
        el.textContent.trim().toLowerCase().includes("mã giảm giá của shop")
      ) {
        const row = el.parentElement ? el.parentElement.parentElement || el.parentElement : null;
        if (row) {
          const badges = Array.from(row.querySelectorAll("div, span"))
            .map((b) => (b.textContent || "").trim())
            .filter((t) => /^(Giảm\s+\d+%?|Giảm\s+\d+k₫?)$/i.test(t));
          shopVouchers = [...new Set(badges)];
        }
        break;
      }
    }

    const h1 = document.querySelector("h1");
    const productName = h1
      ? h1.textContent.trim()
      : document.title.replace(/\s*\|\s*Shopee.*$/i, "").trim();

    let variantName = "";
    const selectedVarBtn = document.querySelector(
      'button.product-variation--selected, button[class*="product-variation"][class*="selected"], [role="radiogroup"] button[aria-checked="true"], [role="radiogroup"] button[aria-pressed="true"], button[class*="variation"][aria-selected="true"]'
    );
    if (selectedVarBtn) {
      variantName = (selectedVarBtn.innerText || selectedVarBtn.textContent || "").trim();
    }

    if (!detectedPrice) return null;

    const tier1 = Math.round((detectedPrice * 0.9) / 1000) * 1000;
    const tier2 = Math.round((detectedPrice * 0.72) / 1000) * 1000;

    return {
      platform: "SHOPEE",
      shopId,
      itemId,
      url: url.split("?")[0],
      productName,
      variantName,
      imageUrl,
      detectedPrice,
      isVoucherPrice,
      originalStrikePrice: originalStrikePrice || detectedPrice,
      shopVouchers,
      tier1,
      tier2,
      capturedAt: new Date().toLocaleTimeString("vi-VN"),
      timestamp: Date.now()
    };
  }

  function ensureToastStyle() {
    if (document.getElementById("dealping-toast-keyframes")) return;
    const styleEl = document.createElement("style");
    styleEl.id = "dealping-toast-keyframes";
    styleEl.textContent = `
      @keyframes dealpingToastLife {
        0% { opacity: 0; transform: translateY(-8px) scale(0.96); }
        12% { opacity: 1; transform: translateY(0) scale(1); }
        82% { opacity: 1; transform: translateY(0) scale(1); }
        100% { opacity: 0; transform: translateY(-6px) scale(0.97); }
      }
    `;
    (document.head || document.documentElement).appendChild(styleEl);
  }

  let userDismissedPill = false;

  function showMiniToast(data) {
    if (userDismissedPill) return;
    ensureToastStyle();
    let pill = document.getElementById("dealping-mini-pill");
    if (!pill) {
      pill = document.createElement("div");
      pill.id = "dealping-mini-pill";
      document.body.appendChild(pill);
    }
    pill.style.cssText = `
      position: fixed;
      top: 76px;
      right: 18px;
      background: rgba(8, 13, 27, 0.96);
      border: 1px solid rgba(34, 211, 238, 0.6);
      border-radius: 16px;
      padding: 8px 12px;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      font-size: 12px;
      display: flex;
      align-items: center;
      gap: 8px;
      box-shadow: 0 12px 30px rgba(6, 182, 212, 0.32), 0 0 0 1px rgba(139, 92, 246, 0.25);
      z-index: 2147483647;
      pointer-events: auto;
      backdrop-filter: blur(12px);
    `;

    const variantTag = data.variantName
      ? `<span style="color:#c4b5fd;font-weight:700;"> (${escapeHtml(data.variantName)})</span>`
      : "";
    pill.innerHTML = `
      <span style="width:8px;height:8px;border-radius:50%;background:#10b981;display:inline-block;flex-shrink:0;"></span>
      <div style="display:flex;flex-direction:column;line-height:1.25;">
        <span style="font-size:11px;color:#cbd5e1;">Giá sau Voucher: <b style="color:#34d399;">${formatVnd(data.detectedPrice)}</b>${variantTag}</span>
      </div>
      <button id="dealping-send-slot-btn" type="button" style="border:none;border-radius:10px;padding:5px 10px;background:linear-gradient(135deg,#22d3ee,#8b5cf6);color:#040711;font-weight:800;font-size:11px;cursor:pointer;white-space:nowrap;">
        📌 Gửi vào DealPing
      </button>
      <button id="dealping-close-pill-btn" type="button" aria-label="Đóng" style="border:none;background:transparent;color:#94a3b8;font-size:13px;cursor:pointer;padding:0 2px;line-height:1;">✕</button>
    `;

    const sendBtn = document.getElementById("dealping-send-slot-btn");
    if (sendBtn) {
      sendBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        const freshData = extractShopeeProductData() || data;
        sendBtn.disabled = true;
        sendBtn.textContent = "Đang gửi...";
        chrome.runtime.sendMessage(
          { type: "DEALPING_SEND_TO_WEB_SLOT", data: freshData },
          () => {
            sendBtn.textContent = "✓ Đã đẩy về Slot!";
            setTimeout(() => {
              sendBtn.disabled = false;
              sendBtn.textContent = "📌 Gửi vào DealPing";
            }, 2200);
          }
        );
      });
    }

    const closeBtn = document.getElementById("dealping-close-pill-btn");
    if (closeBtn) {
      closeBtn.addEventListener("click", (ev) => {
        ev.stopPropagation();
        userDismissedPill = true;
        pill.remove();
      });
    }
  }

  const VARIATION_BTN_SELECTOR =
    'button.product-variation, button[class*="product-variation"], [role="radiogroup"] button, button.sApkZm';

  const pageBootTime = Date.now();
  let lastPrice = null;
  let lastItemId = null;
  let lastVariant = "";
  let hasScrolledOnce = false;
  let variationClickedAt = 0;
  let preClickPriceSnapshot = null;
  let manualClickAt = 0;
  let waitingManualRescan = false;
  let initialScanDone = false;
  let renderCheckInterval = null;
  let variationObserver = null;

  function isVariationSelected(btn) {
    const cls = (btn.className || "").toString();
    const ariaSel = btn.getAttribute("aria-selected");
    const ariaCheck = btn.getAttribute("aria-checked");
    const ariaPressed = btn.getAttribute("aria-pressed");
    const hasTick = btn.querySelector('[class*="tick"], svg, [class*="check"]');
    return (
      cls.includes("selected") ||
      ariaSel === "true" ||
      ariaCheck === "true" ||
      ariaPressed === "true" ||
      Boolean(hasTick)
    );
  }

  function isVariationAvailable(btn) {
    const cls = (btn.className || "").toString();
    const ariaDisabled = btn.getAttribute("aria-disabled");
    return !btn.disabled && !cls.includes("disabled") && ariaDisabled !== "true";
  }

  function getVariationGroups() {
    let buttons = Array.from(document.querySelectorAll(VARIATION_BTN_SELECTOR)).filter((btn) => {
      const rect = btn.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    // Dự phòng nếu Shopee đổi class variation: dò theo nhãn tiêu đề phân loại (Màu sắc / Phiên bản / Size / Phân loại)
    if (buttons.length === 0) {
      const headings = Array.from(document.querySelectorAll("h3, label, div, span"));
      for (const h of headings) {
        if (h.childElementCount === 0 && h.textContent) {
          const txt = h.textContent.trim();
          if (/^(phân loại|màu|màu sắc|kích cỡ|size|phiên bản|dung lượng|loại)$/i.test(txt)) {
            const row = h.parentElement;
            if (row) {
              const rowButtons = Array.from(row.querySelectorAll("button")).filter((b) => {
                const r = b.getBoundingClientRect();
                const bTxt = (b.innerText || b.textContent || "").trim();
                return (
                  r.width > 0 &&
                  r.height > 0 &&
                  bTxt.length > 0 &&
                  !/thêm vào giỏ|mua ngay|chat|xem shop/i.test(bTxt)
                );
              });
              if (rowButtons.length > 0) buttons.push(...rowButtons);
            }
          }
        }
      }
    }

    if (buttons.length === 0) return [];

    const groupsMap = new Map();
    buttons.forEach((btn) => {
      const parent = btn.parentElement || document.body;
      if (!groupsMap.has(parent)) groupsMap.set(parent, []);
      groupsMap.get(parent).push(btn);
    });
    return Array.from(groupsMap.values());
  }

  // Bọc chọn biến thể bằng MutationObserver: vừa thấy container nút phân loại là click ngay biến thể còn hàng đầu tiên
  function ensureFirstVariationSelected() {
    try {
      const groups = getVariationGroups();
      if (groups.length === 0) {
        return { hasVariations: false, clickedNow: false, allSelected: false };
      }

      let clickedNow = false;
      groups.forEach((groupButtons) => {
        const hasSelected = groupButtons.some(isVariationSelected);
        if (!hasSelected) {
          const firstAvailable = groupButtons.find(isVariationAvailable);
          if (firstAvailable && !firstAvailable.dataset.dealpingAutoClicked) {
            firstAvailable.dataset.dealpingAutoClicked = "1";
            firstAvailable.click();
            clickedNow = true;
            console.log(
              "[DealPing] MutationObserver đã tự click phân loại đầu tiên còn hàng:",
              (firstAvailable.innerText || firstAvailable.textContent || "").trim()
            );
          }
        }
      });

      const allSelected = groups.every((groupButtons) => {
        const hasAvail = groupButtons.some(isVariationAvailable);
        return !hasAvail || groupButtons.some(isVariationSelected);
      });

      return { hasVariations: true, clickedNow, allSelected };
    } catch (e) {
      return { hasVariations: false, clickedNow: false, allSelected: false };
    }
  }

  function hasUnresolvedPriceRange() {
    // Kiểm tra xem vùng giá chính trên Shopee có đang hiển thị khoảng min - max ("542.500₫ - 695.304₫") không
    const priceCandidates = Array.from(document.querySelectorAll("div, span"));
    for (const el of priceCandidates) {
      if (el.childElementCount <= 2) {
        const txt = (el.textContent || "").trim();
        if (/₫.*\s*-\s*.*₫|\d{1,3}(?:\.\d{3})+\s*-\s*\d{1,3}(?:\.\d{3})+\s*₫/.test(txt)) {
          const rect = el.getBoundingClientRect();
          if (rect.top > 80 && rect.top < 750 && rect.width > 0) {
            const fontSize = parseFloat(window.getComputedStyle(el).fontSize) || 0;
            if (fontSize >= 20) return true;
          }
        }
      }
    }
    return false;
  }

  function publishScrapedData(data) {
    lastPrice = data.detectedPrice;
    lastItemId = data.itemId;
    lastVariant = data.variantName || "";

    try {
      chrome.storage.local.get(["dealping_price_cache"], (res) => {
        const cache = res.dealping_price_cache || {};
        cache[data.itemId] = data;
        chrome.storage.local.set({
          dealping_price_cache: cache,
          lastCapturedDealPingProduct: data
        });
      });
      chrome.runtime.sendMessage({
        type: "DEALPING_DOM_SCRAPED",
        data: data
      });
    } catch (e) { }

    showMiniToast(data);
  }

  function evaluateDomAndScan(triggerSource) {
    const isTikTok = window.location.href.includes("tiktok.com");

    if (!hasScrolledOnce && document.body && Date.now() - pageBootTime >= 300) {
      hasScrolledOnce = true;
      try {
        window.scrollBy({ top: 100, behavior: "smooth" });
      } catch (e) { }
    }

    if (!isTikTok) {
      // 1. Chọn biến thể còn hàng đầu tiên ngay khi container phân loại xuất hiện
      const varState = ensureFirstVariationSelected();
      if (varState.clickedNow) {
        const currentSnapshot = extractShopeeProductData();
        preClickPriceSnapshot = currentSnapshot ? currentSnapshot.detectedPrice : null;
        variationClickedAt = Date.now();
        // Dừng ở đây để đợi DOM nhảy giá sau click rồi mới scan
        return;
      }

      // Nếu trang có nút phân loại nhưng chưa xong render selection -> chờ tiếp
      if (varState.hasVariations && !varState.allSelected && !waitingManualRescan) {
        return;
      }

      // Nếu đang trong thời gian chờ Shopee render giá sau khi click auto-variation:
      // Đợi tối thiểu 250ms kể cả khi giá bắt đầu đổi để khung "Giá Sau Voucher" render đồng bộ
      if (variationClickedAt > 0 && !waitingManualRescan) {
        const elapsedSinceClick = Date.now() - variationClickedAt;
        const probe = extractShopeeProductData();
        const priceChangedAfterClick =
          probe && preClickPriceSnapshot && probe.detectedPrice !== preClickPriceSnapshot;

        if (elapsedSinceClick < (priceChangedAfterClick ? 250 : 450)) {
          return;
        }
        if (hasUnresolvedPriceRange() && elapsedSinceClick < 1500) {
          return;
        }
      }
    }

    // Nếu người dùng vừa tự tay click đổi phân loại, đợi 350ms để React trên Shopee render giá mới
    if (waitingManualRescan) {
      if (Date.now() - manualClickAt < 350) {
        return;
      }
    }

    const data = extractShopeeProductData();
    if (!data) return;

    // Trên lần mở trang đầu: ưu tiên chờ Shopee render nhãn "Giá Sau Voucher" (tối đa 2.2s từ lúc mở hoặc 900ms sau khi click phân loại)
    if (!waitingManualRescan && !initialScanDone) {
      const waitedFromBoot = Date.now() - pageBootTime;
      const waitedAfterClick = variationClickedAt > 0 ? Date.now() - variationClickedAt : waitedFromBoot;
      if (!data.isVoucherPrice && (waitedFromBoot < 2200 || waitedAfterClick < 900)) {
        return;
      }
    }

    const changed =
      data.detectedPrice !== lastPrice ||
      data.itemId !== lastItemId ||
      (data.variantName && data.variantName !== lastVariant);

    if (changed) {
      publishScrapedData(data);
      initialScanDone = true;

      if (waitingManualRescan && Date.now() - manualClickAt >= 750) {
        waitingManualRescan = false;
      }

      if (!waitingManualRescan && renderCheckInterval) {
        clearInterval(renderCheckInterval);
        renderCheckInterval = null;
      }
    } else if (waitingManualRescan && Date.now() - manualClickAt >= 900) {
      waitingManualRescan = false;
      if (renderCheckInterval) {
        clearInterval(renderCheckInterval);
        renderCheckInterval = null;
      }
    }
  }

  function startRenderCheckHeartbeat() {
    if (renderCheckInterval) return;
    renderCheckInterval = setInterval(() => {
      evaluateDomAndScan("heartbeat");
      if (initialScanDone && !waitingManualRescan) {
        clearInterval(renderCheckInterval);
        renderCheckInterval = null;
      }
    }, 250);
  }

  // Khởi tạo MutationObserver canh container phân loại hàng & giá sản phẩm
  const targetNode = document.documentElement || document.body;
  if (targetNode) {
    variationObserver = new MutationObserver(() => {
      evaluateDomAndScan("mutation");
    });
    variationObserver.observe(targetNode, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class", "aria-selected", "aria-checked", "aria-pressed", "aria-disabled"]
    });
  }

  // Chạy kiểm tra ngay lập tức và duy trì nhịp heartbeat dự phòng (không dùng setTimeout)
  evaluateDomAndScan("init");
  startRenderCheckHeartbeat();

  // Lắng nghe click thật của người dùng khi đổi phân loại trên Shopee để rescan sau khi giá render
  document.addEventListener("click", (ev) => {
    if (ev && ev.isTrusted) {
      manualClickAt = Date.now();
      waitingManualRescan = true;
      startRenderCheckHeartbeat();
    }
  });
})();
