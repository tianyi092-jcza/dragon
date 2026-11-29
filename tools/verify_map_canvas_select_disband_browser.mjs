// Selection toggle-off + single-decor ungroup on a real converted template.
// Real builtin conversion (has web-piece groups), isolated in-memory API, fresh profile.
import assert from 'node:assert/strict';
import { confirmMapSaved } from './map_atomic_browser_helpers.mjs';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { readInstalledEditorSource } from './editor_builtin_source.mjs';
import { convertInstalledSystemBaseMap } from './system_base_map_conversion.mjs';
import { BUILTIN_RESOURCES } from '../web/src/content/builtinresources.generated.js';
import { enableSeaGroundBase } from '../web/src/editor/componenttools.js';
import { SystemBaseMapStore } from '../server/systembasemapstore.js';
import { openStorage } from '../vps/sqlite-port.mjs';
import { fitViewport, worldToScreen } from '../web/src/editor/viewport.js';
import { composeMapLayers } from '../web/src/content/authoring/maplayers.js';

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const { template: legacy } = convertInstalledSystemBaseMap(readInstalledEditorSource(), BUILTIN_RESOURCES.sourceDigest);
const template = { ...legacy, content: enableSeaGroundBase(legacy.content) };
const root = new URL('../server/public/', import.meta.url);
const modules = { 'client.js': 'client.txt', 'shell-ui.js': 'shell-ui.txt', 'draft.js': 'draft.txt', 'stage.js': 'stage.txt', 'library.js': 'library.txt', 'catalog.js': 'catalog.txt', 'management.js': 'management.txt', 'publish.js': 'publish.txt', 'review.js': 'review.txt', 'stronghold.js': 'stronghold.txt', 'general.js': 'general.txt', 'mapview.js': 'mapview.txt', 'stage-assets.js': 'stageassets.txt' };
const server = createServer(async (req, res) => {
  const name = new URL(req.url, 'http://localhost').pathname.slice(1) || 'index.html';
  if (['favicon.ico', 'brand.png', 'auth-logo.png'].includes(name)) { res.setHeader('Content-Type', name.endsWith('.ico') ? 'image/x-icon' : 'image/png'); res.end(await readFile(new URL(name, root))); return; }
  const file = modules[name] ?? (['index.html', 'shell-ui.css', 'style.css'].includes(name) ? name : null);
  if (!file) return res.writeHead(404).end();
  res.setHeader('Content-Type', name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : 'text/html');
  res.end(await readFile(new URL(file, root)));
});

// Pick a real grouped decor cell from the template.
const byId = new Map(template.content.map.decorations.map(d => [d.id, d]));
const nearTop = (d) => Math.abs(d.x - 192) + Math.abs(d.y - 30) * 3;
const large = process.argv.includes('--large');
const grouped = template.content.selectionGroups
  .filter(group => !large || (!group.members.some(member => member.id === 'web-piece-instance-30896') && group.members.reduce((sum, member) => sum + (template.content.componentDefinitions[byId.get(member.id)?.definitionRef]?.footprint.length ?? 0), 0) > 256))
  .filter(g => /^web-piece-group-\d+$/.test(g.id) && (g.members ?? []).length >= 2 && (g.members ?? []).every(m => m?.layer === 'decorations' && byId.has(m.id)) && g.members.some(m => template.content.componentDefinitions[byId.get(m.id).definitionRef].footprint.length > 1))
  .sort((a, b) => nearTop(byId.get(a.members[0].id)) - nearTop(byId.get(b.members[0].id)))[0];
assert.ok(grouped, 'fixture template must contain a web-piece group');
const gx = byId.get(grouped.members.find(m => template.content.componentDefinitions[byId.get(m.id).definitionRef].footprint.length > 1).id);
console.log('Disband fixture:', grouped.id, 'members:', grouped.members.length, 'cells:', grouped.members.reduce((sum, member) => sum + template.content.componentDefinitions[byId.get(member.id).definitionRef].footprint.length, 0));
const originalDefinition = template.content.componentDefinitions[gx.definitionRef];
const originalTiles = originalDefinition.variants[gx.variantRef ?? 'original'].tiles;
// Reproduce the user's second screenshot: the old action already removed the
// outer group but left web-piece-instance-30896 as a multi-cell fragment.
const standalone = byId.get('web-piece-instance-30896');
assert.ok(standalone, 'screenshot instance exists in the converted builtin map');
assert.ok(!grouped.members.some(member => member.id === standalone.id));
assert.ok(template.content.componentDefinitions[standalone.definitionRef].footprint.length > 1);
template.content.selectionGroups = template.content.selectionGroups.filter(group => !group.members.some(member => member.id === standalone.id));
const originalLayers = composeMapLayers(template.content, { draft: true });
assert.ok(gx, 'grouped member must exist');

const gameMode = process.argv.includes('--game-rectangle-delete') || process.argv.includes('--game-copy-edge');
const gameId = '11111111-1111-4111-8111-111111111111';
const storage = openStorage(':memory:');
const store = new SystemBaseMapStore({ storage, principal: () => ({ id: 'fixture', role: 'admin', must_change: false }), loadInitialTemplate: async () => template });
let browser, snapshot = null;
const errors = [], failures = [];
try {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  browser = await chromium.launch({ headless: true, args: ['--disable-accelerated-2d-canvas'], executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE });
  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } });
  const page = await context.newPage(); page.setDefaultTimeout(30000);
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.on('requestfailed', request => failures.push(request.url()));
  await page.route('**/api/**', async route => {
    const request = route.request(), url = new URL(request.url()), path = url.pathname;
    if (path === '/api/session') return route.fulfill({ json: { user: { id: 'fixture', account: 'fixture', role: gameMode ? 'author' : 'admin', mustChangePassword: false }, version: 1, csrf: 'fixture' } });
    if (path === '/api/resources') return route.fulfill({ json: { mode: 'BUILTIN_READONLY', resources: [] } });
    if (path === '/api/games') return route.fulfill({ json: { games: gameMode ? [{gameId,draftRevision:'1',metadata:{name:'框選測試',introduction:''},createdAt:'2026-01-01T00:00:00.000Z',modifiedAt:'2026-01-01T00:00:00.000Z'}] : [] } });
    if (gameMode && path === `/api/games/${gameId}/copy/submission`) return route.fulfill({json:{gameId,state:'draft',copyDigest:null,validation:null,slot:null,version:null,nextVersion:'1.0',publishEnabled:false,blockedReason:'尚未檢驗'}});
    if (gameMode && path === `/api/games/${gameId}/copy` && request.method() === 'GET') {
      const {editorAssets,...content} = template.content;
      return route.fulfill({json:{gameId,copyDigest:'a'.repeat(64),data:{...content,gameId,mapEditorAssets:editorAssets}}});
    }
    if (path === '/api/admin/accounts') return route.fulfill({ json: { accounts: [] } });
    if (path === '/api/admin/copy/submissions') return route.fulfill({ json: { queue: [] } });
    if (path === '/api/users') return route.fulfill({ json: { users: [] } });
    if (path === '/api/admin/base-map') return route.fulfill({ json: { snapshot } });
    if (path === '/api/admin/base-map/initialize') {
      snapshot = await store.initialize('fixture');
      return route.fulfill({ json: { snapshot } });
    }
    if (path === '/api/admin/base-map/save') {
      const edits = request.postDataJSON().edits;
      if (large && snapshot.version === 1) {
        assert.ok(Buffer.byteLength(request.postData()) > 16384, 'large disband exceeds old request budget');
        console.log('Large save bytes:', Buffer.byteLength(request.postData()), 'commands:', edits.length);
      }
      snapshot = store.edit('fixture', edits);
      return route.fulfill({ json: { snapshot } });
    }
    if (path === '/api/admin/base-map/atlas' || gameMode && path === `/api/games/${gameId}/copy/map-atlas`) {
      const descriptor = template.content.editorAssets.seasonAtlases[url.searchParams.get('season')];
      const atlasBytes = await readFile(new URL('../web/' + descriptor.url, import.meta.url));
      return route.fulfill({ contentType: 'application/octet-stream', headers: { 'X-Content-SHA256': descriptor.sha256 }, body: atlasBytes });
    }
    return route.fulfill({ status: 500, json: { error: 'UNEXPECTED_FIXTURE_REQUEST' } });
  });
  await page.goto(`http://127.0.0.1:${server.address().port}/${gameMode ? '' : '#base-map-editor'}`);
  const panel = page.locator(gameMode ? '#game-map-editor' : '#base-map-editor');
  if (gameMode) {
    await page.locator('.current-game').getByRole('button', { name: '重新整理', exact: true }).click();
    await page.locator('.current-game .el-select').click();
    await page.getByRole('option', {name:'框選測試',exact:true}).click();
    await page.locator('[data-view="mapview-editor"]').click();
    await page.getByText('已重新讀取遊戲地圖。',{exact:true}).waitFor();
  } else {
  try {
    await panel.getByRole('button', { name: '建立', exact: true }).click({ timeout: 15000 });
  } catch (e) {
    console.log('BOOT-STATE url=' + page.url());
    console.log('BOOT-STATE identity=' + ((await page.locator('#identity').textContent().catch(() => '(none)')) || '(empty)').slice(0, 120));
    console.log('BOOT-STATE status=' + ((await page.locator('.map-status').first().textContent().catch(() => '(none)')) || '(empty)').slice(0, 200));
    console.log('BOOT-STATE errors=' + errors.join(' | ').slice(0, 500));
    console.log('BOOT-STATE panels=' + (await page.locator('#session > section').evaluateAll(els => els.map(el => el.id + ':' + (el.hidden ? 'h' : 'v'))).catch(() => '(?)')));
    throw e;
  }
  await page.getByText('基礎地圖已建立。', { exact: true }).waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('#base-map-editor .map-status')].every(el => !(el.textContent || '').includes('圖集载入')), undefined, { timeout: 60000 });
  }
  console.log('Workspace initialized:', gameMode ? 'game' : 'base');
  const canvas = panel.locator('.base-map-canvas');
  const viewOf = async (x, y) => {
    const box = await canvas.boundingBox();
    const size = { width: box.width, height: box.height };
    const view = fitViewport(size, { width: 384 * 16, height: 256 * 16 });
    const [sx, sy] = worldToScreen(view, (x + 0.5) * 16, (y + 0.5) * 16);
    return { x: box.x + sx, y: box.y + sy, rx: sx, ry: sy };
  };
  const menu = () => panel.getByRole('dialog', { name: '物件操作', exact: true });
  if (gameMode && process.argv.includes('--game-copy-edge') || process.argv.includes('--base-copy-edge')) {
    await panel.getByRole('button', { name:'全圖', exact:true }).click();
    const start = await viewOf(standalone.x, standalone.y), box = await canvas.boundingBox();
    await canvas.click({ position: { x: start.rx, y: start.ry } });
    // Zoom around the grip; it stays under the pointer while new terrain moves offscreen.
    for (let i = 0; i < 9; i++) await canvas.dispatchEvent('wheel', {clientX:start.x,clientY:start.y,deltaY:-100});
    await page.keyboard.down('Shift'); await page.mouse.move(start.x,start.y); await page.mouse.down();
    await page.mouse.move(box.x + (standalone.x < 192 ? box.width - 2 : 2),box.y + box.height / 2, { steps:4 });
    const pixels = await canvas.evaluate(node => node.toDataURL());
    await page.waitForFunction(({selector,pixels}) => document.querySelector(selector).toDataURL() !== pixels,
      {selector:(gameMode ? '#game-map-editor' : '#base-map-editor') + ' .base-map-canvas',pixels});
    const save = panel.getByRole('button', { name:'保存', exact:true });
    assert.equal(await save.isEnabled(),false);
    await page.mouse.move(box.x + box.width / 2,box.y + box.height / 2);
    await page.mouse.up(); await page.keyboard.up('Shift');
    await panel.getByRole('button',{name:'撤銷',exact:true}).click();
    assert.equal(await save.isEnabled(),false);
    assert.deepEqual(errors,[]); assert.deepEqual(failures,[]);
    console.log('PASS stationary Shift-copy edge pan and single undo:',gameMode ? 'game' : 'base');
  } else if (process.argv.includes('--shift-copy')) {
    await panel.getByRole('button', { name:'全圖', exact:true }).click();
    const start = await viewOf(standalone.x, standalone.y), end = await viewOf(standalone.x + 6, standalone.y + 3);
    await canvas.click({ position: { x: start.rx, y: start.ry } });
    await page.keyboard.down('Shift'); await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 4 });
    const save = panel.getByRole('button', { name: '保存', exact: true });
    assert.equal(await save.isEnabled(), false, 'preview must not stage');
    await page.mouse.up(); await page.keyboard.up('Shift');
    await panel.getByRole('button', { name: '撤銷', exact: true }).click();
    assert.equal(await save.isEnabled(), false, 'one undo after shift drop');
    await page.keyboard.down('Shift'); await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 4 }); await page.mouse.up(); await page.keyboard.up('Shift');
    await Promise.all([page.waitForResponse(r => r.url().endsWith('/api/admin/base-map/save') && r.status() === 200), save.click()]);
    const rows = snapshot.template.content.map.decorations, clone = rows.at(-1);
    assert.equal(rows.length, template.content.map.decorations.length + 1);
    assert.deepEqual([clone.definitionRef, clone.x, clone.y], [standalone.definitionRef, standalone.x + 6, standalone.y + 3]);
    assert.deepEqual(rows.find(d => d.id === standalone.id), standalone);
    assert.deepEqual(errors, []); assert.deepEqual(failures, []);
    console.log('PASS Shift drag in unlocked viewport copies on release and undoes in one step');
  } else if (gameMode || process.argv.includes('--rectangle-delete')) {
    await panel.getByRole('button', { name:'全圖', exact:true }).click();
    await verifyRectangle(await viewOf(gx.x,gx.y));
    assert.deepEqual(errors, []); assert.deepEqual(failures, []);
    console.log('PASS right drag and Delete confirmation/cancel/delete/undo with both pan modes');
  } else {
  const lclick = p => canvas.click({ position: { x: p.rx, y: p.ry } });
  const rclick = p => canvas.click({ button: 'right', position: { x: p.rx, y: p.ry } });
  // Background coordinates remain available for new cities, but never open
  // an object context menu. Hidden foreground layers expose only the base.
  for (const layer of ['裝飾', '道路', '據點']) await panel.getByRole('button', { name: '隱藏' + layer, exact: true }).click();
  const base = await viewOf(100, 100);
  await lclick(base); await rclick(base);
  assert.equal(await menu().count(), 0, 'base placement coordinate has no object menu');
  await canvas.focus(); await canvas.press('Shift+F10');
  assert.equal(await menu().count(), 0, 'keyboard cannot open a base object menu');
  for (const layer of ['裝飾', '道路', '據點']) await panel.getByRole('button', { name: '顯示' + layer, exact: true }).click();
  assert.equal(await panel.getByRole('button', { name: '保存', exact: true }).isEnabled(), false);
  // Real UI: road/city drops show only a translucent red overlay. Details
  // appear on Save, no request/write occurs, and Undo removes the overlay.
  await canvas.evaluate(node => {
    const context = node.getContext('2d'), fill = context.fillRect.bind(context), clear = context.clearRect.bind(context);
    context.clearRect = (...args) => { node.dataset.redCells = '0'; return clear(...args); };
    context.fillRect = (...args) => {
      if (context.fillStyle === 'rgba(255, 0, 0, 0.35)') node.dataset.redCells = String(Number(node.dataset.redCells || 0) + 1);
      return fill(...args);
    };
  });
  const nearCenter = point => Math.abs(point.x - 192) + Math.abs(point.y - 128);
  const road = template.content.map.roads.filter(row => row.geometry.every(point => point.y < 252))
    .map(row => ({ row, point: row.geometry[Math.floor(row.geometry.length / 2)] }))
    .sort((a, b) => nearCenter(a.point) - nearCenter(b.point))[0];
  const city = template.content.map.placements.slice().sort((a, b) => nearCenter(a) - nearCenter(b))[0];
  await panel.getByRole('button', { name: '鎖圖', exact: true }).click();
  await panel.getByRole('button', { name: '全圖', exact: true }).click();
  const bindingPoint = await viewOf(city.x, city.y), cityName = template.content.cities[city.cityId].name;
  await lclick(bindingPoint); await rclick(bindingPoint);
  const select = menu().getByRole('combobox');
  assert.ok(await select.isDisabled());
  assert.equal(await menu().locator('.el-select__selected-item').filter({ hasText: cityName }).count(), 1);
  const masks = await page.evaluateHandle(() => {
    const records = [];
    const observer = new MutationObserver(changes => {
      for (const change of changes) if ([...change.addedNodes].some(node => node.matches?.('.workbench-loading'))) records.push(true);
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return { records, observer };
  });
  await menu().getByRole('button', { name: '解綁', exact: true }).click();
  assert.ok(await menu().getByRole('button', { name: '綁定', exact: true }).isEnabled());
  assert.equal(await menu().locator('.el-select__selected-item').filter({ hasText: cityName }).count(), 1);
  await select.click();
  const options = page.locator('.base-map-bind-options:visible').getByRole('option');
  await options.first().waitFor();
  assert.deepEqual(await options.allTextContents(), [cityName]);
  await select.press('Escape');
  await menu().getByRole('button', { name: '綁定', exact: true }).click();
  await menu().getByRole('button', { name: '解綁', exact: true }).waitFor();
  assert.ok(await select.isDisabled());
  assert.equal(await masks.evaluate(({ records, observer }) => { observer.disconnect(); return records.length; }), 0);
  await panel.getByRole('button', { name: '撤銷', exact: true }).click();
  await panel.getByRole('button', { name: '撤銷', exact: true }).click();
  for (const target of [{ id: road.row.id, point: road.point, cityId: road.row.fromCityId }, { id: city.id, point: city, cityId: city.cityId }]) {
    await panel.getByRole('button', { name: '全圖', exact: true }).click();
    const start = await viewOf(target.point.x, target.point.y), end = await viewOf(target.point.x, target.point.y + 2);
    await lclick(start);
    await page.mouse.move(start.x, start.y); await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 4 }); await page.mouse.up();
    await page.waitForFunction(() => Number(document.querySelector('#base-map-editor .base-map-canvas').dataset.redCells) > 0);
    assert.equal(await panel.locator('.base-map-problems').count(), 0, 'drop must not show position details');
    await panel.getByRole('button', { name: '保存', exact: true }).click();
    const report = page.getByRole('dialog',{name:'檢查未通過，未保存'}); await report.waitFor();
    const details = await report.locator('p').allTextContents();
    assert.ok(details.join('').includes(target.id));
    assert.ok(details.join('').includes(template.content.cities[target.cityId].name));
    assert.ok(details.join('').includes('請檢查'));
    await report.getByRole('button',{name:'確認',exact:true}).click();
    assert.equal(snapshot.version, 1, 'invalid drop never reaches persistent write');
    await panel.getByRole('button', { name: '撤銷', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#base-map-editor .base-map-canvas').dataset.redCells === '0');
    assert.equal(await panel.locator('.base-map-problems').count(), 0);
    await lclick(start); await rclick(start); await menu().waitFor();
    await menu().getByRole('button', { name: '刪除', exact: true }).click();
    await page.getByRole('dialog', { name: '刪除地圖物件' }).getByRole('button', { name: '確認刪除' }).click();
    await panel.getByRole('button', { name: '撤銷', exact: true }).waitFor();
    if (target.id === city.id) await page.waitForFunction(() => Number(document.querySelector('#base-map-editor .base-map-canvas').dataset.redCells) > 0);
    assert.equal(await panel.locator('.base-map-problems').count(), 0);
    await panel.getByRole('button', { name: '撤銷', exact: true }).click();
    await page.waitForFunction(() => document.querySelector('#base-map-editor .base-map-canvas').dataset.redCells === '0');
    console.log('Position feedback/save refusal and delete/undo:', target.id);
  }
  await panel.getByRole('button', { name: '鎖圖', exact: true }).click();
  await panel.getByRole('button', { name: '全圖', exact: true }).click();
  let gp = await viewOf(gx.x, gx.y);


  // 1. plain click selects, clicking the same cell again deselects.
  await lclick(gp);
  await rclick(gp);
  await menu().waitFor();
  assert.match(await menu().locator('.base-map-object-info').textContent(), /裝飾片段/);
  await page.keyboard.press('Escape');
  await lclick(gp);
  await rclick(gp);
  await page.waitForTimeout(500);
  assert.equal(await menu().count(), 0, 'clicking the selected decor again must deselect it');

  // 2. historical group data remains compatible but is no longer displayed.
  await lclick(gp);
  await rclick(gp);
  await menu().waitFor();
  assert.equal((await menu().locator('.base-map-object-info').textContent()).includes('所属组合'), false);

  assert.equal(await menu().getByRole('button', { name: '拆散', exact: true }).isDisabled(), false);
  assert.equal(await menu().getByRole('button', { name: '组合', exact: true }).isDisabled(), true);
  // 3. disband it: notice + dirty + group gone afterwards.
  await menu().getByRole('button', { name: '拆散', exact: true }).click();
  await page.getByText(/已拆散1个组合/, { exact: true }).waitFor();
  assert.equal(await panel.getByRole('button', { name: '保存', exact: true }).isEnabled(), true);
  // Right-click must preserve the notice: removing it resizes the canvas host
  // and its ResizeObserver closes the newly opened menu.
  await rclick(gp);
  await menu().waitFor();
  await page.getByText(/已拆散1个组合/, { exact: true }).waitFor();
  assert.match(await menu().locator('.base-map-object-info').textContent(), new RegExp(gx.x + ', ' + gx.y));
  assert.equal(await menu().getByRole('button', { name: '拆散', exact: true }).isDisabled(), false, 'single cells accept a harmless disband');
  assert.equal((await menu().locator('.base-map-object-info').textContent()).includes('所属组合'), false);
  await page.keyboard.press('Escape');
  // One undo restores BOTH the group and its multi-cell instances.
  await panel.getByRole('button', { name: '撤銷', exact: true }).click();
  assert.equal(await panel.getByRole('button', { name: '保存', exact: true }).isEnabled(), false);
  await panel.getByRole('button', { name: '全圖', exact: true }).click();
  gp = await viewOf(gx.x, gx.y);
  await lclick(gp); await rclick(gp); await menu().waitFor();
  assert.equal((await menu().locator('.base-map-object-info').textContent()).includes('所属组合'), false);
  await menu().getByRole('button', { name: '拆散', exact: true }).click();
  await page.getByText(/已拆散1个组合/, { exact: true }).waitFor();
  // 4. save + reload: the disband persists server-side.
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await confirmMapSaved(page);
  const saved = snapshot.template.content;
  assert.equal(saved.selectionGroups.some(group => group.id === grouped.id), false);
  for (const member of grouped.members) {
    const original = byId.get(member.id), def = template.content.componentDefinitions[original.definitionRef];
    if (def.footprint.length < 2) continue;
    assert.equal(saved.map.decorations.some(item => item.id === original.id), false);
    const children = saved.map.decorations.filter(item => item.splitProvenance?.instanceId === original.id);
    assert.equal(children.length, def.footprint.length);
    assert.ok(children.every(item => saved.componentDefinitions[item.definitionRef].footprint.length === 1));
    assert.ok(children.every(item => !saved.selectionGroups.some(group => group.members.some(member => member.id === item.id))));
  }
  const savedLayers = composeMapLayers(saved, { draft: true });
  for (const key of ['terrain', 'geography', 'minimapGeography']) assert.deepEqual(savedLayers[key], originalLayers[key], key + ' must not change');
  await page.reload();
  await panel.locator('.base-map-canvas').waitFor();
  await page.waitForFunction(() => [...document.querySelectorAll('#base-map-editor .map-status')].every(el => !(el.textContent || '').includes('圖集载入')), undefined, { timeout: 60000 });
  const gp2 = await viewOf(gx.x, gx.y);
  await lclick(gp2);
  await rclick(gp2);
  await menu().waitFor();
  assert.match(await menu().locator('.base-map-object-info').textContent(), new RegExp(gx.x + ', ' + gx.y));
  assert.equal(await panel.getByRole('dialog', { name: '物件操作', exact: true }).getByRole('button', { name: '拆散', exact: true }).isDisabled(), false);
  await page.keyboard.press('Escape');
  const pickedIds = new Set();
  // Re-select several cells from the SAME old instance, not merely different
  // members of its former selection group. Each must now have its own ID.
  for (const [dx, dy] of originalTiles.slice(1, 5)) {
    const point = await viewOf(gx.x + dx - originalDefinition.anchor[0], gx.y + dy - originalDefinition.anchor[1]);
    await lclick(point); await rclick(point); await menu().waitFor();
    const text = await menu().locator('.base-map-object-info').textContent();
    const child = saved.map.decorations.find(item => item.splitProvenance?.instanceId === gx.id && item.x === gx.x + dx - originalDefinition.anchor[0] && item.y === gx.y + dy - originalDefinition.anchor[1]);
    assert.ok(child && text.includes(child.id), 'click selects the individual child at its own cell');
    assert.equal(pickedIds.has(child.id), false); pickedIds.add(child.id);
    assert.equal(await menu().getByRole('button', { name: '拆散', exact: true }).isDisabled(), false);
    await page.keyboard.press('Escape');
  }
  assert.ok(pickedIds.size >= 1);
  await panel.getByRole('button', { name: '全圖', exact: true }).click();
  const standalonePoint = await viewOf(standalone.x, standalone.y);
  await lclick(standalonePoint); await rclick(standalonePoint); await menu().waitFor();
  const standaloneInfo = await menu().locator('.base-map-object-info').textContent();
  assert.ok(standaloneInfo.includes(standalone.id));
  assert.equal(standaloneInfo.includes('所属组合'), false);
  assert.equal(await menu().getByRole('button', { name: '拆散', exact: true }).isEnabled(), true);
  await menu().getByRole('button', { name: '拆散', exact: true }).click();
  await page.getByText(/1个装饰片段已拆为独立单格/, { exact: true }).waitFor();
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await confirmMapSaved(page);
  const standaloneChildren = snapshot.template.content.map.decorations.filter(item => item.splitProvenance?.instanceId === standalone.id);
  assert.equal(standaloneChildren.length, template.content.componentDefinitions[standalone.definitionRef].footprint.length);
  assert.ok(standaloneChildren.every(item => snapshot.template.content.componentDefinitions[item.definitionRef].footprint.length === 1));
  // Current product: two selected single cells become ONE persisted object,
  // with no new selection-group. Then batch-delete two cells and undo once.
  await panel.getByRole('button', { name: '隱藏裝飾', exact: true }).click();
  await panel.getByRole('button', { name: '顯示裝飾', exact: true }).click();
  const selectedChildren = [...pickedIds].slice(0, 2).map(id => saved.map.decorations.find(item => item.id === id));
  if (selectedChildren.length < 2) selectedChildren.push(saved.map.decorations.find(item => item.splitProvenance?.instanceId === gx.id && !pickedIds.has(item.id)));
  for (const child of selectedChildren) {
    const point = await viewOf(child.x, child.y);
    await canvas.click({ position: { x: point.rx, y: point.ry }, modifiers: ['Shift'] });
  }
  await rclick(await viewOf(selectedChildren[0].x, selectedChildren[0].y)); await menu().waitFor();
  assert.equal(await menu().getByRole('button', { name: '刪除', exact: true }).isEnabled(), true);
  assert.equal(await menu().getByRole('button', { name: '拆散', exact: true }).isEnabled(), true);
  await menu().getByRole('button', { name: '组合', exact: true }).click();
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await confirmMapSaved(page);
  const current = snapshot.template.content;
  const combined = current.map.decorations.find(item => !saved.map.decorations.some(old => old.id === item.id) && current.componentDefinitions[item.definitionRef].footprint.length === 2);
  assert.ok(combined, 'two selected cells saved as one real object');
  assert.ok(selectedChildren.every(child => !current.map.decorations.some(item => item.id === child.id)));
  assert.equal(current.selectionGroups.some(group => group.members.some(member => member.id === combined.id)), false);
  // Real pointer gesture: the composite itself renders at half opacity before
  // pointer-up; undo restores the original placement in one step.
  const grip = await viewOf(combined.x, combined.y);
  await panel.getByRole('button', { name: '鎖圖', exact: true }).click();
  await canvas.evaluate(node => {
    const ctx = node.getContext('2d'), original = ctx.drawImage;
    window.__movingDraws = [];
    window.__restoreDraw = () => { ctx.drawImage = original; delete window.__restoreDraw; delete window.__movingDraws; };
    ctx.drawImage = function (...args) { if (this.globalAlpha === 0.5) window.__movingDraws.push({ x: args[5], y: args[6] }); return original.apply(this, args); };
  });
  await page.mouse.move(grip.x, grip.y); await page.mouse.down();
  await page.mouse.move(grip.x + 12, grip.y + 12, { steps: 5 });
  assert.ok(await page.evaluate(() => window.__movingDraws.length >= 2), 'both cells render translucently during the gesture');
  await page.mouse.up();
  await page.evaluate(() => window.__restoreDraw());
  await panel.getByRole('button', { name: '撤銷', exact: true }).click();
  assert.equal(await panel.getByRole('button', { name: '保存', exact: true }).isEnabled(), false);
  await panel.getByRole('button', { name: '鎖圖', exact: true }).click();
  await rclick(await viewOf(combined.x, combined.y)); await menu().waitFor();
  assert.ok((await menu().locator('.base-map-object-info').textContent()).includes(combined.id));
  await menu().getByRole('button', { name: '拆散', exact: true }).click();
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await confirmMapSaved(page);
  const splitAgain = snapshot.template.content.map.decorations.filter(item => item.splitProvenance?.instanceId === combined.id);
  assert.equal(splitAgain.length, 2);
  await panel.getByRole('button', { name: '隱藏裝飾', exact: true }).click();
  await panel.getByRole('button', { name: '顯示裝飾', exact: true }).click();
  for (const child of splitAgain) {
    const point = await viewOf(child.x, child.y);
    await canvas.click({ position: { x: point.rx, y: point.ry }, modifiers: ['Shift'] });
  }
  await rclick(await viewOf(splitAgain[0].x, splitAgain[0].y)); await menu().waitFor();
  await menu().getByRole('button', { name: '刪除', exact: true }).click();
  const question = page.getByRole('dialog', { name: '刪除地圖物件' });
  assert.match(await question.innerText(), /是否刪除「.+」.*共 2 件/);
  await question.getByRole('button', { name: '取消' }).click();
  assert.equal(await panel.getByRole('button', { name: '保存', exact: true }).isEnabled(), false);
  await rclick(await viewOf(splitAgain[0].x, splitAgain[0].y)); await menu().waitFor();
  await menu().getByRole('button', { name: '刪除', exact: true }).click();
  await question.getByRole('button', { name: '確認刪除' }).click();
  await panel.getByRole('button', { name: '撤銷', exact: true }).click();
  assert.equal(await panel.getByRole('button', { name: '保存', exact: true }).isEnabled(), false, 'batch delete is one undo unit');
  for (const child of splitAgain) {
    const point = await viewOf(child.x, child.y);
    await canvas.click({ position: { x: point.rx, y: point.ry }, modifiers: ['Shift'] });
  }
  await rclick(await viewOf(splitAgain[0].x, splitAgain[0].y)); await menu().waitFor();
  await menu().getByRole('button', { name: '刪除', exact: true }).click();
  await question.getByRole('button', { name: '確認刪除' }).click();
  await panel.getByRole('button', { name: '保存', exact: true }).click();
  await confirmMapSaved(page);
  assert.ok(splitAgain.every(child => !snapshot.template.content.map.decorations.some(item => item.id === child.id)), 'both selected objects really deleted in SQLite');
  assert.equal(errors.join('\n'), '');
  assert.equal(failures.join('\n'), '');
  console.log('PASS grouped and screenshot ungrouped fragments split to independent cells; one undo, unchanged terrain/geography/minimap, save+reload and per-cell picking');
  }
  async function verifyRectangle(gp) {
    for (const button of ['left', 'right']) {
      await page.keyboard.down('Shift');
      await page.mouse.move(gp.x,gp.y); await page.mouse.down({button});
      await page.mouse.move(gp.x+10,gp.y+8,{steps:4});
      await panel.locator('.base-map-selection-box').waitFor();
      await page.mouse.up({button}); await page.keyboard.up('Shift');
      await canvas.press('Delete');
      const dialog=page.getByRole('dialog',{name:'刪除地圖物件'});
      if (button==='left') {
        await dialog.getByRole('button',{name:'取消'}).click();
        await dialog.waitFor({state:'hidden'});
      }
      else assert.equal(await dialog.isVisible(),false,'second Shift rectangle deselected every hit');
    }
    for (const locked of [false, true]) {
      if (locked) await panel.getByRole('button', {name:'鎖圖',exact:true}).click();
      await page.mouse.move(gp.x,gp.y); await page.mouse.down({button:'right'});
      await page.mouse.move(gp.x+10,gp.y+8,{steps:4});
      await panel.locator('.base-map-selection-box').waitFor();
      await page.mouse.up({button:'right'}); assert.equal(await menu().count(),0);
      const confirm=page.getByRole('dialog',{name:'刪除地圖物件'});
      await canvas.press('Delete'); await confirm.getByRole('button',{name:'取消'}).click();
      await confirm.waitFor({state:'hidden'});
      await canvas.press('Delete'); await confirm.getByRole('button',{name:'確認刪除'}).click();
      await panel.getByRole('button',{name:'撤銷',exact:true}).click();
      assert.equal(await panel.getByRole('button',{name:'保存',exact:true}).isEnabled(),false);
    }
  }
} finally { await browser?.close(); await new Promise(resolve => server.close(resolve)); storage.close(); }
