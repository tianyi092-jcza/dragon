// Published-player menu contract, using memory-only App ports. No browser saves or stores.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SystemMenu } from '../web/src/ui/systemmenu.js';

function fixture(records) {
  const app = {
    _formalEntry: { records }, scenario: { factions: [] },
    data: { scenarios: [{ name: '測試章' }] }, view: { draw() {} },
  };
  const menu = new SystemMenu(app, { syncClock() {} });
  return { app, menu };
}

test('正式玩家存檔只追加一次，刷新後選單顯示最新四筆', async () => {
  const rows = Array.from({ length: 6 }, (_, slot) => ({ slot, played: true }));
  const { app, menu } = fixture({ list: async () => rows });
  const slots = [];
  app.saveGame = async slot => { slots.push(slot); return { saved: 'local' }; };
  menu.open = true;
  menu.select(0);
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(slots, [null]);
  assert.equal(menu.open, false);
  assert.equal(menu.active, true);
  assert.deepEqual(menu.records.saveDialog.rows, rows);
  assert.equal(menu.records.saveDialog.scroll, 2);
  await menu.records.save(1);
  assert.deepEqual(slots, [null], '點選舊記錄不可覆寫');
  assert.equal(menu.back(), true);
  assert.equal(menu.records.saveDialog, null);
  assert.equal(menu.open, true);
});

test('重置選單後到達的讀檔列表不重開視窗、不再請求繪製', async () => {
  const pending = Promise.withResolvers();
  const { app, menu } = fixture({ list: () => pending.promise });
  let draws = 0;
  app.view.draw = () => draws++;
  menu.open = true;
  menu.select(1);
  assert.ok(menu.records.loadConfirm);
  const load = menu.records.acceptLoadConfirm();
  assert.ok(menu.records.loadDialog);
  menu.reset();
  const before = draws;
  pending.resolve([{ slot: 0, played: true }]);
  await load;
  assert.equal(menu.active, false);
  assert.equal(menu.records.loadDialog, null);
  assert.equal(draws, before);
});
