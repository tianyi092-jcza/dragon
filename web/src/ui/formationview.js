import { FONT, DIN } from "./gamebarstyle.js";

function drawFormationQuote(frame, ctx, q) {
  if (!q) return;
  const { ox, oy, wTiles = 20, hTiles = 5, img, lines } = q;
  const win = frame.drawWindow(ctx, ox, oy, wTiles, hTiles, "black");
  const x = win ? win.x : ox + 8;
  const y = win ? win.y : oy + 8;
  const w = win ? win.w : (wTiles - 1) * 16;
  const h = win ? win.h : (hTiles - 1) * 16;

  // 左侧头像 64×64 (紧贴内框左上角)
  if (img) {
    ctx.drawImage(img, 0, 0, 128, 128, x, y, 64, 64);
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(x, y, 64, 64);
  }

  // 右侧文字
  ctx.font = FONT;
  ctx.textBaseline = "top";
  ctx.fillStyle = "#ffffff";
  const tx = x + 64 + 6;
  const maxTextW = Math.max(120, w - 64 - 12);

  const fullText = Array.isArray(lines)
    ? lines.join("")
    : String(lines || "");
  const NO_START = "，。、？！；：」』）】”’";
  const renderLines = [];
  for (const paragraph of fullText.split("\n")) {
    if (!paragraph) {
      renderLines.push("");
      continue;
    }
    let cur = "";
    for (let i = 0; i < paragraph.length; i++) {
      const ch = paragraph[i];
      const test = cur + ch;
      if (ctx.measureText(test).width > maxTextW && cur.length > 0) {
        if (
          NO_START.includes(ch) &&
          ctx.measureText(test).width <= maxTextW + 16
        ) {
          renderLines.push(test);
          cur = "";
        } else {
          renderLines.push(cur);
          cur = ch;
        }
      } else {
        cur = test;
      }
    }
    if (cur) renderLines.push(cur);
  }

  const lineH = 18;
  const totalH = renderLines.length * lineH;
  const startY = y + Math.max(4, Math.floor((h - totalH) / 2));
  renderLines.forEach((line, li) => {
    ctx.fillText(line, tx, startY + li * lineH);
  });
}

function typeButton(x, y, row) {
  return { x: x + 48, y: y + 71 + row * 16, w: 22, h: 14 };
}

function confirmButton(x, y) {
  return { x: x + 126, y: y + 144, w: 88, h: 20 };
}

export function formationButtonAt(f, px, py) {
  const x = f.ox + 8, y = f.oy + 8;
  const inside = r => px >= r.x && px < r.x + r.w && py >= r.y && py < r.y + r.h;
  const row = f.units.findIndex((_, i) => inside(typeButton(x, y, i)));
  if (row !== -1) return row;
  return inside(confirmButton(x, y)) ? 'confirm' : null;
}

export function containsFormationPanel(f, quote, px, py) {
  return [f, quote].some(panel => panel && px >= panel.ox && py >= panel.oy &&
    px < panel.ox + panel.wTiles * 16 && py < panel.oy + panel.hTiles * 16);
}

export function drawFormationDialog(frame, ctx, f, quote, imgs) {
  if (!f) return;
  const { ox, oy, gen, portraitImg, units, totalTroops, remRes } = f;
  const wTiles = 15,
    hTiles = 12;

  const win = frame.drawWindow(ctx, ox, oy, wTiles, hTiles, "cloud");
  const x = win ? win.x : ox + 8;
  const y = win ? win.y : oy + 8;

  // 1. 左上角武将头像 64×64
  if (portraitImg) {
    ctx.drawImage(portraitImg, 0, 0, 128, 128, x + 2, y + 2, 64, 64);
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(x + 2, y + 2, 64, 64);
  }

  // 2. 右侧信息（將軍 / 總兵力 / 士氣值）
  ctx.font = FONT;
  ctx.textBaseline = "top";
  ctx.fillStyle = "#ffffff";
  ctx.fillText("將軍", x + 74, y + 6);
  ctx.fillText(gen.name?.trim() ?? "", x + 120, y + 6);

  ctx.fillText("總兵力", x + 74, y + 26);
  ctx.font = DIN;
  ctx.fillStyle = "#ffffff";
  const sTotalTroops = `${totalTroops}`;
  ctx.fillText(
    sTotalTroops,
    x + 216 - ctx.measureText(sTotalTroops).width,
    y + 26,
  );

  ctx.font = FONT;
  ctx.fillText("士氣值", x + 74, y + 46);
  ctx.font = DIN;
  const sMorale = "200";
  ctx.fillText(sMorale, x + 216 - ctx.measureText(sMorale).width, y + 46);

  // 3. 左下方 6 队编制
  const unitNames = ["主將", "前鋒", "左翼", "右翼", "左備", "右備"];
  for (let i = 0; i < 6; i++) {
    const u = units[i];
    const uy = y + 70 + i * 16;

    // 队伍名
    ctx.font = FONT;
    ctx.fillStyle = "#ffffff";
    ctx.textBaseline = "top";
    ctx.fillText(unitNames[i], x + 6, uy);

    // 兵种按钮（绿底 + 兵种图标）
    const { x: bx, y: by, w: bw, h: bh } = typeButton(x, y, i);
    ctx.fillStyle = "#509040";
    ctx.fillRect(bx, by, bw, bh);

    let iconKey = "arc";
    if (u.type === 0) iconKey = "cav";
    else if (u.type === 1) iconKey = "inf";
    const iconImg = imgs[iconKey];
    if (iconImg) {
      ctx.drawImage(iconImg, bx, by, bw, bh);
    }

    // 队伍兵力
    ctx.font = DIN;
    ctx.fillStyle = "#ffe080";
    const sTroops = `${u.troops}`;
    ctx.fillText(sTroops, x + 116 - ctx.measureText(sTroops).width, uy);
  }

  // 4. 右下方预备兵数
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  ctx.fillText("預備兵數", x + 126, y + 70);

  // 预备兵三行（原版顺序：騎兵、弓兵、步兵）
  const resTypes = [
    { key: "cav", idx: 0 },
    { key: "arc", idx: 2 },
    { key: "inf", idx: 1 },
  ];
  for (let i = 0; i < 3; i++) {
    const { key, idx } = resTypes[i];
    const ry = y + 88 + i * 16;

    // 红色背景图标
    const rx = x + 126,
      rby = ry + 1,
      rw = 22,
      rh = 14;
    ctx.fillStyle = "#d00000";
    ctx.fillRect(rx, rby, rw, rh);

    const iconImg = imgs[key];
    if (iconImg) {
      ctx.drawImage(iconImg, rx, rby, rw, rh);
    }

    // 剩余预备兵数
    ctx.font = DIN;
    ctx.fillStyle = "#ffe080";
    const sRes = `${remRes[idx]}`;
    ctx.fillText(sRes, x + 214 - ctx.measureText(sRes).width, ry);
  }

  // 5. 確定 按钮
  const { x: cx, y: cy, w: cw, h: ch } = confirmButton(x, y);
  ctx.fillStyle = "#c08020";
  ctx.fillRect(cx, cy, cw, ch);
  // 高光边框
  ctx.fillStyle = "#f0c060";
  ctx.fillRect(cx, cy, cw, 1);
  ctx.fillRect(cx, cy, 1, ch);
  // 阴影边框
  ctx.fillStyle = "#603000";
  ctx.fillRect(cx, cy + ch - 1, cw, 1);
  ctx.fillRect(cx + cw - 1, cy, 1, ch);

  ctx.font = FONT;
  ctx.fillStyle = "#000000";
  ctx.textBaseline = "middle";
  const tw = ctx.measureText("確定").width;
  ctx.fillText("確定", cx + (cw - tw) / 2, cy + ch / 2 + 1);

  // 6. 若存在提示/武将发言弹窗，绘制于上方
  if (quote) {
    drawFormationQuote(frame, ctx, quote);
  }
}
