(function () {
  function syncCacheToPage() {
    try {
      chrome.storage.local.get(["dealping_price_cache"], (res) => {
        const cache = res.dealping_price_cache || {};
        window.dispatchEvent(
          new CustomEvent("dealping-cache-sync", {
            detail: JSON.stringify(cache)
          })
        );
      });
    } catch (e) {}
  }

  function syncWebAccountToExtension(explicitDetail) {
    try {
      let userId = explicitDetail && explicitDetail.userId ? explicitDetail.userId : null;
      let email = explicitDetail && explicitDetail.email ? explicitDetail.email : null;
      let displayName = explicitDetail && explicitDetail.displayName ? explicitDetail.displayName : null;

      if (!userId && window.localStorage) {
        userId = window.localStorage.getItem("dealping_user_id");
        const rawUser = window.localStorage.getItem("dealping_auth_user");
        if (rawUser) {
          const parsed = JSON.parse(rawUser);
          email = email || (parsed && parsed.email) || null;
          displayName = displayName || (parsed && parsed.displayName) || null;
        }
      }

      if (userId) {
        chrome.storage.local.set({
          dealping_active_account: {
            userId,
            email,
            displayName,
            updatedAt: Date.now()
          }
        });
      }
    } catch (e) {}
  }

  function consumePendingSlotPush() {
    try {
      chrome.storage.local.get(["dealping_pending_slot_payload"], (res) => {
        const payload = res.dealping_pending_slot_payload;
        if (!payload || !payload.url) return;
        // Ignore stale requests older than 3 minutes
        if (payload.sentAt && Date.now() - payload.sentAt > 180000) {
          chrome.storage.local.remove("dealping_pending_slot_payload");
          return;
        }
        chrome.storage.local.remove("dealping_pending_slot_payload", () => {
          window.dispatchEvent(
            new CustomEvent("dealping-extension-slot-push", {
              detail: payload
            })
          );
        });
      });
    } catch (e) {}
  }

  // Đồng bộ ngay khi mở Web App và mỗi khi có tab Shopee mới được quét
  syncCacheToPage();
  syncWebAccountToExtension();
  setTimeout(consumePendingSlotPush, 350);
  setInterval(syncCacheToPage, 1500);

  window.addEventListener("dealping-auth-sync", (ev) => {
    syncWebAccountToExtension(ev && ev.detail);
  });

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.dealping_price_cache) {
        syncCacheToPage();
      }
      if (changes.dealping_pending_slot_payload && changes.dealping_pending_slot_payload.newValue) {
        consumePendingSlotPush();
      }
    });
  } catch (e) {}
})();
