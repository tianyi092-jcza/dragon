import {
  MINI_MARKER_STYLES,
  drawMinimapMarker,
  minimapBattleMarkers,
} from "../render/minimapmarkers.js";
import { factionColorEx } from "../game/world.js";
import * as cmd from "../game/commands.js";
import { insidePanel } from "./mappanellayout.js";
import { clickSfx } from "../core/speaker.js";
import { NAVY, GOLD } from "./gamebarstyle.js";

export function drawMinimap(ctx, p, app, imgs, selFaction, frame) {
  if (!p) return;
  const { x: mx, y: my, w: mw, h: mh } = p.mapBox;
  if (frame.hasTiles) {
    frame.drawWindow(ctx, p.frame.x, p.frame.y, p.w / 16, p.h / 16, "cloud");
  } else {
    ctx.fillStyle = NAVY;
    ctx.fillRect(p.frame.x, p.frame.y, p.w, p.h);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = 2;
    ctx.strokeRect(p.frame.x + 1, p.frame.y + 1, p.w - 2, p.h - 2);
  }
  ctx.fillStyle = "#d0b080";
  ctx.fillRect(mx, my, mw, mh);
  const miniT = p.transform;
  const r = miniT.rect;
  const image = mw === 250 ? imgs.mbgLarge : imgs.mbg;
  // style-5 起底图 1px 线（河／杂点／投影）关平滑保锐：DOS 块感，画完恢复。
  if (image) {
    const prevSmooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, r.x, r.y, r.w, r.h);
    ctx.imageSmoothingEnabled = prevSmooth;
  }
  const sc = app.scenario;
  if (!sc) return;
  const me = cmd.playerFaction(sc);
  // MAP-EXT E6: stretched art ⇒ per-axis scale for the viewport rect.
  const ksx = miniT.scaleX, ksy = miniT.scaleY;
  const battles = minimapBattleMarkers(sc, app.engagementFx);
  // 军团路线 (虚线: 军团→目标)
  const t = app.clock?.dayProgress?.() ?? 1;
  ctx.setLineDash([3, 3]);
  for (const L of sc.legions) {
    if (L.faction == null || !L.target) continue;
    // Same committed segment and 8×movePeriod phase as the big-map marker;
    // using dayProgress alone restarted this line on every strategic update.
    const { wxp, wyp, isMoving, curT } = app.view.getLegionRenderPos(L, t);
    ctx.strokeStyle = factionColorEx(sc, L.faction);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(...miniT.worldToDisplay(wxp, wyp));
    // G3: v1 live route oracle deleted. Mirror the big-map native
    // projection (L._march points); display never searches the graph.
    const path =
      L._march?.points?.slice(L._march.pointIndex ?? 0) ?? L._path ?? [];
    if (isMoving && curT < 1) {
      ctx.lineTo(...miniT.worldToDisplay(L.x * 16 + 8, L.y * 16 + 8));
    }
    for (const point of path) {
      ctx.lineTo(...miniT.worldToDisplay(point.x * 16 + 8, point.y * 16 + 8));
    }
    if (!path.length) {
      ctx.lineTo(...miniT.worldToDisplay(L.target.x * 16 + 8, L.target.y * 16 + 8));
    }
    ctx.stroke();
  }
  ctx.setLineDash([]);
  // 据点方块: 所有点 5x5(3x3色块+1px边框)
  // 玩家黄填充#F0E000+红边框#D00000; 选中蓝填充#3040D0+白边框#FFFFFF; 其它蓝填充#3040D0+深蓝边框#002060; 空城白底黑框
  for (const c of sc.cities) {
    const [x, y] = miniT.worldToDisplay(c.x * 16 + 8, c.y * 16 + 8);
    const f = sc.factionOf(c);
    const isMe = me && f && f.idx === me.idx;
    const isSel = f && selFaction === f.idx;
    let style = MINI_MARKER_STYLES.neutral;
    if (isMe) style = MINI_MARKER_STYLES.player;
    else if (isSel) style = MINI_MARKER_STYLES.selected;
    else if (f) style = MINI_MARKER_STYLES.other;
    drawMinimapMarker(ctx, x, y, battles.get(c.idx)?.style ?? style);
  }
  // 两军野战同样是方块，不追加星形/十字。共享大地图的规则倒数相位；
  // 暂停不换相，接触解除/战果完成后不保留尾闪。
  for (const [key, marker] of battles) {
    if (typeof key !== "string") continue;
    drawMinimapMarker(ctx, ...miniT.worldToDisplay(marker.x * 16 + 8, marker.y * 16 + 8), marker.style);
  }
  // 视口线框: 当前大地图可视范围 (缩小一半, 并加 1px 右下黑色阴影)
  const view = app.view;
  const vx = (-view.cam.x / view.cam.scale) * ksx;
  const vy = (-view.cam.y / view.cam.scale) * ksy;
  const vw = ((innerWidth / view.cam.scale) * ksx) / 2;
  const vh = ((innerHeight / view.cam.scale) * ksy) / 2;
  const vrx = r.x + vx + vw / 2;
  const vry = r.y + vy + vh / 2;
  ctx.lineWidth = 1;
  ctx.strokeStyle = "#000000";
  ctx.strokeRect(vrx + 1.5, vry + 1.5, vw, vh);
  ctx.strokeStyle = "#ffffff";
  ctx.strokeRect(vrx + 0.5, vry + 0.5, vw, vh);
  // 底部势力名牌在地图下方: 左红底黄徽(我方), 右蓝底蓝徽(选中势力)
  const by = p.bannerY;
  drawBanner(ctx, mx, by, p.bannerWidth, 20, me, "#D00000", "#F0E000", "#D00000");
  const sel = sc.factions.find((f) => f.idx === selFaction);
  drawBanner(
    ctx,
    p.secondBannerX,
    by,
    p.bannerWidth,
    20,
    sel,
    "#3040D0",
    "#3040D0",
    "#FFFFFF",
  );
}

/** 小地图底部势力名牌 (固定色底+方块徽记+居中白字) */
function drawBanner(ctx, x, y, w, hgt, f, bg, emblemFill, emblemBorder) {
  ctx.fillStyle = bg;
  ctx.fillRect(x, y, w, hgt);
  ctx.strokeStyle = "#000000";
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, hgt - 1);
  // 左侧方块徽记 (与据点同色)
  const ex = x + 6,
    ey = y + Math.round((hgt - 8) / 2);
  ctx.fillStyle = emblemBorder;
  ctx.fillRect(ex, ey, 8, 8);
  ctx.fillStyle = emblemFill;
  ctx.fillRect(ex + 1, ey + 1, 6, 6);
  // 君主名水平居中 (徽记右侧)
  ctx.font = '12px "Noto Serif TC","PMingLiU",serif';
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#ffffff";
  const text = f ? f.monarch.trim() : "－－－－";
  const tw = ctx.measureText(text).width;
  const emblemW = 18;
  ctx.fillText(text, x + emblemW + (w - emblemW - tw) / 2, y + hgt / 2);
}

export function clickMinimap(p, px, py, allowFactionPicker, view, pickFaction) {
  if (!p) return false;
  // 整个小地图面板（含金框）内点击都消费，避免落到大地图
  if (!insidePanel(p, px, py)) return false;
  const { x: mx, y: my, w: mw, h: mh } = p.mapBox;
  const miniT = p.transform;
  // 名牌区: 右名牌点击 → 弹势力列表选择显示势力
  const by = p.bannerY;
  if (py >= by && py < by + 20 && px >= mx && px < mx + mw) {
    if (px >= p.secondBannerX && allowFactionPicker) {
      clickSfx();
      pickFaction();
    }
    return true;
  }
  // 地图区: 点到哪, 大地图就移到哪 (视口中心=点击点)；留边经统一变换拒导航，只消费。
  if (px >= mx && py >= my && px < mx + mw && py < my + mh) {
    clickSfx();
    const world = miniT.displayToWorld(px, py);
    if (!world) return true;
    const wxp = world[0] * view.cam.scale;
    const wyp = world[1] * view.cam.scale;
    view.cam.x = innerWidth / 2 - wxp;
    view.cam.y = innerHeight / 2 - wyp;
    view.clampCam();
    view.draw();
    return true;
  }
  // 金框/其它非交互区: 消费但无动作
  return true;
}
