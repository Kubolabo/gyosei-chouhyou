// スマート行政書士帳票 共通フロントエンドコア（PC版 .exe ＆ スマホ版 PWA 完全共通）
// ストレージ・Googleドライブ同期は window.GyoseiHost 経由で抽象化

const SE = window.GyoseiSyncEngine;

const STATUS_ORDER = {
  "相談・見積中": 1,
  "申請中": 2,
  "入金待ち": 3,
  "完了": 4,
  "保留": 5,
  "キャンセル": 6
};

let deviceId = "pc-default";
let allEvents = [];
let appData = SE.createEmptyState();

let currentSort = { field: "caseNumber", dir: "desc" };
let selectedCaseIds = new Set();
let caseListMode = window.innerWidth < 900 ? "card" : "table";

let docGenState = {
  currentCaseInternalId: "",
  selectedPresetId: "inheritance",
  officeMode: "scrivener",
  previewTab: "all",
  documents: [],
  poaItems: []
};

// ==================== 共通ユーティリティ ====================
function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

let toastTimer = null;
function showToast(msg, type = "ok") {
  const banner = document.getElementById("toastBanner");
  const textEl = document.getElementById("toastBannerText");
  const dot = document.getElementById("toastBannerDot");
  if (!banner || !textEl) return;
  textEl.textContent = msg;
  if (dot) {
    dot.className = type === "error"
      ? "w-2.5 h-2.5 rounded-full bg-rose-400 animate-ping"
      : "w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping";
  }
  banner.classList.remove("hidden");
  banner.classList.add("flex");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    banner.classList.add("hidden");
    banner.classList.remove("flex");
  }, 3600);
}

function setSaveStatusBadge(state, text) {
  const badge = document.getElementById("syncStatusBadge");
  if (!badge) return;
  if (state === "error") {
    badge.className = "flex items-center gap-1.5 text-[11px] font-bold text-rose-400";
    badge.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> <span class="truncate">${escapeHtml(text)}</span>`;
  } else if (state === "saving") {
    badge.className = "flex items-center gap-1.5 text-[11px] font-bold text-amber-300";
    badge.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i> <span class="truncate">${escapeHtml(text)}</span>`;
  } else {
    badge.className = "flex items-center gap-1.5 text-[11px] font-semibold text-emerald-400";
    badge.innerHTML = `<i class="fa-solid fa-circle-check"></i> <span class="truncate">${escapeHtml(text)}</span>`;
  }
}
window.setSaveStatusBadge = setSaveStatusBadge;

function openCustomConfirm(message, title = "確認") {
  return new Promise(resolve => {
    const modal = document.getElementById("customDialogModal");
    document.getElementById("customDialogTitle").textContent = title;
    document.getElementById("customDialogMessage").textContent = message;
    const inp = document.getElementById("customDialogInput");
    inp.classList.add("hidden");

    const okBtn = document.getElementById("customDialogOkBtn");
    const cancelBtn = document.getElementById("customDialogCancelBtn");

    const cleanup = (result) => {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(result);
    };

    okBtn.onclick = () => cleanup(true);
    cancelBtn.onclick = () => cleanup(false);

    modal.classList.remove("hidden");
    modal.classList.add("flex");
  });
}

function openCustomPrompt(message, defaultVal = "", title = "入力") {
  return new Promise(resolve => {
    const modal = document.getElementById("customDialogModal");
    document.getElementById("customDialogTitle").textContent = title;
    document.getElementById("customDialogMessage").textContent = message;
    const inp = document.getElementById("customDialogInput");
    inp.classList.remove("hidden");
    inp.value = defaultVal;

    const okBtn = document.getElementById("customDialogOkBtn");
    const cancelBtn = document.getElementById("customDialogCancelBtn");

    const cleanup = (val) => {
      modal.classList.add("hidden");
      modal.classList.remove("flex");
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(val);
    };

    okBtn.onclick = () => cleanup(inp.value.trim());
    cancelBtn.onclick = () => cleanup(null);

    modal.classList.remove("hidden");
    modal.classList.add("flex");
    setTimeout(() => inp.focus(), 50);
  });
}

// ==================== イベントソーシング基盤 ====================
function rebuildState() {
  appData = SE.replayEvents(allEvents);
}

async function appendAndApplyEvent(type, entityId, payload, reason) {
  const ev = SE.makeEvent(deviceId, type, entityId, payload, reason);
  allEvents.push(ev);
  rebuildState();
  updateHeaderOfficeName();
  updateDashboard();
  renderLicenseUI();
  await window.GyoseiHost.appendEvent(ev);
}

async function reloadEventsFromHost() {
  const loaded = await window.GyoseiHost.loadAllEvents();
  if (loaded.deviceId) deviceId = loaded.deviceId;
  allEvents = loaded.events || [];
  if (allEvents.length === 0) {
    const sampleSnap = SE.createDefaultSampleSnapshot();
    const initEv = SE.makeEvent(deviceId, "SNAPSHOT_IMPORT", "", sampleSnap, "initial_sample");
    allEvents = [initEv];
    rebuildState();
    await window.GyoseiHost.appendEvent(initEv);
  } else {
    rebuildState();
  }
}

async function initApp() {
  try {
    setSaveStatusBadge("saving", "データ読込中...");
    await window.GyoseiHost.init();
    await reloadEventsFromHost();

    // プラットフォーム別UI調整
    const isPc = window.GyoseiHost.platform === "pc";
    document.querySelectorAll(".pc-only-el").forEach(el => el.classList.toggle("hidden", !isPc));
    document.querySelectorAll(".pwa-only-el").forEach(el => el.classList.toggle("hidden", isPc));

    setSaveStatusBadge("saved", isPc ? "PCローカル自動保存ON" : "スマホオフライン保存ON");
    initSidebarLayout();

    populateYearOptions();
    loadOfficeMasterToForm();
    initDocGenState();
    renderSyncUI();
    renderLicenseUI();
    renderAll();
    switchTab("cases");

    // Googleドライブ連携済みなら起動時に自動同期
    const st = window.GyoseiHost.getSyncState();
    if (st.connected) {
      syncGoogleNow(true);
    }

    // PC版フォルダ情報表示
    if (isPc && typeof window.GyoseiHost.getAppInfo === "function") {
      const info = await window.GyoseiHost.getAppInfo();
      const dirEl = document.getElementById("pcDataDirPath");
      if (dirEl && info && info.dataDir) dirEl.textContent = info.dataDir;
    }
  } catch (err) {
    console.error("initApp error:", err);
    setSaveStatusBadge("error", "初期化エラー");
    showToast("データの読み込みに失敗しました", "error");
  }
}

// ==================== 体験版・ライセンス（アンロック）管理 ====================
function getLicenseInfo() {
  return SE.getLicenseStatus(appData);
}

function renderLicenseUI() {
  const info = getLicenseInfo();
  const banner = document.getElementById("trialBanner");
  const bannerText = document.getElementById("trialBannerText");
  const meterBar = document.getElementById("trialMeterBar");
  const btnBadge = document.getElementById("btnAddCaseRemainBadge");
  const headerLicBadge = document.getElementById("headerLicenseBadge");
  const sbTrialCard = document.getElementById("sbTrialCard");
  const sbTrialCount = document.getElementById("sbTrialCount");
  const sbTrialMeterBar = document.getElementById("sbTrialMeterBar");
  const sbTrialSub = document.getElementById("sbTrialSub");
  const sbProCard = document.getElementById("sbProCard");
  const sbProLabel = document.getElementById("sbProLabel");

  if (headerLicBadge) {
    if (info.unlocked) {
      headerLicBadge.textContent = "製品版";
      headerLicBadge.className = "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40";
    } else if (info.grandfathered) {
      headerLicBadge.textContent = "無制限";
      headerLicBadge.className = "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-200 border border-sky-400/40";
    } else {
      headerLicBadge.textContent = `体験版 ${info.usedCount}/${info.maxCases}件`;
      headerLicBadge.className = "inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-400/20 text-amber-200 border border-amber-400/40";
    }
  }

  const pct = Math.min(100, Math.round((info.usedCount / info.maxCases) * 100));
  if (sbTrialCard && sbProCard) {
    if (info.isTrial) {
      sbTrialCard.classList.remove("hidden");
      sbProCard.classList.add("hidden");
      if (sbTrialCount) sbTrialCount.textContent = `${info.usedCount} / ${info.maxCases} 件`;
      if (sbTrialMeterBar) {
        sbTrialMeterBar.style.width = `${pct}%`;
        sbTrialMeterBar.className = info.remainingCount === 0
          ? "h-full bg-gradient-to-r from-rose-500 to-orange-500 rounded-full transition-all duration-300"
          : "h-full bg-gradient-to-r from-sky-400 to-amber-400 rounded-full transition-all duration-300";
      }
      if (sbTrialSub) {
        sbTrialSub.textContent = info.remainingCount > 0
          ? `あと ${info.remainingCount} 件登録できます`
          : "上限到達（アンロック必要）";
      }
    } else {
      sbTrialCard.classList.add("hidden");
      sbProCard.classList.remove("hidden");
      if (sbProLabel) {
        sbProLabel.textContent = info.unlocked ? "製品版（件数無制限）" : "無制限（既存データ）";
      }
    }
  }

  if (banner && bannerText) {
    if (info.isTrial) {
      banner.classList.remove("hidden");
      if (meterBar) {
        meterBar.style.width = `${pct}%`;
        meterBar.className = info.remainingCount === 0
          ? "h-full bg-gradient-to-r from-rose-500 to-orange-500 rounded-full transition-all duration-300"
          : "h-full bg-gradient-to-r from-sky-400 to-emerald-400 rounded-full transition-all duration-300";
      }
      if (info.remainingCount > 0) {
        bannerText.textContent = `無料体験版：現在 ${info.usedCount} / ${info.maxCases} 件（あと ${info.remainingCount} 件登録可）`;
      } else {
        bannerText.textContent = `無料体験版：上限（${info.maxCases}件）到達・アンロックが必要です`;
      }
    } else {
      banner.classList.add("hidden");
    }
  }

  if (btnBadge) {
    if (info.isTrial) {
      btnBadge.classList.remove("hidden");
      if (info.remainingCount === 0) {
        btnBadge.textContent = `上限(${info.maxCases}/${info.maxCases})`;
        btnBadge.className = "bg-rose-600 text-white px-1.5 py-0.5 rounded text-[10px] font-bold";
      } else {
        btnBadge.textContent = `残${info.remainingCount}件`;
        btnBadge.className = "bg-sky-900 text-sky-200 px-1.5 py-0.5 rounded text-[10px] font-bold";
      }
    } else {
      btnBadge.classList.add("hidden");
    }
  }

  // 設定タブ内のライセンスカード更新
  const card = document.getElementById("settingsLicenseCard");
  const badge = document.getElementById("licenseStatusBadge");
  const desc = document.getElementById("licenseStatusDesc");
  const unlockBox = document.getElementById("settingsUnlockBox");
  const unlockedInfo = document.getElementById("licenseUnlockedInfo");
  const unlockedDetail = document.getElementById("licenseUnlockedDetail");
  const unlockedCode = document.getElementById("licenseUnlockedCode");

  if (card && badge && desc && unlockBox && unlockedInfo) {
    if (info.unlocked) {
      card.className = "bg-emerald-50 rounded-xl border border-emerald-200 shadow-sm p-5 space-y-4";
      badge.textContent = "製品版（アンロック済）";
      badge.className = "text-xs bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full font-bold";
      desc.textContent = "製品版としてアンロック済みです。案件数の制限なくご利用いただけます（Googleドライブ同期でPC・スマホ両端末へ自動反映されます）。";
      unlockBox.classList.add("hidden");
      unlockedInfo.classList.remove("hidden");
      if (unlockedDetail) {
        unlockedDetail.textContent = info.unlockedAt
          ? `製品版（件数無制限）有効化済（${info.unlockedAt}）`
          : "製品版（件数無制限）として有効化されています。";
      }
      if (unlockedCode && info.unlockedCode) {
        unlockedCode.textContent = `${info.unlockedCode.slice(0, 8)}-****-****`;
      }
    } else if (info.grandfathered) {
      card.className = "bg-emerald-50 rounded-xl border border-emerald-200 shadow-sm p-5 space-y-4";
      badge.textContent = "無制限（既存データ利用）";
      badge.className = "text-xs bg-emerald-100 text-emerald-800 px-2.5 py-1 rounded-full font-bold";
      desc.textContent = "すでに10件を超える既存データがあるため、体験版制限の対象外として引き続き無制限でご利用いただけます。";
      unlockBox.classList.add("hidden");
      unlockedInfo.classList.remove("hidden");
      if (unlockedDetail) {
        unlockedDetail.textContent = "既存データ利用者として件数無制限になっています。";
      }
      if (unlockedCode) unlockedCode.textContent = "";
    } else {
      card.className = "bg-amber-50 rounded-xl border border-amber-200 shadow-sm p-5 space-y-4";
      badge.textContent = info.remainingCount > 0
        ? `無料体験版（あと${info.remainingCount}件）`
        : "無料体験版（上限到達）";
      badge.className = "text-xs bg-amber-100 text-amber-900 px-2.5 py-1 rounded-full font-bold";
      desc.textContent = `現在は無料体験版です（初期ダミー案件を含めて合計${info.maxCases}件まで登録可能・現在 ${info.usedCount}件）。アンロックコードを入力すると初期ダミー案件のみ自動削除され、ご入力済みのデータは残したまま無制限でご利用いただけます。`;
      unlockBox.classList.remove("hidden");
      unlockedInfo.classList.add("hidden");
    }
  }
}

function openUnlockModal(limitReached = false) {
  const modal = document.getElementById("unlockModal");
  const title = document.getElementById("unlockModalTitle");
  const desc = document.getElementById("unlockModalDesc");
  const input = document.getElementById("modalUnlockCode");
  const err = document.getElementById("modalUnlockError");
  if (!modal) return;

  const info = getLicenseInfo();
  if (limitReached) {
    title.textContent = `無料体験版の登録上限（${info.maxCases}件）に達しました`;
    desc.textContent = `体験版では初期ダミー案件を含めて合計${info.maxCases}件まで登録できます。既存案件の閲覧・編集・各種帳票PDF出力は引き続きご利用いただけます。11件目以降を登録するには、販売ページで製品版アンロックコードをご購入・入力してください。`;
  } else {
    title.textContent = "製品版へのアンロック（件数制限を解除）";
    desc.textContent = `現在は無料体験版（現在 ${info.usedCount}/${info.maxCases}件・あと ${info.remainingCount}件登録可能）です。アンロックコードを入力すると、初期ダミー案件のみ自動削除され、ご自身のデータはすべて残ったまま無制限でご利用いただけます。`;
  }

  if (input) input.value = "";
  if (err) {
    err.textContent = "";
    err.classList.add("hidden");
  }
  modal.classList.remove("hidden");
  modal.classList.add("flex");
  if (input) setTimeout(() => input.focus(), 60);
}

function closeUnlockModal() {
  const modal = document.getElementById("unlockModal");
  if (!modal) return;
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function submitUnlockCode(source) {
  const isModal = source === "modal";
  const input = document.getElementById(isModal ? "modalUnlockCode" : "settingsUnlockCode");
  const errEl = document.getElementById(isModal ? "modalUnlockError" : "settingsUnlockError");
  if (!input) return;

  const raw = input.value.trim();
  const check = SE.verifyUnlockCode(raw);
  if (!check.valid) {
    if (errEl) {
      errEl.textContent = "アンロックコードが正しくありません。GYS-XXXX-XXXX-XXXX の形式で誤入力がないかご確認ください。";
      errEl.classList.remove("hidden");
    }
    showToast("アンロックコードが正しくありません", "error");
    return;
  }

  if (errEl) {
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }

  const beforeSamples = getLicenseInfo().sampleCount;
  await appendAndApplyEvent(
    "LICENSE_UNLOCK",
    "SYSTEM-LICENSE",
    { code: check.normalized, unlockedAt: SE.formatNowLocal(), removeSamples: true },
    "製品版アンロック"
  );

  input.value = "";
  closeUnlockModal();
  selectedCaseIds.clear();
  populateYearOptions();
  renderAll();
  const sampleMsg = beforeSamples > 0 ? `初期ダミー案件（${beforeSamples}件）を削除し、` : "";
  showToast(`製品版にアンロックしました！${sampleMsg}件数無制限になりました`);
}

// ==================== Googleドライブ appDataFolder 同期UI ====================
function renderSyncUI() {
  const st = window.GyoseiHost.getSyncState();
  const devCount = (appData._deviceIds && appData._deviceIds.length) ? appData._deviceIds.length : 1;

  const headerBtn = document.getElementById("headerSyncBtn");
  const headerLabel = document.getElementById("headerSyncLabel");
  const pill = document.getElementById("syncBadgePill");
  const emailEl = document.getElementById("syncAccountEmail");
  const lastEl = document.getElementById("syncLastTime");
  const devEl = document.getElementById("syncDeviceId");
  const actDisc = document.getElementById("syncActionsDisconnected");
  const actConn = document.getElementById("syncActionsConnected");
  const devWrapper = document.getElementById("syncDevConfigWrapper");
  const navSyncDot = document.getElementById("navSyncDot");

  if (devEl) devEl.textContent = st.deviceId || deviceId;

  if (st.connected) {
    if (emailEl) emailEl.textContent = st.email || "Googleアカウント連携済";
    if (lastEl) lastEl.textContent = `${st.lastSyncAt || "未同期"}（${devCount}端末のログ）`;
    if (pill) {
      pill.textContent = "Googleドライブ同期ON";
      pill.className = "text-xs bg-emerald-100 text-emerald-800 px-2.5 py-0.5 rounded-full font-bold";
    }
    if (navSyncDot) {
      navSyncDot.className = "sb-badge w-2.5 h-2.5 rounded-full bg-emerald-400 shrink-0";
      navSyncDot.title = "Googleドライブ同期ON";
    }
    if (actDisc) actDisc.classList.add("hidden");
    if (actConn) actConn.classList.remove("hidden");
    if (headerBtn) {
      headerBtn.className = "bg-blue-600 hover:bg-blue-500 text-white font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 shadow-xs transition";
    }
    if (headerLabel) headerLabel.textContent = st.isSyncing ? "同期中..." : "今すぐ同期";
  } else {
    if (emailEl) emailEl.textContent = st.platform === "pc" ? "未連携（このPC内のみ保存）" : "未連携（このスマホ内のみ保存）";
    if (lastEl) lastEl.textContent = `ローカルのみ（${devCount}端末のログ）`;
    if (pill) {
      pill.textContent = "未連携（ローカルのみ）";
      pill.className = "text-xs bg-slate-200 text-slate-700 px-2.5 py-0.5 rounded-full font-bold";
    }
    if (navSyncDot) {
      navSyncDot.className = "sb-badge w-2.5 h-2.5 rounded-full bg-slate-500 shrink-0";
      navSyncDot.title = "Google同期未連携";
    }
    if (actDisc) actDisc.classList.remove("hidden");
    if (actConn) actConn.classList.add("hidden");
    if (headerBtn) {
      headerBtn.className = "bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 font-bold px-3 py-1.5 rounded-lg flex items-center gap-1.5 transition";
    }
    if (headerLabel) headerLabel.textContent = "Google同期設定";
  }

  if (devWrapper) {
    if (st.hasBuiltinClientId) {
      devWrapper.classList.add("hidden");
    } else {
      devWrapper.classList.remove("hidden");
      const cidInput = document.getElementById("inputGoogleClientId");
      if (cidInput && !cidInput.value && st.customClientId) {
        cidInput.value = st.customClientId;
      }
    }
  }
}
window.renderSyncUI = renderSyncUI;

function handleHeaderSyncClick() {
  const st = window.GyoseiHost.getSyncState();
  if (st.connected) {
    syncGoogleNow(false);
  } else {
    switchTab("sync");
  }
}

function toggleDevSyncConfig() {
  const box = document.getElementById("syncDevConfigBox");
  if (box) box.classList.toggle("hidden");
}

async function saveGoogleDevConfig() {
  const cid = (document.getElementById("inputGoogleClientId")?.value || "").trim();
  const csec = (document.getElementById("inputGoogleClientSecret")?.value || "").trim();
  if (!cid) {
    showToast("Google OAuth クライアントIDを入力してください", "error");
    return;
  }
  try {
    await window.GyoseiHost.saveDevOAuthConfig(cid, csec);
    renderSyncUI();
    showToast("OAuth設定を保存しました。「Googleアカウントで同期をONにする」を押してください");
  } catch (e) {
    showToast("OAuth設定の保存に失敗しました", "error");
  }
}

async function connectGoogleSync() {
  const res = await window.GyoseiHost.connectGoogle();
  if (!res || !res.ok) {
    if (res && res.needsConfig) {
      const wrap = document.getElementById("syncDevConfigWrapper");
      const box = document.getElementById("syncDevConfigBox");
      if (wrap) wrap.classList.remove("hidden");
      if (box) box.classList.remove("hidden");
      showToast("テスト時は下のGoogle OAuthクライアントIDを設定してください", "error");
    } else if (res && res.error) {
      showToast(res.error, "error");
    }
    return;
  }
  if (window.GyoseiHost.platform === "pc") {
    showToast("ブラウザでGoogleログイン画面を開きました。許可すると自動で同期を開始します");
  }
}

async function onGoogleSyncConnected() {
  renderSyncUI();
  showToast("Googleアカウントと連携しました！初回同期を実行します...");
  await syncGoogleNow(false);
}
window.onGoogleSyncConnected = onGoogleSyncConnected;

async function syncGoogleNow(silent = false) {
  try {
    const res = await window.GyoseiHost.syncNow(silent);
    if (!res || res.skipped) return;
    if (res.needsReauth) {
      if (!silent) showToast("認証の有効期限が切れました。再度Googleログインしてください", "error");
      return;
    }
    await reloadEventsFromHost();
    populateYearOptions();
    loadOfficeMasterToForm();
    renderAll();
    renderSyncUI();
    renderLicenseUI();
    if (!silent) {
      showToast(`Googleドライブ同期が完了しました（他端末ログ ${res.pulledFiles || 0} 件を取込）`);
    }
  } catch (e) {
    console.error("syncGoogleNow error:", e);
    if (!silent) {
      showToast("同期に失敗しました: " + (e.message || e), "error");
    }
  }
}
window.syncGoogleNow = syncGoogleNow;

async function disconnectGoogleSync() {
  const ok = await openCustomConfirm(
    "Googleアカウントとの同期を解除しますか？\n（この端末内のデータとGoogleドライブ上のデータは削除されません）",
    "Google同期の解除"
  );
  if (!ok) return;
  await window.GyoseiHost.disconnectGoogle();
  renderSyncUI();
  showToast("Google同期を解除しました");
}

async function openPcDataFolder() {
  if (window.GyoseiHost.openDataFolder) {
    const ok = await window.GyoseiHost.openDataFolder();
    if (!ok) showToast("フォルダを開けませんでした", "error");
  }
}

async function createPcBackupNow() {
  if (window.GyoseiHost.backupNow) {
    const res = await window.GyoseiHost.backupNow();
    if (res && res.ok) {
      showToast(`バックアップを作成しました: ${res.fileName}`);
    } else {
      showToast("バックアップ作成に失敗しました", "error");
    }
  }
}

// ==================== 表示モード切替（カード / テーブル） ====================
function setCaseListMode(mode) {
  caseListMode = mode;
  const tblWrap = document.getElementById("caseTableWrap");
  const cardWrap = document.getElementById("caseCardWrap");
  const btnTable = document.getElementById("btnCaseViewTable");
  const btnCard = document.getElementById("btnCaseViewCard");
  if (!tblWrap || !cardWrap) return;

  if (mode === "card") {
    tblWrap.classList.add("hidden");
    cardWrap.classList.remove("hidden");
    if (btnCard) btnCard.className = "px-2.5 py-1 rounded text-xs font-bold bg-sky-700 text-white";
    if (btnTable) btnTable.className = "px-2.5 py-1 rounded text-xs font-semibold text-slate-600 hover:bg-slate-200";
  } else {
    cardWrap.classList.add("hidden");
    tblWrap.classList.remove("hidden");
    if (btnTable) btnTable.className = "px-2.5 py-1 rounded text-xs font-bold bg-sky-700 text-white";
    if (btnCard) btnCard.className = "px-2.5 py-1 rounded text-xs font-semibold text-slate-600 hover:bg-slate-200";
  }
}

// ==================== 初期データリセット ====================
async function resetToDefaultData() {
  const ok = await openCustomConfirm(
    "初期サンプルデータ（ダミー案件5件・ダミー顧客5名・6大書類プリセット・汎用事務所マスタ）にリセットしますか？\n※現在の案件データは初期状態に置き換わります（必要なら先にJSON保存してください）。",
    "初期サンプルデータへのリセット"
  );
  if (!ok) return;
  selectedCaseIds.clear();
  const sampleSnap = SE.createDefaultSampleSnapshot();
  // ライセンス状態は維持
  if (appData.license && appData.license.unlocked) {
    sampleSnap.license = appData.license;
  }
  await appendAndApplyEvent("SNAPSHOT_IMPORT", "", sampleSnap, "ユーザー操作による初期データリセット");
  populateYearOptions();
  loadOfficeMasterToForm();
  initDocGenState();
  renderAll();
  showToast("初期サンプルデータ（5件）にリセットしました");
}

function updateHeaderOfficeName() {
  const name = appData.officeMaster?.officeName || SE.DEFAULT_OFFICE_MASTER.officeName;
  const el = document.getElementById("headerOfficeTitle");
  if (el) el.textContent = name;
  const sbEl = document.getElementById("sbOfficeName");
  if (sbEl) sbEl.textContent = name;
  const mobEl = document.getElementById("mobileOfficeName");
  if (mobEl) mobEl.textContent = name;
}

// ==================== 事務所マスタ＆角印管理 ====================
function loadOfficeMasterToForm() {
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  const setVal = (id, v) => { const el = document.getElementById(id); if (el) el.value = v || ""; };
  setVal("om_officeName", om.officeName);
  setVal("om_repTitle", om.repTitle);
  setVal("om_repName", om.repName);
  setVal("om_zip", om.zip);
  setVal("om_address", om.address);
  setVal("om_tel", om.tel);
  setVal("om_fax", om.fax);
  setVal("om_email", om.email);
  setVal("om_invoiceNo", om.invoiceNo);
  setVal("om_association", om.association);
  setVal("om_subOfficeName", om.subOfficeName);
  setVal("om_subRepTitle", om.subRepTitle);
  setVal("om_subEmail", om.subEmail);
  const banks = om.banks || [];
  setVal("om_bank1", banks[0]);
  setVal("om_bank2", banks[1]);
  setVal("om_bank3", banks[2]);
  setVal("om_stampCol1", om.stampCol1 || "行政書士");
  setVal("om_stampCol2", om.stampCol2 || "行政太郎");
  setVal("om_stampCol3", om.stampCol3 || "之印");
  updateOfficeStampPreview();
  updateHeaderOfficeName();
}

async function saveOfficeMasterFromForm() {
  const updatedMaster = {
    officeName: document.getElementById("om_officeName").value.trim(),
    repTitle: document.getElementById("om_repTitle").value.trim(),
    repName: document.getElementById("om_repName").value.trim(),
    zip: document.getElementById("om_zip").value.trim(),
    address: document.getElementById("om_address").value.trim(),
    tel: document.getElementById("om_tel").value.trim(),
    fax: document.getElementById("om_fax").value.trim(),
    email: document.getElementById("om_email").value.trim(),
    invoiceNo: document.getElementById("om_invoiceNo").value.trim(),
    association: document.getElementById("om_association").value.trim(),
    subOfficeName: (document.getElementById("om_subOfficeName")?.value || "").trim(),
    subRepTitle: (document.getElementById("om_subRepTitle")?.value || "").trim(),
    subEmail: (document.getElementById("om_subEmail")?.value || "").trim(),
    banks: [
      document.getElementById("om_bank1").value.trim(),
      document.getElementById("om_bank2").value.trim(),
      document.getElementById("om_bank3").value.trim()
    ],
    stampCol1: document.getElementById("om_stampCol1").value.trim() || "行政書士",
    stampCol2: document.getElementById("om_stampCol2").value.trim() || "行政太郎",
    stampCol3: document.getElementById("om_stampCol3").value.trim() || "之印",
    customStampDataUrl: appData.officeMaster?.customStampDataUrl || ""
  };
  await appendAndApplyEvent("OFFICE_MASTER_UPDATE", "officeMaster", updatedMaster, "事務所マスタ更新");
  updateOfficeStampPreview();
  renderDocGenPreviewSheets();
  showToast("事務所マスタ設定を保存しました");
}

function renderStampColumnSvg(text, xPos) {
  const chars = Array.from(text || "");
  const n = chars.length;
  if (n === 0) return "";
  if (n === 1) return `<text x="${xPos}" y="66" font-size="22">${escapeHtml(chars[0])}</text>`;
  if (n === 2) {
    return `
      <text x="${xPos}" y="46" font-size="21">${escapeHtml(chars[0])}</text>
      <text x="${xPos}" y="88" font-size="21">${escapeHtml(chars[1])}</text>
    `;
  }
  if (n === 3) {
    return `
      <text x="${xPos}" y="35" font-size="20">${escapeHtml(chars[0])}</text>
      <text x="${xPos}" y="65" font-size="20">${escapeHtml(chars[1])}</text>
      <text x="${xPos}" y="95" font-size="20">${escapeHtml(chars[2])}</text>
    `;
  }
  const fontSize = n > 4 ? Math.floor(78 / n) : 19;
  const startY = 30;
  const endY = 100;
  const step = (endY - startY) / (n - 1);
  return chars.map((ch, idx) =>
    `<text x="${xPos}" y="${Math.round(startY + step * idx)}" font-size="${fontSize}">${escapeHtml(ch)}</text>`
  ).join("");
}

function getStampHtml(useFormValues = false) {
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  if (om.customStampDataUrl) {
    return `<img src="${om.customStampDataUrl}" alt="職印" class="kakuin-stamp object-contain">`;
  }
  const c1 = useFormValues ? (document.getElementById("om_stampCol1")?.value || om.stampCol1) : (om.stampCol1 || "行政書士");
  const c2 = useFormValues ? (document.getElementById("om_stampCol2")?.value || om.stampCol2) : (om.stampCol2 || "行政太郎");
  const c3 = useFormValues ? (document.getElementById("om_stampCol3")?.value || om.stampCol3) : (om.stampCol3 || "之印");

  return `
    <svg class="kakuin-stamp" viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg">
      <rect x="4" y="4" width="112" height="112" fill="none" stroke="#c8281e" stroke-width="4.5" rx="2"/>
      <rect x="9" y="9" width="102" height="102" fill="none" stroke="#c8281e" stroke-width="1.5"/>
      <g fill="#c8281e" font-family="'Noto Serif JP', 'Yu Mincho', 'MS Mincho', 'Hiragino Mincho ProN', serif" font-weight="700" text-anchor="middle">
        ${renderStampColumnSvg(c1, 93)}
        ${renderStampColumnSvg(c2, 60)}
        ${renderStampColumnSvg(c3, 27)}
      </g>
    </svg>
  `;
}

function updateOfficeStampPreview() {
  const box = document.getElementById("officeStampPreviewBox");
  if (box) box.innerHTML = getStampHtml(true);
}

function uploadCustomStamp(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function (e) {
    await appendAndApplyEvent("OFFICE_MASTER_UPDATE", "officeMaster", { customStampDataUrl: e.target.result }, "角印画像アップロード");
    updateOfficeStampPreview();
    renderDocGenPreviewSheets();
    showToast("独自の角印画像を登録しました");
  };
  reader.readAsDataURL(file);
  event.target.value = "";
}

async function clearCustomStampImage() {
  await appendAndApplyEvent("OFFICE_MASTER_UPDATE", "officeMaster", { customStampDataUrl: "" }, "角印画像解除");
  updateOfficeStampPreview();
  renderDocGenPreviewSheets();
  showToast("標準の自動生成角印に戻しました");
}

// ==================== 見積・請求テンプレート管理 ====================
function renderTemplateCards() {
  const container = document.getElementById("templateGridContainer");
  if (!container) return;

  if (!appData.templates || appData.templates.length === 0) {
    container.innerHTML = `<div class="col-span-3 py-10 text-center text-slate-400">登録されている見積テンプレートがありません。「新規見積テンプレートを追加」から登録してください。</div>`;
    return;
  }

  container.innerHTML = appData.templates.map(tpl => {
    const rSum = (tpl.rewards || []).reduce((s, r) => s + (Number(r.amount) || 0), 0);
    const eSum = (tpl.expenses || []).reduce((s, e) => s + (Number(e.amount) || 0), 0);
    const rListHtml = (tpl.rewards || []).map(r =>
      `<div class="flex justify-between text-xs"><span class="text-slate-600 truncate pr-2">・${escapeHtml(r.name)}</span><span class="font-mono font-semibold">¥${Number(r.amount || 0).toLocaleString()}</span></div>`
    ).join("");
    const eListHtml = (tpl.expenses || []).map(e =>
      `<div class="flex justify-between text-xs"><span class="text-slate-500 truncate pr-2">・${escapeHtml(e.name)}</span><span class="font-mono">¥${Number(e.amount || 0).toLocaleString()}</span></div>`
    ).join("");

    return `
      <div class="bg-slate-50 rounded-xl border border-slate-200 p-4 flex flex-col justify-between hover:border-sky-300 transition shadow-sm">
        <div>
          <div class="flex justify-between items-start gap-2 border-b border-slate-200 pb-2.5 mb-2.5">
            <div>
              <span class="inline-block bg-sky-100 text-sky-900 text-xs font-bold px-2.5 py-0.5 rounded mb-1">${escapeHtml(tpl.label)}</span>
              <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(tpl.subject)}</h4>
              ${tpl.submissionTo ? `<p class="text-[11px] text-slate-500">提出先: ${escapeHtml(tpl.submissionTo)}</p>` : ""}
            </div>
            <div class="flex gap-1 shrink-0">
              <button onclick="openTemplateModal('${escapeHtml(tpl.id)}')" class="text-sky-700 hover:bg-sky-100 p-1.5 rounded text-xs" title="編集">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button onclick="deleteTemplate('${escapeHtml(tpl.id)}')" class="text-rose-600 hover:bg-rose-50 p-1.5 rounded text-xs" title="削除">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          </div>

          <div class="space-y-2 mb-3">
            <div>
              <div class="text-[11px] font-bold text-sky-800 mb-0.5">報酬項目（計 ¥${rSum.toLocaleString()}）</div>
              ${rListHtml || '<div class="text-xs text-slate-400">なし</div>'}
            </div>
            <div>
              <div class="text-[11px] font-bold text-emerald-800 mb-0.5">実費項目（計 ¥${eSum.toLocaleString()}）</div>
              ${eListHtml || '<div class="text-xs text-slate-400">なし</div>'}
            </div>
          </div>
        </div>

        <div class="pt-2 border-t border-slate-200/80 flex justify-between items-center">
          <span class="text-[11px] text-slate-500">税込目安: <strong class="text-slate-800 font-mono">¥${(Math.floor(rSum * 1.1) + eSum).toLocaleString()}</strong></span>
          <button onclick="openCaseModalWithTemplate('${escapeHtml(tpl.id)}')" class="text-xs bg-white hover:bg-sky-600 hover:text-white text-sky-800 border border-sky-300 font-semibold px-2.5 py-1 rounded transition">
            このテンプレで案件作成
          </button>
        </div>
      </div>
    `;
  }).join("");
}

function renderCaseModalTemplateBar() {
  const bar = document.getElementById("caseModalTemplateButtons");
  if (!bar) return;
  if (!appData.templates || appData.templates.length === 0) {
    bar.innerHTML = `<span class="text-xs text-slate-400">登録テンプレートがありません</span>`;
    return;
  }
  bar.innerHTML = appData.templates.map(tpl => `
    <button type="button" onclick="applyPresetTemplateById('${escapeHtml(tpl.id)}')" class="px-2.5 py-1.5 bg-white hover:bg-sky-600 hover:text-white text-slate-700 border border-sky-300 rounded-md text-xs font-semibold shadow-sm transition flex items-center gap-1">
      <i class="fa-solid fa-bolt text-amber-500"></i> ${escapeHtml(tpl.label)}
    </button>
  `).join("");
}

function applyPresetTemplateById(tplId) {
  const tpl = (appData.templates || []).find(t => t.id === tplId);
  if (!tpl) return;
  const appendMode = document.getElementById("tplAppendMode").checked;

  const subjInput = document.getElementById("f_subject");
  const subToInput = document.getElementById("f_submissionTo");
  if (!appendMode || !subjInput.value.trim()) subjInput.value = tpl.subject || "";
  if (!appendMode || !subToInput.value.trim()) subToInput.value = tpl.submissionTo || "";
  if (tpl.note && (!appendMode || !document.getElementById("f_note").value.trim())) {
    document.getElementById("f_note").value = tpl.note;
  }

  if (appendMode) {
    (tpl.rewards || []).forEach(r => addRewardRow(r.name, r.amount, false));
    (tpl.expenses || []).forEach(e => addExpenseRow(e.name, e.amount, false));
  } else {
    renderRewardInputs(tpl.rewards && tpl.rewards.length > 0 ? tpl.rewards : [{ name: "", amount: "" }]);
    renderExpenseInputs(tpl.expenses && tpl.expenses.length > 0 ? tpl.expenses : [{ name: "", amount: "" }]);
  }
  recalcTotals();
}

function openCaseModalWithTemplate(tplId) {
  if (!getLicenseInfo().canAddNew) {
    openUnlockModal(true);
    return;
  }
  openCaseModal();
  applyPresetTemplateById(tplId);
}

async function saveCurrentDetailsAsTemplate() {
  const subject = document.getElementById("f_subject").value.trim();
  const label = await openCustomPrompt(
    "新しい見積テンプレートの「ボタン表示名」を入力してください：",
    subject || "新規業務テンプレート",
    "見積テンプレート登録"
  );
  if (!label) return;

  const rewards = [];
  document.querySelectorAll("#rewardInputsContainer .reward-input-row").forEach(row => {
    const name = row.querySelector(".reward-name-input").value.trim();
    const amt = row.querySelector(".reward-amt-input").value;
    if (name || amt !== "") rewards.push({ name, amount: amt !== "" ? Number(amt) : 0 });
  });

  const expenses = [];
  document.querySelectorAll("#expenseInputsContainer .expense-input-row").forEach(row => {
    const name = row.querySelector(".expense-name-input").value.trim();
    const amt = row.querySelector(".expense-amt-input").value;
    if (name || amt !== "") expenses.push({ name, amount: amt !== "" ? Number(amt) : 0 });
  });

  const newTpl = {
    id: SE.generateEntityId("tpl", deviceId),
    label: label.trim(),
    subject: subject || label.trim(),
    submissionTo: document.getElementById("f_submissionTo").value.trim(),
    rewards,
    expenses,
    note: document.getElementById("f_note").value.trim()
  };

  await appendAndApplyEvent("TEMPLATE_UPSERT", newTpl.id, newTpl, "見積テンプレート追加");
  renderCaseModalTemplateBar();
  renderTemplateCards();
  showToast(`見積テンプレート「${newTpl.label}」を追加しました`);
}

function addTplRewardRow(name = "", amount = "") {
  const container = document.getElementById("tplRewardRows");
  const div = document.createElement("div");
  div.className = "grid grid-cols-12 gap-1.5 items-center tpl-r-row";
  div.innerHTML = `
    <input type="text" value="${escapeHtml(name)}" placeholder="報酬項目名" class="col-span-7 border border-slate-300 rounded px-2 py-1 text-xs bg-white tpl-r-name">
    <input type="number" value="${amount !== "" ? amount : ""}" placeholder="金額" class="col-span-4 border border-slate-300 rounded px-2 py-1 text-xs text-right font-mono bg-white tpl-r-amt">
    <button type="button" onclick="this.parentElement.remove()" class="col-span-1 text-slate-400 hover:text-rose-600 text-center"><i class="fa-solid fa-xmark"></i></button>
  `;
  container.appendChild(div);
}

function addTplExpenseRow(name = "", amount = "") {
  const container = document.getElementById("tplExpenseRows");
  const div = document.createElement("div");
  div.className = "grid grid-cols-12 gap-1.5 items-center tpl-e-row";
  div.innerHTML = `
    <input type="text" value="${escapeHtml(name)}" placeholder="実費項目名" class="col-span-7 border border-slate-300 rounded px-2 py-1 text-xs bg-white tpl-e-name">
    <input type="number" value="${amount !== "" ? amount : ""}" placeholder="金額" class="col-span-4 border border-slate-300 rounded px-2 py-1 text-xs text-right font-mono bg-white tpl-e-amt">
    <button type="button" onclick="this.parentElement.remove()" class="col-span-1 text-slate-400 hover:text-rose-600 text-center"><i class="fa-solid fa-xmark"></i></button>
  `;
  container.appendChild(div);
}

function openTemplateModal(tplId = null) {
  const modal = document.getElementById("templateModal");
  document.getElementById("tplRewardRows").innerHTML = "";
  document.getElementById("tplExpenseRows").innerHTML = "";

  if (tplId) {
    const tpl = appData.templates.find(t => t.id === tplId);
    if (!tpl) return;
    document.getElementById("tplModalTitle").textContent = "見積・請求テンプレートの編集";
    document.getElementById("tm_id").value = tpl.id;
    document.getElementById("tm_label").value = tpl.label || "";
    document.getElementById("tm_subject").value = tpl.subject || "";
    document.getElementById("tm_submissionTo").value = tpl.submissionTo || "";
    document.getElementById("tm_note").value = tpl.note || "";
    (tpl.rewards && tpl.rewards.length > 0 ? tpl.rewards : [{ name: "", amount: "" }]).forEach(r => addTplRewardRow(r.name, r.amount));
    (tpl.expenses && tpl.expenses.length > 0 ? tpl.expenses : [{ name: "", amount: "" }]).forEach(e => addTplExpenseRow(e.name, e.amount));
  } else {
    document.getElementById("tplModalTitle").textContent = "新規見積・請求テンプレートの登録";
    document.getElementById("templateForm").reset();
    document.getElementById("tm_id").value = "";
    addTplRewardRow();
    addTplExpenseRow();
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeTemplateModal() {
  const modal = document.getElementById("templateModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function saveTemplateModal(e) {
  e.preventDefault();
  const id = document.getElementById("tm_id").value;
  const rewards = [];
  document.querySelectorAll("#tplRewardRows .tpl-r-row").forEach(r => {
    const name = r.querySelector(".tpl-r-name").value.trim();
    const amt = r.querySelector(".tpl-r-amt").value;
    if (name || amt !== "") rewards.push({ name, amount: amt !== "" ? Number(amt) : 0 });
  });

  const expenses = [];
  document.querySelectorAll("#tplExpenseRows .tpl-e-row").forEach(r => {
    const name = r.querySelector(".tpl-e-name").value.trim();
    const amt = r.querySelector(".tpl-e-amt").value;
    if (name || amt !== "") expenses.push({ name, amount: amt !== "" ? Number(amt) : 0 });
  });

  const newTpl = {
    id: id || SE.generateEntityId("tpl", deviceId),
    label: document.getElementById("tm_label").value.trim(),
    subject: document.getElementById("tm_subject").value.trim(),
    submissionTo: document.getElementById("tm_submissionTo").value.trim(),
    rewards,
    expenses,
    note: document.getElementById("tm_note").value.trim()
  };

  await appendAndApplyEvent("TEMPLATE_UPSERT", newTpl.id, newTpl, id ? "見積テンプレート更新" : "見積テンプレート登録");
  renderTemplateCards();
  closeTemplateModal();
  showToast("見積テンプレートを保存しました");
}

async function deleteTemplate(tplId) {
  const ok = await openCustomConfirm("この見積テンプレートを削除しますか？");
  if (!ok) return;
  await appendAndApplyEvent("TEMPLATE_DELETE", tplId, { id: tplId }, "見積テンプレート削除");
  renderTemplateCards();
  showToast("見積テンプレートを削除しました");
}

// ==================== 必要書類・委任状・案内文 ジェネレーター & プリセット管理 ====================
function initDocGenState() {
  const presets = (appData.docPresets && appData.docPresets.length > 0) ? appData.docPresets : SE.DEFAULT_DOC_PRESETS;
  const firstPreset = presets[0];
  docGenState.selectedPresetId = firstPreset.id;
  docGenState.documents = JSON.parse(JSON.stringify(firstPreset.documents || []));
  docGenState.poaItems = JSON.parse(JSON.stringify(firstPreset.poaItems || []));

  document.getElementById("dg_clientName").value = "山田 太郎";
  document.getElementById("dg_clientHonorific").value = "様";
  document.getElementById("dg_clientZip").value = "150-0002";
  document.getElementById("dg_clientAddress").value = "東京都渋谷区渋谷1丁目5-8";
  document.getElementById("dg_clientTel").value = "080-0000-3333";
  document.getElementById("dg_clientBirthDate").value = "";
  document.getElementById("dg_showBirthDate").checked = true;
  document.getElementById("dg_issueDate").value = new Date().toISOString().slice(0, 10);
  document.getElementById("dg_caseReference").value = firstPreset.shortName || "";
  document.getElementById("dg_returnDeadline").value = "ご到着後 10日以内を目安にご返送ください";

  document.getElementById("dg_subjectTitle").value = firstPreset.subjectTitle || "";
  document.getElementById("dg_greetingText").value = firstPreset.greetingText || "";
  document.getElementById("dg_enclosedNotes").value = "・返信用封筒（切手貼付済） 1部\n・必要書類のご案内・チェックリスト 1部\n・委任状 1式";

  document.getElementById("dg_targetLabel").value = firstPreset.targetLabel || "";
  document.getElementById("dg_targetText").value = firstPreset.defaultTargetText || "";
  document.getElementById("dg_sealType").value = firstPreset.sealType || "実印";
  document.getElementById("dg_poaDateMode").value = "blank_era";
  document.getElementById("dg_poaCopiesCount").value = "1";
  document.getElementById("dg_includeIncidental").checked = firstPreset.includeIncidentalClause !== false;

  populateDocGenCaseSelector();
  renderDocGenPresetButtons();
  renderDocGenDocsList();
  renderDocGenPoaItemsList();
  renderDocGenPreviewSheets();
}

function populateDocGenCaseSelector() {
  const sel = document.getElementById("dg_caseSelector");
  if (!sel) return;
  const curr = docGenState.currentCaseInternalId;
  const optionsHtml = appData.cases.map(c => {
    const cust = getCustomerById(c.custId);
    const custName = cust ? `${cust.name}${cust.title}` : "顧客未登録";
    const savedMark = c.docConfig ? " ★書類設定保存済" : "";
    return `<option value="${escapeHtml(c.internalId)}">[${escapeHtml(c.caseNumber)}] ${escapeHtml(custName)} ｜ ${escapeHtml(c.subject)}${savedMark}</option>`;
  }).join("");
  sel.innerHTML = `<option value="">-- 事件簿の案件を選択して自動入力（未選択でも自由作成可能） --</option>` + optionsHtml;
  sel.value = curr;
}

function detectPresetIdFromCase(caseItem) {
  const text = `${caseItem.subject || ""} ${caseItem.submissionTo || ""}`;
  const presets = appData.docPresets || SE.DEFAULT_DOC_PRESETS;
  const hasId = (id) => presets.some(p => p.id === id);

  if (/(相続|遺言|遺産分割|戸籍)/.test(text) && hasId("inheritance")) return "inheritance";
  if (/(車|自動車|車庫|ナンバー|封印|移転登録|変更登録|陸運|運輸)/.test(text) && hasId("auto")) return "auto";
  if (/(在留|特定技能|永住|家族滞在|技人国|技術・人文|入管|ビザ|登録支援)/.test(text) && hasId("visa")) return "visa";
  if (/(古物)/.test(text) && hasId("kobutsu")) return "kobutsu";
  if (/(不動産|農地|開発|駐車場|売却|賃貸|土地|建物)/.test(text) && hasId("realestate")) return "realestate";
  if (hasId("license")) return "license";
  return presets[0]?.id || "inheritance";
}

function openDocGenForCase(caseInternalId) {
  switchTab("docgen");
  const sel = document.getElementById("dg_caseSelector");
  if (sel) sel.value = caseInternalId;
  onSelectCaseForDocGen(caseInternalId);
}

function onSelectCaseForDocGen(caseInternalId) {
  docGenState.currentCaseInternalId = caseInternalId;
  const badge = document.getElementById("dg_linkedStatusBadge");

  if (!caseInternalId) {
    if (badge) badge.innerHTML = "";
    return;
  }

  const c = appData.cases.find(x => x.internalId === caseInternalId);
  if (!c) return;
  const cust = getCustomerById(c.custId) || { name: "", title: "様", zip: "", address: "", tel: "", contact: "" };

  if (c.docConfig) {
    const dc = c.docConfig;
    docGenState.selectedPresetId = dc.selectedPresetId || detectPresetIdFromCase(c);
    docGenState.officeMode = dc.officeMode || "scrivener";
    updateDocGenOfficeModeButtons();

    document.getElementById("dg_clientName").value = dc.clientName ?? cust.name ?? "";
    document.getElementById("dg_clientHonorific").value = dc.clientHonorific ?? cust.title ?? "様";
    document.getElementById("dg_clientZip").value = dc.clientZip ?? cust.zip ?? "";
    document.getElementById("dg_clientAddress").value = dc.clientAddress ?? cust.address ?? "";
    document.getElementById("dg_clientTel").value = dc.clientTel ?? cust.tel ?? "";
    document.getElementById("dg_clientBirthDate").value = dc.clientBirthDate ?? "";
    document.getElementById("dg_showBirthDate").checked = dc.showBirthDate !== false;
    document.getElementById("dg_issueDate").value = dc.issueDate || new Date().toISOString().slice(0, 10);
    document.getElementById("dg_caseReference").value = dc.caseReference || c.subject || "";
    document.getElementById("dg_returnDeadline").value = dc.returnDeadline || "ご到着後 10日以内を目安にご返送ください";

    document.getElementById("dg_subjectTitle").value = dc.subjectTitle || "";
    document.getElementById("dg_greetingText").value = dc.greetingText || "";
    document.getElementById("dg_enclosedNotes").value = dc.enclosedNotes || "";

    document.getElementById("dg_targetLabel").value = dc.targetLabel || "";
    document.getElementById("dg_targetText").value = dc.targetText || "";
    document.getElementById("dg_sealType").value = dc.sealType || "認印";
    document.getElementById("dg_poaDateMode").value = dc.poaDateMode || "blank_era";
    document.getElementById("dg_poaCopiesCount").value = String(dc.poaCopiesCount || 1);
    document.getElementById("dg_includeIncidental").checked = dc.includeIncidental !== false;

    const sigRadios = document.querySelectorAll('input[name="dg_sigMode"]');
    sigRadios.forEach(r => { r.checked = (r.value === (dc.sigMode || "auto_print")); });

    docGenState.documents = JSON.parse(JSON.stringify(dc.documents || []));
    docGenState.poaItems = JSON.parse(JSON.stringify(dc.poaItems || []));

    if (badge) badge.innerHTML = `<span class="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full"><i class="fa-solid fa-check-circle"></i> 受託番号 ${escapeHtml(c.caseNumber)}（保存済設定を復元）</span>`;
    showToast(`案件「${cust.name}${cust.title} - ${c.subject}」の保存済書類設定を読み込みました`);
  } else {
    const autoPresetId = detectPresetIdFromCase(c);
    const presets = appData.docPresets || SE.DEFAULT_DOC_PRESETS;
    const preset = presets.find(p => p.id === autoPresetId) || presets[0];

    docGenState.selectedPresetId = preset.id;
    docGenState.documents = JSON.parse(JSON.stringify(preset.documents || []));
    docGenState.poaItems = JSON.parse(JSON.stringify(preset.poaItems || []));

    const displayClientName = (cust.title === "御中" && cust.contact && !cust.name.includes(cust.contact))
      ? `${cust.name}　${cust.contact}`
      : (cust.name || "");

    document.getElementById("dg_clientName").value = displayClientName;
    document.getElementById("dg_clientHonorific").value = cust.title || "様";
    document.getElementById("dg_clientZip").value = cust.zip || "";
    document.getElementById("dg_clientAddress").value = cust.address || "";
    document.getElementById("dg_clientTel").value = cust.tel || "";
    document.getElementById("dg_clientBirthDate").value = "";
    document.getElementById("dg_issueDate").value = c.acceptDate || new Date().toISOString().slice(0, 10);
    document.getElementById("dg_caseReference").value = c.subject || preset.shortName;
    document.getElementById("dg_returnDeadline").value = "ご到着後 10日以内を目安にご返送ください";

    document.getElementById("dg_subjectTitle").value = preset.subjectTitle || "";
    document.getElementById("dg_greetingText").value = preset.greetingText || "";
    document.getElementById("dg_enclosedNotes").value = "・返信用封筒（切手貼付済） 1部\n・必要書類のご案内・チェックリスト 1部\n・委任状 1式" + (c.note ? `\n※${c.note}` : "");

    document.getElementById("dg_targetLabel").value = preset.targetLabel || "";
    let targetDefault = preset.defaultTargetText || "";
    if (c.subject && !targetDefault.includes(c.subject)) {
      targetDefault = `【受託案件名】${c.subject}${c.submissionTo ? `（提出先：${c.submissionTo}）` : ""}\n` + targetDefault;
    }
    document.getElementById("dg_targetText").value = targetDefault;
    document.getElementById("dg_sealType").value = preset.sealType || "認印";
    document.getElementById("dg_includeIncidental").checked = preset.includeIncidentalClause !== false;

    if (badge) badge.innerHTML = `<span class="text-sky-800 bg-sky-50 border border-sky-200 px-2.5 py-1 rounded-full"><i class="fa-solid fa-wand-magic-sparkles"></i> 受託番号 ${escapeHtml(c.caseNumber)} から自動生成（プリセット: ${escapeHtml(preset.shortName)}）</span>`;
    showToast(`事件簿「${cust.name}${cust.title}（${c.subject}）」から必要書類・委任状を自動作成しました`);
  }

  renderDocGenPresetButtons();
  renderDocGenDocsList();
  renderDocGenPoaItemsList();
  renderDocGenPreviewSheets();
}

function applyDocGenPreset(presetId) {
  const presets = appData.docPresets || SE.DEFAULT_DOC_PRESETS;
  const preset = presets.find(p => p.id === presetId);
  if (!preset) return;

  docGenState.selectedPresetId = preset.id;
  docGenState.documents = JSON.parse(JSON.stringify(preset.documents || []));
  docGenState.poaItems = JSON.parse(JSON.stringify(preset.poaItems || []));

  document.getElementById("dg_subjectTitle").value = preset.subjectTitle || "";
  document.getElementById("dg_greetingText").value = preset.greetingText || "";
  document.getElementById("dg_targetLabel").value = preset.targetLabel || "";
  document.getElementById("dg_targetText").value = preset.defaultTargetText || "";
  document.getElementById("dg_sealType").value = preset.sealType || "認印";
  document.getElementById("dg_includeIncidental").checked = preset.includeIncidentalClause !== false;

  if (!docGenState.currentCaseInternalId) {
    document.getElementById("dg_caseReference").value = preset.shortName || "";
  }

  renderDocGenPresetButtons();
  renderDocGenDocsList();
  renderDocGenPoaItemsList();
  renderDocGenPreviewSheets();
  showToast(`プリセット「${preset.shortName}」を適用しました`);
}

function renderDocGenPresetButtons() {
  const grid = document.getElementById("dg_presetButtonsGrid");
  if (!grid) return;
  const presets = appData.docPresets || SE.DEFAULT_DOC_PRESETS;

  grid.innerHTML = presets.map(preset => {
    const isSelected = docGenState.selectedPresetId === preset.id;
    const iconCls = preset.icon || "fa-file-signature";
    return `
      <div class="relative group">
        <button type="button" onclick="applyDocGenPreset('${escapeHtml(preset.id)}')"
          class="w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition ${
            isSelected
              ? "bg-emerald-50/90 border-emerald-600 text-emerald-950 shadow-sm ring-1 ring-emerald-600"
              : "bg-slate-50/70 hover:bg-slate-100 border-slate-200 text-slate-700"
          }">
          <div class="p-1.5 rounded-lg shrink-0 mt-0.5 ${isSelected ? "bg-emerald-600 text-white" : "bg-slate-200 text-slate-600"}">
            <i class="fa-solid ${escapeHtml(iconCls)} w-4 h-4 text-center"></i>
          </div>
          <div class="min-w-0 flex-1 pr-5">
            <div class="text-xs font-bold leading-snug truncate">${escapeHtml(preset.shortName)}</div>
            <div class="text-[10px] text-slate-500 truncate mt-0.5">書類${(preset.documents || []).length}点・委任状付</div>
          </div>
        </button>
        <button type="button" onclick="openDocPresetModal('${escapeHtml(preset.id)}')" title="このプリセットを編集"
          class="absolute right-2 top-2 text-slate-400 hover:text-emerald-700 p-1 rounded opacity-80 group-hover:opacity-100">
          <i class="fa-solid fa-gear text-xs"></i>
        </button>
      </div>
    `;
  }).join("");
}

function switchDocGenSubTab(subTab) {
  ["client", "docs", "poa"].forEach(t => {
    const btn = document.getElementById("dgSubTabBtn_" + t);
    const sec = document.getElementById("dgSubSec_" + t);
    if (!btn || !sec) return;
    if (t === subTab) {
      sec.classList.remove("hidden");
      btn.className = "py-3 px-2 text-center border-b-2 border-emerald-600 text-emerald-700 bg-white transition";
    } else {
      sec.classList.add("hidden");
      btn.className = "py-3 px-2 text-center border-b-2 border-transparent text-slate-500 hover:text-slate-800 transition";
    }
  });
}

function switchDocGenOfficeMode(mode) {
  docGenState.officeMode = mode;
  updateDocGenOfficeModeButtons();
  renderDocGenPreviewSheets();
  showToast(mode === "sub" ? "サブ名義（事務所マスタ連動）に切り替えました" : "行政書士事務所マスタ名義に切り替えました");
}

function updateDocGenOfficeModeButtons() {
  const btnScriv = document.getElementById("dg_modeScrivenerBtn");
  const btnSub = document.getElementById("dg_modeSubBtn");
  if (!btnScriv || !btnSub) return;
  if (docGenState.officeMode === "sub") {
    btnSub.className = "px-2.5 py-1 rounded-md font-bold bg-sky-600 text-white transition";
    btnScriv.className = "px-2.5 py-1 rounded-md font-bold text-slate-600 hover:text-slate-900 transition";
  } else {
    btnScriv.className = "px-2.5 py-1 rounded-md font-bold bg-emerald-600 text-white transition";
    btnSub.className = "px-2.5 py-1 rounded-md font-bold text-slate-600 hover:text-slate-900 transition";
  }
}

function getDocGenActiveOfficeProfile() {
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  if (docGenState.officeMode === "sub") {
    return {
      officeName: om.subOfficeName || om.officeName || SE.DEFAULT_OFFICE_MASTER.subOfficeName,
      scrivenerTitle: om.subRepTitle || "行政書士",
      scrivenerName: om.repName || SE.DEFAULT_OFFICE_MASTER.repName,
      zipCode: om.zip || "",
      address: om.address || "",
      tel: om.tel || "",
      fax: om.fax || "",
      email: om.subEmail || om.email || ""
    };
  }
  return {
    officeName: om.officeName || SE.DEFAULT_OFFICE_MASTER.officeName,
    scrivenerTitle: "行政書士",
    scrivenerName: om.repName || SE.DEFAULT_OFFICE_MASTER.repName,
    zipCode: om.zip || "",
    address: om.address || "",
    tel: om.tel || "",
    fax: om.fax || "",
    email: om.email || ""
  };
}

function clearDocGenClientFields() {
  document.getElementById("dg_clientName").value = "";
  document.getElementById("dg_clientZip").value = "";
  document.getElementById("dg_clientAddress").value = "";
  document.getElementById("dg_clientTel").value = "";
  document.getElementById("dg_clientBirthDate").value = "";
  renderDocGenPreviewSheets();
}

function onDocGenFieldInput() {
  renderDocGenPreviewSheets();
}

function renderDocGenDocsList() {
  const container = document.getElementById("dg_docsListContainer");
  if (!container) return;
  const activeCount = docGenState.documents.filter(d => d.required).length;
  const cntEl = document.getElementById("dg_activeDocCount");
  if (cntEl) cntEl.textContent = activeCount;

  container.innerHTML = docGenState.documents.map((doc, idx) => {
    const assigneeBadgeCls = doc.assignee === "client"
      ? "bg-amber-50 text-amber-900 border-amber-300"
      : doc.assignee === "office"
      ? "bg-emerald-50 text-emerald-900 border-emerald-300"
      : "bg-slate-100 text-slate-700 border-slate-300";

    return `
      <div class="p-3 rounded-xl border transition ${doc.required ? "bg-white border-slate-200 shadow-xs" : "bg-slate-50 border-slate-200 opacity-55"}">
        <div class="flex items-start gap-2">
          <input type="checkbox" ${doc.required ? "checked" : ""} onchange="toggleDocGenDocRequired(${idx})" class="mt-1 w-4 h-4 accent-emerald-600 rounded cursor-pointer">
          <div class="flex-1 min-w-0 space-y-2">
            <input type="text" value="${escapeHtml(doc.name)}" oninput="updateDocGenDocField(${idx}, 'name', this.value)"
              class="w-full text-xs font-bold text-slate-800 border-b border-transparent hover:border-slate-300 focus:border-emerald-500 focus:outline-none pb-0.5">
            <div class="grid grid-cols-12 gap-1.5 items-center">
              <div class="col-span-5">
                <select onchange="updateDocGenDocField(${idx}, 'assignee', this.value)" class="w-full text-[11px] font-semibold px-2 py-1 rounded border ${assigneeBadgeCls}">
                  <option value="client" ${doc.assignee === "client" ? "selected" : ""}>【A】お客様ご準備</option>
                  <option value="office" ${doc.assignee === "office" ? "selected" : ""}>【B】当事務所代行</option>
                  <option value="received" ${doc.assignee === "received" ? "selected" : ""}>【B】受領済・確認済</option>
                </select>
              </div>
              <div class="col-span-5">
                <input type="text" value="${escapeHtml(doc.location)}" oninput="updateDocGenDocField(${idx}, 'location', this.value)" placeholder="取得場所" class="w-full text-[11px] px-2 py-1 border border-slate-200 rounded">
              </div>
              <div class="col-span-2 flex items-center gap-0.5">
                <input type="number" min="1" max="20" value="${Number(doc.copies) || 1}" oninput="updateDocGenDocField(${idx}, 'copies', Number(this.value)||1)" class="w-full text-[11px] text-center px-1 py-1 border border-slate-200 rounded">
                <span class="text-[10px] text-slate-500">通</span>
              </div>
            </div>
            <input type="text" value="${escapeHtml(doc.note || "")}" oninput="updateDocGenDocField(${idx}, 'note', this.value)" placeholder="補足・注意事項" class="w-full text-[11px] text-slate-600 bg-slate-50 px-2 py-1 rounded border border-slate-200">
          </div>
          <div class="flex flex-col items-center gap-1">
            <button type="button" onclick="moveDocGenDocItem(${idx}, -1)" class="text-[10px] text-slate-400 hover:text-slate-700 px-1" title="上へ移動">▲</button>
            <button type="button" onclick="moveDocGenDocItem(${idx}, 1)" class="text-[10px] text-slate-400 hover:text-slate-700 px-1" title="下へ移動">▼</button>
            <button type="button" onclick="deleteDocGenDocItem(${idx})" class="text-slate-400 hover:text-rose-600 p-1 mt-1" title="削除"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function toggleDocGenDocRequired(idx) {
  if (!docGenState.documents[idx]) return;
  docGenState.documents[idx].required = !docGenState.documents[idx].required;
  renderDocGenDocsList();
  renderDocGenPreviewSheets();
}

function updateDocGenDocField(idx, field, value) {
  if (!docGenState.documents[idx]) return;
  docGenState.documents[idx][field] = value;
  if (field === "assignee") renderDocGenDocsList();
  renderDocGenPreviewSheets();
}

function moveDocGenDocItem(idx, dir) {
  const target = idx + dir;
  if (target < 0 || target >= docGenState.documents.length) return;
  const temp = docGenState.documents[idx];
  docGenState.documents[idx] = docGenState.documents[target];
  docGenState.documents[target] = temp;
  renderDocGenDocsList();
  renderDocGenPreviewSheets();
}

function deleteDocGenDocItem(idx) {
  docGenState.documents.splice(idx, 1);
  renderDocGenDocsList();
  renderDocGenPreviewSheets();
}

function addDocGenDocumentItem() {
  const nameInp = document.getElementById("dg_newDocName");
  const name = nameInp.value.trim();
  if (!name) {
    showToast("追加する書類名を入力してください", "error");
    return;
  }
  docGenState.documents.push({
    id: "doc_" + Date.now(),
    name,
    assignee: document.getElementById("dg_newDocAssignee").value,
    location: document.getElementById("dg_newDocLocation").value.trim() || "ー",
    copies: Number(document.getElementById("dg_newDocCopies").value) || 1,
    required: true,
    note: document.getElementById("dg_newDocNote").value.trim()
  });
  nameInp.value = "";
  document.getElementById("dg_newDocNote").value = "";
  renderDocGenDocsList();
  renderDocGenPreviewSheets();
  showToast("必要書類リストに追加しました");
}

function renderDocGenPoaItemsList() {
  const container = document.getElementById("dg_poaItemsContainer");
  if (!container) return;
  container.innerHTML = docGenState.poaItems.map((item, idx) => `
    <div class="flex items-start gap-1.5">
      <span class="text-xs font-bold text-slate-500 mt-2 w-5">${idx + 1}.</span>
      <textarea rows="2" oninput="updateDocGenPoaItem(${idx}, this.value)" class="flex-1 text-xs p-2 border border-slate-300 rounded-lg leading-snug bg-white">${escapeHtml(item)}</textarea>
      <button type="button" onclick="deleteDocGenPoaItem(${idx})" class="text-slate-400 hover:text-rose-600 p-1.5 mt-1"><i class="fa-solid fa-trash-can"></i></button>
    </div>
  `).join("");
}

function updateDocGenPoaItem(idx, val) {
  docGenState.poaItems[idx] = val;
  renderDocGenPreviewSheets();
}

function deleteDocGenPoaItem(idx) {
  docGenState.poaItems.splice(idx, 1);
  renderDocGenPoaItemsList();
  renderDocGenPreviewSheets();
}

function addDocGenPoaItem() {
  const inp = document.getElementById("dg_newPoaItemText");
  const text = inp.value.trim();
  if (!text) return;
  docGenState.poaItems.push(text);
  inp.value = "";
  renderDocGenPoaItemsList();
  renderDocGenPreviewSheets();
  showToast("委任事項を追加しました");
}

function setDocGenPreviewTab(tab) {
  docGenState.previewTab = tab;
  ["all", "cover", "checklist", "poa"].forEach(t => {
    const btn = document.getElementById("dgPreviewTab_" + t);
    if (!btn) return;
    btn.className = t === tab
      ? "px-3 py-1.5 rounded-lg text-xs font-bold bg-slate-900 text-white shadow-xs transition"
      : "px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition";
  });
  renderDocGenPreviewSheets();
}

function formatWarekiDate(isoDateStr) {
  if (!isoDateStr) return "令和　　年　　月　　日";
  const parts = isoDateStr.split("-");
  if (parts.length !== 3) return isoDateStr;
  const year = parseInt(parts[0], 10);
  const month = parseInt(parts[1], 10);
  const day = parseInt(parts[2], 10);
  if (year >= 2019) {
    const reiwa = year - 2018;
    return `令和${reiwa === 1 ? "元" : reiwa}年${month}月${day}日`;
  }
  return `${year}年${month}月${day}日`;
}

function buildDocGenSheetsHtml(forPrintModal = false) {
  const office = getDocGenActiveOfficeProfile();
  const clientName = document.getElementById("dg_clientName")?.value || "";
  const honorific = document.getElementById("dg_clientHonorific")?.value || "様";
  const clientZip = document.getElementById("dg_clientZip")?.value || "";
  const clientAddress = document.getElementById("dg_clientAddress")?.value || "";
  const clientTel = document.getElementById("dg_clientTel")?.value || "";
  const clientBirthDate = document.getElementById("dg_clientBirthDate")?.value || "";
  const showBirthDate = document.getElementById("dg_showBirthDate")?.checked !== false;
  const issueDate = document.getElementById("dg_issueDate")?.value || "";
  const caseReference = document.getElementById("dg_caseReference")?.value || "";
  const returnDeadline = document.getElementById("dg_returnDeadline")?.value || "";

  const subjectTitle = document.getElementById("dg_subjectTitle")?.value || "";
  const greetingText = document.getElementById("dg_greetingText")?.value || "";
  const enclosedNotes = document.getElementById("dg_enclosedNotes")?.value || "";

  const targetLabel = document.getElementById("dg_targetLabel")?.value || "対象案件・物件等の表示";
  const targetText = document.getElementById("dg_targetText")?.value || "";
  const sealType = document.getElementById("dg_sealType")?.value || "実印";
  const poaDateMode = document.getElementById("dg_poaDateMode")?.value || "blank_era";
  const poaCopiesCount = Math.max(1, Number(document.getElementById("dg_poaCopiesCount")?.value) || 1);
  const includeIncidental = document.getElementById("dg_includeIncidental")?.checked !== false;

  let sigMode = "auto_print";
  document.querySelectorAll('input[name="dg_sigMode"]').forEach(r => {
    if (r.checked) sigMode = r.value;
  });

  const poaTabCountEl = document.getElementById("dg_poaTabCount");
  if (poaTabCountEl) poaTabCountEl.textContent = poaCopiesCount;

  const printCover = document.getElementById("dg_printCover")?.checked !== false;
  const printChecklist = document.getElementById("dg_printChecklist")?.checked !== false;
  const printPoa = document.getElementById("dg_printPoa")?.checked !== false;

  const activeTab = forPrintModal ? "all" : docGenState.previewTab;

  const activeDocs = (docGenState.documents || []).filter(d => d.required);
  const clientPrepareDocs = activeDocs.filter(d => d.assignee === "client");
  const officePrepareDocs = activeDocs.filter(d => d.assignee === "office");
  const receivedDocs = activeDocs.filter(d => d.assignee === "received");

  let sheetsHtml = "";

  // 帳票①：ご案内状（送付状）
  if ((activeTab === "all" || activeTab === "cover") && printCover) {
    const clientListHtml = clientPrepareDocs.length > 0
      ? `<ul class="space-y-1.5 text-xs">` + clientPrepareDocs.map(doc => `
          <li class="flex items-start justify-between gap-2 border-b border-dotted border-slate-300 pb-1 last:border-none last:pb-0">
            <div class="flex items-start gap-2">
              <span class="font-bold">□</span>
              <div>
                <span class="font-bold">${escapeHtml(doc.name)}</span>
                ${doc.note ? `<span class="text-[11px] text-slate-700 ml-2">（${escapeHtml(doc.note)}）</span>` : ""}
              </div>
            </div>
            <span class="font-bold shrink-0">${Number(doc.copies) || 1} 通</span>
          </li>
        `).join("") + `</ul>`
      : `<p class="text-xs text-slate-600">現在、お客様にてご取得いただく書類はございません。</p>`;

    sheetsHtml += `
      <section class="a4-doc-sheet font-mincho text-slate-900">
        <div class="space-y-5">
          <div class="flex justify-between items-start gap-6 border-b-2 border-slate-900 pb-4">
            <div class="space-y-1 max-w-[55%]">
              ${clientZip ? `<p class="text-xs text-slate-700">〒${escapeHtml(clientZip)}</p>` : ""}
              ${clientAddress ? `<p class="text-xs text-slate-800 leading-snug">${escapeHtml(clientAddress)}</p>` : ""}
              <div class="pt-2">
                <h2 class="text-lg font-bold tracking-wide border-b border-slate-500 pb-1 inline-block min-w-[230px]">
                  ${escapeHtml(clientName || "　　　　　　　　")} <span class="text-sm font-normal">${escapeHtml(honorific)}</span>
                </h2>
              </div>
            </div>

            <div class="text-right space-y-1 text-xs">
              <p class="font-medium text-slate-800 mb-1.5">${escapeHtml(formatWarekiDate(issueDate))}</p>
              <div class="flex items-center justify-end gap-2.5">
                <div class="text-right space-y-0.5">
                  <p class="text-sm font-bold text-slate-900">${escapeHtml(office.officeName)}</p>
                  <p class="font-bold text-slate-900">${escapeHtml(office.scrivenerTitle)}　${escapeHtml(office.scrivenerName)}</p>
                  <p class="text-[11px] text-slate-700">${office.zipCode ? "〒" + escapeHtml(office.zipCode) + " " : ""}${escapeHtml(office.address)}</p>
                  <p class="text-[11px] text-slate-700">TEL: ${escapeHtml(office.tel)}${office.fax ? ` / FAX: ${escapeHtml(office.fax)}` : ""}</p>
                  ${office.email ? `<p class="text-[11px] text-slate-700">MAIL: ${escapeHtml(office.email)}</p>` : ""}
                </div>
                <div class="flex items-center justify-center">${getStampHtml()}</div>
              </div>
            </div>
          </div>

          <div class="text-center py-1.5">
            <div class="inline-block border-y-2 border-slate-900 px-6 py-1.5 text-sm font-bold tracking-wider">
              ${escapeHtml(subjectTitle)}
            </div>
            ${caseReference ? `<p class="text-xs text-slate-700 mt-1.5 font-bold">【対象案件：${escapeHtml(caseReference)}】</p>` : ""}
          </div>

          <div class="text-xs leading-relaxed whitespace-pre-wrap text-slate-900">${escapeHtml(greetingText)}</div>

          <div class="space-y-3.5 pt-1">
            <div class="text-center text-xs font-bold tracking-widest">記</div>

            <div class="border border-slate-800 rounded overflow-hidden">
              <div class="bg-slate-100 px-3.5 py-2 border-b border-slate-800 flex items-center justify-between">
                <span class="text-xs font-bold">1. お客様にご準備・ご返送いただく書類（計 ${clientPrepareDocs.length} 点）</span>
                <span class="text-[10px] text-slate-700">※詳細は別紙「必要書類チェックリスト」をご参照ください</span>
              </div>
              <div class="p-3 bg-white">${clientListHtml}</div>
            </div>

            <div class="grid grid-cols-2 gap-4">
              <div class="border border-slate-700 rounded p-3">
                <div class="text-xs font-bold border-b border-slate-400 pb-1 mb-2">2. ご返送期限の目安</div>
                <p class="text-xs font-bold">${escapeHtml(returnDeadline)}</p>
                <p class="text-[10.5px] text-slate-700 mt-1.5 leading-normal">
                  ※ご不明な点や取得が難しい書類がございましたら、お電話またはメールにてお気軽にご相談ください。
                </p>
              </div>

              <div class="border border-slate-700 rounded p-3">
                <div class="text-xs font-bold border-b border-slate-400 pb-1 mb-2">3. 本状への同封書類</div>
                <div class="text-xs whitespace-pre-wrap leading-relaxed">${escapeHtml(enclosedNotes)}</div>
              </div>
            </div>
          </div>
        </div>

        <div class="border-t border-slate-400 pt-2.5 flex items-center justify-between text-[11px] text-slate-700">
          <div>お問い合わせ先：${escapeHtml(office.officeName)}（担当：${escapeHtml(office.scrivenerName)} ／ TEL: ${escapeHtml(office.tel)}）</div>
          <div class="font-bold">以上</div>
        </div>
      </section>
    `;
  }

  // 帳票②：必要書類チェックリスト
  if ((activeTab === "all" || activeTab === "checklist") && printChecklist) {
    const clientRowsHtml = clientPrepareDocs.length > 0
      ? clientPrepareDocs.map(doc => `
          <tr>
            <td class="border border-slate-500 py-2 px-1.5 text-center text-base font-bold">□</td>
            <td class="border border-slate-500 py-2 px-2 font-bold leading-snug">${escapeHtml(doc.name)}</td>
            <td class="border border-slate-500 py-2 px-2 text-[11px]">${escapeHtml(doc.location)}</td>
            <td class="border border-slate-500 py-2 px-1.5 text-center font-bold">${Number(doc.copies) || 1}通</td>
            <td class="border border-slate-500 py-2 px-2 text-[11px] leading-snug">${escapeHtml(doc.note || "ー")}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="5" class="py-3 text-center text-slate-600">お客様にご準備いただく書類はございません。</td></tr>`;

    const officeAndReceived = [...officePrepareDocs, ...receivedDocs];
    const officeRowsHtml = officeAndReceived.length > 0
      ? officeAndReceived.map(doc => `
          <tr>
            <td class="border border-slate-500 py-1.5 px-1.5 text-center text-[10.5px] font-bold">${doc.assignee === "received" ? "受領済" : "当所代行"}</td>
            <td class="border border-slate-500 py-1.5 px-2 font-semibold">${escapeHtml(doc.name)}</td>
            <td class="border border-slate-500 py-1.5 px-2 text-[11px]">${escapeHtml(doc.location)}</td>
            <td class="border border-slate-500 py-1.5 px-1.5 text-center">${Number(doc.copies) || 1}通</td>
            <td class="border border-slate-500 py-1.5 px-2 text-[11px]">${escapeHtml(doc.note || "ー")}</td>
          </tr>
        `).join("")
      : `<tr><td colspan="5" class="py-3 text-center text-slate-500">該当項目なし</td></tr>`;

    sheetsHtml += `
      <section class="a4-doc-sheet font-mincho text-slate-900">
        <div class="space-y-4">
          <div class="border-b-2 border-slate-900 pb-2.5 flex items-end justify-between">
            <div>
              <span class="text-[10px] font-sans font-bold text-slate-500 tracking-wider uppercase">REQUIRED DOCUMENTS CHECKLIST</span>
              <h2 class="text-xl font-bold mt-0.5">必要書類のご案内・チェックリスト</h2>
            </div>
            <div class="text-right text-xs">
              <p class="font-bold">ご依頼者：${escapeHtml(clientName || "　　　　　　")} ${escapeHtml(honorific)}</p>
              <p class="text-[11px] text-slate-700">作成日：${escapeHtml(formatWarekiDate(issueDate))}</p>
            </div>
          </div>

          <div class="bg-slate-100 border border-slate-400 rounded px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div><span class="font-bold">対象業務：</span><span class="font-bold">${escapeHtml(caseReference)}</span></div>
            <div><span class="font-bold">ご返送目安：</span><span>${escapeHtml(returnDeadline)}</span></div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between bg-slate-900 text-white px-3 py-1.5 rounded-t">
              <h3 class="text-xs font-bold">【A】お客様にご準備・ご返送いただく書類（${clientPrepareDocs.length}項目）</h3>
              <span class="text-[10.5px] text-slate-200">ご準備できましたら左端の「□」にチェックを入れてください</span>
            </div>
            <table class="w-full border-collapse border border-slate-500 text-xs">
              <thead>
                <tr class="bg-slate-100">
                  <th class="border border-slate-500 py-1.5 px-1.5 w-10 text-center">確認</th>
                  <th class="border border-slate-500 py-1.5 px-2 text-left">必要書類名</th>
                  <th class="border border-slate-500 py-1.5 px-2 text-left w-36">取得場所・保管先</th>
                  <th class="border border-slate-500 py-1.5 px-1.5 w-12 text-center">通数</th>
                  <th class="border border-slate-500 py-1.5 px-2 text-left w-52">ご注意事項・備考</th>
                </tr>
              </thead>
              <tbody>${clientRowsHtml}</tbody>
            </table>
          </div>

          <div class="space-y-1.5 pt-2">
            <div class="flex items-center justify-between bg-slate-200 text-slate-900 px-3 py-1.5 rounded-t border border-b-0 border-slate-500">
              <h3 class="text-xs font-bold">【B】当事務所にて取得代行・作成する書類（${officeAndReceived.length}項目）</h3>
              <span class="text-[10.5px] text-slate-700">※下記書類は当事務所にて手配いたしますので、お客様でのご手配は不要です</span>
            </div>
            <table class="w-full border-collapse border border-slate-500 text-xs">
              <thead>
                <tr class="bg-slate-50">
                  <th class="border border-slate-500 py-1.5 px-1.5 w-20 text-center">区分</th>
                  <th class="border border-slate-500 py-1.5 px-2 text-left">書類名・作成帳票名</th>
                  <th class="border border-slate-500 py-1.5 px-2 text-left w-36">取得・提出先</th>
                  <th class="border border-slate-500 py-1.5 px-1.5 w-12 text-center">通数</th>
                  <th class="border border-slate-500 py-1.5 px-2 text-left w-52">備考</th>
                </tr>
              </thead>
              <tbody>${officeRowsHtml}</tbody>
            </table>
          </div>
        </div>

        <div class="border-t-2 border-slate-900 pt-2.5 flex items-center justify-between text-xs">
          <div>
            <p class="font-bold">【ご返送・お問い合わせ先】 ${escapeHtml(office.officeName)}（${escapeHtml(office.scrivenerTitle)} ${escapeHtml(office.scrivenerName)}）</p>
            <p class="text-[11px] text-slate-700 mt-0.5">${office.zipCode ? "〒" + escapeHtml(office.zipCode) + " " : ""}${escapeHtml(office.address)} ／ TEL: ${escapeHtml(office.tel)}${office.fax ? ` ／ FAX: ${escapeHtml(office.fax)}` : ""}</p>
          </div>
          <div class="text-[11px] border border-slate-500 px-2.5 py-0.5 rounded">お客様控え・返送確認用</div>
        </div>
      </section>
    `;
  }

  // 帳票③：委任状
  if ((activeTab === "all" || activeTab === "poa") && printPoa) {
    const poaItemsListHtml = (docGenState.poaItems || []).map((item, idx) => `
      <li class="flex items-start gap-2">
        <span class="font-bold shrink-0">${idx + 1}.</span>
        <span>${escapeHtml(item)}</span>
      </li>
    `).join("") + (includeIncidental ? `
      <li class="flex items-start gap-2">
        <span class="font-bold shrink-0">${(docGenState.poaItems || []).length + 1}.</span>
        <span>上記各号に附帯関連する一切の諸手続きおよび書類の作成・提出・訂正・受領に関する件</span>
      </li>
    ` : "");

    for (let pageIdx = 0; pageIdx < poaCopiesCount; pageIdx++) {
      const addrContent = sigMode === "auto_print"
        ? `<span class="font-medium">${clientZip ? `〒${escapeHtml(clientZip)} ` : ""}${escapeHtml(clientAddress)}</span>`
        : sigMode === "pencil_guide"
        ? `<span class="text-slate-300 select-none">${clientZip ? `〒${escapeHtml(clientZip)} ` : ""}${escapeHtml(clientAddress)}</span>`
        : "";

      const nameContent = sigMode === "auto_print"
        ? `<span class="text-base font-bold tracking-wide">${escapeHtml(clientName)}</span>`
        : sigMode === "pencil_guide"
        ? `<span class="text-base font-bold text-slate-300 tracking-wide select-none">${escapeHtml(clientName)}（自署なぞり書き見本）</span>`
        : "";

      const birthContent = sigMode === "auto_print"
        ? `<span>${escapeHtml(clientBirthDate)}</span>`
        : sigMode === "pencil_guide"
        ? `<span class="text-slate-300 select-none">${escapeHtml(clientBirthDate || "昭和・平成　年　月　日")}</span>`
        : "";

      const telContent = sigMode === "auto_print"
        ? `<span>${escapeHtml(clientTel)}</span>`
        : sigMode === "pencil_guide"
        ? `<span class="text-slate-300 select-none">${escapeHtml(clientTel)}</span>`
        : "";

      sheetsHtml += `
        <section class="a4-doc-sheet font-mincho text-slate-900">
          <div class="space-y-4">
            <div class="text-center pb-2 border-b-2 border-slate-900 relative">
              <h2 class="text-2xl font-bold tracking-[0.5em]">委　任　状</h2>
              ${poaCopiesCount > 1 ? `<span class="no-print absolute right-0 top-1 text-[11px] font-sans bg-slate-100 text-slate-700 px-2 py-0.5 rounded border border-slate-300">${pageIdx + 1} / ${poaCopiesCount} 枚目</span>` : ""}
            </div>

            <div class="border-2 border-slate-900 rounded p-3.5 bg-slate-50/30">
              <div class="text-xs font-bold mb-1.5">【受任者（代理人）】</div>
              <div class="grid grid-cols-12 gap-y-1 text-xs">
                <div class="col-span-2 font-bold">所 在 地</div>
                <div class="col-span-10">${office.zipCode ? "〒" + escapeHtml(office.zipCode) + "　" : ""}${escapeHtml(office.address)}</div>
                <div class="col-span-2 font-bold">事 務 所</div>
                <div class="col-span-10">${escapeHtml(office.officeName)}</div>
                <div class="col-span-2 font-bold">職 ・ 氏名</div>
                <div class="col-span-6 font-bold text-sm">${escapeHtml(office.scrivenerTitle)}　${escapeHtml(office.scrivenerName)}</div>
                <div class="col-span-4 text-right text-[11px]">TEL: ${escapeHtml(office.tel)}</div>
              </div>
            </div>

            <p class="text-xs font-medium leading-relaxed">私は、上記の者を代理人と定め、下記の事項に関する権限を委任いたします。</p>

            <div class="space-y-2">
              <div class="text-center text-xs font-bold tracking-widest">記</div>
              <ol class="space-y-1.5 text-xs leading-relaxed pl-1">${poaItemsListHtml}</ol>
            </div>

            <div class="border border-slate-700 rounded overflow-hidden">
              <div class="bg-slate-100 px-3 py-1.5 border-b border-slate-700 text-xs font-bold">【${escapeHtml(targetLabel)}】</div>
              <div class="p-3 min-h-[75px] text-xs whitespace-pre-wrap leading-relaxed">${escapeHtml(targetText)}</div>
            </div>
          </div>

          <div class="space-y-3.5 pt-3 border-t border-slate-400">
            <div class="flex justify-between items-center text-xs">
              <span>上記の通り相違なく委任いたしました。</span>
              <span class="font-bold">以上</span>
            </div>

            <div class="text-xs font-medium pl-1">
              【委任日】　${poaDateMode === "specified" ? escapeHtml(formatWarekiDate(issueDate)) : "令和　　　年　　　月　　　日"}
            </div>

            <div class="border-2 border-slate-900 rounded p-4 relative">
              <div class="text-xs font-bold mb-3">【委任者（ご依頼者様ご記入・ご押印欄）】</div>

              <div class="grid grid-cols-12 gap-y-3.5 items-center text-xs pr-24">
                <div class="col-span-2 font-bold">住　　所</div>
                <div class="col-span-10 border-b border-slate-500 pb-1 min-h-[22px]">${addrContent}</div>

                <div class="col-span-2 font-bold">氏　　名</div>
                <div class="col-span-10 border-b border-slate-500 pb-1 min-h-[28px] flex items-end">${nameContent}</div>

                ${showBirthDate ? `
                  <div class="col-span-2 font-bold">生年月日</div>
                  <div class="col-span-4 border-b border-slate-500 pb-1 min-h-[20px]">${birthContent}</div>
                ` : ""}

                <div class="col-span-2 font-bold ${showBirthDate ? "pl-2" : ""}">電話番号</div>
                <div class="${showBirthDate ? "col-span-4" : "col-span-10"} border-b border-slate-500 pb-1 min-h-[20px]">${telContent}</div>
              </div>

              ${sealType !== "署名のみ" ? `
                <div class="absolute right-6 top-1/2 -translate-y-1/2 flex flex-col items-center">
                  <div class="w-16 h-16 rounded-full border-2 border-dashed border-rose-400 flex flex-col items-center justify-center text-rose-500">
                    <span class="text-xs font-bold">${escapeHtml(sealType)}</span>
                    <span class="text-[9px]">ご押印箇所</span>
                  </div>
                </div>
              ` : ""}
            </div>

            <div class="text-[10px] text-slate-600 flex justify-between">
              <span>※ご署名（または記名）のうえ、鮮明にご押印ください。</span>
              <span>取扱：${escapeHtml(office.officeName)}（${escapeHtml(office.scrivenerTitle)} ${escapeHtml(office.scrivenerName)}）</span>
            </div>
          </div>
        </section>
      `;
    }
  }

  return sheetsHtml || `<div class="py-16 text-center text-slate-400">表示・印刷対象の帳票にチェックを入れてください。</div>`;
}

function renderDocGenPreviewSheets() {
  const container = document.getElementById("dg_previewSheetsContainer");
  if (!container) return;
  container.innerHTML = buildDocGenSheetsHtml(false);
}

function openDocGenPrintPreview() {
  const clientName = document.getElementById("dg_clientName")?.value || "お客様";
  const caseRef = document.getElementById("dg_caseReference")?.value || "必要書類・委任状一式";
  document.getElementById("previewDocBadge").textContent = `必要書類・ご案内状・委任状プレビュー（${clientName}_${caseRef}）`;
  document.getElementById("printArea").innerHTML = buildDocGenSheetsHtml(true);
  const modal = document.getElementById("printModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function getCurrentDocGenConfigObject() {
  let sigMode = "auto_print";
  document.querySelectorAll('input[name="dg_sigMode"]').forEach(r => {
    if (r.checked) sigMode = r.value;
  });
  return {
    selectedPresetId: docGenState.selectedPresetId,
    officeMode: docGenState.officeMode,
    clientName: document.getElementById("dg_clientName").value,
    clientHonorific: document.getElementById("dg_clientHonorific").value,
    clientZip: document.getElementById("dg_clientZip").value,
    clientAddress: document.getElementById("dg_clientAddress").value,
    clientTel: document.getElementById("dg_clientTel").value,
    clientBirthDate: document.getElementById("dg_clientBirthDate").value,
    showBirthDate: document.getElementById("dg_showBirthDate").checked,
    issueDate: document.getElementById("dg_issueDate").value,
    caseReference: document.getElementById("dg_caseReference").value,
    returnDeadline: document.getElementById("dg_returnDeadline").value,
    subjectTitle: document.getElementById("dg_subjectTitle").value,
    greetingText: document.getElementById("dg_greetingText").value,
    enclosedNotes: document.getElementById("dg_enclosedNotes").value,
    targetLabel: document.getElementById("dg_targetLabel").value,
    targetText: document.getElementById("dg_targetText").value,
    sealType: document.getElementById("dg_sealType").value,
    poaDateMode: document.getElementById("dg_poaDateMode").value,
    poaCopiesCount: Number(document.getElementById("dg_poaCopiesCount").value) || 1,
    includeIncidental: document.getElementById("dg_includeIncidental").checked,
    sigMode,
    documents: JSON.parse(JSON.stringify(docGenState.documents)),
    poaItems: JSON.parse(JSON.stringify(docGenState.poaItems)),
    updatedAt: new Date().toISOString()
  };
}

async function saveDocGenToCurrentCase() {
  const caseId = docGenState.currentCaseInternalId;
  if (!caseId) {
    showToast("上部のプルダウンから保存先の「事件簿の案件」を選択してください", "error");
    return;
  }
  const targetCase = appData.cases.find(c => c.internalId === caseId);
  if (!targetCase) return;

  const updated = Object.assign({}, targetCase, { docConfig: getCurrentDocGenConfigObject() });
  await appendAndApplyEvent("CASE_UPSERT", updated.internalId, updated, "必要書類・委任状設定保存");
  populateDocGenCaseSelector();
  renderCases();
  const badge = document.getElementById("dg_linkedStatusBadge");
  if (badge) badge.innerHTML = `<span class="text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-full"><i class="fa-solid fa-check-circle"></i> 受託番号 ${escapeHtml(targetCase.caseNumber)} に書類・委任状設定を保存済</span>`;
  showToast(`受託番号 ${targetCase.caseNumber}（${targetCase.subject}）に必要書類・委任状設定を保存しました`);
}

async function saveCurrentDocGenAsPreset() {
  const presets = appData.docPresets || SE.DEFAULT_DOC_PRESETS;
  const currentPreset = presets.find(p => p.id === docGenState.selectedPresetId);
  const overwrite = currentPreset
    ? await openCustomConfirm(
        `現在選択中のプリセット「${currentPreset.shortName}」に現在の書類リスト・委任事項・案内文を上書き保存しますか？\n・「OK」＝「${currentPreset.shortName}」を上書き更新\n・「キャンセル」＝ 新しいプリセットとして追加登録`,
        "プリセットの保存方法を選択"
      )
    : false;

  if (overwrite && currentPreset) {
    const updated = Object.assign({}, currentPreset, {
      subjectTitle: document.getElementById("dg_subjectTitle").value.trim(),
      greetingText: document.getElementById("dg_greetingText").value,
      targetLabel: document.getElementById("dg_targetLabel").value.trim(),
      defaultTargetText: document.getElementById("dg_targetText").value,
      sealType: document.getElementById("dg_sealType").value,
      includeIncidentalClause: document.getElementById("dg_includeIncidental").checked,
      documents: JSON.parse(JSON.stringify(docGenState.documents)),
      poaItems: JSON.parse(JSON.stringify(docGenState.poaItems))
    });
    await appendAndApplyEvent("DOC_PRESET_UPSERT", updated.id, updated, "書類プリセット上書き");
    renderDocGenPresetButtons();
    renderDocPresetCards();
    showToast(`プリセット「${updated.shortName}」を上書き保存しました`);
  } else {
    const defaultName = document.getElementById("dg_caseReference").value.trim() || "カスタム業務プリセット";
    const shortName = await openCustomPrompt("新規プリセットの「ボタン表示名（短縮名）」を入力してください：", defaultName, "新規プリセット作成");
    if (!shortName) return;
    const newPreset = {
      id: SE.generateEntityId("preset", deviceId),
      name: shortName,
      shortName: shortName,
      icon: "fa-file-signature",
      subjectTitle: document.getElementById("dg_subjectTitle").value.trim(),
      greetingText: document.getElementById("dg_greetingText").value,
      targetLabel: document.getElementById("dg_targetLabel").value.trim(),
      defaultTargetText: document.getElementById("dg_targetText").value,
      sealType: document.getElementById("dg_sealType").value,
      includeIncidentalClause: document.getElementById("dg_includeIncidental").checked,
      documents: JSON.parse(JSON.stringify(docGenState.documents)),
      poaItems: JSON.parse(JSON.stringify(docGenState.poaItems))
    };
    docGenState.selectedPresetId = newPreset.id;
    await appendAndApplyEvent("DOC_PRESET_UPSERT", newPreset.id, newPreset, "書類プリセット新規作成");
    renderDocGenPresetButtons();
    renderDocPresetCards();
    showToast(`新規プリセット「${newPreset.shortName}」を作成しました`);
  }
}

// ==================== 書類・委任状プリセット管理タブ ====================
function renderDocPresetCards() {
  const container = document.getElementById("docPresetsGridContainer");
  if (!container) return;
  const presets = appData.docPresets || [];

  if (presets.length === 0) {
    container.innerHTML = `<div class="col-span-3 py-10 text-center text-slate-400">プリセットがありません。「新規プリセットを作成」または「初期状態に戻す」をクリックしてください。</div>`;
    return;
  }

  container.innerHTML = presets.map((p, idx) => {
    const docs = p.documents || [];
    const clientCnt = docs.filter(d => d.assignee === "client").length;
    const officeCnt = docs.filter(d => d.assignee !== "client").length;
    const docPreviewHtml = docs.slice(0, 4).map(d =>
      `<div class="text-xs text-slate-600 truncate">・<span class="font-semibold text-[10px] ${d.assignee === "client" ? "text-amber-700" : "text-emerald-700"}">[${d.assignee === "client" ? "顧客" : "当所"}]</span> ${escapeHtml(d.name)}</div>`
    ).join("") + (docs.length > 4 ? `<div class="text-[11px] text-slate-400">...他 ${docs.length - 4} 点</div>` : "");

    return `
      <div class="bg-slate-50 rounded-xl border border-slate-200 p-4 flex flex-col justify-between hover:border-emerald-400 transition shadow-sm">
        <div>
          <div class="flex justify-between items-start gap-2 border-b border-slate-200 pb-2.5 mb-2.5">
            <div class="flex items-start gap-2.5">
              <div class="w-9 h-9 rounded-lg bg-emerald-600 text-white flex items-center justify-center shrink-0 mt-0.5">
                <i class="fa-solid ${escapeHtml(p.icon || "fa-file-signature")}"></i>
              </div>
              <div>
                <span class="inline-block bg-emerald-100 text-emerald-900 text-[11px] font-bold px-2 py-0.5 rounded mb-0.5">プリセット #${idx + 1}</span>
                <h4 class="font-bold text-slate-900 text-sm">${escapeHtml(p.shortName)}</h4>
                <p class="text-[11px] text-slate-500">${escapeHtml(p.name)}</p>
              </div>
            </div>
            <div class="flex gap-1 shrink-0">
              <button type="button" onclick="openDocPresetModal('${escapeHtml(p.id)}')" class="text-emerald-700 hover:bg-emerald-100 p-1.5 rounded text-xs" title="プリセットを編集">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button type="button" onclick="deleteDocPreset('${escapeHtml(p.id)}')" class="text-rose-600 hover:bg-rose-50 p-1.5 rounded text-xs" title="削除">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          </div>

          <div class="space-y-2 mb-3">
            <div class="text-xs text-slate-700 bg-white p-2 rounded border border-slate-200/80">
              <div class="font-bold text-[11px] text-slate-500 mb-0.5">送付状件名：</div>
              <div class="font-semibold truncate">${escapeHtml(p.subjectTitle)}</div>
            </div>
            <div>
              <div class="text-[11px] font-bold text-emerald-900 mb-1">
                必要書類（計 ${docs.length} 点：顧客準備 ${clientCnt} / 当所代行 ${officeCnt}）
              </div>
              <div class="space-y-0.5">${docPreviewHtml}</div>
            </div>
            <div class="text-[11px] text-slate-500">
              委任事項：${(p.poaItems || []).length} 項目 ｜ 押印枠：${escapeHtml(p.sealType || "認印")}
            </div>
          </div>
        </div>

        <div class="pt-2.5 border-t border-slate-200/80 flex justify-between items-center gap-2">
          <button type="button" onclick="openDocPresetModal('${escapeHtml(p.id)}')" class="text-xs text-slate-700 hover:text-emerald-700 font-semibold flex items-center gap-1">
            <i class="fa-solid fa-sliders"></i> 内容をカスタマイズ
          </button>
          <button type="button" onclick="switchTab('docgen'); applyDocGenPreset('${escapeHtml(p.id)}');" class="text-xs bg-emerald-600 hover:bg-emerald-500 text-white font-bold px-3 py-1.5 rounded-lg transition">
            このプリセットで書類作成
          </button>
        </div>
      </div>
    `;
  }).join("");
}

function addDpModalDocRow(doc = { assignee: "client", name: "", location: "市区町村役場", copies: 1, note: "", required: true }) {
  const container = document.getElementById("dp_docsRowsContainer");
  const div = document.createElement("div");
  div.className = "grid grid-cols-12 gap-1.5 items-center dp-doc-row bg-white p-1.5 rounded border border-emerald-200/80";
  div.innerHTML = `
    <select class="col-span-2 border border-slate-300 rounded px-1.5 py-1 text-xs dp-doc-assignee">
      <option value="client" ${doc.assignee === "client" ? "selected" : ""}>顧客準備</option>
      <option value="office" ${doc.assignee === "office" ? "selected" : ""}>当所代行</option>
      <option value="received" ${doc.assignee === "received" ? "selected" : ""}>受領済</option>
    </select>
    <input type="text" value="${escapeHtml(doc.name || "")}" placeholder="必要書類名" class="col-span-4 border border-slate-300 rounded px-2 py-1 text-xs dp-doc-name">
    <input type="text" value="${escapeHtml(doc.location || "")}" placeholder="取得・保管場所" class="col-span-2 border border-slate-300 rounded px-2 py-1 text-xs dp-doc-location">
    <input type="number" min="1" value="${Number(doc.copies) || 1}" placeholder="通数" class="col-span-1 border border-slate-300 rounded px-1 py-1 text-xs text-center dp-doc-copies">
    <input type="text" value="${escapeHtml(doc.note || "")}" placeholder="注意事項・備考" class="col-span-2 border border-slate-300 rounded px-2 py-1 text-xs dp-doc-note">
    <button type="button" onclick="this.parentElement.remove()" class="col-span-1 text-slate-400 hover:text-rose-600 text-center"><i class="fa-solid fa-trash-can"></i></button>
  `;
  container.appendChild(div);
}

function addDpModalPoaRow(text = "") {
  const container = document.getElementById("dp_poaRowsContainer");
  const div = document.createElement("div");
  div.className = "grid grid-cols-12 gap-1.5 items-center dp-poa-row";
  div.innerHTML = `
    <input type="text" value="${escapeHtml(text)}" placeholder="委任事項の内容（例：○○に関する交付請求および受領に関する一切の件）" class="col-span-11 border border-slate-300 rounded px-2.5 py-1.5 text-xs bg-white dp-poa-text">
    <button type="button" onclick="this.parentElement.remove()" class="col-span-1 text-slate-400 hover:text-rose-600 text-center"><i class="fa-solid fa-trash-can"></i></button>
  `;
  container.appendChild(div);
}

function openDocPresetModal(presetId = null) {
  const modal = document.getElementById("docPresetModal");
  document.getElementById("dp_docsRowsContainer").innerHTML = "";
  document.getElementById("dp_poaRowsContainer").innerHTML = "";

  if (presetId) {
    const p = (appData.docPresets || []).find(x => x.id === presetId);
    if (!p) return;
    document.getElementById("dpModalTitle").innerHTML = `<i class="fa-solid fa-sliders text-emerald-400"></i> プリセットの編集（${escapeHtml(p.shortName)}）`;
    document.getElementById("dp_id").value = p.id;
    document.getElementById("dp_name").value = p.name || "";
    document.getElementById("dp_shortName").value = p.shortName || "";
    document.getElementById("dp_icon").value = p.icon || "fa-file-signature";
    document.getElementById("dp_sealType").value = p.sealType || "認印";
    document.getElementById("dp_subjectTitle").value = p.subjectTitle || "";
    document.getElementById("dp_greetingText").value = p.greetingText || "";
    document.getElementById("dp_targetLabel").value = p.targetLabel || "";
    document.getElementById("dp_defaultTargetText").value = p.defaultTargetText || "";

    (p.documents && p.documents.length > 0 ? p.documents : [{ assignee: "client", name: "", location: "", copies: 1, note: "" }]).forEach(d => addDpModalDocRow(d));
    (p.poaItems && p.poaItems.length > 0 ? p.poaItems : [""]).forEach(item => addDpModalPoaRow(item));
  } else {
    document.getElementById("dpModalTitle").innerHTML = `<i class="fa-solid fa-plus text-emerald-400"></i> 新規書類・委任状プリセットの作成`;
    document.getElementById("docPresetForm").reset();
    document.getElementById("dp_id").value = "";
    document.getElementById("dp_icon").value = "fa-file-signature";
    document.getElementById("dp_sealType").value = "認印";
    document.getElementById("dp_subjectTitle").value = "各種許認可・手続きに関する必要書類のご案内と委任状ご返送のお願い";
    document.getElementById("dp_greetingText").value = "拝啓　時下ますますご清祥のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。\nさて、ご依頼いただきました手続きを進めるにあたり、下記の通り必要書類のご案内と委任状をお送りいたします。\nご多忙中恐れ入りますが、ご確認のうえご返送くださいますようお願い申し上げます。";
    document.getElementById("dp_targetLabel").value = "対象案件・申請内容の表示";
    document.getElementById("dp_defaultTargetText").value = "【申請・手続き内容】\n【対象物件・営業所等】";
    addDpModalDocRow({ assignee: "client", name: "委任状（同封の用紙）", location: "同封書類", copies: 1, note: "ご署名・ご押印ください" });
    addDpModalDocRow({ assignee: "office", name: "申請書・添付書類一式の作成および提出代行", location: "当事務所にて作成", copies: 1, note: "" });
    addDpModalPoaRow("各種許認可申請・届出書類の作成、提出、補正ならびに結果通知書等の受領に関する一切の件");
  }

  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeDocPresetModal() {
  const modal = document.getElementById("docPresetModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function saveDocPresetModal(e) {
  e.preventDefault();
  const id = document.getElementById("dp_id").value;

  const documents = [];
  document.querySelectorAll("#dp_docsRowsContainer .dp-doc-row").forEach((row, idx) => {
    const name = row.querySelector(".dp-doc-name").value.trim();
    if (!name) return;
    documents.push({
      id: "d_" + Date.now() + "_" + idx,
      assignee: row.querySelector(".dp-doc-assignee").value,
      name,
      location: row.querySelector(".dp-doc-location").value.trim() || "ー",
      copies: Number(row.querySelector(".dp-doc-copies").value) || 1,
      required: true,
      note: row.querySelector(".dp-doc-note").value.trim()
    });
  });

  const poaItems = [];
  document.querySelectorAll("#dp_poaRowsContainer .dp-poa-row").forEach(row => {
    const text = row.querySelector(".dp-poa-text").value.trim();
    if (text) poaItems.push(text);
  });

  const presetObj = {
    id: id || SE.generateEntityId("preset", deviceId),
    name: document.getElementById("dp_name").value.trim(),
    shortName: document.getElementById("dp_shortName").value.trim(),
    icon: document.getElementById("dp_icon").value,
    sealType: document.getElementById("dp_sealType").value,
    subjectTitle: document.getElementById("dp_subjectTitle").value.trim(),
    greetingText: document.getElementById("dp_greetingText").value,
    targetLabel: document.getElementById("dp_targetLabel").value.trim(),
    defaultTargetText: document.getElementById("dp_defaultTargetText").value,
    includeIncidentalClause: true,
    documents,
    poaItems
  };

  await appendAndApplyEvent("DOC_PRESET_UPSERT", presetObj.id, presetObj, id ? "書類プリセット更新" : "書類プリセット登録");
  renderDocPresetCards();
  renderDocGenPresetButtons();
  if (docGenState.selectedPresetId === presetObj.id) {
    applyDocGenPreset(presetObj.id);
  }
  closeDocPresetModal();
  showToast(`プリセット「${presetObj.shortName}」を保存しました`);
}

async function deleteDocPreset(presetId) {
  const ok = await openCustomConfirm("この書類・委任状プリセットを削除しますか？");
  if (!ok) return;
  await appendAndApplyEvent("DOC_PRESET_DELETE", presetId, { id: presetId }, "書類プリセット削除");
  renderDocPresetCards();
  renderDocGenPresetButtons();
  showToast("プリセットを削除しました");
}

async function resetDocPresetsToDefault() {
  const ok = await openCustomConfirm("6つの標準プリセット（相続・自動車・入管・古物・不動産・営業許認可）を初期状態に戻しますか？");
  if (!ok) return;
  await appendAndApplyEvent("DOC_PRESETS_RESET", "", {}, "書類プリセット初期化");
  renderDocPresetCards();
  renderDocGenPresetButtons();
  if (appData.docPresets && appData.docPresets[0]) {
    applyDocGenPreset(appData.docPresets[0].id);
  }
  showToast("6つのプリセットを初期状態に戻しました");
}

// ==================== 職務上請求書No フォーマットヘルパー ====================
function cleanShokumuDigits(str) {
  if (!str) return "";
  return String(str).replace(/^[Nn][Oo]\.?\s*/, "").trim();
}

function formatShokumuNo(fromVal, toVal) {
  const f = cleanShokumuDigits(fromVal);
  const t = cleanShokumuDigits(toVal);
  if (!f && !t) return "";
  if (f && t && f !== t) return `No.${f} ～ No.${t}`;
  return `No.${f || t}`;
}

// ==================== 期間フィルター ====================
function extractYearMonth(caseItem) {
  if (caseItem.acceptDate && caseItem.acceptDate.includes("-")) {
    const parts = caseItem.acceptDate.split("-");
    return { year: parts[0], month: parts[1] };
  }
  const cn = String(caseItem.caseNumber || "");
  if (cn.length >= 6 && /^\d+$/.test(cn.slice(0, 6))) {
    return { year: "20" + cn.slice(0, 2), month: cn.slice(2, 4) };
  }
  return { year: "", month: "" };
}

function populateYearOptions() {
  const select = document.getElementById("filterYear");
  if (!select) return;
  const currentVal = select.value;
  const years = new Set(["2025", "2026", "2027"]);
  appData.cases.forEach(c => {
    const ym = extractYearMonth(c);
    if (ym.year) years.add(ym.year);
  });
  const sortedYears = Array.from(years).sort((a, b) => b.localeCompare(a));
  select.innerHTML = `<option value="">すべての年度</option>` +
    sortedYears.map(y => `<option value="${y}">${y}年</option>`).join("");
  select.value = currentVal;
}

function matchesPeriodFilter(caseItem) {
  const yFilter = document.getElementById("filterYear")?.value || "";
  const mFilter = document.getElementById("filterMonth")?.value || "";
  if (!yFilter && !mFilter) return true;
  const ym = extractYearMonth(caseItem);
  if (yFilter && ym.year !== yFilter) return false;
  if (mFilter && ym.month !== mFilter) return false;
  return true;
}

function onPeriodFilterChange() {
  renderCases();
  updateDashboard();
}

function resetPeriodFilter() {
  document.getElementById("filterYear").value = "";
  document.getElementById("filterMonth").value = "";
  onPeriodFilterChange();
}

// ==================== 報酬・実費 動的入力行 ====================
function renderRewardInputs(rewardsList) {
  const container = document.getElementById("rewardInputsContainer");
  const items = (rewardsList && rewardsList.length > 0) ? rewardsList : [{ name: "", amount: "" }];
  container.innerHTML = "";
  items.forEach(item => addRewardRow(item.name, item.amount, false));
  renumberRows("rewardInputsContainer", "reward-row-index");
}

function addRewardRow(name = "", amount = "", shouldRecalc = true) {
  const container = document.getElementById("rewardInputsContainer");
  const row = document.createElement("div");
  row.className = "grid grid-cols-12 gap-1.5 items-center reward-input-row";
  row.innerHTML = `
    <span class="col-span-1 text-xs font-bold text-slate-500 text-center reward-row-index"></span>
    <input type="text" value="${escapeHtml(name)}" placeholder="報酬項目（例: 書類作成・申請代行）" class="col-span-6 border border-slate-300 rounded px-2 py-1.5 text-xs bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none reward-name-input">
    <input type="number" value="${amount !== "" && amount !== null && amount !== undefined ? amount : ""}" oninput="recalcTotals()" placeholder="金額(税抜)" class="col-span-4 border border-slate-300 rounded px-2 py-1.5 text-xs text-right bg-white font-mono focus:ring-1 focus:ring-sky-600 focus:outline-none reward-amt-input">
    <button type="button" onclick="removeDynamicRow(this, 'rewardInputsContainer', 'reward-row-index')" class="col-span-1 text-slate-400 hover:text-rose-600 text-center py-1" title="この行を削除">
      <i class="fa-solid fa-trash-can text-xs"></i>
    </button>
  `;
  container.appendChild(row);
  renumberRows("rewardInputsContainer", "reward-row-index");
  if (shouldRecalc) recalcTotals();
}

function renderExpenseInputs(expensesList) {
  const container = document.getElementById("expenseInputsContainer");
  const items = (expensesList && expensesList.length > 0) ? expensesList : [{ name: "", amount: "" }];
  container.innerHTML = "";
  items.forEach(item => addExpenseRow(item.name, item.amount, false));
  renumberRows("expenseInputsContainer", "expense-row-index");
}

function addExpenseRow(name = "", amount = "", shouldRecalc = true) {
  const container = document.getElementById("expenseInputsContainer");
  const row = document.createElement("div");
  row.className = "grid grid-cols-12 gap-1.5 items-center expense-input-row";
  row.innerHTML = `
    <span class="col-span-1 text-xs font-bold text-slate-500 text-center expense-row-index"></span>
    <input type="text" value="${escapeHtml(name)}" placeholder="実費項目（例: 印紙代・郵送費）" class="col-span-6 border border-slate-300 rounded px-2 py-1.5 text-xs bg-white focus:ring-1 focus:ring-emerald-700 focus:outline-none expense-name-input">
    <input type="number" value="${amount !== "" && amount !== null && amount !== undefined ? amount : ""}" oninput="recalcTotals()" placeholder="金額(円)" class="col-span-4 border border-slate-300 rounded px-2 py-1.5 text-xs text-right bg-white font-mono focus:ring-1 focus:ring-emerald-700 focus:outline-none expense-amt-input">
    <button type="button" onclick="removeDynamicRow(this, 'expenseInputsContainer', 'expense-row-index')" class="col-span-1 text-slate-400 hover:text-rose-600 text-center py-1" title="この行を削除">
      <i class="fa-solid fa-trash-can text-xs"></i>
    </button>
  `;
  container.appendChild(row);
  renumberRows("expenseInputsContainer", "expense-row-index");
  if (shouldRecalc) recalcTotals();
}

function removeDynamicRow(btn, containerId, indexClass) {
  const container = document.getElementById(containerId);
  const row = btn.closest(".grid");
  if (container.children.length <= 1) {
    row.querySelectorAll("input").forEach(inp => inp.value = "");
  } else {
    row.remove();
  }
  renumberRows(containerId, indexClass);
  recalcTotals();
}

function renumberRows(containerId, indexClass) {
  const container = document.getElementById(containerId);
  container.querySelectorAll("." + indexClass).forEach((el, idx) => {
    el.textContent = idx + 1;
  });
}

function computeCaseAmounts(caseItem) {
  const rewardSub = (caseItem.rewards || []).reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
  const expenseSub = (caseItem.expenses || []).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const tax = Math.floor(rewardSub * 0.1);
  const deposit = Number(caseItem.depositAmount) || 0;
  const grandTotal = rewardSub + tax + expenseSub - deposit;
  return { rewardSub, expenseSub, tax, deposit, grandTotal };
}

function generateAutoCaseNumber(dateStr, currentInternalId = "") {
  const targetDate = dateStr || new Date().toISOString().slice(0, 10);
  const parts = targetDate.split("-");
  if (parts.length !== 3) return "";
  const prefix = parts[0].slice(-2) + parts[1] + parts[2];

  let maxSeq = 0;
  appData.cases.forEach(c => {
    if (c.internalId === currentInternalId) return;
    const cn = String(c.caseNumber || "");
    if (cn.startsWith(prefix) && cn.length >= 8) {
      const seq = parseInt(cn.slice(6, 8), 10);
      if (!isNaN(seq) && seq > maxSeq) maxSeq = seq;
    }
  });

  const nextSeq = String(maxSeq + 1).padStart(2, "0");
  return prefix + nextSeq;
}

function onAcceptDateChange() {
  const internalId = document.getElementById("caseInternalId").value;
  if (!internalId) regenerateCaseNumber();
}

function regenerateCaseNumber() {
  const dateStr = document.getElementById("f_acceptDate").value;
  const internalId = document.getElementById("caseInternalId").value;
  document.getElementById("f_caseNumber").value = generateAutoCaseNumber(dateStr, internalId);
}

function getNextCustomerNumber() {
  if (appData.customers.length === 0) return 1;
  const maxNum = appData.customers.reduce((max, c) => Math.max(max, Number(c.custId) || 0), 0);
  return maxNum + 1;
}

function getCustomerById(custId) {
  return appData.customers.find(c => Number(c.custId) === Number(custId));
}

// ==================== 全体描画・ダッシュボード・タブ切替 ====================
function updateSidebarBadges() {
  const setBadge = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val);
  };
  setBadge("navBadge_cases", (appData.cases || []).length);
  setBadge("navBadge_customers", (appData.customers || []).length);
  setBadge("navBadge_docpresets", (appData.docPresets || []).length);
  setBadge("navBadge_templates", (appData.templates || []).length);
}

// ==================== サイドバー折りたたみ ＆ スマホ右上3本線ドロワー ====================
function initSidebarLayout() {
  try {
    if (localStorage.getItem("GYOSEI_SIDEBAR_COLLAPSED") === "1") {
      const sb = document.getElementById("appSidebar");
      const icon = document.getElementById("collapseSidebarIcon");
      if (sb) sb.classList.add("sb-collapsed");
      if (icon) icon.className = "fa-solid fa-angles-right text-xs";
    }
  } catch (e) {}
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMobileDrawer();
  });
}

function toggleSidebarCollapse() {
  const sb = document.getElementById("appSidebar");
  const icon = document.getElementById("collapseSidebarIcon");
  if (!sb) return;
  sb.classList.toggle("sb-collapsed");
  const collapsed = sb.classList.contains("sb-collapsed");
  if (icon) {
    icon.className = collapsed ? "fa-solid fa-angles-right text-xs" : "fa-solid fa-angles-left text-xs";
  }
  try {
    localStorage.setItem("GYOSEI_SIDEBAR_COLLAPSED", collapsed ? "1" : "0");
  } catch (e) {}
}

function openMobileDrawer() {
  const sb = document.getElementById("appSidebar");
  const bd = document.getElementById("mobileDrawerBackdrop");
  if (sb) {
    sb.classList.remove("translate-x-full");
    sb.classList.add("translate-x-0");
  }
  if (bd) bd.classList.remove("hidden");
}

function closeMobileDrawer() {
  const sb = document.getElementById("appSidebar");
  const bd = document.getElementById("mobileDrawerBackdrop");
  if (sb) {
    sb.classList.remove("translate-x-0");
    sb.classList.add("translate-x-full");
  }
  if (bd) bd.classList.add("hidden");
}

function toggleMobileDrawer() {
  const sb = document.getElementById("appSidebar");
  if (!sb) return;
  if (sb.classList.contains("translate-x-full")) {
    openMobileDrawer();
  } else {
    closeMobileDrawer();
  }
}

const PAGE_TAB_META = {
  cases:      { icon: "fa-briefcase text-sky-600",           title: "案件管理・帳票発行",         sub: "受託案件の一覧・ステータス管理・見積/請求/領収/完了報告書の出力" },
  docgen:     { icon: "fa-file-signature text-emerald-600",  title: "必要書類・委任状・案内文作成", sub: "事件簿の案件と連動して送付状・必要書類チェックリスト・委任状をA4一括作成" },
  docpresets: { icon: "fa-sliders text-teal-600",            title: "書類・委任状プリセット管理",   sub: "6大業務プリセットのカスタマイズ・新規追加" },
  customers:  { icon: "fa-users text-sky-600",               title: "顧客マスタ管理",             sub: "登録顧客の一覧・検索・クリックで過去の受託案件履歴を表示" },
  templates:  { icon: "fa-bolt text-amber-500",              title: "見積・請求テンプレート管理",   sub: "案件登録時にワンクリックで呼び出せる報酬・実費明細テンプレート" },
  office:     { icon: "fa-building-columns text-indigo-600", title: "事務所マスタ・角印設定",       sub: "事務所情報・インボイス登録番号・振込口座・角印の全帳票連動設定" },
  sync:       { icon: "fa-cloud text-blue-600",              title: "クラウド同期・ライセンス設定", sub: "Googleドライブ同期・製品版アンロックコード・バックアップ管理" }
};

function renderAll() {
  setCaseListMode(caseListMode);
  renderCases();
  renderCustomers();
  renderTemplateCards();
  renderDocPresetCards();
  populateDocGenCaseSelector();
  renderDocGenPresetButtons();
  renderDocGenPreviewSheets();
  updateDashboard();
  updateSidebarBadges();
  renderLicenseUI();
  renderSyncUI();
}

function updateDashboard() {
  updateSidebarBadges();
  const custTotal = appData.customers.length;
  const corpCnt = appData.customers.filter(c => c.title === "御中").length;
  const indCnt = appData.customers.filter(c => c.title !== "御中").length;
  document.getElementById("statCustTotal").textContent = `${custTotal} 名`;
  document.getElementById("statCustSub").textContent = `法人(御中): ${corpCnt} / 個人(様): ${indCnt}`;

  const yFilter = document.getElementById("filterYear")?.value || "";
  const mFilter = document.getElementById("filterMonth")?.value || "";
  const periodText = (!yFilter && !mFilter)
    ? "全期間"
    : `${yFilter ? yFilter + "年" : "全年度"}${mFilter ? Number(mFilter) + "月" : ""}`;

  document.getElementById("activePeriodBadge").textContent = `集計対象：${periodText}`;
  const subLabel = (!yFilter && !mFilter) ? "" : `[${periodText}]`;
  document.getElementById("statPeriodLabel1").textContent = subLabel;
  document.getElementById("statPeriodLabel2").textContent = subLabel;
  document.getElementById("statPeriodLabel3").textContent = subLabel;

  const periodCases = appData.cases.filter(matchesPeriodFilter);

  const activeCases = periodCases.filter(c => c.status === "申請中" || c.status === "入金待ち" || c.status === "相談・見積中");
  const applyCnt = periodCases.filter(c => c.status === "申請中").length;
  const waitCnt = periodCases.filter(c => c.status === "入金待ち").length;
  document.getElementById("statActiveCases").textContent = `${activeCases.length} 件`;
  document.getElementById("statActiveSub").textContent = `申請中: ${applyCnt} / 入金待ち: ${waitCnt}`;

  const doneCnt = periodCases.filter(c => c.status === "完了").length;
  document.getElementById("statDoneCases").textContent = `${doneCnt} 件`;
  document.getElementById("statTotalCases").textContent = `対象案件: ${periodCases.length} 件`;

  const validCases = periodCases.filter(c => c.status !== "キャンセル");
  let rewardTotal = 0;
  let grandTotal = 0;
  validCases.forEach(c => {
    const calc = computeCaseAmounts(c);
    rewardTotal += calc.rewardSub;
    grandTotal += calc.grandTotal;
  });
  document.getElementById("statRewardSum").textContent = `¥${rewardTotal.toLocaleString()}`;
  document.getElementById("statGrandSum").textContent = `請求総合計(税込・実費込): ¥${grandTotal.toLocaleString()}`;
}

function switchTab(tab) {
  const tabs = ["cases", "docgen", "docpresets", "customers", "templates", "office", "sync"];
  tabs.forEach(t => {
    const sec = document.getElementById("sec_" + t);
    const btn = document.getElementById("tabBtn_" + t);
    if (sec) sec.classList.toggle("hidden", t !== tab);
    if (btn) btn.classList.toggle("active", t === tab);
  });

  const meta = PAGE_TAB_META[tab] || PAGE_TAB_META.cases;
  const titleEl = document.getElementById("pageTitle");
  const subEl = document.getElementById("pageSubtitle");
  if (titleEl) titleEl.innerHTML = `<i class="fa-solid ${meta.icon}"></i> ${escapeHtml(meta.title)}`;
  if (subEl) subEl.textContent = meta.sub;

  document.getElementById("casesDashboardBlock")?.classList.toggle("hidden", tab !== "cases");
  document.getElementById("btnAddCase")?.classList.toggle("hidden", tab !== "cases");
  document.getElementById("btnSelectedJikenbo")?.classList.toggle("hidden", tab !== "cases");
  document.getElementById("btnShokumuLedger")?.classList.toggle("hidden", tab !== "cases");
  document.getElementById("btnAddCustomer")?.classList.toggle("hidden", tab !== "customers");
  document.getElementById("btnAddTemplate")?.classList.toggle("hidden", tab !== "templates");
  document.getElementById("btnAddDocPreset")?.classList.toggle("hidden", tab !== "docpresets");
  document.getElementById("btnSaveOfficeTop")?.classList.toggle("hidden", tab !== "office");
  document.getElementById("btnDocGenPrintTop")?.classList.toggle("hidden", tab !== "docgen");

  closeMobileDrawer();
  const scrollArea = document.getElementById("mainScrollArea");
  if (scrollArea) scrollArea.scrollTop = 0;

  if (tab === "office") loadOfficeMasterToForm();
  if (tab === "docgen") {
    populateDocGenCaseSelector();
    renderDocGenPresetButtons();
    renderDocGenPreviewSheets();
  }
  if (tab === "docpresets") renderDocPresetCards();
  if (tab === "sync") {
    renderSyncUI();
    renderLicenseUI();
  }
}

// ==================== 案件一覧描画（テーブル＋スマホカード両対応） ====================
function getStatusSelectHtml(caseItem) {
  const styles = {
    "相談・見積中": "bg-slate-100 text-slate-700 border-slate-300",
    "申請中": "bg-sky-50 text-sky-700 border-sky-300",
    "入金待ち": "bg-amber-50 text-amber-800 border-amber-300",
    "完了": "bg-emerald-50 text-emerald-700 border-emerald-300",
    "保留": "bg-purple-50 text-purple-700 border-purple-300",
    "キャンセル": "bg-rose-50 text-rose-600 border-rose-300"
  };
  const cls = styles[caseItem.status] || "bg-slate-100 text-slate-700 border-slate-300";
  const statuses = ["相談・見積中", "申請中", "入金待ち", "完了", "保留", "キャンセル"];

  const optionsHtml = statuses.map(st =>
    `<option value="${st}" class="bg-white text-slate-800" ${caseItem.status === st ? "selected" : ""}>${st}</option>`
  ).join("");

  return `
    <select onchange="quickUpdateCaseStatus('${escapeHtml(caseItem.internalId)}', this.value)"
            class="whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-bold border cursor-pointer focus:outline-none focus:ring-2 focus:ring-sky-500 transition ${cls}">
      ${optionsHtml}
    </select>
  `;
}

async function quickUpdateCaseStatus(internalId, newStatus) {
  const target = appData.cases.find(c => c.internalId === internalId);
  if (!target) return;
  const updated = Object.assign({}, target, {
    status: newStatus,
    completeDate: (newStatus === "完了" && !target.completeDate) ? new Date().toISOString().slice(0, 10) : target.completeDate
  });
  await appendAndApplyEvent("CASE_UPSERT", updated.internalId, updated, "ステータス変更");
  renderCases();
}

function toggleColumnSort(field) {
  if (currentSort.field === field) {
    currentSort.dir = currentSort.dir === "asc" ? "desc" : "asc";
  } else {
    currentSort.field = field;
    currentSort.dir = field === "status" ? "asc" : "desc";
  }
  document.getElementById("sortSelect").value = `${currentSort.field}_${currentSort.dir}`;
  updateSortIcons();
  renderCases();
}

function onSortSelectChange() {
  const val = document.getElementById("sortSelect").value;
  const [field, dir] = val.split("_");
  currentSort = { field, dir };
  updateSortIcons();
  renderCases();
}

function updateSortIcons() {
  ["caseNumber", "status", "acceptDate", "grandTotal"].forEach(f => {
    const el = document.getElementById("sortIcon_" + f);
    if (!el) return;
    if (currentSort.field === f) {
      el.textContent = currentSort.dir === "asc" ? "▲" : "▼";
      el.className = "text-sky-700 ml-0.5 font-bold";
    } else {
      el.textContent = "↕";
      el.className = "text-slate-400 ml-0.5";
    }
  });
}

function toggleCaseSelect(internalId, checked) {
  if (checked) selectedCaseIds.add(internalId);
  else selectedCaseIds.delete(internalId);
  updateSelectionUI();
}

function toggleSelectAllCases(checked) {
  const visibleCases = getFilteredAndSortedCases();
  visibleCases.forEach(c => {
    if (checked) selectedCaseIds.add(c.internalId);
    else selectedCaseIds.delete(c.internalId);
  });
  renderCases();
}

function clearCaseSelection() {
  selectedCaseIds.clear();
  const selectAllEl = document.getElementById("selectAllCases");
  if (selectAllEl) selectAllEl.checked = false;
  renderCases();
}

function updateSelectionUI() {
  const count = selectedCaseIds.size;
  const infoEl = document.getElementById("selectionCountInfo");
  if (infoEl) infoEl.textContent = `選択中: ${count}件`;
  const clearBtn = document.getElementById("btnClearSelect");
  const jikenboLabel = document.getElementById("selectedJikenboLabel");
  const headerBtnText = document.getElementById("headerJikenboBtnText");

  if (count > 0) {
    clearBtn?.classList.remove("hidden");
    if (jikenboLabel) jikenboLabel.textContent = `選択した ${count} 件を事件簿PDF出力`;
    if (headerBtnText) headerBtnText.textContent = `選択事件簿 (${count}件)`;
  } else {
    clearBtn?.classList.add("hidden");
    if (jikenboLabel) jikenboLabel.textContent = `表示中を事件簿PDF出力`;
    if (headerBtnText) headerBtnText.textContent = `事件簿出力`;
  }

  const visibleCases = getFilteredAndSortedCases();
  const selectAllEl = document.getElementById("selectAllCases");
  if (selectAllEl) {
    selectAllEl.checked = visibleCases.length > 0 && visibleCases.every(c => selectedCaseIds.has(c.internalId));
  }
}

function getFilteredAndSortedCases() {
  const q = (document.getElementById("searchCase")?.value || "").toLowerCase().trim();
  const statusFilter = document.getElementById("filterStatus")?.value || "";

  const filtered = appData.cases.filter(c => {
    if (!matchesPeriodFilter(c)) return false;
    const cust = getCustomerById(c.custId);
    const custName = cust ? cust.name : "";
    const shokumuStr = formatShokumuNo(c.shokumuFrom, c.shokumuTo);
    const matchQ = !q ||
      String(c.caseNumber).toLowerCase().includes(q) ||
      custName.toLowerCase().includes(q) ||
      (c.subject || "").toLowerCase().includes(q) ||
      (c.submissionTo || "").toLowerCase().includes(q) ||
      shokumuStr.toLowerCase().includes(q) ||
      (c.shokumuMemo || "").toLowerCase().includes(q);
    const matchSt = !statusFilter || c.status === statusFilter;
    return matchQ && matchSt;
  });

  filtered.sort((a, b) => {
    let cmp = 0;
    if (currentSort.field === "status") {
      const orderA = STATUS_ORDER[a.status] || 99;
      const orderB = STATUS_ORDER[b.status] || 99;
      cmp = orderA - orderB;
      if (cmp === 0) cmp = String(b.caseNumber).localeCompare(String(a.caseNumber));
    } else if (currentSort.field === "acceptDate") {
      cmp = String(a.acceptDate || "").localeCompare(String(b.acceptDate || ""));
    } else if (currentSort.field === "grandTotal") {
      cmp = computeCaseAmounts(a).grandTotal - computeCaseAmounts(b).grandTotal;
    } else {
      cmp = String(a.caseNumber || "").localeCompare(String(b.caseNumber || ""));
    }
    return currentSort.dir === "asc" ? cmp : -cmp;
  });

  return filtered;
}

function renderCases() {
  const tbody = document.getElementById("caseTableBody");
  const cardWrap = document.getElementById("caseCardWrap");
  const filtered = getFilteredAndSortedCases();

  if (filtered.length === 0) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="11" class="py-8 text-center text-slate-400">該当する案件がありません</td></tr>`;
    if (cardWrap) cardWrap.innerHTML = `<div class="py-10 text-center text-slate-400 text-sm">該当する案件がありません</div>`;
    updateSelectionUI();
    return;
  }

  // テーブル描画（PC向け）
  if (tbody) {
    tbody.innerHTML = filtered.map(c => {
      const cust = getCustomerById(c.custId);
      const calc = computeCaseAmounts(c);
      const dateDisp = c.acceptDate ? c.acceptDate.replace(/-/g, "/") : "-";
      const isChecked = selectedCaseIds.has(c.internalId);
      const shokumuDisp = formatShokumuNo(c.shokumuFrom, c.shokumuTo);
      const hasDocSaved = Boolean(c.docConfig);
      const hasCompletionSaved = Boolean(c.completionReport);
      const sampleBadge = SE.isSampleCase(c)
        ? `<span class="inline-block px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 rounded ml-1">見本</span>`
        : "";

      return `
        <tr class="${isChecked ? "bg-sky-50/70" : "hover:bg-slate-50"} transition">
          <td class="py-3 px-2.5 text-center">
            <input type="checkbox" ${isChecked ? "checked" : ""} onchange="toggleCaseSelect('${escapeHtml(c.internalId)}', this.checked)" class="rounded text-sky-600 w-4 h-4 cursor-pointer">
          </td>
          <td class="py-3 px-2.5 font-mono font-bold text-slate-800 whitespace-nowrap">${escapeHtml(c.caseNumber)}${sampleBadge}</td>
          <td class="py-3 px-2.5 text-center whitespace-nowrap">${getStatusSelectHtml(c)}</td>
          <td class="py-3 px-2.5 text-slate-600 text-xs whitespace-nowrap">${escapeHtml(dateDisp)}</td>
          <td class="py-3 px-2.5">
            <button onclick="openCustomerHistoryModal(${Number(c.custId)})" class="text-left group">
              <div class="font-bold text-slate-900 group-hover:text-sky-700 transition">${escapeHtml(cust ? cust.name : "未登録")} <span class="text-xs font-normal text-slate-500">${escapeHtml(cust ? cust.title : "")}</span></div>
              <div class="text-[11px] text-slate-400">顧客番号: #${escapeHtml(c.custId)} ${cust && cust.contact ? `/ 担当: ${escapeHtml(cust.contact)}` : ""}</div>
            </button>
          </td>
          <td class="py-3 px-2.5">
            <div class="font-medium text-slate-800">${escapeHtml(c.subject)}</div>
            <div class="flex flex-wrap items-center gap-2 mt-0.5">
              ${c.submissionTo ? `<span class="text-xs text-slate-500">提出先: ${escapeHtml(c.submissionTo)}</span>` : ""}
              ${shokumuDisp ? `<span class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold bg-teal-50 text-teal-800 border border-teal-200" title="${escapeHtml(c.shokumuMemo || "職務上請求書使用")}"><i class="fa-solid fa-file-shield"></i>職務上: ${escapeHtml(shokumuDisp)}</span>` : ""}
            </div>
          </td>
          <td class="py-3 px-2.5 text-right font-mono text-slate-700 whitespace-nowrap">¥${calc.rewardSub.toLocaleString()}</td>
          <td class="py-3 px-2.5 text-right font-mono text-slate-600 whitespace-nowrap">${calc.expenseSub ? `¥${calc.expenseSub.toLocaleString()}` : "-"}</td>
          <td class="py-3 px-2.5 text-right font-mono font-bold text-sky-800 whitespace-nowrap">¥${calc.grandTotal.toLocaleString()}</td>
          <td class="py-3 px-2.5 text-center whitespace-nowrap">
            <div class="flex justify-center items-center gap-1">
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'estimate')" class="px-2 py-1 text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded transition">見積</button>
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'invoice')" class="px-2 py-1 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded transition">請求</button>
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'receipt')" class="px-2 py-1 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded transition">領収</button>
              <button onclick="openCompletionReportModal('${escapeHtml(c.internalId)}')" class="px-2 py-1 text-xs font-semibold ${hasCompletionSaved ? "bg-amber-500 text-white hover:bg-amber-400" : "bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300"} rounded transition">完了報告</button>
              <button onclick="openDocGenForCase('${escapeHtml(c.internalId)}')" class="px-2 py-1 text-xs font-bold ${hasDocSaved ? "bg-teal-600 text-white hover:bg-teal-500" : "bg-teal-50 text-teal-900 border border-teal-300 hover:bg-teal-100"} rounded transition flex items-center gap-1">
                <i class="fa-solid fa-file-signature"></i> 書類・委任状
              </button>
            </div>
          </td>
          <td class="py-3 px-2.5 text-center whitespace-nowrap">
            <div class="flex justify-center gap-1.5">
              <button onclick="openCaseModal('${escapeHtml(c.internalId)}')" class="text-sky-700 hover:bg-sky-50 p-1.5 rounded" title="編集">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
              <button onclick="deleteCase('${escapeHtml(c.internalId)}')" class="text-rose-600 hover:bg-rose-50 p-1.5 rounded" title="削除">
                <i class="fa-solid fa-trash"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  // カード描画（スマホ・タブレット向け）
  if (cardWrap) {
    cardWrap.innerHTML = filtered.map(c => {
      const cust = getCustomerById(c.custId);
      const calc = computeCaseAmounts(c);
      const dateDisp = c.acceptDate ? c.acceptDate.replace(/-/g, "/") : "-";
      const isChecked = selectedCaseIds.has(c.internalId);
      const shokumuDisp = formatShokumuNo(c.shokumuFrom, c.shokumuTo);
      const hasDocSaved = Boolean(c.docConfig);
      const hasCompletionSaved = Boolean(c.completionReport);
      const sampleBadge = SE.isSampleCase(c)
        ? `<span class="px-1.5 py-0.5 text-[10px] font-bold bg-amber-100 text-amber-800 rounded">見本</span>`
        : "";

      return `
        <div class="rounded-xl border ${isChecked ? "border-sky-400 bg-sky-50/40" : "border-slate-200 bg-white"} p-3.5 shadow-sm space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 min-w-0">
              <input type="checkbox" ${isChecked ? "checked" : ""} onchange="toggleCaseSelect('${escapeHtml(c.internalId)}', this.checked)" class="rounded text-sky-600 w-4 h-4 shrink-0">
              <span class="font-mono font-bold text-xs text-slate-700">${escapeHtml(c.caseNumber)}</span>
              ${sampleBadge}
              <span class="text-[11px] text-slate-400">${escapeHtml(dateDisp)}</span>
            </div>
            <div>${getStatusSelectHtml(c)}</div>
          </div>

          <div>
            <button onclick="openCustomerHistoryModal(${Number(c.custId)})" class="text-left text-xs font-bold text-sky-800 hover:underline">
              ${escapeHtml(cust ? cust.name : "未登録")} ${escapeHtml(cust ? cust.title : "")} (#${escapeHtml(c.custId)})
            </button>
            <div class="font-bold text-sm text-slate-900 mt-0.5">${escapeHtml(c.subject)}</div>
            <div class="flex flex-wrap gap-1.5 mt-1">
              ${c.submissionTo ? `<span class="text-[11px] text-slate-500">提出先: ${escapeHtml(c.submissionTo)}</span>` : ""}
              ${shokumuDisp ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-mono bg-teal-50 text-teal-800 border border-teal-200">職務上: ${escapeHtml(shokumuDisp)}</span>` : ""}
            </div>
          </div>

          <div class="flex items-center justify-between text-xs bg-slate-50 rounded-lg px-3 py-2 border border-slate-100">
            <div class="text-slate-600">報酬 ¥${calc.rewardSub.toLocaleString()} / 実費 ¥${calc.expenseSub.toLocaleString()}</div>
            <div class="font-mono font-bold text-sm text-sky-900">計 ¥${calc.grandTotal.toLocaleString()}</div>
          </div>

          <div class="flex flex-wrap items-center justify-between gap-1.5 pt-1">
            <div class="flex flex-wrap gap-1">
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'estimate')" class="px-2.5 py-1.5 text-xs font-bold bg-sky-50 text-sky-800 border border-sky-200 rounded-lg">見積</button>
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'invoice')" class="px-2.5 py-1.5 text-xs font-bold bg-indigo-50 text-indigo-800 border border-indigo-200 rounded-lg">請求</button>
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'receipt')" class="px-2.5 py-1.5 text-xs font-bold bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg">領収</button>
              <button onclick="openCompletionReportModal('${escapeHtml(c.internalId)}')" class="px-2.5 py-1.5 text-xs font-bold ${hasCompletionSaved ? "bg-amber-500 text-white" : "bg-amber-50 text-amber-800 border border-amber-300"} rounded-lg">完了報告</button>
              <button onclick="openDocGenForCase('${escapeHtml(c.internalId)}')" class="px-2.5 py-1.5 text-xs font-bold ${hasDocSaved ? "bg-teal-600 text-white" : "bg-teal-50 text-teal-900 border border-teal-300"} rounded-lg">書類・委任状</button>
            </div>
            <div class="flex gap-1">
              <button onclick="openCaseModal('${escapeHtml(c.internalId)}')" class="px-2.5 py-1.5 text-xs font-bold text-sky-700 bg-sky-50 rounded-lg"><i class="fa-solid fa-pen-to-square"></i></button>
              <button onclick="deleteCase('${escapeHtml(c.internalId)}')" class="px-2.5 py-1.5 text-xs font-bold text-rose-600 bg-rose-50 rounded-lg"><i class="fa-solid fa-trash"></i></button>
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  updateSelectionUI();
}

// ==================== 顧客マスタ一覧＆履歴 ====================
function renderCustomers() {
  const tbody = document.getElementById("custTableBody");
  if (!tbody) return;
  const q = (document.getElementById("searchCust")?.value || "").toLowerCase().trim();
  const titleFilter = document.getElementById("filterCustTitle")?.value || "";

  const filtered = appData.customers.filter(cust => {
    const matchQ = !q ||
      String(cust.custId).includes(q) ||
      (cust.name || "").toLowerCase().includes(q) ||
      (cust.contact || "").toLowerCase().includes(q) ||
      (cust.address || "").toLowerCase().includes(q) ||
      (cust.tel || "").toLowerCase().includes(q);
    const matchT = !titleFilter || cust.title === titleFilter;
    return matchQ && matchT;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">該当する顧客がいません</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(cust => {
    const caseCount = appData.cases.filter(c => Number(c.custId) === Number(cust.custId)).length;
    const badge = cust.title === "御中"
      ? `<span class="inline-block whitespace-nowrap px-2 py-0.5 text-xs rounded bg-sky-50 text-sky-800 border border-sky-200 font-semibold">御中</span>`
      : `<span class="inline-block whitespace-nowrap px-2 py-0.5 text-xs rounded bg-teal-50 text-teal-800 border border-teal-200 font-semibold">様</span>`;

    return `
      <tr onclick="openCustomerHistoryModal(${Number(cust.custId)})" class="hover:bg-sky-50/70 cursor-pointer transition" title="クリックして過去の受託案件履歴を表示">
        <td class="py-3 px-3 font-mono font-bold text-slate-800">#${escapeHtml(cust.custId)}</td>
        <td class="py-3 px-3 font-bold text-slate-900">
          <span class="hover:text-sky-700 underline decoration-sky-300 underline-offset-4">${escapeHtml(cust.name)}</span> ${badge}
        </td>
        <td class="py-3 px-3 text-slate-600">${escapeHtml(cust.contact || "-")}</td>
        <td class="py-3 px-3 text-xs text-slate-600">
          ${cust.zip ? `〒${escapeHtml(cust.zip)} ` : ""}${escapeHtml(cust.address || "-")}
        </td>
        <td class="py-3 px-3 text-xs text-slate-600">
          <div>${escapeHtml(cust.tel || "-")}</div>
          ${cust.email ? `<div class="text-slate-400">${escapeHtml(cust.email)}</div>` : ""}
        </td>
        <td class="py-3 px-3 text-center whitespace-nowrap">
          <span class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-sky-100 text-sky-900">
            <i class="fa-solid fa-folder-open text-sky-600"></i> ${caseCount} 件
          </span>
        </td>
        <td class="py-3 px-3 text-center whitespace-nowrap" onclick="event.stopPropagation()">
          <div class="flex justify-center gap-2">
            <button onclick="openCustomerModal('${escapeHtml(cust.internalId)}')" class="text-sky-700 hover:bg-sky-100 p-1.5 rounded" title="顧客情報を編集">
              <i class="fa-solid fa-pen-to-square"></i>
            </button>
            <button onclick="deleteCustomer('${escapeHtml(cust.internalId)}')" class="text-rose-600 hover:bg-rose-50 p-1.5 rounded" title="削除">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </td>
      </tr>
    `;
  }).join("");
}

function openCustomerHistoryModal(custId) {
  const cust = getCustomerById(custId);
  if (!cust) return;

  const custCases = appData.cases
    .filter(c => Number(c.custId) === Number(custId))
    .sort((a, b) => String(b.caseNumber).localeCompare(String(a.caseNumber)));

  document.getElementById("histModalTitle").innerHTML = `
    <i class="fa-solid fa-clock-rotate-left text-sky-400"></i>
    [顧客番号: #${escapeHtml(cust.custId)}] ${escapeHtml(cust.name)} ${escapeHtml(cust.title)} の受託案件履歴
  `;
  document.getElementById("histModalSub").textContent = cust.contact ? `代表者・担当者：${cust.contact}` : "";

  const addrText = `${cust.zip ? "〒" + cust.zip + " " : ""}${cust.address || "住所未登録"}`;
  const telText = cust.tel ? ` / TEL: ${cust.tel}` : "";
  document.getElementById("histCustContactInfo").textContent = addrText + telText;

  const doneCount = custCases.filter(c => c.status === "完了").length;
  const activeCount = custCases.filter(c => c.status !== "完了" && c.status !== "キャンセル").length;
  document.getElementById("histCustCaseStats").textContent = `全 ${custCases.length} 件（完了: ${doneCount}件 / 進行・保留: ${activeCount}件）`;

  let totalReward = 0;
  let totalGrand = 0;
  custCases.filter(c => c.status !== "キャンセル").forEach(c => {
    const calc = computeCaseAmounts(c);
    totalReward += calc.rewardSub;
    totalGrand += calc.grandTotal;
  });
  document.getElementById("histCustAmountStats").textContent = `報酬計: ¥${totalReward.toLocaleString()} / 総合計: ¥${totalGrand.toLocaleString()}`;

  document.getElementById("histBtnNewCase").onclick = function () {
    closeCustomerHistoryModal();
    openCaseModal(null, cust.custId);
  };

  const tbody = document.getElementById("histCaseTableBody");
  if (custCases.length === 0) {
    tbody.innerHTML = `<tr><td colspan="8" class="py-8 text-center text-slate-400">この顧客の受託案件履歴はまだありません</td></tr>`;
  } else {
    tbody.innerHTML = custCases.map(c => {
      const calc = computeCaseAmounts(c);
      const shokumuDisp = formatShokumuNo(c.shokumuFrom, c.shokumuTo);
      return `
        <tr class="hover:bg-slate-50">
          <td class="py-2.5 px-3 font-mono font-bold text-slate-800 whitespace-nowrap">${escapeHtml(c.caseNumber)}</td>
          <td class="py-2.5 px-3 text-center whitespace-nowrap">${getStatusSelectHtml(c)}</td>
          <td class="py-2.5 px-3 text-xs text-slate-600 whitespace-nowrap">
            <div>受任: ${escapeHtml((c.acceptDate || "-").replace(/-/g, "/"))}</div>
            ${c.completeDate ? `<div class="text-emerald-700">完了: ${escapeHtml(c.completeDate.replace(/-/g, "/"))}</div>` : ""}
          </td>
          <td class="py-2.5 px-3">
            <div class="font-semibold text-slate-800">${escapeHtml(c.subject)}</div>
            <div class="flex flex-wrap gap-2 mt-0.5">
              ${c.submissionTo ? `<span class="text-xs text-slate-500">提出先: ${escapeHtml(c.submissionTo)}</span>` : ""}
              ${shokumuDisp ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-mono bg-teal-50 text-teal-800 border border-teal-200">職務上: ${escapeHtml(shokumuDisp)}</span>` : ""}
            </div>
          </td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-700 whitespace-nowrap">¥${calc.rewardSub.toLocaleString()}</td>
          <td class="py-2.5 px-3 text-right font-mono text-slate-600 whitespace-nowrap">${calc.expenseSub ? `¥${calc.expenseSub.toLocaleString()}` : "-"}</td>
          <td class="py-2.5 px-3 text-right font-mono font-bold text-sky-900 whitespace-nowrap">¥${calc.grandTotal.toLocaleString()}</td>
          <td class="py-2.5 px-3 text-center whitespace-nowrap">
            <div class="flex justify-center items-center gap-1">
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'estimate')" class="px-2 py-1 text-xs font-semibold bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded">見積</button>
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'invoice')" class="px-2 py-1 text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 rounded">請求</button>
              <button onclick="openDocPreview('${escapeHtml(c.internalId)}', 'receipt')" class="px-2 py-1 text-xs font-semibold bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded">領収</button>
              <button onclick="closeCustomerHistoryModal(); openCompletionReportModal('${escapeHtml(c.internalId)}');" class="px-2 py-1 text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-300 rounded">完了報告</button>
              <button onclick="closeCustomerHistoryModal(); openDocGenForCase('${escapeHtml(c.internalId)}');" class="px-2 py-1 text-xs font-bold bg-teal-50 hover:bg-teal-100 text-teal-900 border border-teal-300 rounded">書類・委任状</button>
              <button onclick="closeCustomerHistoryModal(); openCaseModal('${escapeHtml(c.internalId)}');" class="ml-1 text-sky-700 hover:bg-sky-50 p-1.5 rounded" title="この案件を編集">
                <i class="fa-solid fa-pen-to-square"></i>
              </button>
            </div>
          </td>
        </tr>
      `;
    }).join("");
  }

  const modal = document.getElementById("customerHistoryModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeCustomerHistoryModal() {
  const modal = document.getElementById("customerHistoryModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

// ==================== 案件モーダル操作 ====================
function populateBankSelectOptions(selectedBank = "") {
  const bankSelect = document.getElementById("f_bankAccount");
  const banks = (appData.officeMaster?.banks || SE.DEFAULT_OFFICE_MASTER.banks).filter(Boolean);
  if (banks.length === 0) {
    banks.push("振込先口座未設定（事務所マスタから登録してください）");
  }
  if (selectedBank && !banks.includes(selectedBank)) {
    banks.push(selectedBank);
  }
  bankSelect.innerHTML = banks.map(b => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join("");
  if (selectedBank) bankSelect.value = selectedBank;
}

function openCaseModal(internalId = null, preselectCustId = null) {
  // 新規案件登録時は体験版10件上限チェック
  if (!internalId && !getLicenseInfo().canAddNew) {
    openUnlockModal(true);
    return;
  }

  // 顧客が0件の場合は新規登録を案内
  if (!internalId && appData.customers.length === 0) {
    showToast("先に「顧客マスタ」タブから依頼者（顧客）を1名以上登録してください", "error");
    switchTab("customers");
    openCustomerModal();
    return;
  }

  const modal = document.getElementById("caseModal");
  const custSelect = document.getElementById("f_custId");

  renderCaseModalTemplateBar();

  custSelect.innerHTML = appData.customers.map(c =>
    `<option value="${c.custId}">[#${c.custId}] ${escapeHtml(c.name)}（${escapeHtml(c.title)}）</option>`
  ).join("");

  document.getElementById("tplAppendMode").checked = false;

  if (internalId) {
    const c = appData.cases.find(x => x.internalId === internalId);
    if (!c) return;
    document.getElementById("caseModalTitle").innerHTML = `<i class="fa-solid fa-pen-to-square text-sky-400"></i> 案件情報の編集（受託番号: ${escapeHtml(c.caseNumber)}）`;
    document.getElementById("caseInternalId").value = c.internalId;
    document.getElementById("f_acceptDate").value = c.acceptDate || "";
    document.getElementById("f_caseNumber").value = c.caseNumber || "";
    document.getElementById("f_status").value = c.status || "申請中";
    document.getElementById("f_completeDate").value = c.completeDate || "";
    document.getElementById("f_custId").value = c.custId;
    document.getElementById("f_subject").value = c.subject || "";
    document.getElementById("f_submissionTo").value = c.submissionTo || "";
    document.getElementById("f_shokumuFrom").value = cleanShokumuDigits(c.shokumuFrom);
    document.getElementById("f_shokumuTo").value = cleanShokumuDigits(c.shokumuTo);
    document.getElementById("f_shokumuMemo").value = c.shokumuMemo || "";

    const validRewards = (c.rewards || []).filter(r => r.name || (r.amount !== "" && r.amount !== null));
    renderRewardInputs(validRewards.length > 0 ? validRewards : [{ name: "", amount: "" }]);

    const validExpenses = (c.expenses || []).filter(e => e.name || (e.amount !== "" && e.amount !== null));
    renderExpenseInputs(validExpenses.length > 0 ? validExpenses : [{ name: "", amount: "" }]);

    document.getElementById("f_estimateDate").value = c.estimateDate || "";
    document.getElementById("f_invoiceDate").value = c.invoiceDate || "";
    document.getElementById("f_dueDate").value = c.dueDate || "";
    document.getElementById("f_depositAmount").value = c.depositAmount || "";
    document.getElementById("f_depositDate").value = c.depositDate || "";
    document.getElementById("f_receiptDate").value = c.receiptDate || "";
    populateBankSelectOptions(c.bankAccount);
    document.getElementById("f_note").value = c.note || "";
  } else {
    document.getElementById("caseModalTitle").innerHTML = `<i class="fa-solid fa-plus text-sky-400"></i> 新規案件の登録`;
    document.getElementById("caseForm").reset();
    document.getElementById("caseInternalId").value = "";
    const today = new Date().toISOString().slice(0, 10);
    document.getElementById("f_acceptDate").value = today;
    document.getElementById("f_estimateDate").value = today;
    document.getElementById("f_caseNumber").value = generateAutoCaseNumber(today);
    document.getElementById("f_status").value = "申請中";
    if (preselectCustId) document.getElementById("f_custId").value = preselectCustId;
    document.getElementById("f_shokumuFrom").value = "";
    document.getElementById("f_shokumuTo").value = "";
    document.getElementById("f_shokumuMemo").value = "";
    populateBankSelectOptions();

    renderRewardInputs([{ name: "", amount: "" }]);
    renderExpenseInputs([{ name: "", amount: "" }]);
  }

  recalcTotals();
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeCaseModal() {
  const modal = document.getElementById("caseModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function recalcTotals() {
  let rewardSub = 0;
  document.querySelectorAll("#rewardInputsContainer .reward-amt-input").forEach(inp => {
    rewardSub += Number(inp.value) || 0;
  });
  let expSub = 0;
  document.querySelectorAll("#expenseInputsContainer .expense-amt-input").forEach(inp => {
    expSub += Number(inp.value) || 0;
  });

  const tax = Math.floor(rewardSub * 0.1);
  const deposit = Number(document.getElementById("f_depositAmount").value) || 0;
  const grand = rewardSub + tax + expSub - deposit;

  document.getElementById("calcRewardSub").textContent = `¥${rewardSub.toLocaleString()}`;
  document.getElementById("calcExpenseSub").textContent = `¥${expSub.toLocaleString()}`;
  document.getElementById("summaryReward").textContent = `¥${rewardSub.toLocaleString()}`;
  document.getElementById("summaryTax").textContent = `¥${tax.toLocaleString()}`;
  document.getElementById("summaryExpense").textContent = `¥${expSub.toLocaleString()}`;
  document.getElementById("summaryDeposit").textContent = `-¥${deposit.toLocaleString()}`;
  document.getElementById("summaryGrandTotal").textContent = `¥${grand.toLocaleString()}`;
}

async function saveCase(e) {
  e.preventDefault();
  const internalId = document.getElementById("caseInternalId").value;

  // 新規保存時の上限ガード
  if (!internalId && !getLicenseInfo().canAddNew) {
    closeCaseModal();
    openUnlockModal(true);
    return;
  }

  const existingCase = internalId ? appData.cases.find(x => x.internalId === internalId) : null;

  const rewards = [];
  document.querySelectorAll("#rewardInputsContainer .reward-input-row").forEach(row => {
    const name = row.querySelector(".reward-name-input").value.trim();
    const amt = row.querySelector(".reward-amt-input").value;
    if (name || amt !== "") rewards.push({ name, amount: amt !== "" ? Number(amt) : "" });
  });

  const expenses = [];
  document.querySelectorAll("#expenseInputsContainer .expense-input-row").forEach(row => {
    const name = row.querySelector(".expense-name-input").value.trim();
    const amt = row.querySelector(".expense-amt-input").value;
    if (name || amt !== "") expenses.push({ name, amount: amt !== "" ? Number(amt) : "" });
  });

  const newCase = {
    internalId: internalId || SE.generateEntityId("case", deviceId),
    caseNumber: document.getElementById("f_caseNumber").value.trim(),
    status: document.getElementById("f_status").value,
    acceptDate: document.getElementById("f_acceptDate").value,
    completeDate: document.getElementById("f_completeDate").value,
    custId: Number(document.getElementById("f_custId").value),
    subject: document.getElementById("f_subject").value.trim(),
    submissionTo: document.getElementById("f_submissionTo").value.trim(),
    shokumuFrom: cleanShokumuDigits(document.getElementById("f_shokumuFrom").value),
    shokumuTo: cleanShokumuDigits(document.getElementById("f_shokumuTo").value),
    shokumuMemo: document.getElementById("f_shokumuMemo").value.trim(),
    rewards,
    expenses,
    estimateDate: document.getElementById("f_estimateDate").value,
    invoiceDate: document.getElementById("f_invoiceDate").value,
    dueDate: document.getElementById("f_dueDate").value,
    depositAmount: Number(document.getElementById("f_depositAmount").value) || 0,
    depositDate: document.getElementById("f_depositDate").value.trim(),
    receiptDate: document.getElementById("f_receiptDate").value,
    bankAccount: document.getElementById("f_bankAccount").value,
    note: document.getElementById("f_note").value.trim(),
    docConfig: existingCase?.docConfig || null,
    completionReport: existingCase?.completionReport || null,
    isSample: existingCase ? Boolean(existingCase.isSample) : false
  };

  await appendAndApplyEvent("CASE_UPSERT", newCase.internalId, newCase, internalId ? "案件更新" : "案件新規登録");
  populateYearOptions();
  renderAll();
  closeCaseModal();
  showToast(`受託番号 ${newCase.caseNumber} を保存しました`);
}

async function deleteCase(internalId) {
  const ok = await openCustomConfirm("この案件データを削除しますか？");
  if (!ok) return;
  selectedCaseIds.delete(internalId);
  await appendAndApplyEvent("CASE_DELETE", internalId, { internalId }, "案件削除");
  renderAll();
  showToast("案件データを削除しました");
}

// ==================== 顧客モーダル操作 ====================
function openCustomerModal(internalId = null) {
  const modal = document.getElementById("customerModal");
  if (internalId) {
    const cust = appData.customers.find(x => x.internalId === internalId);
    if (!cust) return;
    document.getElementById("custModalTitle").textContent = `顧客情報の編集（顧客番号: #${cust.custId}）`;
    document.getElementById("c_internalId").value = cust.internalId;
    document.getElementById("c_custId").value = cust.custId;
    document.getElementById("c_name").value = cust.name;
    document.getElementById("c_title").value = cust.title || "様";
    document.getElementById("c_contact").value = cust.contact || "";
    document.getElementById("c_zip").value = cust.zip || "";
    document.getElementById("c_address").value = cust.address || "";
    document.getElementById("c_tel").value = cust.tel || "";
    document.getElementById("c_email").value = cust.email || "";
  } else {
    document.getElementById("custModalTitle").textContent = "新規顧客の登録（自動採番）";
    document.getElementById("customerForm").reset();
    document.getElementById("c_internalId").value = "";
    document.getElementById("c_custId").value = getNextCustomerNumber();
    document.getElementById("c_title").value = "様";
  }
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeCustomerModal() {
  const modal = document.getElementById("customerModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

async function saveCustomer(e) {
  e.preventDefault();
  const internalId = document.getElementById("c_internalId").value;
  const existing = internalId ? appData.customers.find(x => x.internalId === internalId) : null;
  const newCust = {
    internalId: internalId || SE.generateEntityId("cust", deviceId),
    custId: Number(document.getElementById("c_custId").value),
    name: document.getElementById("c_name").value.trim(),
    title: document.getElementById("c_title").value,
    contact: document.getElementById("c_contact").value.trim(),
    zip: document.getElementById("c_zip").value.trim(),
    address: document.getElementById("c_address").value.trim(),
    tel: document.getElementById("c_tel").value.trim(),
    email: document.getElementById("c_email").value.trim(),
    isSample: existing ? Boolean(existing.isSample) : false
  };

  await appendAndApplyEvent("CUSTOMER_UPSERT", newCust.internalId, newCust, internalId ? "顧客更新" : "顧客新規登録");
  renderAll();
  closeCustomerModal();
  showToast(`顧客「${newCust.name}${newCust.title}」を保存しました`);
}

async function deleteCustomer(internalId) {
  const ok = await openCustomConfirm("この顧客データを削除しますか？");
  if (!ok) return;
  await appendAndApplyEvent("CUSTOMER_DELETE", internalId, { internalId }, "顧客削除");
  renderAll();
  showToast("顧客データを削除しました");
}

// ==================== 帳票出力（見積・請求・領収） ====================
function buildFixedRows(items, fixedCount) {
  const valid = (items || []).filter(x => x && (x.name || (x.amount !== "" && x.amount !== null && x.amount !== undefined)));
  const result = [];

  if (valid.length <= fixedCount) {
    for (let i = 0; i < fixedCount; i++) {
      result.push(valid[i] || { name: "", amount: "" });
    }
  } else {
    for (let i = 0; i < fixedCount - 1; i++) {
      result.push(valid[i]);
    }
    const rest = valid.slice(fixedCount - 1);
    const restSum = rest.reduce((sum, r) => sum + (Number(r.amount) || 0), 0);
    const restNames = rest.map(r => r.name).filter(Boolean).join("・");
    result.push({
      name: `${rest[0].name || "その他"} 他${rest.length - 1}件（${restNames}）`,
      amount: restSum
    });
  }
  return result;
}

function formatJPDate(dateStr) {
  if (!dateStr) return "";
  const d = dateStr.replace(/\//g, "-").split("-");
  if (d.length === 3) {
    return `${d[0]}年${Number(d[1])}月${Number(d[2])}日`;
  }
  return dateStr;
}

function openDocPreview(caseInternalId, docType) {
  const c = appData.cases.find(x => x.internalId === caseInternalId);
  if (!c) return;
  const cust = getCustomerById(c.custId) || { name: "", title: "様", address: "", zip: "" };
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  const calc = computeCaseAmounts(c);

  const docConfig = {
    estimate: {
      title: "御見積書",
      badge: "御見積書プレビュー",
      leadText: "下記のとおり、御見積申し上げます。",
      totalLabel: "御見積額合計",
      detailHeading: "お見積り明細",
      dateLabel: "御見積日：",
      dateVal: formatJPDate(c.estimateDate || c.acceptDate),
      showBank: true,
      defaultRemark: "振込手数料はご負担くださいますようお願い申し上げます。"
    },
    invoice: {
      title: "御請求書",
      badge: "御請求書プレビュー",
      leadText: "下記のとおり、御請求申し上げます。",
      totalLabel: "御請求額合計",
      detailHeading: "ご請求明細",
      dateLabel: "御請求日：",
      dateVal: formatJPDate(c.invoiceDate || new Date().toISOString().slice(0, 10)),
      showBank: true,
      defaultRemark: "振込手数料はご負担くださいますようお願い申し上げます。"
    },
    receipt: {
      title: "領収証",
      badge: "領収証プレビュー",
      leadText: "下記のとおり、正に領収いたしました。",
      totalLabel: "領収金額",
      detailHeading: "領収内訳",
      dateLabel: "領収日：",
      dateVal: formatJPDate(c.receiptDate || c.completeDate || new Date().toISOString().slice(0, 10)),
      showBank: false,
      defaultRemark: "※印紙税法第5条別表第1、17号の規定により非課税"
    }
  }[docType];

  document.getElementById("previewDocBadge").textContent = `${docConfig.badge}（${cust.name}${cust.title}_${docConfig.title}_${c.caseNumber}）`;

  const fixedRewards = buildFixedRows(c.rewards, 8);
  const rewardRowsHtml = fixedRewards.map((r, idx) => `
    <tr>
      ${idx === 0 ? `<td rowspan="9" class="category-merged-cell">報酬</td>` : ""}
      <td>${escapeHtml(r.name)}</td>
      <td class="text-right font-mono">${r.amount !== "" && r.amount !== null && r.amount !== undefined ? Number(r.amount).toLocaleString() : ""}</td>
    </tr>
  `).join("");

  const fixedExpenses = buildFixedRows(c.expenses, 5);
  const expenseRowsHtml = fixedExpenses.map((e, idx) => `
    <tr>
      ${idx === 0 ? `<td rowspan="6" class="category-merged-cell">実費・立替金</td>` : ""}
      <td>${escapeHtml(e.name)}</td>
      <td class="text-right font-mono">${e.amount !== "" && e.amount !== null && e.amount !== undefined ? Number(e.amount).toLocaleString() : ""}</td>
    </tr>
  `).join("");

  const defaultBankStr = (om.banks && om.banks[0]) ? om.banks[0] : "";
  const bankInfo = (c.bankAccount || defaultBankStr).split(" / ");

  const html = `
    <div class="a4-portrait-sheet text-slate-900 shadow-xl">
      <div>
        <div class="doc-title-bar">
          <h1 class="serif-doc text-2xl font-bold text-center tracking-widest text-sky-900">
            ${docConfig.title}
          </h1>
        </div>

        <div class="grid grid-cols-12 gap-3 mb-4 items-start">
          <div class="col-span-6 space-y-1.5">
            <div class="border-b-2 border-sky-500 pb-1">
              <span class="text-lg font-bold text-slate-900">${escapeHtml(cust.name)}</span>
              <span class="text-base font-semibold ml-2 text-slate-700">${escapeHtml(cust.title)}</span>
            </div>
            <div class="text-xs font-semibold text-sky-900 pt-0.5">
              件名： ${escapeHtml(c.subject)}
            </div>
            <p class="text-[11px] text-slate-600">${docConfig.leadText}</p>

            <div class="doc-total-box px-3.5 py-2 rounded flex justify-between items-baseline mt-2">
              <span class="font-bold text-xs text-sky-900">${docConfig.totalLabel}</span>
              <span class="text-xl font-bold font-mono text-sky-950">¥${calc.grandTotal.toLocaleString()}- <span class="text-[11px] font-normal text-slate-600">(税込)</span></span>
            </div>
          </div>

          <div class="col-span-6 text-[11px] pl-2">
            <div class="text-right space-y-0.5 mb-1.5">
              <div>${docConfig.dateLabel} ${escapeHtml(docConfig.dateVal)}</div>
              <div>受託番号： <span class="font-mono font-semibold">${escapeHtml(c.caseNumber)}</span></div>
            </div>
            <div class="pt-1.5 border-t border-sky-200 flex items-center justify-end gap-2.5">
              <div class="text-right text-slate-800 space-y-0.5 leading-snug">
                ${om.zip ? `<div>〒${escapeHtml(om.zip)}</div>` : ""}
                ${om.address ? `<div>${escapeHtml(om.address)}</div>` : ""}
                <div class="font-bold text-xs text-sky-950 pt-0.5">${escapeHtml(om.officeName)}</div>
                <div class="font-semibold">${escapeHtml(om.repTitle ? om.repTitle + " " : "")}${escapeHtml(om.repName)}</div>
                ${om.tel ? `<div>TEL： ${escapeHtml(om.tel)}${om.fax ? ` / FAX： ${escapeHtml(om.fax)}` : ""}</div>` : ""}
                ${om.invoiceNo ? `<div class="font-mono text-[10px] text-slate-600">適格事業者番号：${escapeHtml(om.invoiceNo)}</div>` : ""}
              </div>
              <div class="flex items-center justify-center">${getStampHtml()}</div>
            </div>
          </div>
        </div>

        <div class="mb-3">
          <h3 class="doc-section-heading">${docConfig.detailHeading}</h3>
          <table class="doc-detail-table">
            <thead>
              <tr>
                <th class="w-28 text-center">区分</th>
                <th class="text-left">項目</th>
                <th class="w-32 text-right">金額（円）</th>
              </tr>
            </thead>
            <tbody>
              ${rewardRowsHtml}
              <tr class="subtotal-row">
                <td>報酬額小計</td>
                <td class="text-right font-mono">${calc.rewardSub.toLocaleString()}</td>
              </tr>
              ${expenseRowsHtml}
              <tr class="subtotal-row">
                <td>立替金小計</td>
                <td class="text-right font-mono">${calc.expenseSub ? calc.expenseSub.toLocaleString() : "0"}</td>
              </tr>
              <tr class="summary-row">
                <td colspan="2" class="text-right font-semibold text-slate-700 pr-4">消費税（10%）</td>
                <td class="text-right font-mono">${calc.tax.toLocaleString()}</td>
              </tr>
              <tr class="summary-row">
                <td colspan="2" class="text-right font-semibold text-slate-700 pr-4">着手金（受領済み）${c.depositDate ? `（${escapeHtml(c.depositDate)}受領）` : ""}</td>
                <td class="text-right font-mono text-rose-700">${calc.deposit ? `-${calc.deposit.toLocaleString()}` : ""}</td>
              </tr>
              <tr class="grandtotal-row">
                <td colspan="2" class="text-right pr-4">${docType === "receipt" ? "領収額合計" : "御請求額合計"}</td>
                <td class="text-right font-mono">¥${calc.grandTotal.toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="space-y-2.5">
        <div>
          <h3 class="doc-section-heading">備考欄</h3>
          <div class="doc-Cyan-box p-2 text-[11px] min-h-[16mm] max-h-[25mm] overflow-hidden leading-snug space-y-0.5">
            <div>${escapeHtml(docConfig.defaultRemark)}</div>
            ${c.note ? `<div class="whitespace-pre-wrap">${escapeHtml(c.note)}</div>` : ""}
          </div>
        </div>

        ${docConfig.showBank ? `
        <div>
          <h3 class="doc-section-heading">お支払情報</h3>
          <table class="doc-bank-table text-[11px]">
            <tbody>
              <tr>
                <th>振込先口座</th>
                <td class="leading-snug">
                  <span class="font-bold text-sky-950 mr-3">${escapeHtml(bankInfo[0] || "")}</span>
                  <span>${escapeHtml(bankInfo[1] || "")} ${escapeHtml(bankInfo[2] || "")}</span>
                </td>
              </tr>
              <tr>
                <th>お支払期日</th>
                <td class="font-semibold">${escapeHtml(formatJPDate(c.dueDate))}</td>
              </tr>
            </tbody>
          </table>
        </div>
        ` : `
        <div class="text-right text-[10px] text-sky-800 border-t border-sky-300 pt-1.5">
          ${escapeHtml(om.officeName)}
        </div>
        `}
      </div>
    </div>
  `;

  document.getElementById("printArea").innerHTML = html;
  const modal = document.getElementById("printModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

// ==================== 行政書士法第9条 事件簿プレビュー ====================
function openJikenboPreview() {
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  let targetCases = [];
  let scopeTitle = "";

  if (selectedCaseIds.size > 0) {
    const sortedAll = getFilteredAndSortedCases();
    targetCases = sortedAll.filter(c => selectedCaseIds.has(c.internalId));
    if (targetCases.length < selectedCaseIds.size) {
      targetCases = appData.cases.filter(c => selectedCaseIds.has(c.internalId));
    }
    scopeTitle = `選択案件抽出（${targetCases.length}件）`;
  } else {
    targetCases = getFilteredAndSortedCases();
    const periodBadge = document.getElementById("activePeriodBadge").textContent.replace("集計対象：", "");
    scopeTitle = `${periodBadge}（${targetCases.length}件）`;
  }

  if (targetCases.length === 0) {
    showToast("出力対象の案件がありません", "error");
    return;
  }

  document.getElementById("previewDocBadge").textContent = `行政書士法第9条 法定事件簿 - ${scopeTitle}`;

  let sumReward = 0;
  let sumTax = 0;
  let sumExp = 0;

  const rowsHtml = targetCases.map(c => {
    const cust = getCustomerById(c.custId) || {};
    const calc = computeCaseAmounts(c);
    sumReward += calc.rewardSub;
    sumTax += calc.tax;
    sumExp += calc.expenseSub;

    return `
      <tr>
        <td class="border border-sky-300 py-1.5 px-2 font-mono text-center">${escapeHtml(c.caseNumber)}</td>
        <td class="border border-sky-300 py-1.5 px-2 text-center">${escapeHtml((c.acceptDate || "").replace(/-/g, "/"))}</td>
        <td class="border border-sky-300 py-1.5 px-2 font-semibold">${escapeHtml(c.subject)}</td>
        <td class="border border-sky-300 py-1.5 px-2">${escapeHtml(cust.name || "")} ${escapeHtml(cust.title || "")}</td>
        <td class="border border-sky-300 py-1.5 px-2 text-xs">${cust.zip ? `〒${escapeHtml(cust.zip)} ` : ""}${escapeHtml(cust.address || "")}</td>
        <td class="border border-sky-300 py-1.5 px-2 text-right font-mono">¥${calc.rewardSub.toLocaleString()}</td>
        <td class="border border-sky-300 py-1.5 px-2 text-right font-mono">¥${calc.tax.toLocaleString()}</td>
        <td class="border border-sky-300 py-1.5 px-2 text-right font-mono">${calc.expenseSub ? `¥${calc.expenseSub.toLocaleString()}` : "-"}</td>
        <td class="border border-sky-300 py-1.5 px-2 text-center">${escapeHtml(c.status)}${c.completeDate ? `<div class="text-[10px] text-slate-500">(${escapeHtml(c.completeDate.replace(/-/g, "/"))})</div>` : ""}${c.note ? `<div class="text-[10px] text-slate-600 text-left mt-0.5 whitespace-pre-wrap leading-tight">${escapeHtml(c.note)}</div>` : ""}</td>
      </tr>
    `;
  }).join("");

  const html = `
    <div class="jikenbo-sheet bg-white p-6 sm:p-8 text-slate-900 w-full shadow-xl">
      <div class="flex justify-between items-end border-b-2 border-sky-500 pb-2 mb-4">
        <div>
          <h1 class="serif-doc text-2xl font-bold text-sky-900">行政書士 業務事件簿（行政書士法第9条準拠）</h1>
          <p class="text-xs text-slate-600 mt-0.5">${escapeHtml(om.officeName)} ${escapeHtml(om.repTitle)} 行政書士 ${escapeHtml(om.repName)} ｜ 対象：${escapeHtml(scopeTitle)}</p>
        </div>
        <div class="flex items-center gap-3">
          <div class="text-xs text-right">
            <div>出力日：${new Date().toLocaleDateString("ja-JP")}</div>
            ${om.invoiceNo ? `<div>適格事業者番号：${escapeHtml(om.invoiceNo)}</div>` : ""}
          </div>
          <div class="w-12 h-12 flex items-center justify-center">${getStampHtml()}</div>
        </div>
      </div>

      <table class="w-full border-collapse border border-sky-500 text-xs jikenbo-table">
        <thead>
          <tr class="bg-sky-100 text-sky-900">
            <th class="border border-sky-500 py-2 px-2 w-20">受託番号</th>
            <th class="border border-sky-500 py-2 px-2 w-20">受任年月日</th>
            <th class="border border-sky-500 py-2 px-2">件名（事件の要旨）</th>
            <th class="border border-sky-500 py-2 px-2">依頼者氏名・名称</th>
            <th class="border border-sky-500 py-2 px-2">依頼者住所・所在地</th>
            <th class="border border-sky-500 py-2 px-2 w-20 text-right">報酬額(税抜)</th>
            <th class="border border-sky-500 py-2 px-2 w-16 text-right">消費税</th>
            <th class="border border-sky-500 py-2 px-2 w-20 text-right">立替実費</th>
            <th class="border border-sky-500 py-2 px-2 w-24 text-center">事件のてん末</th>
          </tr>
        </thead>
        <tbody>
          ${rowsHtml}
          <tr class="bg-sky-50 font-bold text-sky-950">
            <td colspan="5" class="border border-sky-500 py-2 px-3 text-right">合計（${targetCases.length}件）</td>
            <td class="border border-sky-500 py-2 px-2 text-right font-mono">¥${sumReward.toLocaleString()}</td>
            <td class="border border-sky-500 py-2 px-2 text-right font-mono">¥${sumTax.toLocaleString()}</td>
            <td class="border border-sky-500 py-2 px-2 text-right font-mono">¥${sumExp.toLocaleString()}</td>
            <td class="border border-sky-500 py-2 px-2 text-center font-mono">税込計 ¥${(sumReward + sumTax + sumExp).toLocaleString()}</td>
          </tr>
        </tbody>
      </table>
    </div>
  `;

  document.getElementById("printArea").innerHTML = html;
  const modal = document.getElementById("printModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

// ==================== 職務上請求書 使用履歴管理台帳 ====================
function openShokumuLedgerPreview() {
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  let targetCases = [];
  let scopeTitle = "";

  if (selectedCaseIds.size > 0) {
    const selectedAll = appData.cases.filter(c => selectedCaseIds.has(c.internalId));
    const withShokumu = selectedAll.filter(c => formatShokumuNo(c.shokumuFrom, c.shokumuTo) !== "");
    targetCases = withShokumu.length > 0 ? withShokumu : selectedAll;
    scopeTitle = `選択案件抽出（${targetCases.length}件）`;
  } else {
    targetCases = getFilteredAndSortedCases().filter(c => formatShokumuNo(c.shokumuFrom, c.shokumuTo) !== "");
    scopeTitle = `職務上請求書使用案件（${targetCases.length}件）`;
  }

  if (targetCases.length === 0) {
    showToast("職務上請求書Noが入力されている案件がありません（案件編集から入力可能です）", "error");
    return;
  }

  document.getElementById("previewDocBadge").textContent = `職務上請求書 使用履歴管理台帳 - ${scopeTitle}`;

  const rowsHtml = targetCases.map((c, idx) => {
    const cust = getCustomerById(c.custId) || {};
    const shokumuStr = formatShokumuNo(c.shokumuFrom, c.shokumuTo) || "未入力";
    return `
      <tr>
        <td class="border border-sky-300 py-2 px-2 text-center font-mono">${idx + 1}</td>
        <td class="border border-sky-300 py-2 px-2 font-mono font-bold text-sky-950 whitespace-nowrap">${escapeHtml(shokumuStr)}</td>
        <td class="border border-sky-300 py-2 px-2 text-center whitespace-nowrap">${escapeHtml((c.acceptDate || "").replace(/-/g, "/"))}</td>
        <td class="border border-sky-300 py-2 px-2 font-mono text-center whitespace-nowrap">${escapeHtml(c.caseNumber)}</td>
        <td class="border border-sky-300 py-2 px-2 font-semibold">${escapeHtml(cust.name || "")} ${escapeHtml(cust.title || "")}</td>
        <td class="border border-sky-300 py-2 px-2">${escapeHtml(c.subject)}</td>
        <td class="border border-sky-300 py-2 px-2 text-xs whitespace-pre-wrap">${escapeHtml([c.shokumuMemo || c.submissionTo, c.note].filter(Boolean).join("\n"))}</td>
        <td class="border border-sky-300 py-2 px-2 text-center whitespace-nowrap">${escapeHtml(c.status)}</td>
      </tr>
    `;
  }).join("");

  const html = `
    <div class="jikenbo-sheet bg-white p-6 sm:p-8 text-slate-900 w-full shadow-xl">
      <div class="flex justify-between items-end border-b-2 border-sky-500 pb-2 mb-4">
        <div>
          <h1 class="serif-doc text-2xl font-bold text-sky-900">職務上請求書 使用履歴管理台帳</h1>
          <p class="text-xs text-slate-600 mt-0.5">${escapeHtml(om.officeName)} ${escapeHtml(om.repTitle)} 行政書士 ${escapeHtml(om.repName)} ｜ 抽出対象：${escapeHtml(scopeTitle)}</p>
        </div>
        <div class="flex items-center gap-3">
          <div class="text-xs text-right">
            <div>出力日：${new Date().toLocaleDateString("ja-JP")}</div>
            <div>${escapeHtml(om.association || "")}</div>
          </div>
          <div class="w-12 h-12 flex items-center justify-center">${getStampHtml()}</div>
        </div>
      </div>

      <table class="w-full border-collapse border border-sky-500 text-xs jikenbo-table">
        <thead>
          <tr class="bg-sky-100 text-sky-900">
            <th class="border border-sky-500 py-2 px-2 w-10 text-center">No</th>
            <th class="border border-sky-500 py-2 px-2 w-44 text-left">職務上請求書 払出・使用番号</th>
            <th class="border border-sky-500 py-2 px-2 w-24 text-center">受任・使用日</th>
            <th class="border border-sky-500 py-2 px-2 w-24 text-center">受託番号</th>
            <th class="border border-sky-500 py-2 px-2">依頼者氏名・名称</th>
            <th class="border border-sky-500 py-2 px-2">利用目的（受託業務件名）</th>
            <th class="border border-sky-500 py-2 px-2">請求先・交付種別・備考</th>
            <th class="border border-sky-500 py-2 px-2 w-20 text-center">状況</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;

  document.getElementById("printArea").innerHTML = html;
  const modal = document.getElementById("printModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

// ==================== 業務完了報告書（送付状）モジュール ====================
function generateAutoCompletionGreeting(c, cust) {
  const isCorp = cust && cust.title === "御中";
  const opening = isCorp
    ? "拝啓 貴社におかれましてはますますご清栄のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。"
    : "拝啓 時下ますますご清祥のこととお慶び申し上げます。平素は格別のご高配を賜り、厚く御礼申し上げます。";

  const subj = c.subject || "ご依頼の業務";
  const subTo = c.submissionTo ? `${c.submissionTo}への` : "";
  const compDateStr = c.completeDate ? `${formatWarekiDate(c.completeDate)}をもちまして、` : "";

  let detailSentence = `さて、ご依頼いただきました「${subj}」につきまして、${compDateStr}${subTo}すべての手続きが無事完了いたしましたのでご報告申し上げます。`;

  if (/(在留|永住|特定技能|家族滞在|技人国|技術・人文|ビザ|登録支援)/.test(subj)) {
    detailSentence = `さて、ご依頼いただきました「${subj}」につきまして、${compDateStr}${subTo}審査および許可・受領手続きが無事完了いたしましたのでご報告申し上げます。`;
  } else if (/(自動車|車庫|移転登録|変更登録|ナンバー|封印)/.test(subj)) {
    detailSentence = `さて、ご依頼いただきました「${subj}」につきまして、${compDateStr}${subTo}登録・証明手続きが無事完了いたしましたのでご報告申し上げます。`;
  } else if (/(相続|遺産分割|遺言)/.test(subj)) {
    detailSentence = `さて、ご依頼いただきました「${subj}」につきまして、${compDateStr}必要書類の収集・作成および関連手続きがすべて完了いたしましたのでご報告申し上げます。`;
  } else if (/(許可|古物|建設|運送|民泊|届出|登記|役員変更|増資|設立)/.test(subj)) {
    detailSentence = `さて、ご依頼いただきました「${subj}」につきまして、${compDateStr}${subTo}申請・届出手続きが無事完了いたしましたのでご報告申し上げます。`;
  }

  const closing = "つきましては、下記のとおり関係書類一式を送付いたしますので、ご査収のほどよろしくお願い申し上げます。\n今後ともお困りごとやご相談などがございましたら、いつでもお気軽にお声がけください。まずは略儀ながら書中をもちまして業務完了のご報告と御礼を申し上げます。";

  return `${opening}\n${detailSentence}\n${closing}`;
}

function getDefaultCompletionEnclosed(c) {
  const subj = `${c.subject || ""} ${c.submissionTo || ""}`;
  let list = [];

  if (/(在留|永住|特定技能|家族滞在|技人国|技術・人文|ビザ)/.test(subj)) {
    list = [
      { name: "在留カード（原本）", qty: "1枚" },
      { name: "パスポート（原本）", qty: "1冊" },
      { name: "申請書控え一式", qty: "1式" },
      { name: "お預かり書類一式（ご返却分）", qty: "1式" },
      { name: "御請求書（または領収証）", qty: "1通" }
    ];
  } else if (/(自動車|車庫|移転登録|変更登録|ナンバー|封印)/.test(subj)) {
    list = [
      { name: "自動車検査証（原本）および自動車検査証記録事項", qty: "1式" },
      { name: "自動車保管場所証明書・保管場所標章一式", qty: "1式" },
      { name: "自賠責保険証明書・お預かり書類一式", qty: "1式" },
      { name: "御請求書（または領収証）", qty: "1通" }
    ];
  } else if (/(相続|遺産分割|遺言)/.test(subj)) {
    list = [
      { name: "遺産分割協議書（または作成書類一式）", qty: "1式" },
      { name: "法定相続情報一覧図の写し／相続関係説明図", qty: "1式" },
      { name: "戸籍謄本・除籍謄本・住民票等 収集書類一式", qty: "1式" },
      { name: "お預かり書類一式（ご返却分）", qty: "1式" },
      { name: "御請求書（または領収証）", qty: "1通" }
    ];
  } else if (/(許可|古物|建設|運送|登録支援)/.test(subj)) {
    list = [
      { name: "許可証（または登録通知書・認定書 原本）", qty: "1通" },
      { name: "申請書・添付書類 控え一式", qty: "1式" },
      { name: "お預かり書類一式（ご返却分）", qty: "1式" },
      { name: "御請求書（または領収証）", qty: "1通" }
    ];
  } else {
    list = [
      { name: `${c.subject || "受託業務"} 完了書類一式`, qty: "1式" },
      { name: "申請・届出書 控え", qty: "1部" },
      { name: "お預かり書類（ご返却分）", qty: "1式" },
      { name: "御請求書（または領収証）", qty: "1通" }
    ];
  }

  const padded = [];
  for (let i = 0; i < 8; i++) {
    padded.push(list[i] ? { name: list[i].name, qty: list[i].qty } : { name: "", qty: "" });
  }
  return padded;
}

function renderCompletionEnclosedInputs(items) {
  const container = document.getElementById("cr_enclosedRowsContainer");
  if (!container) return;
  const rows = [];
  for (let i = 0; i < 8; i++) {
    const item = (items && items[i]) ? items[i] : { name: "", qty: "" };
    rows.push(`
      <div class="grid grid-cols-12 gap-1.5 items-center cr-enclosed-row">
        <span class="col-span-1 text-center text-xs font-bold text-amber-800">${i + 1}.</span>
        <input type="text" value="${escapeHtml(item.name || "")}" placeholder="同封書類名（${i + 1}行目）" class="col-span-8 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs bg-white cr-enc-name focus:ring-1 focus:ring-amber-500 focus:outline-none">
        <input type="text" value="${escapeHtml(item.qty || "")}" placeholder="部数（例：1通）" class="col-span-3 border border-slate-300 rounded-lg px-2.5 py-1.5 text-xs text-center bg-white cr-enc-qty focus:ring-1 focus:ring-amber-500 focus:outline-none">
      </div>
    `);
  }
  container.innerHTML = rows.join("");
}

function openCompletionReportModal(caseInternalId) {
  const c = appData.cases.find(x => x.internalId === caseInternalId);
  if (!c) return;
  const cust = getCustomerById(c.custId) || { name: "", title: "様", contact: "" };
  const saved = c.completionReport || null;
  const today = new Date().toISOString().slice(0, 10);

  document.getElementById("cr_caseInternalId").value = c.internalId;
  document.getElementById("crModalTitle").innerHTML = `<i class="fa-solid fa-envelope-open-text text-amber-400"></i> 業務完了報告書（送付状）の作成・印刷`;
  document.getElementById("crModalSub").textContent = `[受託番号: ${c.caseNumber}] ${cust.name} ${cust.title} ｜ ${c.subject}`;

  document.getElementById("cr_issueDate").value = saved?.issueDate || today;
  document.getElementById("cr_completeDate").value = saved?.completeDate || c.completeDate || today;
  document.getElementById("cr_deliveryMethod").value = saved?.deliveryMethod ?? "レターパックプラス";
  document.getElementById("cr_docTitle").value = saved?.docTitle || "業務完了報告書 兼 書類送付状";
  document.getElementById("cr_subject").value = saved?.subject || c.subject || "";
  document.getElementById("cr_greetingText").value = saved?.greetingText || generateAutoCompletionGreeting(c, cust);
  document.getElementById("cr_showEmptyLines").checked = Boolean(saved?.showEmptyLines);
  const defaultCrNote = "・同封書類をご確認いただき、万一不備やご不明な点等がございましたら当事務所までご連絡ください。\n・交付された証明書・許可証等の原本は大切に保管していただきますようお願い申し上げます。";
  document.getElementById("cr_note").value = saved?.note ?? (c.note ? `${c.note}\n${defaultCrNote}` : defaultCrNote);

  const enclosedList = (saved && Array.isArray(saved.enclosedDocs))
    ? saved.enclosedDocs
    : getDefaultCompletionEnclosed(c);
  renderCompletionEnclosedInputs(enclosedList);

  const modal = document.getElementById("completionModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeCompletionReportModal() {
  const modal = document.getElementById("completionModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function regenerateCompletionGreeting() {
  const caseId = document.getElementById("cr_caseInternalId").value;
  const c = appData.cases.find(x => x.internalId === caseId);
  if (!c) return;
  const cust = getCustomerById(c.custId) || { name: "", title: "様" };
  const tempCase = Object.assign({}, c, {
    subject: document.getElementById("cr_subject").value.trim() || c.subject,
    completeDate: document.getElementById("cr_completeDate").value || c.completeDate
  });
  document.getElementById("cr_greetingText").value = generateAutoCompletionGreeting(tempCase, cust);
  showToast("完了案内文を自動作成しました");
}

function resetCompletionEnclosedDefaults() {
  const caseId = document.getElementById("cr_caseInternalId").value;
  const c = appData.cases.find(x => x.internalId === caseId);
  if (!c) return;
  const tempCase = Object.assign({}, c, {
    subject: document.getElementById("cr_subject").value.trim() || c.subject
  });
  renderCompletionEnclosedInputs(getDefaultCompletionEnclosed(tempCase));
  showToast("同封書類の候補をセットしました");
}

function collectCompletionFormData() {
  const enclosedDocs = [];
  document.querySelectorAll("#cr_enclosedRowsContainer .cr-enclosed-row").forEach(row => {
    enclosedDocs.push({
      name: row.querySelector(".cr-enc-name").value.trim(),
      qty: row.querySelector(".cr-enc-qty").value.trim()
    });
  });
  while (enclosedDocs.length < 8) enclosedDocs.push({ name: "", qty: "" });

  return {
    issueDate: document.getElementById("cr_issueDate").value,
    completeDate: document.getElementById("cr_completeDate").value,
    deliveryMethod: document.getElementById("cr_deliveryMethod").value.trim(),
    docTitle: document.getElementById("cr_docTitle").value.trim() || "業務完了報告書 兼 書類送付状",
    subject: document.getElementById("cr_subject").value.trim(),
    greetingText: document.getElementById("cr_greetingText").value,
    showEmptyLines: document.getElementById("cr_showEmptyLines").checked,
    enclosedDocs: enclosedDocs.slice(0, 8),
    note: document.getElementById("cr_note").value,
    updatedAt: new Date().toISOString()
  };
}

async function saveCompletionReport(andPreview = false) {
  const caseId = document.getElementById("cr_caseInternalId").value;
  const targetCase = appData.cases.find(x => x.internalId === caseId);
  if (!targetCase) return;

  const reportData = collectCompletionFormData();
  const updated = Object.assign({}, targetCase, {
    completionReport: reportData,
    completeDate: (reportData.completeDate && !targetCase.completeDate) ? reportData.completeDate : targetCase.completeDate
  });

  await appendAndApplyEvent("CASE_UPSERT", updated.internalId, updated, "業務完了報告書保存");
  renderCases();

  if (andPreview) {
    closeCompletionReportModal();
    openCompletionPrintPreview(caseId);
  } else {
    showToast(`受託番号 ${targetCase.caseNumber} の完了報告書を保存しました`);
  }
}

function openCompletionPrintPreview(caseInternalId) {
  const c = appData.cases.find(x => x.internalId === caseInternalId);
  if (!c) return;
  const cust = getCustomerById(c.custId) || { name: "", title: "様", contact: "", zip: "", address: "" };
  const om = appData.officeMaster || SE.DEFAULT_OFFICE_MASTER;
  const r = c.completionReport || {
    issueDate: new Date().toISOString().slice(0, 10),
    completeDate: c.completeDate || new Date().toISOString().slice(0, 10),
    deliveryMethod: "",
    docTitle: "業務完了報告書 兼 書類送付状",
    subject: c.subject || "",
    greetingText: generateAutoCompletionGreeting(c, cust),
    showEmptyLines: false,
    enclosedDocs: getDefaultCompletionEnclosed(c),
    note: ""
  };

  const docs8 = Array.isArray(r.enclosedDocs) ? r.enclosedDocs.slice(0, 8) : [];
  while (docs8.length < 8) docs8.push({ name: "", qty: "" });

  const filledCount = docs8.filter(d => d.name).length;

  const enclosedRowsHtml = docs8.map(item => {
    const hasVal = Boolean(item.name);
    if (!hasVal && !r.showEmptyLines) {
      return `<li><span class="text-transparent select-none">・</span><span></span></li>`;
    }
    return `
      <li>
        <span class="truncate font-medium text-slate-900">
          <span class="text-sky-700 font-bold mr-2">・</span>${hasVal ? escapeHtml(item.name) : ""}
        </span>
        <span class="shrink-0 font-semibold text-slate-800 pl-3">${hasVal && item.qty ? escapeHtml(item.qty) : ""}</span>
      </li>
    `;
  }).join("");

  const contactLine = (cust.title === "御中" && cust.contact && !cust.name.includes(cust.contact))
    ? `<div class="text-xs text-slate-800 mt-0.5">${escapeHtml(cust.contact)} 様</div>`
    : "";

  document.getElementById("previewDocBadge").textContent = `業務完了報告書（送付状）プレビュー（${cust.name}${cust.title}_完了報告書_${c.caseNumber}）`;

  const html = `
    <div class="a4-portrait-sheet font-mincho text-slate-900 shadow-xl">
      <div class="space-y-4">
        <div class="flex justify-between items-start gap-4 border-b-2 border-sky-600 pb-3.5">
          <div class="max-w-[54%] space-y-1">
            ${cust.zip ? `<div class="text-[11px] text-slate-700">〒${escapeHtml(cust.zip)}</div>` : ""}
            ${cust.address ? `<div class="text-[11.5px] text-slate-800 leading-snug">${escapeHtml(cust.address)}</div>` : ""}
            <div class="pt-1.5">
              <div class="border-b border-sky-600 pb-1 inline-block min-w-[220px]">
                <span class="text-lg font-bold tracking-wide text-slate-900">${escapeHtml(cust.name)}</span>
                <span class="text-sm font-semibold ml-1.5">${escapeHtml(cust.title)}</span>
              </div>
              ${contactLine}
            </div>
          </div>

          <div class="text-right text-[11px] space-y-1">
            <div class="font-semibold text-slate-800">${escapeHtml(formatWarekiDate(r.issueDate))}</div>
            <div class="text-[10.5px] text-slate-600">
              受託番号：<span class="font-mono font-semibold">${escapeHtml(c.caseNumber)}</span>
              ${r.deliveryMethod ? ` ／ 送付方法：${escapeHtml(r.deliveryMethod)}` : ""}
            </div>
            <div class="pt-1.5 border-t border-sky-200 flex items-center justify-end gap-2.5">
              <div class="text-right space-y-0.5 leading-snug">
                <div class="text-xs font-bold text-sky-950">${escapeHtml(om.officeName)}</div>
                <div class="font-bold">${escapeHtml(om.repTitle ? om.repTitle + " 行政書士 " : "行政書士 ")}${escapeHtml(om.repName)}</div>
                ${om.zip || om.address ? `<div class="text-[10.5px] text-slate-700">${om.zip ? "〒" + escapeHtml(om.zip) + " " : ""}${escapeHtml(om.address || "")}</div>` : ""}
                ${om.tel ? `<div class="text-[10.5px] text-slate-700">TEL：${escapeHtml(om.tel)}${om.fax ? ` ／ FAX：${escapeHtml(om.fax)}` : ""}</div>` : ""}
                ${om.email ? `<div class="text-[10.5px] text-slate-700">MAIL：${escapeHtml(om.email)}</div>` : ""}
              </div>
              <div class="flex items-center justify-center">${getStampHtml()}</div>
            </div>
          </div>
        </div>

        <div class="completion-title-box">
          <h1 class="text-lg font-bold tracking-[0.25em] text-sky-950">${escapeHtml(r.docTitle)}</h1>
        </div>

        <table class="completion-meta-table">
          <tbody>
            <tr>
              <th>受託業務名</th>
              <td class="font-bold text-slate-900">${escapeHtml(r.subject || c.subject)}</td>
              <th>業務完了日</th>
              <td class="w-36 font-semibold">${escapeHtml(formatWarekiDate(r.completeDate))}</td>
            </tr>
            ${c.submissionTo ? `
            <tr>
              <th>提出・申請先</th>
              <td colspan="3">${escapeHtml(c.submissionTo)}</td>
            </tr>` : ""}
          </tbody>
        </table>

        <div class="text-[11.5px] leading-[1.75] whitespace-pre-wrap text-slate-900 px-1">
          ${escapeHtml(r.greetingText)}
        </div>

        <div class="space-y-2">
          <div class="text-center text-xs font-bold tracking-[0.5em] text-slate-800">記</div>
          <div class="completion-enclosed-box">
            <div class="completion-enclosed-header">
              <span>同封書類一覧</span>
              <span class="text-[10.5px] font-normal">（計 ${filledCount} 点）</span>
            </div>
            <ul class="completion-enclosed-list">${enclosedRowsHtml}</ul>
          </div>
        </div>

        <div>
          <h3 class="doc-section-heading">今後のご案内・特記事項</h3>
          <div class="completion-note-box">${escapeHtml(r.note || "")}</div>
        </div>
      </div>

      <div class="pt-2 border-t border-sky-300 flex justify-between items-center text-[10.5px] text-slate-700">
        <div>お問い合わせ：${escapeHtml(om.officeName)}（担当：${escapeHtml(om.repName)} ／ TEL：${escapeHtml(om.tel || "")}）</div>
        <div class="text-xs font-bold tracking-widest text-slate-900">以上</div>
      </div>
    </div>
  `;

  document.getElementById("printArea").innerHTML = html;
  const modal = document.getElementById("printModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closePrintModal() {
  const modal = document.getElementById("printModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

// ==================== CSV出力 ＆ JSONバックアップ入出力 ====================
function exportCSV(type) {
  let headers = [];
  let rows = [];
  let filename = "";

  if (type === "customers") {
    headers = ["顧客番号", "依頼者名", "敬称", "代表者・担当者", "郵便番号", "所在地", "電話番号", "メールアドレス"];
    rows = appData.customers.map(c => [
      c.custId, c.name, c.title, c.contact, c.zip, c.address, c.tel, c.email
    ]);
    filename = `行政書士_顧客マスタ_${new Date().toISOString().slice(0, 10)}.csv`;
  } else {
    headers = [
      "受託番号", "ステータス", "受任日", "顧客番号", "依頼者名", "敬称", "業務内容（件名）", "提出先",
      "職務上請求書No", "職務上請求メモ",
      "報酬明細(全件)", "実費明細(全件)",
      "見積日", "請求日", "支払期日", "着手金", "着手金受領日", "報酬額合計", "立替金合計", "消費税", "総合計", "完了日", "備考"
    ];
    const targetCases = selectedCaseIds.size > 0
      ? getFilteredAndSortedCases().filter(c => selectedCaseIds.has(c.internalId))
      : getFilteredAndSortedCases();

    rows = targetCases.map(c => {
      const cust = getCustomerById(c.custId) || {};
      const calc = computeCaseAmounts(c);
      const shokumuStr = formatShokumuNo(c.shokumuFrom, c.shokumuTo);
      const rText = (c.rewards || []).filter(r => r.name || r.amount !== "").map(r => `${r.name}:${r.amount}`).join(" / ");
      const eText = (c.expenses || []).filter(e => e.name || e.amount !== "").map(e => `${e.name}:${e.amount}`).join(" / ");
      return [
        c.caseNumber, c.status, c.acceptDate, c.custId, cust.name || "", cust.title || "", c.subject, c.submissionTo,
        shokumuStr, c.shokumuMemo || "",
        rText, eText,
        c.estimateDate, c.invoiceDate, c.dueDate, c.depositAmount || "", c.depositDate,
        calc.rewardSub, calc.expenseSub, calc.tax, calc.grandTotal, c.completeDate, c.note
      ];
    });
    filename = `行政書士_案件管理データベース_${new Date().toISOString().slice(0, 10)}.csv`;
  }

  const csvContent = "\uFEFF" + [headers, ...rows]
    .map(row => row.map(v => `"${String(v ?? "").replace(/"/g, '""')}"`).join(","))
    .join("\r\n");

  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function exportBackup() {
  const exportPayload = {
    license: appData.license,
    officeMaster: appData.officeMaster,
    templates: appData.templates,
    docPresets: appData.docPresets,
    customers: appData.customers,
    cases: appData.cases
  };
  const blob = new Blob([JSON.stringify(exportPayload, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `gyosei_chouhyou_data_${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast("統合データJSONファイルを保存しました");
}

function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async function (e) {
    try {
      const data = JSON.parse(e.target.result);
      if (data.customers && data.cases) {
        const normalized = SE.normalizeLoadedData(data);
        // 現在のアンロック状態は保持
        if (appData.license && appData.license.unlocked && !normalized.license.unlocked) {
          normalized.license = appData.license;
        }
        selectedCaseIds.clear();
        await appendAndApplyEvent("SNAPSHOT_IMPORT", "", normalized, `JSON読込 (${file.name})`);
        populateYearOptions();
        loadOfficeMasterToForm();
        renderAll();
        showToast(`JSONデータ（${normalized.cases.length}件）を読み込みました`);
      } else if (data.clientInfo && data.documents && data.poaConfig) {
        switchTab("docgen");
        document.getElementById("dg_clientName").value = data.clientInfo.name || "";
        document.getElementById("dg_clientHonorific").value = data.clientInfo.honorific || "様";
        document.getElementById("dg_clientZip").value = data.clientInfo.zipCode || "";
        document.getElementById("dg_clientAddress").value = data.clientInfo.address || "";
        document.getElementById("dg_clientTel").value = data.clientInfo.tel || "";
        document.getElementById("dg_clientBirthDate").value = data.clientInfo.birthDate || "";
        document.getElementById("dg_showBirthDate").checked = data.clientInfo.showBirthDateOnPoa !== false;
        document.getElementById("dg_issueDate").value = data.clientInfo.issueDate || "";
        document.getElementById("dg_caseReference").value = data.clientInfo.caseReference || "";
        document.getElementById("dg_returnDeadline").value = data.clientInfo.returnDeadline || "";
        if (data.coverConfig) {
          document.getElementById("dg_subjectTitle").value = data.coverConfig.subjectTitle || "";
          document.getElementById("dg_greetingText").value = data.coverConfig.greetingText || "";
          document.getElementById("dg_enclosedNotes").value = data.coverConfig.enclosedNotes || "";
        }
        document.getElementById("dg_targetLabel").value = data.poaConfig.targetLabel || "";
        document.getElementById("dg_targetText").value = data.poaConfig.targetText || "";
        document.getElementById("dg_sealType").value = data.poaConfig.sealType || "認印";
        document.getElementById("dg_poaDateMode").value = data.poaConfig.poaDateMode || "blank_era";
        document.getElementById("dg_poaCopiesCount").value = String(data.poaConfig.poaCopiesCount || 1);
        document.getElementById("dg_includeIncidental").checked = data.poaConfig.includeIncidentalClause !== false;
        docGenState.documents = data.documents;
        docGenState.poaItems = data.poaConfig.items || [];
        renderDocGenDocsList();
        renderDocGenPoaItemsList();
        renderDocGenPreviewSheets();
        showToast("必要書類・委任状の単体JSONデータを読み込みました");
      } else {
        showToast("JSONファイルの形式が正しくありません", "error");
      }
    } catch (err) {
      showToast("JSONファイルの読み込みに失敗しました", "error");
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

window.addEventListener("DOMContentLoaded", initApp);
