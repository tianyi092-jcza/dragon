import { FONT } from "./gamebarstyle.js";

export function hitAdvisorMenu(menu, px, py) {
  if (!menu) return -1;
  const { ox, oy, wTiles, hTiles, items } = menu;
  const x = ox + 8;
  const y = oy + 8;
  const w = (wTiles - 1) * 16;
  const h = (hTiles - 1) * 16;
  if (px >= x && px < x + w && py >= y && py < y + h) {
    const rowH = h / items.length;
    const i = Math.floor((py - y) / rowH);
    return i >= 0 && i < items.length ? i : -1;
  }
  return -1;
}

export function drawAdvisorMenu(frame, ctx, menu) {
  if (!menu) return;
  const { ox, oy, wTiles, hTiles, items, hover } = menu;
  const win = frame.drawWindow(ctx, ox, oy, wTiles, hTiles, "black");
  const x = win ? win.x : ox + 8;
  const y = win ? win.y : oy + 8;
  const w = win ? win.w : (wTiles - 1) * 16;
  const h = win ? win.h : (hTiles - 1) * 16;
  const rowH = h / items.length;
  ctx.font = FONT;
  ctx.textBaseline = "top";

  items.forEach((item, i) => {
    const iy = y + i * rowH;
    const isHover = hover === i;
    if (isHover) {
      ctx.fillStyle = "#ffe000";
      ctx.fillRect(x + 1, iy + 1, w - 2, rowH - 2);
      ctx.fillStyle = "#0000bb";
    } else {
      ctx.fillStyle = "#ffffff";
    }
    const tw = ctx.measureText(item).width;
    ctx.fillText(item, x + (w - tw) / 2, iy + (rowH - 16) / 2 + 1);
  });
}
