#!/usr/bin/env node
// 產生單機版綠色解壓包目錄與發佈清單（純 node 內建模組，不加依賴）。
//
//   node tools/build_standalone_release.mjs                 # 完整包（含 Electron 執行檔，約 250MB）
//   node tools/build_standalone_release.mjs --no-runtime    # 只組 app/ + program/，供快速驗證
//   node tools/build_standalone_release.mjs --zip           # 額外呼叫 PowerShell Compress-Archive
//
// 版面：
//   wolong-<ver>/wolong.exe, *.dll, locales/…      Electron 執行檔（原樣複製，移除 default_app.asar）
//   wolong-<ver>/resources/app/…                   殼程式（main.js、preload.cjs、store/、net/、shell/）
//   wolong-<ver>/program/…                         引擎樹（dist/ 原樣複製，保 programDigest 一致）
// 首次啟動會在 exe 同層建立 data/（wolong.db、shell/、shell.log）。
import { rcedit } from 'rcedit';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const REPO = resolve(ROOT, '..');
const args = new Set(process.argv.slice(2));
const withRuntime = !args.has('--no-runtime');
const makeZip = args.has('--zip');
// --with-packs：把 `build/packs/` 裡的 .wolongpack 一起放進包根目錄，
// 讓拿到綠色包的人不必先有伺服器也能「匯入遊戲包」直接玩。
const withPacks = args.has('--with-packs');

const manifest = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const version = manifest.version;
if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version)) throw new Error('standalone/package.json 需要 x.y.z 版本');
// WOLONG_STAGE_SUFFIX：舊的綠色包若還開著（Windows 會鎖住 exe），用它產到並存的目錄。
const stageName = `wolong-${version}${process.env.WOLONG_STAGE_SUFFIX ?? ''}`;
const stage = join(ROOT, 'build', stageName);

// 殼程式＝standalone 根目錄的 .mjs/.cjs/.json/.md（node_modules、data、build、releases、tools 不進包）
const SKIP_ROOT = new Set(['node_modules', 'data', 'build', 'releases', 'tools', 'package-lock.json']);
const APP_FILES = readdirSync(ROOT).filter(name => !SKIP_ROOT.has(name) && /\.(mjs|cjs|js|json|md)$/.test(name)).sort();
const APP_DIRS = ['store', 'net', 'shell', 'assets'];

/** md5 與 sha256 雙摘要：md5 給人眼比對舊工具，sha256 才是完整性判據。 */
function digests(file) {
  const bytes = readFileSync(file);
  return { byteLength: bytes.length,
    md5: createHash('md5').update(bytes).digest('hex'),
    sha256: createHash('sha256').update(bytes).digest('hex') };
}

function walk(root, base = root) {
  const out = [];
  for (const name of readdirSync(root).sort()) {
    const absolute = join(root, name);
    const stats = statSync(absolute);
    if (stats.isDirectory()) out.push(...walk(absolute, base));
    else out.push(relative(base, absolute).split(sep).join('/'));
  }
  return out;
}

rmSync(stage, { recursive: true, force: true });
mkdirSync(join(stage, 'resources', 'app'), { recursive: true });

// 1) 殼程式
for (const name of APP_FILES) {
  const source = join(ROOT, name);
  if (!existsSync(source)) continue;
  cpSync(source, join(stage, 'resources', 'app', name));
}
for (const name of APP_DIRS) cpSync(join(ROOT, name), join(stage, 'resources', 'app', name), { recursive: true });

// 1a) 隨包遊戲包（可選）：放根目錄，使用者用「匯入遊戲包」選它。
const packsDir = join(ROOT, 'build', 'packs');
if (withPacks) {
  if (!existsSync(packsDir)) throw new Error(`--with-packs 需要 ${packsDir}`);
  const packs = readdirSync(packsDir).filter(name => name.endsWith('.wolongpack')).sort();
  if (packs.length === 0) throw new Error(`${packsDir} 裡沒有 .wolongpack`);
  for (const name of packs) cpSync(join(packsDir, name), join(stage, name));
}

// 1b) 使用說明：放根目錄，解壓後直接看得到。
const usage = join(ROOT, '使用说明.txt');
if (existsSync(usage)) cpSync(usage, join(stage, '使用说明.txt'));

// 1c) 共用模組：殼直接 import 倉庫裡的 reader/ 與 web/src/player/runtimecontract.js，
// 因此發佈包要保留同樣的相對深度（app/ 的上一層），否則 ../reader/... 會找不到。
cpSync(join(REPO, 'reader'), join(stage, 'resources', 'reader'), { recursive: true });
mkdirSync(join(stage, 'resources', 'web', 'src', 'player'), { recursive: true });
cpSync(join(REPO, 'web', 'src', 'player', 'runtimecontract.js'),
  join(stage, 'resources', 'web', 'src', 'player', 'runtimecontract.js'));

// 2) 引擎樹：直接照抄 dist，identity 與線上部署相同
const programDir = join(REPO, 'dist');
if (!existsSync(join(programDir, 'static-release.json'))) throw new Error('缺少 dist/static-release.json：先執行 node tools/prepare_deploy.mjs');
cpSync(programDir, join(stage, 'program'), { recursive: true });
// 單機版不帶編輯器：淘汰的瀏覽器內編輯器只存在於 dist，但 `src/editor/` 裡也有被玩家端
// authoring 共用的工具（`componenttools.js` 被 `content/authoring/mapextent.js` import）。
// 所以不能整目錄刪：先從入口頁與 boot 走一遍 import 圖，只剝離**沒有任何人引用**的編輯器檔案。
const STRIP_ROOTS = ['src/editor/', 'src/tools/contenteditor.js', 'src/tools/editorpage.js'];
const strippable = path => STRIP_ROOTS.some(root => (root.endsWith('/') ? path.startsWith(root) : path === root));

function reachableProgramFiles(root) {
  const entries = [];
  for (const name of readdirSync(root).filter(name => name.endsWith('.html'))) {
    const html = readFileSync(join(root, name), 'utf8');
    for (const match of html.matchAll(/<script[^>]+src="([^"]+)"/g)) {
      const src = match[1].replace(/^\.?\//, '').split('?')[0];
      entries.push(src.includes('/src/') ? src.slice(src.indexOf('src/')) : src);
    }
  }
  entries.push('src/boot.js');
  const seen = new Set();
  const queue = entries.filter(path => existsSync(join(root, path)));
  while (queue.length > 0) {
    const path = queue.pop();
    if (seen.has(path)) continue;
    seen.add(path);
    if (!/\.(js|mjs)$/.test(path)) continue;
    const text = readFileSync(join(root, path), 'utf8');
    for (const match of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
      const spec = match[1];
      let target = null;
      if (spec.startsWith('.')) target = join(dirname(path), spec);
      else if (spec.startsWith('/')) target = spec.slice(1);
      if (target === null) continue; // 裸模組名（node: 等）不在程式樹裡
      target = target.split(sep).join('/');
      if (!/\.(js|mjs)$/.test(target)) target += '.js';
      if (existsSync(join(root, target))) queue.push(target);
    }
  }
  return seen;
}

const programRoot = join(stage, 'program');
const reachable = reachableProgramFiles(programRoot);
const stripped = walk(programRoot).filter(path => strippable(path) && !reachable.has(path));
for (const path of stripped) rmSync(join(programRoot, path), { recursive: true, force: true });
// 只剝離到沒有人引用的檔案為止：若剝離清單與可達集合相交，代表判斷錯了，寧可讓打包失敗。
const leaked = stripped.filter(path => reachable.has(path));
if (leaked.length) throw new Error(`剝離清單誤刪可達檔案：${leaked.slice(0, 5).join(', ')}`);
const programDigest = createHash('sha256').update(readFileSync(join(programDir, 'static-release.json'))).digest('hex');

// 3) Electron 執行檔（可略過）
let runtimeFiles = 0;
if (withRuntime) {
  const electronDir = join(ROOT, 'node_modules', 'electron', 'dist');
  if (!existsSync(join(electronDir, 'electron.exe'))) {
    throw new Error('缺少 Electron 執行檔：先設定 ELECTRON_MIRROR 後執行 node node_modules/electron/install.js');
  }
  cpSync(electronDir, stage, { recursive: true });
  rmSync(join(stage, 'resources', 'default_app.asar'), { force: true });
  rmSync(join(stage, 'electron.exe'), { force: true }); // 由 wolong.exe 代表本程式
  cpSync(join(electronDir, 'electron.exe'), join(stage, 'wolong.exe'));
  // 4a) 換成原版標題書法的應用圖示（wolong.exe 的檔案圖示＝工作列／檔案總管所見）
  await rcedit(join(stage, 'wolong.exe'), {
    icon: join(ROOT, 'assets', 'wolong.ico'),
    'file-version': version,
    'product-version': version,
    'version-string': {
      ProductName: '臥龍傳 單機版',
      FileDescription: '臥龍傳 單機版',
      CompanyName: '臥龍傳·重構',
      LegalCopyright: ''
    }
  });
  runtimeFiles = walk(join(stage, 'resources')).filter(path => !path.startsWith(`app${sep}`) && !path.startsWith('app/')).length;
}

// 4) 清單：殼程式 + 引擎樹（+ 執行檔）
const files = walk(stage).map(path => ({ path, ...digests(join(stage, path)) }));
const release = {
  product: '臥龍傳·重構（單機版）',
  version,
  createdAt: new Date().toISOString(),
  platform: 'win32-x64',
  minimumWindows: '10.0.1903',
  greenPackage: true,
  electron: withRuntime ? (JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).devDependencies.electron ?? null) : null,
  programDigest,
  stripped,
  includesRuntime: withRuntime,
  runtimeFiles,
  packs: withPacks ? readdirSync(join(stage)).filter(name => name.endsWith('.wolongpack')).sort() : [],
  fileCount: files.length,
  byteLength: files.reduce((sum, file) => sum + file.byteLength, 0),
  files,
};

const releasesDir = join(ROOT, 'releases');
mkdirSync(releasesDir, { recursive: true });
const manifestFile = join(releasesDir, `${version}.json`);
writeFileSync(manifestFile, JSON.stringify(release, null, 2) + '\n');

if (makeZip) {
  const zipPath = join(ROOT, 'releases', `${stageName}.zip`);
  const { spawnSync } = await import('node:child_process');
  // 非 ASCII 檔名必須用能寫 UTF-8 的寫手：Windows 的 tar.exe 會用 ANSI 碼頁寫名字卻置 UTF-8 標誌，
  // 解壓到別的機器就是亂碼。優先 Python zipfile，沒有 Python 才退回 tar.exe／Compress-Archive。
  const zipWriter = join(ROOT, 'tools', 'make_zip.py');
  let result = { status: 1 };
  for (const python of ['python', 'python3', 'py']) {
    result = spawnSync(python, ['-X', 'utf8', zipWriter, join(ROOT, 'build', stageName), zipPath], { stdio: 'inherit' });
    if (result.status === 0) break;
    rmSync(zipPath, { force: true });
  }
  if (result.status !== 0) {
    result = spawnSync('tar.exe', ['-a', '-c', '-f', zipPath, '-C', join(ROOT, 'build'), stageName], { stdio: 'inherit' });
  }
  if (result.status !== 0) {
    rmSync(zipPath, { force: true });
    result = spawnSync('powershell.exe', ['-NoProfile', '-Command',
      `Compress-Archive -Path '${join(ROOT, 'build', stageName)}' -DestinationPath '${zipPath}' -Force`], { stdio: 'inherit' });
  }
  if (result.status !== 0) throw new Error('壓縮失敗（Python zipfile、tar 與 Compress-Archive 都沒成功）');
  const bytes = readFileSync(zipPath);
  release.zip = { path: relative(ROOT, zipPath).split(sep).join('/'), byteLength: bytes.length,
    md5: createHash('md5').update(bytes).digest('hex'), sha256: createHash('sha256').update(bytes).digest('hex') };
  writeFileSync(manifestFile, JSON.stringify(release, null, 2) + '\n');
}

process.stdout.write(JSON.stringify({ stage, manifest: manifestFile, version, programDigest: programDigest.slice(0, 12),
  stripped: release.stripped, includesRuntime: withRuntime, fileCount: release.fileCount, mib: +(release.byteLength / 1024 / 1024).toFixed(1) }, null, 2) + '\n');
