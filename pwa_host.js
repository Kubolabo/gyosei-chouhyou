// スマホ版PWA ホストアダプタ
// IndexedDB（オフライン永続化）＋ Googleドライブ appDataFolder 同期 ＋ Service Worker 登録

(function (global) {
  "use strict";

  const DB_NAME = "SmartGyoseiPWA_V1";
  const DB_VERSION = 1;
  const CFG = global.GYOSEI_PWA_CONFIG || { GOOGLE_WEB_CLIENT_ID: "" };

  let db = null;
  let deviceId = "";
  let googleEmail = "";
  let lastSyncAt = "";
  let customClientId = "";
  let isSyncing = false;
  let autoSyncTimer = null;

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const idb = e.target.result;
        if (!idb.objectStoreNames.contains("deviceFiles")) {
          idb.createObjectStore("deviceFiles", { keyPath: "name" });
        }
        if (!idb.objectStoreNames.contains("meta")) {
          idb.createObjectStore("meta", { keyPath: "key" });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  function idbGet(storeName, key) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  }

  function idbPut(storeName, value) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readwrite");
      const req = tx.objectStore(storeName).put(value);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  }

  function idbGetAll(storeName) {
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, "readonly");
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  function detectMobilePrefix() {
    const ua = navigator.userAgent || "";
    if (/iPhone|iPad|iPod/i.test(ua)) return "ios";
    if (/Android/i.test(ua)) return "and";
    return "web";
  }

  function getMyFileName() {
    return global.GyoseiGDriveSync.EVENT_FILE_PREFIX + deviceId + ".jsonl";
  }

  function getEffectiveClientId() {
    return (CFG.GOOGLE_WEB_CLIENT_ID || "").trim() || customClientId;
  }

  function isConnected() {
    return Boolean(googleEmail || global.GyoseiGDriveSync.loadSessionToken());
  }

  async function init() {
    db = await openDatabase();

    // Service Worker 登録（HTTPS / localhost）
    if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost" || location.hostname === "127.0.0.1")) {
      navigator.serviceWorker.register("./sw.js").catch(() => {});
    }

    const devRow = await idbGet("meta", "deviceId");
    if (devRow && devRow.value) {
      deviceId = devRow.value;
    } else {
      const rand = Math.random().toString(16).slice(2, 10);
      deviceId = `${detectMobilePrefix()}-${rand}`;
      await idbPut("meta", { key: "deviceId", value: deviceId });
    }

    const emailRow = await idbGet("meta", "googleEmail");
    if (emailRow) googleEmail = emailRow.value || "";

    const lastRow = await idbGet("meta", "lastSyncAt");
    if (lastRow) lastSyncAt = lastRow.value || "";

    const cidRow = await idbGet("meta", "customClientId");
    if (cidRow) customClientId = cidRow.value || "";

    // OAuthリダイレクト戻りのトークン処理
    const redirectTok = await global.GyoseiGDriveSync.handleOAuthRedirectIfPresent();
    if (redirectTok) {
      if (redirectTok.email) {
        googleEmail = redirectTok.email;
        await idbPut("meta", { key: "googleEmail", value: googleEmail });
      }
    }

    window.addEventListener("online", () => {
      if (isConnected() && typeof global.syncGoogleNow === "function") {
        global.syncGoogleNow(true);
      }
    });
  }

  async function loadAllEvents() {
    const rows = await idbGetAll("deviceFiles");
    const merged = [];
    for (let i = 0; i < rows.length; i++) {
      const evs = global.GyoseiSyncEngine.parseJsonl(rows[i].content || "");
      for (let j = 0; j < evs.length; j++) merged.push(evs[j]);
    }
    return { deviceId: deviceId, events: merged };
  }

  async function appendEvent(ev) {
    if (typeof global.setSaveStatusBadge === "function") {
      global.setSaveStatusBadge("saving", "保存中...");
    }
    const myName = getMyFileName();
    const row = await idbGet("deviceFiles", myName);
    const prev = row && row.content ? row.content : "";
    const next = prev + JSON.stringify(ev) + "\n";
    await idbPut("deviceFiles", { name: myName, content: next, updatedAt: Date.now() });

    const t = new Date();
    const hh = String(t.getHours()).padStart(2, "0");
    const mm = String(t.getMinutes()).padStart(2, "0");
    if (typeof global.setSaveStatusBadge === "function") {
      global.setSaveStatusBadge("saved", `オフライン保存済 ${hh}:${mm}`);
    }
    scheduleAutoSync();
  }

  function getSyncState() {
    return {
      platform: "pwa",
      connected: isConnected(),
      email: googleEmail,
      deviceId: deviceId,
      lastSyncAt: lastSyncAt,
      hasBuiltinClientId: Boolean((CFG.GOOGLE_WEB_CLIENT_ID || "").trim()),
      customClientId: customClientId,
      isSyncing: isSyncing
    };
  }

  async function saveDevOAuthConfig(clientId) {
    customClientId = (clientId || "").trim();
    await idbPut("meta", { key: "customClientId", value: customClientId });
    return getSyncState();
  }

  async function connectGoogle() {
    if (!navigator.onLine) {
      return { ok: false, error: "オフラインです。ネット接続時に連携してください" };
    }
    const cid = getEffectiveClientId();
    if (!cid) {
      return { ok: false, needsConfig: true, error: "WebクライアントIDが未設定です" };
    }
    global.GyoseiGDriveSync.startOAuthLogin(cid, googleEmail);
    return { ok: true };
  }

  async function syncNow(silent) {
    if (!navigator.onLine) {
      if (!silent) throw new Error("オフラインのため同期できません（ローカル保存は継続中です）");
      return { ok: false, skipped: true };
    }
    if (isSyncing) return { ok: false, skipped: true };

    const tok = global.GyoseiGDriveSync.loadSessionToken();
    if (!tok || !tok.accessToken) {
      if (!silent) {
        const cid = getEffectiveClientId();
        if (cid) {
          global.GyoseiGDriveSync.startOAuthLogin(cid, googleEmail);
          return { ok: false, needsReauth: true };
        }
      }
      return { ok: false, skipped: true };
    }

    isSyncing = true;
    if (typeof global.renderSyncUI === "function") global.renderSyncUI();
    try {
      const myRow = await idbGet("deviceFiles", getMyFileName());
      const myContent = myRow && myRow.content ? myRow.content : "";

      const res = await global.GyoseiGDriveSync.syncWithAppDataFolder(
        tok.accessToken,
        deviceId,
        myContent,
        async (peerFileName, peerText) => {
          await idbPut("deviceFiles", { name: peerFileName, content: peerText || "", updatedAt: Date.now() });
        }
      );

      lastSyncAt = global.GyoseiSyncEngine.formatNowLocal();
      await idbPut("meta", { key: "lastSyncAt", value: lastSyncAt });

      return { ok: true, pulledFiles: res.pulledFiles || 0, syncedAt: lastSyncAt };
    } catch (e) {
      if (e && e.code === "TOKEN_EXPIRED") {
        if (!silent) {
          const cid = getEffectiveClientId();
          if (cid) global.GyoseiGDriveSync.startOAuthLogin(cid, googleEmail);
        }
        return { ok: false, needsReauth: true };
      }
      throw e;
    } finally {
      isSyncing = false;
      if (typeof global.renderSyncUI === "function") global.renderSyncUI();
    }
  }

  function scheduleAutoSync() {
    if (!isConnected() || !navigator.onLine) return;
    if (!global.GyoseiGDriveSync.loadSessionToken()) return;
    if (autoSyncTimer) clearTimeout(autoSyncTimer);
    autoSyncTimer = setTimeout(() => {
      if (typeof global.syncGoogleNow === "function") {
        global.syncGoogleNow(true);
      }
    }, 3000);
  }

  async function disconnectGoogle() {
    global.GyoseiGDriveSync.clearSessionToken();
    googleEmail = "";
    lastSyncAt = "";
    await idbPut("meta", { key: "googleEmail", value: "" });
    await idbPut("meta", { key: "lastSyncAt", value: "" });
    return getSyncState();
  }

  global.GyoseiHost = {
    platform: "pwa",
    init: init,
    loadAllEvents: loadAllEvents,
    appendEvent: appendEvent,
    getSyncState: getSyncState,
    saveDevOAuthConfig: saveDevOAuthConfig,
    connectGoogle: connectGoogle,
    syncNow: syncNow,
    disconnectGoogle: disconnectGoogle
  };
})(window);
