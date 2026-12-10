import { drawPortraitSpeech } from "./speechlayout.js";
import { FONT } from "./gamebarstyle.js";

export function drawProposalAudience(frame, ctx, p, imgs) {
  if (!p) return;

  const iw = innerWidth;
  const ih = innerHeight;
  const speechWidth = Math.min(416, Math.max(144, Math.floor((iw - 32) / 16) * 16));
  const isBudget = p.type === "domestic-budget" || p.type === "envoy-budget";

  // TALK 56/57 报告阶段由现有 generalCard 系统底部提示框绘制；
  // 这里必须直接返回，避免 proposalAudience 再叠画一个空白/重复窗口。
  if (isBudget && p.step === "budget_report") return;

  const winW = 288, winH = 176;
  const winX = Math.round((iw - winW) / 2);
  const winY = Math.round((ih - winH) / 2) + 20;
  // 上框以插畫上緣為底線，下框從插畫下緣起排，各只搭住 8px。
  // 矮視窗無法上下排開時，先利用插畫兩側的空間，長句仍可擴框。
  const sideWidth = Math.max(144, Math.min(speechWidth, winX - 16));
  const topW = winY < 88 ? sideWidth : speechWidth;
  const btmW = ih - winY - winH < 88 ? sideWidth : speechWidth;
  const topX = Math.max(0, winX - topW + 16);
  const btmX = Math.min(iw - btmW - 16, winX + winW - 16);
  const topY = winY + 8, btmY = winY + winH - 8;
  const topH = 80, btmH = 80;

  if (isBudget) {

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
      drawPortraitSpeech(frame, ctx, topX, topY, topW, topH, p.workerImg, topLines, 8, true);
    }

    // 右下方: 君主发言框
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
      drawPortraitSpeech(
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

  // 上方君主发言框
  drawPortraitSpeech(
    frame, ctx,
    topX,
    topY,
    topW,
    topH,
    p.monarchImg,
    p.monarchLines, 8, true,
  );

  // 3. 下方军师发言框 (17×5 tiles = 272×80，位于右下错落)
  if (p.advLines) {
    drawPortraitSpeech(frame, ctx, btmX, btmY, btmW, btmH, p.advImg, p.advLines);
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
