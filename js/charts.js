/**
 * Pure SVG interactive data visualization components (zero external libraries).
 * Compatible with ES modules in browser and syntax-checkable via Node.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

const SERIES_PALETTE = [
  "#c96231", // warm terracotta (total)
  "#3b7a68", // sage green
  "#4c72b0", // slate blue
  "#b56576", // muted plum
  "#d49a3a", // honey ochre
  "#6d597a", // twilight purple
  "#2a9d8f", // teal
];

function createSvgElement(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, val] of Object.entries(attrs)) {
    if (val !== undefined && val !== null) {
      el.setAttribute(key, String(val));
    }
  }
  return el;
}

function formatCurrency(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return "NT$ 0";
  return `NT$ ${Math.round(num).toLocaleString("en-US")}`;
}

function formatShortDate(isoDate) {
  if (typeof isoDate !== "string") return "";
  const parts = isoDate.split("-");
  if (parts.length >= 2) {
    return `${parts[0].slice(2)}/${parts[1]}`;
  }
  return isoDate;
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function computeNiceTicks(minVal, maxVal, tickCount = 5) {
  const safeMin = Math.min(0, minVal);
  const safeMax = maxVal <= safeMin ? safeMin + 1000 : maxVal;
  const rawStep = (safeMax - safeMin) / Math.max(1, tickCount - 1);
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const normalized = rawStep / magnitude;
  let niceNormalized = 1;
  if (normalized > 5) niceNormalized = 10;
  else if (normalized > 2) niceNormalized = 5;
  else if (normalized > 1) niceNormalized = 2;

  const step = niceNormalized * magnitude;
  const ceiling = Math.ceil(safeMax / step) * step;
  const ticks = [];
  for (let v = 0; v <= ceiling + step * 0.001; v += step) {
    ticks.push(Math.round(v));
  }
  return { ticks, max: ceiling };
}

function ensureTooltip(container) {
  let tip = container.querySelector(".chart-tooltip");
  if (!tip) {
    tip = document.createElement("div");
    tip.className = "chart-tooltip";
    tip.hidden = true;
    container.appendChild(tip);
  }
  return tip;
}

function positionTooltip(container, tooltip, clientX, clientY) {
  const rect = container.getBoundingClientRect();
  const tipWidth = tooltip.offsetWidth || 190;
  const tipHeight = tooltip.offsetHeight || 90;

  let left = clientX - rect.left + 14;
  let top = clientY - rect.top - tipHeight / 2;

  if (left + tipWidth > rect.width - 6) {
    left = clientX - rect.left - tipWidth - 14;
  }
  if (left < 6) left = 6;
  if (top < 6) top = 6;
  if (top + tipHeight > rect.height - 6) {
    top = Math.max(6, rect.height - tipHeight - 6);
  }

  tooltip.style.left = `${left}px`;
  tooltip.style.top = `${top}px`;
}

/**
 * Derive series metadata (Total + each room name across history & current rooms).
 */
export function collectTrendSeries(history, rooms = []) {
  const roomNames = [];
  const seen = new Set();

  for (const room of rooms) {
    if (room?.name && !seen.has(room.name)) {
      seen.add(room.name);
      roomNames.push(room.name);
    }
  }
  for (const entry of history || []) {
    if (entry?.rooms && typeof entry.rooms === "object") {
      for (const key of Object.keys(entry.rooms)) {
        if (!seen.has(key)) {
          seen.add(key);
          roomNames.push(key);
        }
      }
    }
  }

  const series = [
    { key: "__total__", label: "全部總計", color: SERIES_PALETTE[0], isTotal: true },
  ];
  roomNames.forEach((name, idx) => {
    series.push({
      key: name,
      label: name,
      color: SERIES_PALETTE[(idx + 1) % SERIES_PALETTE.length],
      isTotal: false,
    });
  });

  return series;
}

/**
 * Render Chart 1: Monthly Total & Per-Room Trend Line/Area Chart.
 *
 * @param {HTMLElement} container
 * @param {Array<{date: string, rooms: Object<string, number>, total: number}>} history
 * @param {object} options
 * @param {"6"|"12"|"all"} options.range
 * @param {Set<string>} options.activeSeriesKeys
 * @param {Array<{name: string}>} options.rooms
 */
export function renderTrendChart(container, history, options = {}) {
  if (!container) return;
  const {
    range = "6",
    activeSeriesKeys = new Set(["__total__"]),
    rooms = [],
  } = options;

  container.innerHTML = "";

  const sortedHistory = [...(history || [])].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );

  let sliced = sortedHistory;
  if (range === "6") sliced = sortedHistory.slice(-6);
  else if (range === "12") sliced = sortedHistory.slice(-12);

  if (sliced.length === 0) {
    container.innerHTML = `<div class="chart-empty">尚無歷史收租紀錄，結轉後將自動累積趨勢資料</div>`;
    return;
  }

  const allSeries = collectTrendSeries(sortedHistory, rooms);
  const visibleSeries = allSeries.filter((s) => activeSeriesKeys.has(s.key));
  const effectiveSeries = visibleSeries.length > 0 ? visibleSeries : [allSeries[0]];

  // Gather values to scale Y-axis
  let maxVal = 0;
  for (const row of sliced) {
    for (const s of effectiveSeries) {
      const val = s.isTotal ? Number(row.total) : Number(row.rooms?.[s.key] ?? 0);
      if (Number.isFinite(val) && val > maxVal) maxVal = val;
    }
  }

  const { ticks, max: yMax } = computeNiceTicks(0, maxVal, 5);

  const width = 680;
  const height = 290;
  const pad = { top: 18, right: 20, bottom: 42, left: 64 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const svg = createSvgElement("svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": "每月收租趨勢折線圖",
  });

  const defs = createSvgElement("defs");
  const areaGrad = createSvgElement("linearGradient", {
    id: "trendTotalGrad",
    x1: "0",
    y1: "0",
    x2: "0",
    y2: "1",
  });
  areaGrad.appendChild(
    createSvgElement("stop", { offset: "0%", "stop-color": "#c96231", "stop-opacity": "0.24" })
  );
  areaGrad.appendChild(
    createSvgElement("stop", { offset: "100%", "stop-color": "#c96231", "stop-opacity": "0.02" })
  );
  defs.appendChild(areaGrad);
  svg.appendChild(defs);

  const getX = (idx) => {
    if (sliced.length === 1) return pad.left + plotW / 2;
    return pad.left + (idx / (sliced.length - 1)) * plotW;
  };
  const getY = (val) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;

  // Horizontal grid lines + Y labels
  for (const tick of ticks) {
    const y = getY(tick);
    svg.appendChild(
      createSvgElement("line", {
        x1: pad.left,
        y1: y,
        x2: width - pad.right,
        y2: y,
        stroke: "#eadfce",
        "stroke-dasharray": tick === 0 ? "" : "3 3",
        "stroke-width": 1,
      })
    );
    const label = createSvgElement("text", {
      x: pad.left - 8,
      y: y + 4,
      "text-anchor": "end",
      fill: "#6e5d54",
      "font-size": "11",
    });
    label.textContent = tick >= 1000 ? `${(tick / 1000).toFixed(tick % 1000 === 0 ? 0 : 1)}k` : `${tick}`;
    svg.appendChild(label);
  }

  // X-axis labels (thin out if many points)
  const labelStride = sliced.length > 14 ? Math.ceil(sliced.length / 8) : 1;
  sliced.forEach((row, idx) => {
    if (idx % labelStride !== 0 && idx !== sliced.length - 1) return;
    const x = getX(idx);
    const text = createSvgElement("text", {
      x,
      y: height - 14,
      "text-anchor": "middle",
      fill: "#6e5d54",
      "font-size": "11",
    });
    text.textContent = formatShortDate(row.date);
    svg.appendChild(text);
  });

  // Render area & lines for each active series
  for (const s of effectiveSeries) {
    const pts = sliced.map((row, idx) => {
      const val = s.isTotal ? Number(row.total) : Number(row.rooms?.[s.key] ?? 0);
      const safeVal = Number.isFinite(val) ? val : 0;
      return { x: getX(idx), y: getY(safeVal), val: safeVal };
    });

    if (s.isTotal && pts.length > 1) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      const baseY = getY(0);
      const areaPath =
        `M ${first.x} ${baseY} ` +
        pts.map((p) => `L ${p.x} ${p.y}`).join(" ") +
        ` L ${last.x} ${baseY} Z`;
      svg.appendChild(
        createSvgElement("path", {
          d: areaPath,
          fill: "url(#trendTotalGrad)",
        })
      );
    }

    if (pts.length > 1) {
      const linePath = pts.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x} ${p.y}`).join(" ");
      svg.appendChild(
        createSvgElement("path", {
          d: linePath,
          fill: "none",
          stroke: s.color,
          "stroke-width": s.isTotal ? "2.8" : "2.1",
          "stroke-linecap": "round",
          "stroke-linejoin": "round",
        })
      );
    }

    pts.forEach((p) => {
      svg.appendChild(
        createSvgElement("circle", {
          cx: p.x,
          cy: p.y,
          r: s.isTotal ? "4" : "3.2",
          fill: "#fffdf9",
          stroke: s.color,
          "stroke-width": "2.2",
        })
      );
    });
  }

  // Hover guideline & interactive hit columns
  const guideLine = createSvgElement("line", {
    x1: 0,
    y1: pad.top,
    x2: 0,
    y2: pad.top + plotH,
    stroke: "#b89f8d",
    "stroke-width": "1.2",
    "stroke-dasharray": "4 3",
    visibility: "hidden",
  });
  svg.appendChild(guideLine);

  const tooltip = ensureTooltip(container);

  const showPointTooltip = (idx, clientX, clientY) => {
    const row = sliced[idx];
    const x = getX(idx);
    guideLine.setAttribute("x1", String(x));
    guideLine.setAttribute("x2", String(x));
    guideLine.setAttribute("visibility", "visible");

    const rowsHtml = effectiveSeries
      .map((s) => {
        const val = s.isTotal ? Number(row.total) : Number(row.rooms?.[s.key] ?? 0);
        return `<div class="chart-tooltip-row">
          <span><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${s.color};margin-right:5px;"></span>${escapeHtml(s.label)}</span>
          <strong class="tabular-nums">${formatCurrency(val)}</strong>
        </div>`;
      })
      .join("");

    tooltip.innerHTML = `<div class="chart-tooltip-title">${escapeHtml(row.date)}</div>${rowsHtml}`;
    tooltip.hidden = false;
    positionTooltip(container, tooltip, clientX, clientY);
  };

  const hideTooltip = () => {
    guideLine.setAttribute("visibility", "hidden");
    tooltip.hidden = true;
  };

  const colWidth = sliced.length === 1 ? plotW : plotW / Math.max(1, sliced.length - 1);

  sliced.forEach((row, idx) => {
    const cx = getX(idx);
    const hitX = Math.max(pad.left, cx - colWidth / 2);
    const hitRight = Math.min(width - pad.right, cx + colWidth / 2);
    const hitRect = createSvgElement("rect", {
      x: hitX,
      y: pad.top,
      width: Math.max(12, hitRight - hitX),
      height: plotH,
      fill: "transparent",
      tabindex: "0",
      "aria-label": `${row.date} 總收租 ${formatCurrency(row.total)}`,
    });

    hitRect.addEventListener("mousemove", (e) => showPointTooltip(idx, e.clientX, e.clientY));
    hitRect.addEventListener("mouseenter", (e) => showPointTooltip(idx, e.clientX, e.clientY));
    hitRect.addEventListener("focus", () => {
      const svgRect = svg.getBoundingClientRect();
      const px = svgRect.left + (cx / width) * svgRect.width;
      const py = svgRect.top + svgRect.height * 0.35;
      showPointTooltip(idx, px, py);
    });
    hitRect.addEventListener("mouseleave", hideTooltip);
    hitRect.addEventListener("blur", hideTooltip);

    svg.appendChild(hitRect);
  });

  container.appendChild(svg);
  container.appendChild(tooltip);
}

/**
 * Render Chart 2: Current Month Breakdown (Rent vs Electricity stacked bars per room + electricity share).
 *
 * @param {HTMLElement} container
 * @param {Array<{room: object, charge: object}>} roomItems
 */
export function renderBreakdownChart(container, roomItems) {
  if (!container) return;
  container.innerHTML = "";

  if (!roomItems || roomItems.length === 0) {
    container.innerHTML = `<div class="chart-empty">尚無房間資料可顯示</div>`;
    return;
  }

  let maxTotal = 0;
  const rows = roomItems.map(({ room, charge }) => {
    const rent = Math.max(0, Number(room.rent) || 0);
    const elec = charge.isValid ? Math.max(0, Number(charge.electricityFee) || 0) : 0;
    const total = rent + elec;
    if (total > maxTotal) maxTotal = total;
    return {
      name: room.name || "未命名",
      tenantName: room.tenantName || "",
      rent,
      elec,
      total,
      diff: charge.isValid ? charge.diff : 0,
      isValid: charge.isValid,
      elecShare: total > 0 ? Math.round((elec / total) * 100) : 0,
    };
  });

  const { ticks, max: yMax } = computeNiceTicks(0, maxTotal, 5);

  const width = 540;
  const height = 290;
  const pad = { top: 24, right: 18, bottom: 48, left: 60 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const svg = createSvgElement("svg", {
    viewBox: `0 0 ${width} ${height}`,
    role: "img",
    "aria-label": "本月各房房租與電費結構長條圖",
  });

  const getY = (val) => pad.top + plotH - (Math.max(0, val) / yMax) * plotH;

  // Grid lines & Y-axis labels
  for (const tick of ticks) {
    const y = getY(tick);
    svg.appendChild(
      createSvgElement("line", {
        x1: pad.left,
        y1: y,
        x2: width - pad.right,
        y2: y,
        stroke: "#eadfce",
        "stroke-dasharray": tick === 0 ? "" : "3 3",
        "stroke-width": 1,
      })
    );
    const label = createSvgElement("text", {
      x: pad.left - 8,
      y: y + 4,
      "text-anchor": "end",
      fill: "#6e5d54",
      "font-size": "11",
    });
    label.textContent = tick >= 1000 ? `${(tick / 1000).toFixed(tick % 1000 === 0 ? 0 : 1)}k` : `${tick}`;
    svg.appendChild(label);
  }

  const tooltip = ensureTooltip(container);
  const slotW = plotW / rows.length;
  const barW = Math.min(58, Math.max(24, slotW * 0.54));

  rows.forEach((item, idx) => {
    const cx = pad.left + slotW * idx + slotW / 2;
    const barX = cx - barW / 2;

    const rentH = (item.rent / yMax) * plotH;
    const elecH = (item.elec / yMax) * plotH;
    const rentY = pad.top + plotH - rentH;
    const elecY = rentY - elecH;

    const group = createSvgElement("g", {
      tabindex: "0",
      style: "cursor: pointer;",
      "aria-label": `${item.name} 房租 ${formatCurrency(item.rent)} 電費 ${formatCurrency(item.elec)}`,
    });

    // Rent segment
    if (rentH > 0) {
      group.appendChild(
        createSvgElement("rect", {
          x: barX,
          y: rentY,
          width: barW,
          height: rentH,
          rx: elecH <= 0 ? "5" : "0",
          fill: "#4e8074",
        })
      );
    }

    // Electricity segment stacked on top
    if (elecH > 0) {
      group.appendChild(
        createSvgElement("rect", {
          x: barX,
          y: elecY,
          width: barW,
          height: elecH,
          rx: "4",
          fill: "#d97745",
        })
      );
    }

    // Top annotation: total + electricity share
    const topLabel = createSvgElement("text", {
      x: cx,
      y: Math.max(12, elecY - 6),
      "text-anchor": "middle",
      fill: item.isValid ? "#2c221e" : "#b42318",
      "font-size": "10.5",
      "font-weight": "700",
    });
    topLabel.textContent = item.isValid
      ? `${Math.round(item.total).toLocaleString("en-US")} (${item.elecShare}%電)`
      : "度數異常";
    group.appendChild(topLabel);

    // X-axis room name
    const roomLabel = createSvgElement("text", {
      x: cx,
      y: height - 24,
      "text-anchor": "middle",
      fill: "#2c221e",
      "font-size": "11.5",
      "font-weight": "600",
    });
    roomLabel.textContent = item.name.length > 8 ? `${item.name.slice(0, 7)}…` : item.name;
    group.appendChild(roomLabel);

    if (item.tenantName) {
      const subLabel = createSvgElement("text", {
        x: cx,
        y: height - 10,
        "text-anchor": "middle",
        fill: "#6e5d54",
        "font-size": "10",
      });
      subLabel.textContent = item.tenantName;
      group.appendChild(subLabel);
    }

    const showBarTip = (clientX, clientY) => {
      tooltip.innerHTML = `
        <div class="chart-tooltip-title">${escapeHtml(item.name)}（${escapeHtml(item.tenantName)}）</div>
        <div class="chart-tooltip-row"><span>房租</span><strong class="tabular-nums">${formatCurrency(item.rent)}</strong></div>
        <div class="chart-tooltip-row"><span>電費 (${item.diff} 度)</span><strong class="tabular-nums">${formatCurrency(item.elec)}</strong></div>
        <div class="chart-tooltip-row"><span>電費佔比</span><strong class="tabular-nums">${item.elecShare}%</strong></div>
        <div class="chart-tooltip-row"><span>應付總額</span><strong class="tabular-nums">${formatCurrency(item.total)}</strong></div>
      `;
      tooltip.hidden = false;
      positionTooltip(container, tooltip, clientX, clientY);
    };

    const hideTip = () => {
      tooltip.hidden = true;
    };

    group.addEventListener("mousemove", (e) => showBarTip(e.clientX, e.clientY));
    group.addEventListener("mouseenter", (e) => showBarTip(e.clientX, e.clientY));
    group.addEventListener("focus", () => {
      const svgRect = svg.getBoundingClientRect();
      const px = svgRect.left + (cx / width) * svgRect.width;
      const py = svgRect.top + svgRect.height * 0.45;
      showBarTip(px, py);
    });
    group.addEventListener("mouseleave", hideTip);
    group.addEventListener("blur", hideTip);

    svg.appendChild(group);
  });

  container.appendChild(svg);
  container.appendChild(tooltip);
}
