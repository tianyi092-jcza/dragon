import assert from 'node:assert/strict';
import test from 'node:test';
import { drawProposalAudience } from '../web/src/ui/audienceview.js';
import { drawGeneralCardBox } from '../web/src/ui/messagecard.js';
import { speechLayout } from '../web/src/ui/speechlayout.js';

globalThis.innerWidth = 640;
globalThis.innerHeight = 400;
function fixture() {
  const drawn = [], frames = [];
  const ctx = { font: '', measureText(text) { return { width: Array.from(text).length * 16 }; },
    fillText(text, x, y, width) { drawn.push({ text, x, y, width, font: this.font, color: this.fillStyle }); },
    fillRect() {}, drawImage() {} };
  const frame = { drawWindow(_, x, y, w, h) { frames.push({ x, y, w: w * 16, h: h * 16 }); return null; } };
  return { ctx, frame, drawn, frames };
}

test('出陣接見上下框各自保留整句、逗號及句末問號', () => {
  const { frame, ctx, drawn } = fixture();
  drawProposalAudience(frame, ctx, { monarchLines: ['軍師，戰況有所不利嗎', '？'], advLines: ['若請主公出陣，將士的', '士氣也會提高吧。'] }, {});
  assert.deepEqual(drawn.map(t => t.text), ['軍師，戰況有所不利嗎？', '若請主公出陣，將士的士氣也會提高吧。']);
});

test('接見上下框最多各搭住插畫一條邊；預算及進言共用位置', () => {
  for (const [type, step] of [['domestic-budget', 'budget_advisor_result'], ['envoy-budget', 'envoy_budget_result'], ['proposal', 'choose_reason'], ['incoming', 'incoming_diplomacy_choice']]) {
    const { frame, ctx, frames } = fixture();
    drawProposalAudience(frame, ctx, { type, step, monarchLines: ['問？'], advLines: ['答。'], workerResultLines: ['問？'], advisorResultLines: ['答。'] }, {});
    const [art, top, bottom] = frames;
    assert.ok(top.y >= 0 && top.y + top.h <= art.y + 16);
    // 640×400 下屏幕下沿限制下框，其頂部仍低於插畫中心。
    assert.ok(bottom.y >= art.y + art.h / 2 && bottom.y + bottom.h <= innerHeight);
  }
});

test('按句擴框並收回畫面內，保留同句內姓名顏色及數字字型', () => {
  const { frame, ctx, drawn, frames } = fixture();
  const bounds = drawGeneralCardBox(frame, ctx, 510, 40, 256, 80, null, ['今後需要撥給', [{ text: '關羽', color: '#ffe000' }, { text: '1200', isNum: true }], '金，請主公\r\n裁定。']);
  assert.deepEqual(bounds, frames[0]);
  assert.ok(bounds.w > 272 && bounds.x >= 0 && bounds.x + bounds.w <= innerWidth);
  assert.equal(new Set(drawn.map(p => p.y)).size, 1);
  assert.ok(drawn.every(p => p.font.includes('16px')));
  assert.equal(drawn[1].color, '#ffe000'); assert.match(drawn[2].font, /Oswald/);
});

test('超過屏寬只縮該句，連續標點與引號不落到下一句', () => {
  const { frame, ctx, drawn } = fixture();
  const long = '很長的句子，'.repeat(10) + '怎麼辦？！」';
  drawGeneralCardBox(frame, ctx, 0, 40, 256, 80, null, [long, '明白。']);
  assert.deepEqual(drawn.map(p => p.text), [long, '明白。']);
  assert.ok(parseFloat(drawn[0].font) < 16); assert.equal(parseFloat(drawn[1].font), 16);
  assert.ok(drawn[0].x + drawn[0].width <= innerWidth);
  assert.ok(drawn[1].y > drawn[0].y);
});

test('兩句合得下可同行；合不下只在句界換行', () => {
  const { ctx } = fixture();
  for (const [width, expected] of [[112, 1], [64, 2]]) {
    const { rows } = speechLayout(ctx, '收到！遵命。', width, width);
    assert.equal(rows.length, expected); assert.ok(rows.every(r => r.scale === 1));
  }
});
