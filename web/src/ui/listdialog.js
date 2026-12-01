import { FONT, DIN, NAVY, GOLD, BEIGE } from "./gamebarstyle.js";

const LIST_HEADER_HEIGHT = 30; // user 2026-11-26：表头加高
export const LIST_ROW_GAP = 4; // user 2026-11-26：列表行之间 4px 间距（pitch = rowH + GAP）

function listCellValue(cell) {
  const value = typeof cell === "object" && cell !== null ? cell.t : cell;
  const text = String(value ?? "").trim();
  if (/^[+-]?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return text;
}

function isPlaceholderListRow(row) {
  return (row?.cells ?? []).every((cell) =>
    /^[\s－—-]*$/.test(String(listCellValue(cell))),
  );
}

export function createListDialog(opt) {
  return {
    title: opt.title ?? "",
    titleBar: opt.titleBar ?? false,
    header: opt.header ?? [],
    cols: opt.cols ?? [],
    rows: opt.rows ?? [],
    rowH: opt.rowH ?? 20,
    scrollbar: opt.scrollbar ?? "right",
    w: opt.w ?? 432,
    h: opt.h ?? 320,
    x: opt.x ?? "center",
    y: opt.y ?? "center",
    scroll: 0,
    hover: -1,
    hoverCol: -1,
    headerHover: -1,
    selectedRow: -1,
    sortColumn: -1,
    sortDirection: 0,
    sortable: opt.sortable ?? Boolean(opt.header?.length),
    _rowOrder: new Map((opt.rows ?? []).map((row, index) => [row, index])),
    footer: opt.footer ?? null,
    onPick: opt.onPick ?? null,
    onPickCell: opt.onPickCell ?? null,
    onCancel: opt.onCancel ?? null,
  };
}

export function sortListDialog(d, column) {
  if (!d?.sortable || column < 0 || column >= d.header.length) return false;
  const selected = d.rows[d.selectedRow] ?? null;
  const hovered = d.rows[d.hover] ?? null;
  d.sortDirection = d.sortColumn === column ? -d.sortDirection : -1;
  d.sortColumn = column;
  const direction = d.sortDirection;
  d.rows.sort((left, right) => {
    const leftPlaceholder = isPlaceholderListRow(left);
    const rightPlaceholder = isPlaceholderListRow(right);
    if (leftPlaceholder !== rightPlaceholder) return leftPlaceholder ? 1 : -1;
    if (leftPlaceholder) {
      return (d._rowOrder.get(left) ?? 0) - (d._rowOrder.get(right) ?? 0);
    }
    const a = listCellValue(left?.cells?.[column]);
    const b = listCellValue(right?.cells?.[column]);
    let compared;
    if (typeof a === "number" && typeof b === "number") compared = a - b;
    else {
      compared = String(a).localeCompare(String(b), "zh-Hant", {
        numeric: true,
        sensitivity: "base",
      });
    }
    return (
      compared * direction ||
      (d._rowOrder.get(left) ?? 0) - (d._rowOrder.get(right) ?? 0)
    );
  });
  d.selectedRow = selected ? d.rows.indexOf(selected) : -1;
  d.hover = hovered ? d.rows.indexOf(hovered) : -1;
  d.scroll = 0;
  return true;
}

export function layoutListDialog(d, bx, submenuOpen) {
  if (d.x === "center") d.px = bx + Math.round((640 - d.w) / 2);
  else d.px = d.x;
  if (d.y === "center") {
    const minY = submenuOpen ? 84 : 40;
    d.py = Math.max(minY, Math.round((innerHeight - d.h) / 2));
  } else d.py = d.y;
  d.titleH = d.titleBar ? 20 : 0;
  d.headerH = d.header.length ? LIST_HEADER_HEIGHT : 0;
  d.top = d.titleH + d.headerH;
  d.cap = Math.max(1, Math.floor((d.h - d.top) / (d.rowH + LIST_ROW_GAP)));
  if (d.footer) {
    d.fw = 480; // 统一为武将弹窗宽度 480px (30 tiles)
    d.fh = 64; // 对齐 16px 框格 (hTiles=5 → 内高 64，外高 80px)
    d.fx = Math.round((innerWidth - d.fw) / 2); // 屏幕水平居中
    d.fy = innerHeight - (d.fh + 16) - 24; // 屏幕底部留 24px 间距 (外框高 80px，底部 y = innerHeight - 24)
  }
}

export function hitListDialog(d, px, py) {
  if (!d) return false;
  const inList =
    px >= d.px - 8 &&
    px < d.px + d.w + 8 &&
    py >= d.py - 8 &&
    py < d.py + d.h + 8;
  if (inList) return true;
  if (d.footer) {
    return (
      px >= d.fx - 8 &&
      px < d.fx + d.fw + 8 &&
      py >= d.fy - 8 &&
      py < d.fy + d.fh + 8
    );
  }
  return false;
}

function hitListRow(d, py) {
  const pitch = d.rowH + LIST_ROW_GAP;
  const ry = py - d.py - d.top;
  if (ry < 0 || ry >= d.cap * pitch || ry % pitch >= d.rowH) return -1;
  const row = Math.floor(ry / pitch) + d.scroll;
  return row >= 0 && row < d.rows.length ? row : -1;
}

function hitListCell(d, row, px) {
  const x = px - d.px;
  return d.cols.findIndex((col, c) => x >= col.x && x < col.x + col.w && d.rows[row]?.cells[c]);
}

// The controller consumes clicks inside the frame, even when no action is hit.
export function listClickAction(d, px, py, btn) {
  if (btn === 0) {
    const headerY = d.py + d.titleH;
    if (
      d.sortable &&
      d.header.length &&
      py >= headerY &&
      py < headerY + d.headerH
    ) {
      const rx = px - d.px;
      const column = d.cols.findIndex(
        (col) => rx >= col.x && rx < col.x + col.w,
      );
      return column >= 0 ? { type: 'sort', column } : null;
    }
    // 滚动条点击处理 (left / right 均支持)
    const hasScrollbar = d.scrollbar === "left" || d.scrollbar === "right";
    if (hasScrollbar && d.rows.length > d.cap) {
      const isLeft = d.scrollbar === "left";
      const sbx = isLeft ? d.px + 1 : d.px + d.w - 17;
      const sbw = 16;
      if (px >= sbx && px < sbx + sbw) {
        const btnH = 16;
        // 上箭头 ▲
        if (py >= d.py + d.titleH && py < d.py + d.titleH + btnH) {
          return { type: 'scroll', scroll: Math.max(0, d.scroll - 1) };
        }
        // 下箭头 ▼
        if (py >= d.py + d.h - btnH && py < d.py + d.h) {
          return { type: 'scroll', scroll: Math.min(d.rows.length - d.cap, d.scroll + 1) };
        }
        // 轨道
        const trackY = d.py + d.titleH + btnH;
        const trackH = d.h - d.titleH - btnH * 2;
        if (py >= trackY && py < trackY + trackH) {
          const rel = (py - trackY) / trackH;
          const scroll = Math.max(
            0,
            Math.min(
              d.rows.length - d.cap,
              Math.round(rel * (d.rows.length - d.cap)),
            ),
          );
          return { type: 'scroll', scroll };
        }
      }
    }

    const ri = hitListRow(d, py);
    if (ri !== -1) {
      if (d.onPickCell) {
        const ci = hitListCell(d, ri, px);
        return ci !== -1 ? { type: 'cell', ri, ci } : null;
      }
      if (d.onPick) return { type: 'row', ri };
    }
  }
  return null;
}

export function hoverListDialog(d, px, py) {
  const old = d.hover;
  const oldHeader = d.headerHover;
  let headerHover = -1;
  if (
    d.sortable &&
    d.header.length &&
    py >= d.py + d.titleH &&
    py < d.py + d.titleH + d.headerH
  ) {
    const rx = px - d.px;
    headerHover = d.cols.findIndex(
      (col) => rx >= col.x && rx < col.x + col.w,
    );
  }
  const hasScrollbar = d.scrollbar === "left" || d.scrollbar === "right";
  const isLeft = d.scrollbar === "left";
  const sbx = isLeft ? d.px : d.px + d.w - 18;
  const inScroll =
    hasScrollbar && d.rows.length > d.cap && px >= sbx && px < sbx + 18;
  let hov = inScroll ? -1 : hitListRow(d, py);
  const col = d.onPickCell && hov >= 0 ? hitListCell(d, hov, px) : -1;
  if (d.onPickCell && col < 0) hov = -1;
  const changed = old !== hov || d.hoverCol !== col || oldHeader !== headerHover;
  d.hover = hov;
  d.hoverCol = col;
  d.headerHover = headerHover;
  return changed;
}

export function drawListDialog(ctx, d, frame, messageNpc) {
  if (!d) return;
  const { px, py, w, h, titleH, top, rowH, cap, header, cols, rows, scroll } =
    d;
  const tw = Math.ceil((w + 16) / 16),
    th = Math.ceil((h + 16) / 16);
  if (frame.hasTiles) {
    frame.drawWindow(ctx, px - 8, py - 8, tw, th, "beige");
  } else {
    ctx.fillStyle = NAVY;
    ctx.fillRect(px, py, w, h);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, w - 2, h - 2);
  }
  // 标题（原版权势一览风格：米黄底、黑字、居中）
  if (d.titleBar) {
    ctx.font = FONT;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    const tw2 = ctx.measureText(d.title).width;
    ctx.fillText(d.title, px + (w - tw2) / 2, py + titleH / 2);
  }
  // 表头黑带（无表头的双列名单不绘制）
  const hasScrollbar = d.scrollbar === "left" || d.scrollbar === "right";
  const isLeft = d.scrollbar === "left";
  const hx = isLeft ? px + 18 : px;
  const hw = hasScrollbar ? w - 18 : w;
  if (header.length) {
    ctx.fillStyle = "#000000";
    ctx.fillRect(hx, py + titleH, hw, d.headerH);
    ctx.font = FONT;
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    header.forEach((t, c) => {
      const col = cols[c];
      if (!col) return;
      if (d.sortable && d.headerHover === c) {
        ctx.fillStyle = "#4a7828";
        ctx.fillRect(px + col.x, py + titleH, col.w, d.headerH);
      }
      let sortMark = "";
      if (d.sortColumn === c) sortMark = d.sortDirection > 0 ? "▲" : "▼";
      const label = sortMark ? `${t}${sortMark}` : t;
      ctx.fillStyle = "#ffffff";
      if (col.align === "right") {
        const tw2 = ctx.measureText(label).width;
        ctx.fillText(
          label,
          px + col.x + col.w - tw2,
          py + titleH + d.headerH / 2,
        );
      } else if (col.align === "center") {
        const tw2 = ctx.measureText(label).width;
        ctx.fillText(
          label,
          px + col.x + (col.w - tw2) / 2,
          py + titleH + d.headerH / 2,
        );
      } else {
        ctx.fillText(label, px + col.x, py + titleH + d.headerH / 2);
      }
    });
  }
  // 行区米黄底顶满至底部
  ctx.fillStyle = BEIGE;
  ctx.fillRect(hx, py + top, hw, h - top);
  // 滚动条 (left / right 模式)
  if (hasScrollbar) {
    const sbx = isLeft ? px + 1 : px + w - 17;
    const sby = py + titleH;
    const sbw = 16;
    const btnH = 16;
    const trackY = sby + btnH;
    const trackH = h - titleH - btnH * 2;

    // 顶端上箭头 ▲
    ctx.fillStyle = "#8aa474";
    ctx.fillRect(sbx, sby, sbw, btnH);
    ctx.strokeStyle = "#000000";
    ctx.lineWidth = 1;
    ctx.strokeRect(sbx + 0.5, sby + 0.5, sbw - 1, btnH - 1);
    ctx.fillStyle = "#000000";
    ctx.font = "11px sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("▲", sbx + sbw / 2, sby + btnH / 2);

    // 底端下箭头 ▼
    const bby = py + h - btnH;
    ctx.fillStyle = "#8aa474";
    ctx.fillRect(sbx, bby, sbw, btnH);
    ctx.strokeStyle = "#000000";
    ctx.strokeRect(sbx + 0.5, bby + 0.5, sbw - 1, btnH - 1);
    ctx.fillStyle = "#000000";
    ctx.fillText("▼", sbx + sbw / 2, bby + btnH / 2);

    // 轨道深色背景
    ctx.fillStyle = "#2c3e24";
    ctx.fillRect(sbx, trackY, sbw, trackH);
    ctx.strokeStyle = "#1a2616";
    ctx.strokeRect(sbx + 0.5, trackY + 0.5, sbw - 1, trackH - 1);

    // 滑块 (不超过 cap 时填满整个轨道)
    const canScroll = rows.length > cap;
    const thumbH = canScroll
      ? Math.max(16, Math.round(trackH * (cap / rows.length)))
      : trackH;
    const thumbY = canScroll
      ? trackY +
        Math.round((scroll / (rows.length - cap)) * (trackH - thumbH))
      : trackY;

    ctx.fillStyle = "#8aa474";
    ctx.fillRect(sbx + 1, thumbY, sbw - 2, thumbH);
    ctx.strokeStyle = "#000000";
    ctx.strokeRect(sbx + 0.5, thumbY + 0.5, sbw - 1, thumbH - 1);
    // 高光与阴影
    ctx.fillStyle = "#c0dc9e";
    ctx.fillRect(sbx + 1, thumbY + 1, sbw - 2, 1);
    ctx.fillStyle = "#4a6238";
    ctx.fillRect(sbx + 1, thumbY + thumbH - 2, sbw - 2, 1);

    ctx.textAlign = "left"; // 恢复对齐
  }
  // 行数据
  ctx.font = FONT;
  ctx.textBaseline = "top";
  const n = Math.min(rows.length - scroll, cap);
  const pitch = rowH + LIST_ROW_GAP;
  const oy = Math.floor((rowH - 14) / 2);
  for (let i = 0; i < n; i++) {
    const row = rows[scroll + i];
    const ry = py + top + i * pitch;
    const isSelected = scroll + i === d.selectedRow;
    const isHover = scroll + i === d.hover;
    if (isSelected) {
      ctx.fillStyle = "#4a7828";
      ctx.fillRect(hx, ry, hw, rowH);
    } else if (isHover) {
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      const col = d.onPickCell && cols[d.hoverCol];
      ctx.fillRect(col ? px + col.x : hx, ry, col ? col.w : hw, rowH);
    }
    row.cells.forEach((cell, c) => {
      const col = cols[c];
      if (!col) return;
      const text = typeof cell === "object" && cell !== null ? cell.t : cell;
      let color = "#000000";
      if (isSelected) {
        color = "#e8ff60";
      } else if (typeof cell === "object" && cell !== null && cell.color) {
        color = cell.color;
      }
      ctx.fillStyle = color;
      const isNum = /^\d+$/.test(text);
      ctx.font = isNum ? DIN : FONT;
      const tw2 = ctx.measureText(text).width;
      let tx;
      if (col.align === "right") tx = px + col.x + col.w - tw2;
      else if (col.align === "center") tx = px + col.x + (col.w - tw2) / 2;
      else tx = px + col.x;
      ctx.fillText(text, tx, ry + oy);
    });
  }
  // 底部提示框（黑底 + 金框 + 头像，文字白色）
  if (d.footer && messageNpc) {
    const { fx, fy, fw, fh } = d;
    const ftw = Math.ceil((fw + 16) / 16),
      fth = Math.ceil((fh + 16) / 16);
    const { x, y, h } = frame.drawWindow(ctx, fx, fy, ftw, fth, "black");
    const ph = 64;
    ctx.drawImage(messageNpc, x, y, ph, ph);
    ctx.font = FONT;
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff"; // ★所有提示弹窗的文字为白色
    const tx = x + ph + 14;
    const maxTextW = Math.max(40, (ftw - 1) * 16 - ph - 28);

    // 自动折行 (Auto-wrap)
    const rawText = String(d.footer.text ?? "");
    const lines = [];
    for (const paragraph of rawText.split("\n")) {
      if (!paragraph) {
        lines.push("");
        continue;
      }
      let cur = "";
      for (const ch of paragraph) {
        const test = cur + ch;
        if (ctx.measureText(test).width > maxTextW && cur.length > 0) {
          lines.push(cur);
          cur = ch;
        } else {
          cur = test;
        }
      }
      if (cur) lines.push(cur);
    }

    const lineH = 20;
    const totalH = lines.length * lineH;
    const startY = y + Math.max(4, Math.floor((h - totalH) / 2));
    lines.forEach((line, li) => {
      ctx.fillText(line, tx, startY + li * lineH);
    });
  }
}
