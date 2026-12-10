import { FONT, DIN } from './gamebarstyle.js';

// TALK 行、顏色及字型切換都不是句界。連續驚嘆號與收引號留給前句。
export function speechSentences(lines) {
  const sentences = [];
  let sentence = [], ended = false;
  for (const token of [lines].flat(Infinity)) {
    const font = token?.isNum ? DIN : FONT, color = token?.color || '#ffffff';
    for (const ch of String(token?.text ?? token ?? '').replace(/[\r\n]/g, '')) {
      const stop = /[。！？!?…．]/u.test(ch);
      if (ended && !stop && !/[」』”’）】\s]/u.test(ch)) {
        sentences.push(sentence); sentence = []; ended = false;
      }
      const last = sentence.at(-1);
      if (last?.font === font && last.color === color) last.text += ch;
      else sentence.push({ text: ch, font, color });
      ended ||= stop;
    }
  }
  if (sentence.length) sentences.push(sentence);
  return sentences;
}

export function speechLayout(ctx, lines, preferred, limit) {
  const sentences = speechSentences(lines).map(parts => ({ parts, width: parts.reduce((sum, p) => {
    ctx.font = p.font;
    p.width = ctx.measureText(p.text).width;
    return sum + p.width;
  }, 0) }));
  const width = Math.max(1, Math.min(limit, Math.max(preferred, ...sentences.map(s => s.width))));
  const rows = [];
  sentences.forEach(({ parts, width: natural }) => {
    const last = rows.at(-1);
    if (last && last.width + natural <= width) {
      last.parts.push(...parts); last.width += natural;
    } else rows.push({ parts, width: natural, scale: Math.min(1, width / (natural || 1)) });
  });
  return { width, rows };
}

// px/py 為原框外緣；維持中心錨點，擴框後一起限制在視窗內。回傳實際命中範圍。
export function drawPortraitSpeech(frame, ctx, px, py, w, h, img, lines, inset = 8, bottomEdge = false) {
  const gutter = inset + 64 + 14 + 8;
  const maxTiles = Math.max(1, Math.floor(innerWidth / 16));
  const { width, rows } = speechLayout(ctx, lines, w - gutter, (maxTiles - 1) * 16 - gutter);
  const tw = Math.min(maxTiles, Math.ceil((width + gutter) / 16) + 1);
  const th = Math.ceil(Math.max(h, rows.length * 18 + 16) / 16) + 1;
  const x = Math.max(0, Math.min(Math.round(px - ((tw - 1) * 16 - w) / 2), innerWidth - tw * 16));
  const y = Math.max(0, Math.min(bottomEdge ? py - th * 16 : py, innerHeight - th * 16));
  frame.drawWindow(ctx, x, y, tw, th, 'black');
  const left = x + 8 + inset, top = y + 8, height = (th - 1) * 16;
  const faceY = top + Math.floor((height - 64) / 2);
  if (img) ctx.drawImage(img, left, faceY, 64, 64);
  else { ctx.fillStyle = '#000000'; ctx.fillRect(left, faceY, 64, 64); }
  ctx.textBaseline = 'top';
  rows.forEach(({ parts, scale }, index) => {
    let tx = left + 64 + 14;
    const ty = top + Math.floor((height - rows.length * 18) / 2) + index * 18;
    for (const part of parts) {
      ctx.font = scale === 1 ? part.font : part.font.replace(/([\d.]+)px/, (_, n) => `${Number(n) * scale}px`);
      ctx.fillStyle = part.color;
      ctx.fillText(part.text, tx, ty, part.width * scale);
      tx += part.width * scale;
    }
  });
  return { x, y, w: tw * 16, h: th * 16 };
}
