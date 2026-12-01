import { FONT, DIN } from "./gamebarstyle.js";
import { getFinancePanelData } from "../game/economy.js";

export function drawFinanceDialog(frame, ctx, fd, sc, imgs) {
  if (!fd) return;
  const {
    ox,
    oy,
    infoOx,
    infoOy,
    wTiles = 21,
    hTiles = 10,
    infoWTiles = 30,
    infoHTiles = 5,
  } = fd;
  const data = getFinancePanelData(sc);

  // ── 0. 底部信息提示窗口 (黑底 + 金框 + 军师/提示头像 + 自动回行文字) ──
  const targetInfoOx =
    infoOx ?? Math.round((innerWidth - infoWTiles * 16) / 2);
  const targetInfoOy = infoOy ?? innerHeight - infoHTiles * 16 - 8;
  const infoWin = frame.drawWindow(
    ctx,
    targetInfoOx,
    targetInfoOy,
    infoWTiles,
    infoHTiles,
    "black",
  );
  const ix = infoWin ? infoWin.x : targetInfoOx + 8;
  const iy = infoWin ? infoWin.y : targetInfoOy + 8;
  const iw = infoWin ? infoWin.w : (infoWTiles - 1) * 16;
  const ih = infoWin ? infoWin.h : (infoHTiles - 1) * 16;

  // 左侧提示头像 64×64 (紧贴内框左上角，统一使用 message_npc)
  const advImg = imgs?.messageNpc || fd.advisorImg;
  if (advImg) {
    ctx.drawImage(
      advImg,
      0,
      0,
      advImg.naturalWidth || advImg.width || 64,
      advImg.naturalHeight || advImg.height || 64,
      ix,
      iy,
      64,
      64,
    );
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(ix, iy, 64, 64);
  }

  // 右侧提示文字 (自动回行)
  ctx.font = FONT;
  ctx.textBaseline = "top";
  ctx.fillStyle = "#ffffff";
  const tx = ix + 64 + 14;
  const maxTextW = Math.max(60, iw - 64 - 28);

  const infoText = "請指示下個月以後的財政予定。";
  const renderLines = [];
  for (const paragraph of infoText.split("\n")) {
    if (!paragraph) {
      renderLines.push("");
      continue;
    }
    let cur = "";
    for (let i = 0; i < paragraph.length; i++) {
      const ch = paragraph[i];
      const test = cur + ch;
      if (ctx.measureText(test).width > maxTextW && cur.length > 0) {
        renderLines.push(cur);
        cur = ch;
      } else {
        cur = test;
      }
    }
    if (cur) renderLines.push(cur);
  }

  const lineH = 20;
  const totalTextH = renderLines.length * lineH;
  const startTy = iy + Math.max(4, Math.floor((ih - totalTextH) / 2));
  renderLines.forEach((line, li) => {
    ctx.fillText(line, tx, startTy + li * lineH);
  });

  // ── 1. 财政主弹窗 (金框 + 云纹底) ──
  const win = frame.drawWindow(ctx, ox, oy, wTiles, hTiles, "cloud");
  const x = win ? win.x : ox + 8;
  const y = win ? win.y : oy + 8;

  const { money, cav, arc, inf } = imgs;

  // 1. 左上: 資金
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "top";
  ctx.fillText("資金", x + 16, y + 8);

  ctx.fillStyle = "#000000";
  ctx.fillRect(x + 10, y + 26, 128, 16);

  ctx.font = DIN;
  ctx.fillStyle = "#ffffff";
  const sTreasury = `${data.treasury}`;
  ctx.fillText(sTreasury, x + 134 - ctx.measureText(sTreasury).width, y + 26);

  // 2. 右上: 收入 / 支出 (带垂直分隔线 | 与黑底数值框)
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("收入", x + 158, y + 8);
  ctx.fillText("支出", x + 158, y + 26);

  ctx.strokeStyle = "#ffffff";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x + 194.5, y + 6);
  ctx.lineTo(x + 194.5, y + 44);
  ctx.stroke();

  ctx.fillStyle = "#000000";
  ctx.fillRect(x + 198, y + 8, 110, 16);
  ctx.fillRect(x + 198, y + 26, 110, 16);

  ctx.font = DIN;
  ctx.fillStyle = "#ffffff";
  const sIncome = `${data.income}`;
  ctx.fillText(sIncome, x + 304 - ctx.measureText(sIncome).width, y + 8);

  const sExpense = `${data.expense}`;
  ctx.fillText(sExpense, x + 304 - ctx.measureText(sExpense).width, y + 26);

  // 3. 左下: 今月底
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("今月底", x + 32, y + 50);

  // 黑色连续底框
  ctx.fillStyle = "#000000";
  ctx.fillRect(x + 98, y + 70, 48, 62);

  // 稅率 (紅底圖標 + 數值)
  ctx.fillText("稅率", x + 16, y + 70);

  ctx.fillStyle = "#d00000";
  ctx.fillRect(x + 72, y + 70 + 1, 22, 14);
  if (money) ctx.drawImage(money, x + 72, y + 70 + 1, 22, 14);

  ctx.font = DIN;
  ctx.fillStyle = "#ffffff";
  const sCurTax = `${data.curTax}%`;
  ctx.fillText(sCurTax, x + 142 - ctx.measureText(sCurTax).width, y + 70);

  // 徵兵數 (3 行紅底圖標 + 數值)
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("徵兵數", x + 16, y + 86);

  const redTroops = [
    { img: cav, val: data.curCav, ty: y + 86 },
    { img: arc, val: data.curArc, ty: y + 101 },
    { img: inf, val: data.curInf, ty: y + 116 },
  ];

  for (const { img, val, ty } of redTroops) {
    ctx.fillStyle = "#d00000";
    ctx.fillRect(x + 72, ty + 1, 22, 14);
    if (img) ctx.drawImage(img, x + 72, ty + 1, 22, 14);

    ctx.font = DIN;
    ctx.fillStyle = "#ffffff";
    const sVal = `${val}`;
    ctx.fillText(sVal, x + 142 - ctx.measureText(sVal).width, ty);
  }

  // 4. 右下: 次月
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("次月", x + 192, y + 50);

  // 黑色连续底框
  ctx.fillStyle = "#000000";
  ctx.fillRect(x + 250, y + 70, 56, 62);

  // 稅率 (綠底按鈕 + 數值)
  ctx.fillText("稅率", x + 164, y + 70);

  ctx.fillStyle = "#509040";
  ctx.fillRect(x + 224, y + 70 + 1, 22, 14);
  if (money) ctx.drawImage(money, x + 224, y + 70 + 1, 22, 14);

  ctx.font = DIN;
  ctx.fillStyle = "#ffffff";
  const sNextTax = `${data.nextTax}%`;
  ctx.fillText(sNextTax, x + 302 - ctx.measureText(sNextTax).width, y + 70);

  // 徵兵數 (3 行綠底按鈕 + 數值)
  ctx.font = FONT;
  ctx.fillStyle = "#ffffff";
  ctx.fillText("徵兵數", x + 164, y + 86);

  const greenTroops = [
    { img: cav, val: data.nextCav, ty: y + 86 },
    { img: arc, val: data.nextArc, ty: y + 101 },
    { img: inf, val: data.nextInf, ty: y + 116 },
  ];

  for (const { img, val, ty } of greenTroops) {
    ctx.fillStyle = "#509040";
    ctx.fillRect(x + 224, ty + 1, 22, 14);
    if (img) ctx.drawImage(img, x + 224, ty + 1, 22, 14);

    ctx.font = DIN;
    ctx.fillStyle = "#ffffff";
    const sVal = `${val}`;
    ctx.fillText(sVal, x + 302 - ctx.measureText(sVal).width, ty);
  }
}
