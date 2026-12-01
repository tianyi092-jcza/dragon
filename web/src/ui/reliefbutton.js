import { FONT, DIN } from "./gamebarstyle.js";

// ── 绿底 3D 浮雕按钮 (复刻原版 0xC14 + 0xE9C1 UI 按钮) ──
export function drawReliefButton(ctx, x, y, w, h, text, isHover = false, isNum = false) {
  // 绿色底色
  ctx.fillStyle = isHover ? "#62aa4e" : "#509040";
  ctx.fillRect(x, y, w, h);
  // 3D 浮雕边框
  // 顶线与左线 (浅高光)
  ctx.fillStyle = "#88d070";
  ctx.fillRect(x, y, w, 1);
  ctx.fillRect(x, y, 1, h);
  // 底线与右线 (深阴影)
  ctx.fillStyle = "#183010";
  ctx.fillRect(x, y + h - 1, w, 1);
  ctx.fillRect(x + w - 1, y, 1, h);
  // 最外层 1px 黑色轮廓
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);

  // 黑色居中文字
  ctx.fillStyle = "#000000";
  ctx.font = isNum ? DIN : FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x + w / 2, y + h / 2 + 1);
  ctx.textAlign = "left";
}
