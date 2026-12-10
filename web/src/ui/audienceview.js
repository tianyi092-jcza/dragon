import { FONT, DIN } from "./gamebarstyle.js";

export function drawProposalAudience(frame, ctx, p, imgs) {
  if (!p) return;

  const iw = innerWidth;
  const ih = innerHeight;
  const speechWidth = Math.min(416, Math.max(144, Math.floor((iw - 32) / 16) * 16));
  const isBudget = p.type === "domestic-budget" || p.type === "envoy-budget";

  // TALK 56/57 报告阶段由现有 generalCard 系统底部提示框绘制；
  // 这里必须直接返回，避免 proposalAudience 再叠画一个空白/重复窗口。
  if (isBudget && p.step === "budget_report") return;

  if (isBudget) {
    // ── 预算议政流程规格 (288×176 背景大图，原寸不拉伸) ──
    const winW = 288;
    const winH = 176;
    const winX = Math.round((iw - winW) / 2);
    const winY = Math.round((ih - winH) / 2) + 20;

    const bgWin = frame.drawWindow(ctx, winX - 8, winY - 8, 19, 12, "black");
    const cx = bgWin ? bgWin.x : winX;
    const cy = bgWin ? bgWin.y : winY;

    const iventImg = imgs?.ivent1 || imgs?.ivent0;
    if (iventImg) {
      ctx.drawImage(iventImg, cx, cy, 288, 176);
    } else {
      ctx.fillStyle = "#112233";
      ctx.fillRect(cx, cy, 288, 176);
    }

    // 左上方: 内政官/外交官发言框
    const topW = speechWidth;
    const topH = 80;
    const topX = Math.max(8, winX - 192);
    const topY = Math.max(36, winY - 40);

    let topLines = null;
    if (
      p.step === "budget_request" ||
      p.step === "envoy_budget_choice" ||
      p.step === "envoy_budget_keypad" ||
      p.step === "budget_advisor_result"
    ) {
      topLines = p.workerRequestLines || p.monarchLines;
    } else if (p.step === "envoy_budget_result") {
      topLines = p.workerResultLines || p.monarchLines;
    } else if (p.step === "budget_zero_worker") {
      topLines = p.workerRequestLines || p.monarchLines;
    } else if (p.step === "budget_zero_advisor") {
      topLines = p.workerRequestLines;
    }

    if (topLines) {
      drawSpeechBox(frame, ctx, topX, topY, topW, topH, p.workerImg, topLines);
    }

    // 右下方: 君主发言框
    const btmW = speechWidth;
    const btmH = 80;
    const btmX = Math.min(iw - btmW - 24, winX + 160);
    const btmY = Math.min(ih - btmH - 8, winY + 136);

    let btmLines = null;
    if (
      p.step === "budget_advisor_result" ||
      p.step === "envoy_budget_result"
    ) {
      btmLines = p.advisorResultLines;
    } else if (p.step === "budget_zero_advisor") {
      btmLines = p.advisorResultLines || p.monarchLines;
    }

    if (btmLines) {
      drawSpeechBox(
        frame, ctx,
        btmX,
        btmY,
        btmW,
        btmH,
        p.monarchImg,
        btmLines,
      );
    }

    // 三选项选择菜单 (答應 / 提示金額 / 拒絕)
    if (p.step === "envoy_budget_choice") {
      const rTilesW = 11;
      const rTilesH = 5;
      const rx = winX - 24;
      const ry = winY + 56;

      const rWin = frame.drawWindow(ctx, rx, ry, rTilesW, rTilesH, "black");
      const rInnerX = rWin ? rWin.x : rx + 8;
      const rInnerY = rWin ? rWin.y : ry + 8;
      const rInnerW = rWin ? rWin.w : (rTilesW - 1) * 16;
      const rInnerH = rWin ? rWin.h : (rTilesH - 1) * 16;

      const items = ["答應", "提示金額", "拒絕"];
      p.reasonsRect = {
        x: rInnerX,
        y: rInnerY,
        w: rInnerW,
        h: rInnerH,
        items,
      };

      const rowH = rInnerH / items.length;
      ctx.font = FONT;
      ctx.textBaseline = "top";

      items.forEach((item, i) => {
        const iy = rInnerY + i * rowH;
        const isHover = p.reasonsHover === i;
        if (isHover) {
          ctx.fillStyle = "#ffe000";
          ctx.fillRect(rInnerX + 1, iy + 1, rInnerW - 2, rowH - 2);
          ctx.fillStyle = "#0000bb";
        } else {
          ctx.fillStyle = "#ffffff";
        }
        const tw = ctx.measureText(item).width;
        ctx.fillText(
          item,
          rInnerX + (rInnerW - tw) / 2,
          iy + (rowH - 16) / 2 + 1,
        );
      });
    } else {
      p.reasonsRect = null;
    }
    return;
  }

  // ── 以下为传统进言提案流程 (敌对/停战/请援等) ──
  const winW = 288;
  const winH = 176;
  const winX = Math.round((iw - winW) / 2);
  const winY = Math.round((ih - winH) / 2) + 20;

  const bgWin = frame.drawWindow(ctx, winX - 8, winY - 8, 19, 12, "black");
  const cx = bgWin ? bgWin.x : winX;
  const cy = bgWin ? bgWin.y : winY;

  const iventImg = imgs?.ivent0;
  if (iventImg) {
    ctx.drawImage(iventImg, cx, cy, 288, 176);
  } else {
    ctx.fillStyle = "#112233";
    ctx.fillRect(cx, cy, 288, 176);
  }

  // 2. 上方君主发言框 (17×5 tiles = 272×80，位于左上错落)
  const topW = speechWidth;
  const topH = 80;
  const topX = Math.max(8, winX - 192);
  const topY = Math.max(40, winY - 16);
  drawSpeechBox(
    frame, ctx,
    topX,
    topY,
    topW,
    topH,
    p.monarchImg,
    p.monarchLines,
  );

  // 3. 下方军师发言框 (17×5 tiles = 272×80，位于右下错落)
  if (p.advLines) {
    const btmW = speechWidth;
    const btmH = 80;
    const btmX = Math.min(iw - btmW - 24, winX + 160);
    const btmY = Math.min(ih - btmH - 8, winY + 136);
    drawSpeechBox(frame, ctx, btmX, btmY, btmW, btmH, p.advImg, p.advLines);
  }

  // 4. 开战理由选择菜单 (11×7 tiles = 176×112，位于中间偏左)
  if (p.step === "choose_reason" || p.step === "incoming_diplomacy_choice") {
    const rTilesW = 11;
    const compactChoice = p.step === "incoming_diplomacy_choice";
    const rTilesH = compactChoice ? 5 : 7;
    const rx = winX - 24;
    const ry = winY + 90;

    const rWin = frame.drawWindow(ctx, rx, ry, rTilesW, rTilesH, "black");
    const rInnerX = rWin ? rWin.x : rx + 8;
    const rInnerY = rWin ? rWin.y : ry + 8;
    const rInnerW = rWin ? rWin.w : (rTilesW - 1) * 16;
    const rInnerH = rWin ? rWin.h : (rTilesH - 1) * 16;

    const items =
      p.step === "incoming_diplomacy_choice"
        ? ["無條件同意", "提供資金", "拒絕"]
        : p.reasonsItems || [
            "外交關係惡劣",
            "我國較有利",
            "敵正侵攻他國",
            "敵勢力疲乏",
            "撤回進言",
          ];
    p.reasonsRect = { x: rInnerX, y: rInnerY, w: rInnerW, h: rInnerH, items };

    const rowH = rInnerH / items.length;
    ctx.font = FONT;
    ctx.textBaseline = "top";

    items.forEach((item, i) => {
      const iy = rInnerY + i * rowH;
      const isHover = p.reasonsHover === i;
      if (isHover) {
        ctx.fillStyle = "#ffe000";
        ctx.fillRect(rInnerX + 1, iy + 1, rInnerW - 2, rowH - 2);
        ctx.fillStyle = "#0000bb";
      } else {
        ctx.fillStyle = "#ffffff";
      }
      const tw = ctx.measureText(item).width;
      ctx.fillText(
        item,
        rInnerX + (rInnerW - tw) / 2,
        iy + (rowH - 16) / 2 + 1,
      );
    });
  } else {
    p.reasonsRect = null;
  }
}

function drawSpeechBox(frame, ctx, px, py, w, h, img, lines) {
  const tw = Math.ceil((w + 16) / 16);
  // Wrap after substituting live names; retain each token's colour and font.
  const wrapped = [];
  for (const line of (Array.isArray(lines) ? lines : [lines])) {
    let row = [], used = 0;
    for (const token of (Array.isArray(line) ? line : [line])) {
      ctx.font = token?.isNum ? DIN : FONT;
      let text = '';
      for (const char of String(token?.text ?? token ?? '')) {
        const width = ctx.measureText(char).width;
        if (used && used + width > w - 94) {
          if (text) row.push({ text, color: token?.color, isNum: token?.isNum });
          wrapped.push(row); row = []; text = ''; used = 0;
        }
        text += char; used += width;
      }
      if (text) row.push({ text, color: token?.color, isNum: token?.isNum });
    }
    wrapped.push(row);
  }
  const th = Math.ceil((Math.max(h, wrapped.length * 18 + 16) + 16) / 16);
  py = Math.max(0, Math.min(py, innerHeight - th * 16));
  const win = frame.drawWindow(ctx, px, py, tw, th, "black");
  const x = win ? win.x : px + 8;
  const y = win ? win.y : py + 8;
  const ch = win ? win.h : (th - 1) * 16;

  // 左侧头像 64×64 (垂直居中于黑框内，避免溢出到边框)
  const imgY = y + Math.max(0, Math.floor((ch - 64) / 2));
  if (img) {
    ctx.drawImage(img, x + 8, imgY, 64, 64);
  } else {
    ctx.fillStyle = "#000000";
    ctx.fillRect(x + 8, imgY, 64, 64);
  }

  // 右侧文字
  if (!lines) return;
  ctx.textBaseline = "top";
  const tx = x + 8 + 64 + 14;
  const lineH = 18;
  const rawLines = wrapped;
  const totalH = rawLines.length * lineH;
  const startY = y + Math.max(8, Math.floor((ch - totalH) / 2));

  for (let li = 0; li < rawLines.length; li++) {
    const line = rawLines[li];
    const ly = startY + li * lineH;
    if (Array.isArray(line)) {
      let curX = tx;
      for (const token of line) {
        if (typeof token === "string") {
          ctx.font = FONT;
          ctx.fillStyle = "#ffffff";
          ctx.fillText(token, curX, ly);
          curX += ctx.measureText(token).width;
        } else if (token && typeof token === "object") {
          ctx.font = token.isNum ? DIN : FONT;
          ctx.fillStyle = token.color || "#ffffff";
          const text = String(token.text ?? "");
          ctx.fillText(text, curX, ly);
          curX += ctx.measureText(text).width;
        }
      }
    } else {
      ctx.font = FONT;
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(line ?? ""), tx, ly);
    }
  }
}
