/**
 * Core rent & electricity calculation utilities (browser + Node 24 ES module).
 */

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function toFiniteNumber(value) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : NaN;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return NaN;
    const parsed = Number(trimmed);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return NaN;
}

function roundClean(value) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

/**
 * Formats an ISO date string ("YYYY-MM-DD") into "MM/DD".
 * Returns "" for invalid or non-existent calendar dates.
 *
 * @param {string} isoDate
 * @returns {string}
 */
export function formatMonthDay(isoDate) {
  if (typeof isoDate !== "string") return "";
  const match = ISO_DATE_RE.exec(isoDate.trim());
  if (!match) return "";

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (month < 1 || month > 12 || day < 1 || day > 31) return "";

  const utcDate = new Date(Date.UTC(year, month - 1, day));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return "";
  }

  return `${String(month).padStart(2, "0")}/${String(day).padStart(2, "0")}`;
}

/**
 * Calculates electricity usage, electricity fee, and total rent for a room.
 *
 * @param {object} room
 * @returns {{ diff: number, electricityFee: number, total: number, errors: string[], warnings: string[], isValid: boolean }}
 */
export function calculateRoomCharge(room) {
  const errors = [];
  const warnings = [];

  if (!room || typeof room !== "object") {
    return {
      diff: 0,
      electricityFee: 0,
      total: 0,
      errors: ["房間資料格式無效"],
      warnings,
      isValid: false,
    };
  }

  const previousMeter = toFiniteNumber(room.previousMeter);
  const currentMeter = toFiniteNumber(room.currentMeter);
  const rate = toFiniteNumber(room.rate);
  const rent = toFiniteNumber(room.rent);

  if (Number.isNaN(previousMeter)) {
    errors.push("上月電錶度數必須為有效數字");
  } else if (previousMeter < 0) {
    errors.push("上月電錶度數不可為負數");
  }

  if (Number.isNaN(currentMeter)) {
    errors.push("本月電錶度數必須為有效數字");
  } else if (currentMeter < 0) {
    errors.push("本月電錶度數不可為負數");
  }

  if (Number.isNaN(rate)) {
    errors.push("電費單價必須為有效數字");
  } else if (rate < 0) {
    errors.push("電費單價不可為負數");
  }

  if (Number.isNaN(rent)) {
    errors.push("每月房租必須為有效數字");
  } else if (rent < 0) {
    errors.push("每月房租不可為負數");
  }

  if (
    !Number.isNaN(previousMeter) &&
    !Number.isNaN(currentMeter) &&
    previousMeter >= 0 &&
    currentMeter >= 0 &&
    currentMeter < previousMeter
  ) {
    errors.push("本月電錶度數不可小於上月電錶度數");
  }

  if (errors.length > 0) {
    return {
      diff: 0,
      electricityFee: 0,
      total: !Number.isNaN(rent) && rent >= 0 ? rent : 0,
      errors,
      warnings,
      isValid: false,
    };
  }

  const diff = roundClean(currentMeter - previousMeter);
  const electricityFee = roundClean(diff * rate);
  const total = roundClean(rent + electricityFee);

  if (diff > 1000) {
    warnings.push(`本月用電度數偏高（${diff} 度），請再次確認電錶讀數`);
  }

  return {
    diff,
    electricityFee,
    total,
    errors,
    warnings,
    isValid: true,
  };
}

/**
 * Generates the exact Excel-compatible rent notice SMS text for a room.
 *
 * @param {object} room
 * @param {string} billingDate
 * @param {string} [smsFooter=""]
 * @returns {{ text: string, isValid: boolean, errors: string[] }}
 */
export function generateSmsText(room, billingDate, smsFooter = "") {
  const charge = calculateRoomCharge(room);
  const errors = [...charge.errors];

  const mmdd = formatMonthDay(billingDate);
  if (!mmdd) {
    errors.push("結算日期格式無效，請使用 YYYY-MM-DD");
  }

  const tenantName =
    typeof room?.tenantName === "string" ? room.tenantName.trim() : "";
  if (!tenantName) {
    errors.push("請輸入房客稱呼");
  }

  if (errors.length > 0) {
    return {
      text: "",
      isValid: false,
      errors,
    };
  }

  const currentMeter = toFiniteNumber(room.currentMeter);
  const rate = toFiniteNumber(room.rate);
  const rent = toFiniteNumber(room.rent);

  let text =
    `房客${tenantName}妳好：至${mmdd}為止，電錶度數為 ${currentMeter}，` +
    `雜電費為${charge.diff}*${rate}=${charge.electricityFee}元，` +
    `連同房租 ${rent} 共 ${charge.total}元，請抽空繳納，謝謝`;

  if (typeof smsFooter === "string" && smsFooter.trim() !== "") {
    text += `\n${smsFooter.trim()}`;
  }

  return {
    text,
    isValid: true,
    errors: [],
  };
}

/**
 * Summarizes totals and payment status across all rooms.
 *
 * @param {Array<object>} rooms
 * @returns {{ totalRent: number, totalElectricity: number, grandTotal: number, totalUsage: number, paidCount: number, roomCount: number, hasErrors: boolean }}
 */
export function calculateSummary(rooms) {
  if (!Array.isArray(rooms)) {
    return {
      totalRent: 0,
      totalElectricity: 0,
      grandTotal: 0,
      totalUsage: 0,
      paidCount: 0,
      roomCount: 0,
      hasErrors: true,
    };
  }

  let totalRent = 0;
  let totalElectricity = 0;
  let grandTotal = 0;
  let totalUsage = 0;
  let paidCount = 0;
  let hasErrors = false;

  for (const room of rooms) {
    const charge = calculateRoomCharge(room);
    if (!charge.isValid) {
      hasErrors = true;
    }

    const rentVal = toFiniteNumber(room?.rent);
    if (!Number.isNaN(rentVal) && rentVal >= 0) {
      totalRent = roundClean(totalRent + rentVal);
    }

    if (charge.isValid) {
      totalElectricity = roundClean(totalElectricity + charge.electricityFee);
      grandTotal = roundClean(grandTotal + charge.total);
      totalUsage = roundClean(totalUsage + charge.diff);
    } else if (!Number.isNaN(rentVal) && rentVal >= 0) {
      grandTotal = roundClean(grandTotal + rentVal);
    }

    if (room?.paid === true) {
      paidCount += 1;
    }
  }

  return {
    totalRent,
    totalElectricity,
    grandTotal,
    totalUsage,
    paidCount,
    roomCount: rooms.length,
    hasErrors,
  };
}

/**
 * Rolls over the current billing cycle to the next month,
 * recording/updating the current month's totals in history,
 * advancing previousMeter to currentMeter, and resetting paid flags.
 *
 * @param {object} state
 * @param {string} nextBillingDate
 * @returns {object}
 */
export function rolloverToNextMonth(state, nextBillingDate) {
  if (!state || typeof state !== "object" || !Array.isArray(state.rooms)) {
    throw new Error("帳本狀態無效，無法結轉下個月");
  }
  if (!formatMonthDay(state.billingDate)) {
    throw new Error("目前結算日期格式無效，無法結轉");
  }
  if (!formatMonthDay(nextBillingDate)) {
    throw new Error("下期結算日期格式無效，請使用 YYYY-MM-DD");
  }

  const summary = calculateSummary(state.rooms);
  if (summary.hasErrors) {
    throw new Error("部分房間度數或金額有誤，請先修正後再結轉");
  }

  const roomTotals = {};
  for (const room of state.rooms) {
    const charge = calculateRoomCharge(room);
    roomTotals[room.name] = charge.total;
  }

  const entry = {
    date: state.billingDate,
    rooms: roomTotals,
    total: summary.grandTotal,
  };

  const existingHistory = Array.isArray(state.history)
    ? state.history.map((item) => ({
        date: item.date,
        rooms: { ...item.rooms },
        total: item.total,
      }))
    : [];

  const existingIdx = existingHistory.findIndex(
    (item) => item.date === state.billingDate
  );
  if (existingIdx >= 0) {
    existingHistory[existingIdx] = entry;
  } else {
    existingHistory.push(entry);
  }

  existingHistory.sort((a, b) => a.date.localeCompare(b.date));

  const nextRooms = state.rooms.map((room) => {
    const meter = toFiniteNumber(room.currentMeter);
    return {
      ...room,
      previousMeter: meter,
      currentMeter: meter,
      paid: false,
    };
  });

  return {
    ...state,
    billingDate: nextBillingDate,
    rooms: nextRooms,
    history: existingHistory,
  };
}
