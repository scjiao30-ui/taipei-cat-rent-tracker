import {
  calculateRoomCharge,
  calculateSummary,
  formatMonthDay,
  generateSmsText,
  rolloverToNextMonth,
} from "./calculator.js";
import {
  collectTrendSeries,
  renderBreakdownChart,
  renderTrendChart,
} from "./charts.js";
import {
  exportStateJson,
  loadState,
  parseImportedJson,
  resetToDemo,
  saveState as saveLocalState,
} from "./storage.js";

import { canonicalRoomName } from "./room-names.js";
import { cloudConfig } from "./cloud-config.js";
import { createCloudLedger } from "./cloud-ledger.js";

/** @type {ReturnType<typeof loadState>} */
let state = loadState();
let cloudSession;
let cloudRevision = 0;
let cloudDirty = false;

function saveState(nextState) {
  if (!cloudSession) return saveLocalState(nextState);
  if (cloudSession.role !== "owner") throw new Error("此帳號僅能查看");
  cloudDirty = true;
  document.getElementById("cloudStatus").textContent = "有變更尚未儲存到雲端";
}

// In-memory raw meter input drafts so typing empty/partial/negative values
// triggers live validation without corrupting persisted numeric state.
const meterDrafts = new Map();

// UI view state
let trendRange = "6";
const activeTrendSeries = new Set(["__total__"]);
let historySearchQuery = "";
let historySortDesc = true;
let historyCollapsed = false;

// DOM refs
const els = {
  modeBadge: document.getElementById("modeBadge"),
  billingDateInput: document.getElementById("billingDateInput"),
  smsFooterInput: document.getElementById("smsFooterInput"),
  btnImportJson: document.getElementById("btnImportJson"),
  btnExportJson: document.getElementById("btnExportJson"),
  btnRollover: document.getElementById("btnRollover"),
  btnResetDemo: document.getElementById("btnResetDemo"),
  btnAddRoom: document.getElementById("btnAddRoom"),
  btnCopyAllSms: document.getElementById("btnCopyAllSms"),

  kpiGrandTotal: document.getElementById("kpiGrandTotal"),
  kpiGrandSub: document.getElementById("kpiGrandSub"),
  kpiTotalRent: document.getElementById("kpiTotalRent"),
  kpiTotalElectricity: document.getElementById("kpiTotalElectricity"),
  kpiUsageSub: document.getElementById("kpiUsageSub"),
  kpiPaidProgress: document.getElementById("kpiPaidProgress"),
  kpiProgressBar: document.getElementById("kpiProgressBar"),

  roomsGrid: document.getElementById("roomsGrid"),
  trendSeriesFilters: document.getElementById("trendSeriesFilters"),
  trendChartContainer: document.getElementById("trendChartContainer"),
  breakdownChartContainer: document.getElementById("breakdownChartContainer"),

  historyCountBadge: document.getElementById("historyCountBadge"),
  historySearchInput: document.getElementById("historySearchInput"),
  btnToggleSort: document.getElementById("btnToggleSort"),
  btnToggleHistory: document.getElementById("btnToggleHistory"),
  historyTableWrapper: document.getElementById("historyTableWrapper"),
  historyThead: document.getElementById("historyThead"),
  historyTbody: document.getElementById("historyTbody"),

  // Import modal
  importModal: document.getElementById("importModal"),
  importDropZone: document.getElementById("importDropZone"),
  importFileInput: document.getElementById("importFileInput"),
  importJsonTextarea: document.getElementById("importJsonTextarea"),
  importErrorBox: document.getElementById("importErrorBox"),
  btnConfirmImport: document.getElementById("btnConfirmImport"),

  // Rollover modal
  rolloverModal: document.getElementById("rolloverModal"),
  rolloverSummaryText: document.getElementById("rolloverSummaryText"),
  nextBillingDateInput: document.getElementById("nextBillingDateInput"),
  rolloverErrorBox: document.getElementById("rolloverErrorBox"),
  btnConfirmRollover: document.getElementById("btnConfirmRollover"),

  // Room modal
  roomModal: document.getElementById("roomModal"),
  roomModalTitle: document.getElementById("roomModalTitle"),
  roomSettingsForm: document.getElementById("roomSettingsForm"),
  editRoomId: document.getElementById("editRoomId"),
  editRoomName: document.getElementById("editRoomName"),
  editTenantName: document.getElementById("editTenantName"),
  editRoomRent: document.getElementById("editRoomRent"),
  editRoomRate: document.getElementById("editRoomRate"),
  roomFormErrorBox: document.getElementById("roomFormErrorBox"),
  btnDeleteRoom: document.getElementById("btnDeleteRoom"),

  // Reset modal
  resetModal: document.getElementById("resetModal"),
  btnConfirmReset: document.getElementById("btnConfirmReset"),

  toastRegion: document.getElementById("toastRegion"),
};

function formatNtd(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return "NT$ 0";
  return `NT$ ${Math.round(num).toLocaleString("en-US")}`;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type === "error" ? "toast-error" : ""}`;
  toast.textContent = message;
  els.toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.remove();
  }, 2800);
}

async function copyTextToClipboard(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

function suggestNextMonthDate(isoDate) {
  if (!formatMonthDay(isoDate)) {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, "0");
    const d = String(now.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  }
  const [yStr, mStr, dStr] = isoDate.split("-");
  let year = Number(yStr);
  let month = Number(mStr) + 1;
  if (month > 12) {
    month = 1;
    year += 1;
  }
  const desiredDay = Number(dStr);
  const lastDayOfTargetMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(desiredDay, lastDayOfTargetMonth);
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

/**
 * Returns the room object overlaid with any in-progress raw meter drafts.
 */
function getEffectiveRoom(room) {
  const draft = meterDrafts.get(room.id);
  if (!draft) return room;
  return {
    ...room,
    previousMeter: draft.previousMeter ?? room.previousMeter,
    currentMeter: draft.currentMeter ?? room.currentMeter,
  };
}

function syncHeaderControls() {
  const isPrivate = state.mode === "private";
  els.modeBadge.textContent = isPrivate ? "私人帳本模式" : "範例展示模式";
  els.modeBadge.classList.toggle("mode-private", isPrivate);
  els.modeBadge.classList.toggle("mode-demo", !isPrivate);

  if (els.billingDateInput.value !== state.billingDate) {
    els.billingDateInput.value = state.billingDate;
  }
  if (els.smsFooterInput.value !== (state.smsFooter || "")) {
    els.smsFooterInput.value = state.smsFooter || "";
  }
}

function renderKpis() {
  const effectiveRooms = state.rooms.map(getEffectiveRoom);
  const summary = calculateSummary(effectiveRooms);

  els.kpiGrandTotal.textContent = formatNtd(summary.grandTotal);
  if (summary.hasErrors) {
    els.kpiGrandSub.textContent = "部分房間度數異常，請先修正";
    els.kpiGrandSub.classList.add("has-error");
  } else {
    els.kpiGrandSub.textContent = "含房租與電費總計";
    els.kpiGrandSub.classList.remove("has-error");
  }

  els.kpiTotalRent.textContent = formatNtd(summary.totalRent);
  els.kpiTotalElectricity.textContent = formatNtd(summary.totalElectricity);
  els.kpiUsageSub.textContent = `總用電度數 ${summary.totalUsage.toLocaleString("en-US")} 度`;

  els.kpiPaidProgress.textContent = `${summary.paidCount} / ${summary.roomCount} 間`;
  const pct =
    summary.roomCount > 0 ? Math.round((summary.paidCount / summary.roomCount) * 100) : 0;
  els.kpiProgressBar.style.width = `${pct}%`;
}

function updateRoomCardDynamicParts(cardEl, room) {
  const effective = getEffectiveRoom(room);
  const charge = calculateRoomCharge(effective);
  const sms = generateSmsText(effective, state.billingDate, state.smsFooter);

  cardEl.classList.toggle("is-paid", Boolean(room.paid));
  cardEl.classList.toggle("has-error", !charge.isValid);

  const paidBtn = cardEl.querySelector('[data-role="paidToggle"]');
  if (paidBtn) {
    paidBtn.classList.toggle("is-paid", Boolean(room.paid));
    paidBtn.classList.toggle("is-unpaid", !room.paid);
    paidBtn.textContent = room.paid ? "✓ 已繳費" : "待繳費";
    paidBtn.setAttribute("aria-pressed", room.paid ? "true" : "false");
  }

  const diffEl = cardEl.querySelector('[data-role="diffVal"]');
  const elecEl = cardEl.querySelector('[data-role="elecVal"]');
  const rentEl = cardEl.querySelector('[data-role="rentVal"]');
  const totalEl = cardEl.querySelector('[data-role="totalVal"]');

  if (diffEl) diffEl.textContent = charge.isValid ? `${charge.diff} 度` : "—";
  if (elecEl) elecEl.textContent = charge.isValid ? formatNtd(charge.electricityFee) : "—";
  if (rentEl) rentEl.textContent = formatNtd(room.rent);
  if (totalEl) totalEl.textContent = charge.isValid ? formatNtd(charge.total) : "待修正";

  const errorBox = cardEl.querySelector('[data-role="errorBox"]');
  if (errorBox) {
    if (charge.errors.length > 0) {
      errorBox.textContent = `⚠ ${charge.errors.join("；")}`;
      errorBox.hidden = false;
    } else {
      errorBox.textContent = "";
      errorBox.hidden = true;
    }
  }

  const warnBox = cardEl.querySelector('[data-role="warnBox"]');
  if (warnBox) {
    if (charge.warnings.length > 0) {
      warnBox.textContent = `⚡ ${charge.warnings.join("；")}`;
      warnBox.hidden = false;
    } else {
      warnBox.textContent = "";
      warnBox.hidden = true;
    }
  }

  const smsTextEl = cardEl.querySelector('[data-role="smsText"]');
  const copyBtn = cardEl.querySelector('[data-role="copySms"]');
  if (smsTextEl) {
    if (sms.isValid) {
      smsTextEl.textContent = sms.text;
      smsTextEl.classList.remove("is-invalid");
    } else {
      smsTextEl.textContent = `無法產生簡訊：${sms.errors.join("；")}`;
      smsTextEl.classList.add("is-invalid");
    }
  }
  if (copyBtn) {
    copyBtn.disabled = !sms.isValid;
  }
}

function buildRoomCard(room) {
  const effective = getEffectiveRoom(room);
  const prevId = `prev-${room.id}`;
  const currId = `curr-${room.id}`;

  const card = document.createElement("article");
  card.className = "room-card";
  card.dataset.roomId = room.id;

  card.innerHTML = `
    <div class="room-top">
      <div class="room-title-block">
        <div class="room-name-row">
          <h3 class="room-name">${escapeHtml(room.name)}</h3>
          <span class="rate-badge">$${escapeHtml(room.rate)}/度</span>
        </div>
        <div class="tenant-label">房客：${escapeHtml(room.tenantName)}</div>
      </div>
      <div class="room-top-actions">
        <button type="button" class="paid-toggle" data-role="paidToggle" aria-pressed="false"></button>
        <button type="button" class="btn btn-ghost btn-sm" data-role="editRoom">編輯設定</button>
      </div>
    </div>

    <div class="meter-inputs-row">
      <div class="meter-field">
        <label for="${escapeHtml(prevId)}">上月電錶度數</label>
        <input
          id="${escapeHtml(prevId)}"
          type="number"
          step="any"
          min="0"
          class="input-control meter-input tabular-nums"
          data-role="previousMeter"
          value="${escapeHtml(effective.previousMeter)}"
        >
      </div>
      <div class="meter-field">
        <label for="${escapeHtml(currId)}">本月電錶度數</label>
        <input
          id="${escapeHtml(currId)}"
          type="number"
          step="any"
          min="0"
          class="input-control meter-input tabular-nums"
          data-role="currentMeter"
          value="${escapeHtml(effective.currentMeter)}"
        >
      </div>
    </div>

    <div class="calc-strip">
      <div class="calc-cell">
        <span class="calc-cell-label">相差度數</span>
        <span class="calc-cell-val tabular-nums" data-role="diffVal"></span>
      </div>
      <div class="calc-cell">
        <span class="calc-cell-label">電費</span>
        <span class="calc-cell-val tabular-nums" data-role="elecVal"></span>
      </div>
      <div class="calc-cell">
        <span class="calc-cell-label">房租</span>
        <span class="calc-cell-val tabular-nums" data-role="rentVal"></span>
      </div>
      <div class="calc-cell calc-cell-total">
        <span class="calc-cell-label">應付總額</span>
        <span class="calc-cell-val tabular-nums" data-role="totalVal"></span>
      </div>
    </div>

    <div class="inline-alert inline-alert-error" data-role="errorBox" role="alert" hidden></div>
    <div class="inline-alert inline-alert-warn" data-role="warnBox" hidden></div>

    <div class="sms-box">
      <div class="sms-box-head">
        <span class="sms-box-title">催繳簡訊即時預覽</span>
        <button type="button" class="btn btn-secondary btn-sm" data-role="copySms">
          一鍵複製簡訊
        </button>
      </div>
      <p class="sms-preview-text" data-role="smsText"></p>
    </div>
  `;

  // Wire events
  const handleMeterInput = (field, rawValue) => {
    const existingDraft = meterDrafts.get(room.id) || {};
    existingDraft[field] = rawValue;
    meterDrafts.set(room.id, existingDraft);

    const trimmed = String(rawValue).trim();
    const num = Number(trimmed);
    if (trimmed !== "" && Number.isFinite(num) && num >= 0) {
      room[field] = num;
      saveState(state);
    }

    updateRoomCardDynamicParts(card, room);
    renderKpis();
    renderBreakdownOnly();
  };

  const prevInput = card.querySelector('[data-role="previousMeter"]');
  const currInput = card.querySelector('[data-role="currentMeter"]');
  prevInput.addEventListener("input", (e) => handleMeterInput("previousMeter", e.target.value));
  currInput.addEventListener("input", (e) => handleMeterInput("currentMeter", e.target.value));

  card.querySelector('[data-role="paidToggle"]').addEventListener("click", () => {
    room.paid = !room.paid;
    saveState(state);
    updateRoomCardDynamicParts(card, room);
    renderKpis();
  });

  card.querySelector('[data-role="editRoom"]').addEventListener("click", () => {
    openRoomModal(room.id);
  });

  const copyBtn = card.querySelector('[data-role="copySms"]');
  copyBtn.addEventListener("click", async () => {
    const effectiveRoom = getEffectiveRoom(room);
    const sms = generateSmsText(effectiveRoom, state.billingDate, state.smsFooter);
    if (!sms.isValid) {
      showToast(`無法複製：${sms.errors[0] || "資料有誤"}`, "error");
      return;
    }
    const ok = await copyTextToClipboard(sms.text);
    if (ok) {
      const originalLabel = "一鍵複製簡訊";
      copyBtn.textContent = "已複製 ✓";
      setTimeout(() => {
        copyBtn.textContent = originalLabel;
      }, 1600);
      showToast(`已複製「${room.name}」催繳簡訊`);
    } else {
      showToast("複製失敗，請手動選取簡訊文字複製", "error");
    }
  });

  updateRoomCardDynamicParts(card, room);
  return card;
}

function renderRooms() {
  els.roomsGrid.innerHTML = "";
  for (const room of state.rooms) {
    els.roomsGrid.appendChild(buildRoomCard(room));
  }
}

function refreshRoomSmsPreviewsOnly() {
  for (const room of state.rooms) {
    const card = els.roomsGrid.querySelector(`[data-room-id="${CSS.escape(room.id)}"]`);
    if (card) {
      updateRoomCardDynamicParts(card, room);
    }
  }
}

function renderBreakdownOnly() {
  const items = state.rooms.map((room) => {
    const effective = getEffectiveRoom(room);
    return {
      room: effective,
      charge: calculateRoomCharge(effective),
    };
  });
  renderBreakdownChart(els.breakdownChartContainer, items);
}

function renderTrendSection() {
  const allSeries = collectTrendSeries(state.history, state.rooms);
  const validKeys = new Set(allSeries.map((s) => s.key));

  for (const key of [...activeTrendSeries]) {
    if (!validKeys.has(key)) {
      activeTrendSeries.delete(key);
    }
  }
  if (activeTrendSeries.size === 0) {
    activeTrendSeries.add("__total__");
  }

  els.trendSeriesFilters.innerHTML = "";
  for (const s of allSeries) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `pill-btn ${activeTrendSeries.has(s.key) ? "is-active" : ""}`;
    btn.setAttribute("aria-pressed", activeTrendSeries.has(s.key) ? "true" : "false");
    btn.innerHTML = `<span class="pill-dot" style="background:${s.color}"></span>${escapeHtml(s.label)}`;

    btn.addEventListener("click", () => {
      if (activeTrendSeries.has(s.key)) {
        if (activeTrendSeries.size === 1) return; // keep at least one series active
        activeTrendSeries.delete(s.key);
      } else {
        activeTrendSeries.add(s.key);
      }
      renderTrendSection();
    });

    els.trendSeriesFilters.appendChild(btn);
  }

  renderTrendChart(els.trendChartContainer, state.history, {
    range: trendRange,
    activeSeriesKeys: activeTrendSeries,
    rooms: state.rooms,
  });
}

function renderHistoryTable() {
  const history = Array.isArray(state.history) ? state.history : [];

  // Collect columns consistently: current rooms first, then any historical room names
  const roomColumns = [];
  const seenCols = new Set();
  for (const r of state.rooms) {
    if (r?.name && !seenCols.has(r.name)) {
      seenCols.add(r.name);
      roomColumns.push(r.name);
    }
  }
  for (const entry of history) {
    if (entry?.rooms && typeof entry.rooms === "object") {
      for (const name of Object.keys(entry.rooms)) {
        if (!seenCols.has(name)) {
          seenCols.add(name);
          roomColumns.push(name);
        }
      }
    }
  }

  const query = historySearchQuery.trim().toLowerCase();
  const filtered = history
    .filter((entry) => {
      if (!query) return true;
      if (String(entry.date).toLowerCase().includes(query)) return true;
      return Object.keys(entry.rooms || {}).some((name) =>
        name.toLowerCase().includes(query)
      );
    })
    .sort((a, b) =>
      historySortDesc
        ? String(b.date).localeCompare(String(a.date))
        : String(a.date).localeCompare(String(b.date))
    );

  els.historyCountBadge.textContent = `${filtered.length} 筆`;

  // Render thead
  els.historyThead.innerHTML = `
    <tr>
      <th>結算日期</th>
      ${roomColumns.map((col) => `<th>${escapeHtml(col)}</th>`).join("")}
      <th>當期總計</th>
    </tr>
  `;

  if (filtered.length === 0) {
    els.historyTbody.innerHTML = `
      <tr>
        <td colspan="${roomColumns.length + 2}" style="text-align:center;color:var(--text-muted);padding:20px;">
          找不到符合條件的歷史紀錄
        </td>
      </tr>
    `;
    return;
  }

  els.historyTbody.innerHTML = filtered
    .map((entry) => {
      const cells = roomColumns
        .map((col) => {
          const val = entry.rooms?.[col];
          const conflicts = Object.hasOwn(entry.conflicts ?? {}, col) ? entry.conflicts[col] : [];
          return `<td class="tabular-nums">${
            typeof val === "number" ? formatNtd(val) : "—"
          }${conflicts.length ? `<small><br>待核對：${conflicts.map(formatNtd).join("、")}</small>` : ""}</td>`;
        })
        .join("");
      return `
        <tr>
          <td class="tabular-nums">${escapeHtml(entry.date)}</td>
          ${cells}
          <td class="tabular-nums history-total-cell">${formatNtd(entry.total)}</td>
        </tr>
      `;
    })
    .join("");
}

function renderAll() {
  syncHeaderControls();
  renderKpis();
  renderRooms();
  renderTrendSection();
  renderBreakdownOnly();
  renderHistoryTable();
  if (cloudSession) applyCloudPermissions();
}

function applyCloudPermissions() {
  const viewer = cloudSession.role === "viewer";
  els.modeBadge.textContent = viewer ? "雲端帳本 · 唯讀" : "雲端帳本 · 房東";
  els.modeBadge.removeAttribute("title");
  document.getElementById("ledgerStorageNote").textContent = "雲端帳本限獲授權的帳號存取";
  for (const control of document.querySelectorAll(
    "#roomsGrid input, #roomsGrid [data-role='editRoom'], #btnAddRoom, #btnImportJson, #btnRollover, #billingDateInput, #smsFooterInput"
  )) control.disabled = viewer;
  els.btnResetDemo.disabled = true;
}

function bindCloudLedger() {
  if (!cloudConfig.url || !cloudConfig.publishableKey) return;
  const client = createCloudLedger(cloudConfig);
  const controls = document.getElementById("cloudControls");
  const form = document.getElementById("cloudLogin");
  const status = document.getElementById("cloudStatus");
  const save = document.getElementById("cloudSave");
  const refresh = document.getElementById("cloudRefresh");
  const logout = document.getElementById("cloudLogout");
  controls.hidden = false;

  const run = async (button, task) => {
    button.disabled = true;
    try { await task(); }
    catch (error) { status.textContent = error.message; }
    finally { button.disabled = false; }
  };
  form.addEventListener("submit", event => {
    event.preventDefault();
    const fields = new FormData(form);
    form.reset();
    void run(form.querySelector("button"), async () => {
      const session = await client.signIn(fields.get("email").trim(), fields.get("password"));
      const ledger = await client.load(session.token);
      if (!ledger && session.role === "viewer") throw new Error("房東尚未建立雲端帳本");
      cloudSession = session;
      cloudRevision = ledger?.revision ?? 0;
      if (ledger) state = ledger.state;
      meterDrafts.clear();
      form.hidden = true;
      save.hidden = session.role !== "owner";
      refresh.hidden = logout.hidden = false;
      status.textContent = ledger ? "已載入最新雲端帳本" : "首次設定：請確認是私人帳本，再點「儲存到雲端」";
      renderAll();
    });
  });
  save.addEventListener("click", () => void run(save, async () => {
    if (state.rooms.some(room => Object.values(meterDrafts.get(room.id) ?? {}).some(value =>
      !String(value).trim() || !Number.isFinite(Number(value)) || Number(value) < 0
    ))) throw new Error("請先修正尚未完成的電錶輸入");
    const draft = JSON.stringify(state);
    cloudRevision = await client.save(cloudSession.token, cloudRevision, JSON.parse(draft));
    cloudDirty = JSON.stringify(state) !== draft;
    if (!cloudDirty) meterDrafts.clear();
    status.textContent = cloudDirty ? "已儲存先前版本，另有變更待儲存" : "已儲存到雲端";
  }));
  refresh.addEventListener("click", () => void run(refresh, async () => {
    if (cloudDirty || meterDrafts.size) throw new Error("請先處理未儲存的變更");
    const ledger = await client.load(cloudSession.token);
    if (cloudDirty || meterDrafts.size) throw new Error("請先處理未儲存的變更");
    if (!ledger) throw new Error("房東尚未建立雲端帳本");
    state = ledger.state;
    cloudRevision = ledger.revision;
    renderAll();
    status.textContent = "已載入最新雲端帳本";
  }));
  logout.addEventListener("click", () => {
    if ((cloudDirty || meterDrafts.size) && !window.confirm("尚有未儲存的變更，確定登出？")) return;
    cloudDirty = false;
    meterDrafts.clear();
    window.location.reload();
  });
  window.addEventListener("beforeunload", event => {
    if (!cloudSession || (!cloudDirty && !meterDrafts.size)) return;
    event.preventDefault();
    event.returnValue = "";
  });
}

// Modals helpers
function openModal(modalEl) {
  modalEl.hidden = false;
}

function closeModal(modalEl) {
  modalEl.hidden = true;
}

function openRoomModal(roomId = null) {
  els.roomFormErrorBox.hidden = true;
  els.roomFormErrorBox.textContent = "";

  if (roomId) {
    const room = state.rooms.find((r) => r.id === roomId);
    if (!room) return;
    els.roomModalTitle.textContent = "編輯房間設定";
    els.editRoomId.value = room.id;
    els.editRoomName.value = room.name;
    els.editTenantName.value = room.tenantName;
    els.editRoomRent.value = String(room.rent);
    els.editRoomRate.value = String(room.rate);
    els.btnDeleteRoom.hidden = state.rooms.length <= 1;
  } else {
    els.roomModalTitle.textContent = "新增房間";
    els.editRoomId.value = "";
    els.editRoomName.value = "";
    els.editTenantName.value = "";
    els.editRoomRent.value = "7500";
    els.editRoomRate.value = "7";
    els.btnDeleteRoom.hidden = true;
  }
  openModal(els.roomModal);
  els.editRoomName.focus();
}

// Wire top controls & modals
function bindEvents() {
  els.billingDateInput.addEventListener("change", (e) => {
    const val = e.target.value;
    if (formatMonthDay(val)) {
      state.billingDate = val;
      saveState(state);
    }
    refreshRoomSmsPreviewsOnly();
  });

  els.smsFooterInput.addEventListener("input", (e) => {
    state.smsFooter = e.target.value;
    saveState(state);
    refreshRoomSmsPreviewsOnly();
  });

  // Copy all SMS
  els.btnCopyAllSms.addEventListener("click", async () => {
    const messages = [];
    for (const room of state.rooms) {
      const effective = getEffectiveRoom(room);
      const sms = generateSmsText(effective, state.billingDate, state.smsFooter);
      if (!sms.isValid) {
        showToast(
          `「${room.name}」資料有誤（${sms.errors[0]}），已取消複製全部簡訊`,
          "error"
        );
        return;
      }
      messages.push(`【${room.name}】\n${sms.text}`);
    }

    const ok = await copyTextToClipboard(messages.join("\n\n"));
    if (ok) {
      showToast(`已複製全部 ${messages.length} 位房客簡訊`);
    } else {
      showToast("複製失敗，請確認瀏覽器剪貼簿權限", "error");
    }
  });

  // Export JSON
  els.btnExportJson.addEventListener("click", () => {
    const json = exportStateJson(state);
    const blob = new Blob([json], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `taipei-cat-rent-backup-${state.billingDate || "export"}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    showToast("已匯出 JSON 備份檔");
  });

  // Import JSON modal
  els.btnImportJson.addEventListener("click", () => {
    els.importErrorBox.hidden = true;
    els.importErrorBox.textContent = "";
    els.importJsonTextarea.value = "";
    els.importFileInput.value = "";
    openModal(els.importModal);
  });

  const handleImportFile = (file) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      els.importJsonTextarea.value = String(reader.result || "");
      els.importErrorBox.hidden = true;
    };
    reader.onerror = () => {
      els.importErrorBox.textContent = "讀取檔案失敗，請重試";
      els.importErrorBox.hidden = false;
    };
    reader.readAsText(file, "utf-8");
  };

  els.importFileInput.addEventListener("change", (e) => {
    handleImportFile(e.target.files?.[0]);
  });

  els.importDropZone.addEventListener("dragover", (e) => {
    e.preventDefault();
    els.importDropZone.classList.add("is-dragover");
  });
  els.importDropZone.addEventListener("dragleave", () => {
    els.importDropZone.classList.remove("is-dragover");
  });
  els.importDropZone.addEventListener("drop", (e) => {
    e.preventDefault();
    els.importDropZone.classList.remove("is-dragover");
    handleImportFile(e.dataTransfer?.files?.[0]);
  });

  els.btnConfirmImport.addEventListener("click", () => {
    try {
      const imported = parseImportedJson(els.importJsonTextarea.value);
      meterDrafts.clear();
      state = imported;
      saveState(state);
      closeModal(els.importModal);
      renderAll();
      showToast(
        state.mode === "private"
          ? `已成功匯入私人帳本（${state.rooms.length} 間房，${state.history.length} 筆歷史）`
          : "已成功匯入 JSON 備份"
      );
    } catch (err) {
      els.importErrorBox.textContent = err instanceof Error ? err.message : "匯入失敗";
      els.importErrorBox.hidden = false;
    }
  });

  // Rollover modal
  els.btnRollover.addEventListener("click", () => {
    els.rolloverErrorBox.hidden = true;
    els.rolloverErrorBox.textContent = "";
    const suggested = suggestNextMonthDate(state.billingDate);
    els.nextBillingDateInput.value = suggested;

    const effectiveRooms = state.rooms.map(getEffectiveRoom);
    const summary = calculateSummary(effectiveRooms);
    els.rolloverSummaryText.textContent = `即將把本期（${state.billingDate}，應收總計 ${formatNtd(summary.grandTotal)}）封存至歷史紀錄，並進入下一個計費月份：`;

    if (summary.hasErrors) {
      els.rolloverErrorBox.textContent = "目前有房間電錶度數異常，請先修正後再執行結轉。";
      els.rolloverErrorBox.hidden = false;
    }
    openModal(els.rolloverModal);
  });

  els.btnConfirmRollover.addEventListener("click", () => {
    try {
      const nextDate = els.nextBillingDateInput.value;
      const effectiveState = {
        ...state,
        rooms: state.rooms.map(getEffectiveRoom),
      };
      const nextState = rolloverToNextMonth(effectiveState, nextDate);
      meterDrafts.clear();
      state = nextState;
      saveState(state);
      closeModal(els.rolloverModal);
      renderAll();
      showToast(`已結轉至 ${nextState.billingDate}`);
    } catch (err) {
      els.rolloverErrorBox.textContent = err instanceof Error ? err.message : "結轉失敗";
      els.rolloverErrorBox.hidden = false;
    }
  });

  // Reset modal
  els.btnResetDemo.addEventListener("click", () => {
    openModal(els.resetModal);
  });
  els.btnConfirmReset.addEventListener("click", () => {
    meterDrafts.clear();
    state = resetToDemo();
    closeModal(els.resetModal);
    renderAll();
    showToast("已重設為範例展示模式");
  });

  // Add / Edit room modal
  els.btnAddRoom.addEventListener("click", () => openRoomModal(null));

  els.roomSettingsForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const id = els.editRoomId.value.trim();
    const name = canonicalRoomName(els.editRoomName.value);
    const tenantName = els.editTenantName.value.trim();
    const rent = Number(els.editRoomRent.value);
    const rate = Number(els.editRoomRate.value);

    if (!name || !tenantName) {
      els.roomFormErrorBox.textContent = "請填寫房間名稱與房客稱呼";
      els.roomFormErrorBox.hidden = false;
      return;
    }
    if (!Number.isFinite(rent) || rent < 0 || !Number.isFinite(rate) || rate < 0) {
      els.roomFormErrorBox.textContent = "房租與每度電費必須為非負數字";
      els.roomFormErrorBox.hidden = false;
      return;
    }

    if (id) {
      const room = state.rooms.find((r) => r.id === id);
      if (room) {
        room.name = name;
        room.tenantName = tenantName;
        room.rent = rent;
        room.rate = rate;
      }
      showToast(`已更新「${name}」設定`);
    } else {
      const newId = `room-${Date.now()}`;
      state.rooms.push({
        id: newId,
        name,
        tenantName,
        previousMeter: 0,
        currentMeter: 0,
        rate,
        rent,
        paid: false,
      });
      showToast(`已新增房間「${name}」`);
    }

    saveState(state);
    closeModal(els.roomModal);
    renderAll();
  });

  els.btnDeleteRoom.addEventListener("click", () => {
    const id = els.editRoomId.value.trim();
    if (!id || state.rooms.length <= 1) return;
    const target = state.rooms.find((r) => r.id === id);
    state.rooms = state.rooms.filter((r) => r.id !== id);
    meterDrafts.delete(id);
    saveState(state);
    closeModal(els.roomModal);
    renderAll();
    if (target) {
      showToast(`已移除「${target.name}」`);
    }
  });

  // Trend range buttons
  document.querySelectorAll(".range-pills .pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      trendRange = btn.dataset.range || "6";
      document.querySelectorAll(".range-pills .pill-btn").forEach((b) => {
        b.classList.toggle("is-active", b === btn);
      });
      renderTrendSection();
    });
  });

  // History controls
  els.historySearchInput.addEventListener("input", (e) => {
    historySearchQuery = e.target.value;
    renderHistoryTable();
  });

  els.btnToggleSort.addEventListener("click", () => {
    historySortDesc = !historySortDesc;
    els.btnToggleSort.textContent = historySortDesc ? "日期：新 → 舊" : "日期：舊 → 新";
    renderHistoryTable();
  });

  els.btnToggleHistory.addEventListener("click", () => {
    historyCollapsed = !historyCollapsed;
    els.historyTableWrapper.hidden = historyCollapsed;
    els.btnToggleHistory.textContent = historyCollapsed ? "展開表格" : "收合表格";
    els.btnToggleHistory.setAttribute("aria-expanded", historyCollapsed ? "false" : "true");
  });

  // Close buttons & backdrop click
  document.querySelectorAll("[data-close-modal]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.getAttribute("data-close-modal");
      const modal = targetId ? document.getElementById(targetId) : null;
      if (modal) closeModal(modal);
    });
  });

  document.querySelectorAll(".modal-backdrop").forEach((backdrop) => {
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) {
        closeModal(backdrop);
      }
    });
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      document.querySelectorAll(".modal-backdrop:not([hidden])").forEach((m) => {
        closeModal(m);
      });
    }
  });
}

bindEvents();
renderAll();
bindCloudLedger();
