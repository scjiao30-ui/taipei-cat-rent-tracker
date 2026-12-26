import { formatMonthDay } from "./calculator.js";
import { createDemoState } from "./demo-data.js";
import { canonicalRoomName, migrateHistoryEntry } from "./room-names.js";

export const STORAGE_KEY = "taipei-cat-rent-tracker:v1";

function isPlainObject(value) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isNonNegativeFiniteNumber(value) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/**
 * Parses and validates an imported JSON string against schema v1.
 * Throws a descriptive Traditional Chinese Error on invalid JSON or schema.
 *
 * @param {string} jsonText
 * @returns {object}
 */
export function parseImportedJson(jsonText) {
  if (typeof jsonText !== "string" || jsonText.trim() === "") {
    throw new Error("匯入失敗：JSON 內容不可為空白");
  }

  let data;
  try {
    data = JSON.parse(jsonText);
  } catch {
    throw new Error("匯入失敗：JSON 格式錯誤，請確認檔案內容是否完整且符合 JSON 語法");
  }

  if (!isPlainObject(data)) {
    throw new Error("匯入失敗：帳本資料根節點必須為 JSON 物件");
  }

  if (data.version !== 1) {
    throw new Error("匯入失敗：不支援的帳本版本（version 必須為 1）");
  }

  if (data.mode !== "demo" && data.mode !== "private") {
    throw new Error("匯入失敗：帳本模式（mode）必須為 \"demo\" 或 \"private\"");
  }

  if (typeof data.billingDate !== "string" || !formatMonthDay(data.billingDate)) {
    throw new Error("匯入失敗：結算日期（billingDate）格式錯誤，必須為有效的 YYYY-MM-DD");
  }

  if (data.smsFooter !== undefined && typeof data.smsFooter !== "string") {
    throw new Error("匯入失敗：簡訊附註（smsFooter）必須為文字");
  }

  if (!Array.isArray(data.rooms) || data.rooms.length === 0) {
    throw new Error("匯入失敗：房間清單（rooms）必須為非空陣列");
  }

  const rooms = data.rooms.map((room, index) => {
    const label = `第 ${index + 1} 間房`;
    if (!isPlainObject(room)) {
      throw new Error(`匯入失敗：${label}資料必須為物件`);
    }
    if (typeof room.name !== "string" || room.name.trim() === "") {
      throw new Error(`匯入失敗：${label}缺少有效的房間名稱（name）`);
    }
    if (typeof room.tenantName !== "string") {
      throw new Error(`匯入失敗：${label}（${room.name}）的房客稱呼（tenantName）必須為文字`);
    }
    if (room.id !== undefined && (typeof room.id !== "string" || room.id.trim() === "")) {
      throw new Error(`匯入失敗：${label}（${room.name}）的識別碼（id）必須為非空文字`);
    }
    if (!isNonNegativeFiniteNumber(room.previousMeter)) {
      throw new Error(`匯入失敗：${label}（${room.name}）的上月電錶度數（previousMeter）必須為非負數字`);
    }
    if (!isNonNegativeFiniteNumber(room.currentMeter)) {
      throw new Error(`匯入失敗：${label}（${room.name}）的本月電錶度數（currentMeter）必須為非負數字`);
    }
    if (!isNonNegativeFiniteNumber(room.rate)) {
      throw new Error(`匯入失敗：${label}（${room.name}）的電費單價（rate）必須為非負數字`);
    }
    if (!isNonNegativeFiniteNumber(room.rent)) {
      throw new Error(`匯入失敗：${label}（${room.name}）的每月房租（rent）必須為非負數字`);
    }
    if (room.paid !== undefined && typeof room.paid !== "boolean") {
      throw new Error(`匯入失敗：${label}（${room.name}）的繳費狀態（paid）必須為布林值`);
    }

    return {
      id: typeof room.id === "string" ? room.id.trim() : `room-${index + 1}`,
      name: canonicalRoomName(room.name),
      tenantName: room.tenantName.trim(),
      previousMeter: room.previousMeter,
      currentMeter: room.currentMeter,
      rate: room.rate,
      rent: room.rent,
      paid: room.paid ?? false,
    };
  });

  if (!Array.isArray(data.history)) {
    throw new Error("匯入失敗：歷史紀錄（history）必須為陣列");
  }

  const history = data.history.map((entry, index) => {
    const label = `第 ${index + 1} 筆歷史紀錄`;
    if (!isPlainObject(entry)) {
      throw new Error(`匯入失敗：${label}必須為物件`);
    }
    if (typeof entry.date !== "string" || !formatMonthDay(entry.date)) {
      throw new Error(`匯入失敗：${label}的日期（date）必須為有效的 YYYY-MM-DD`);
    }
    if (!isPlainObject(entry.rooms)) {
      throw new Error(`匯入失敗：${label}的各房金額（rooms）必須為物件`);
    }
    const cleanRooms = Object.create(null);
    for (const [roomName, amount] of Object.entries(entry.rooms)) {
      if (typeof amount !== "number" || !Number.isFinite(amount)) {
        throw new Error(`匯入失敗：${label}中「${roomName}」的金額必須為有效數字`);
      }
      cleanRooms[roomName] = amount;
    }
    if (typeof entry.total !== "number" || !Number.isFinite(entry.total)) {
      throw new Error(`匯入失敗：${label}的總金額（total）必須為有效數字`);
    }

    if (entry.conflicts !== undefined && (!isPlainObject(entry.conflicts) ||
      Object.values(entry.conflicts).some(amounts => !Array.isArray(amounts) || amounts.some(amount => !Number.isFinite(amount))))) {
      throw new Error(`匯入失敗：${label}的待核對金額必須為有效數字清單`);
    }

    return migrateHistoryEntry({
      date: entry.date,
      rooms: cleanRooms,
      total: entry.total,
      conflicts: entry.conflicts,
    });
  });

  return {
    version: 1,
    mode: data.mode,
    billingDate: data.billingDate,
    smsFooter: data.smsFooter ?? "",
    rooms,
    history,
  };
}

/**
 * Loads the persisted state from localStorage, falling back to createDemoState().
 * Safe to call in Node / SSR environments where localStorage is undefined.
 *
 * @returns {object}
 */
export function loadState() {
  if (typeof localStorage === "undefined") {
    return createDemoState();
  }

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createDemoState();
    }
    return parseImportedJson(raw);
  } catch {
    return createDemoState();
  }
}

/**
 * Saves the given state to localStorage.
 * Safe to call in Node / SSR environments where localStorage is undefined.
 *
 * @param {object} state
 * @returns {object}
 */
export function saveState(state) {
  if (typeof localStorage !== "undefined") {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }
  return state;
}

/**
 * Resets persisted storage back to the anonymized demo state and returns it.
 *
 * @returns {object}
 */
export function resetToDemo() {
  const demoState = createDemoState();
  if (typeof localStorage !== "undefined") {
    localStorage.removeItem(STORAGE_KEY);
  }
  return demoState;
}

/**
 * Serializes a state object into formatted JSON for backup export.
 *
 * @param {object} state
 * @returns {string}
 */
export function exportStateJson(state) {
  return JSON.stringify(state, null, 2);
}
