import { FONT, GOLD } from './gamebarstyle.js';
import { drawReliefButton } from './reliefbutton.js';

// One 50px record in the title and in-game LOAD DATA / SAVE DATA windows.
export function drawSaveRecordRow(ctx, x, y, width, row, hover, scrollbar = false) {
  if (hover) {
    ctx.fillStyle = 'rgba(40, 80, 20, 0.45)';
    ctx.fillRect(x + 4, y, width - 8, 48);
  }
  ctx.font = FONT;
  ctx.fillStyle = row.played ? GOLD : '#888888';
  ctx.textBaseline = 'top';
  ctx.fillText(row.infoText, x + 8, y + 3);
  drawReliefButton(ctx, x + width - 140 - (scrollbar ? 22 : 8), y + 22, 140, 20, row.dateStr, hover, true);
}
