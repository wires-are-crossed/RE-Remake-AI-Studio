import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const HEADER_PATH = path.join(__dirname, 'header.js');
const MODULES_DIR = path.join(__dirname, 'modules');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const OUT_PATH = path.join(DIST_DIR, 'RE-Remake_for_AI_Studio.user.js');
const UPSTREAM_BYTES = 2031941;

export const CORE_MODULES = [
  '00_core.js',
  '01_css_themes.js',
  '02_idb_store.js',
  '03a_rpc_hooks_waa.js',
  '03b_rpc_drive_tokens.js',
  '03c_rpc_generation.js',
  '04_markdown.js',
  '05_minimap.js',
  '06_turn_cards.js',
  '07a_workspace_controller.js',
  '07b_media_and_modals.js',
  '07c_context_manager.js',
  '07d_cli_sessions_tab.js',
  '07e_cli_prompts_tab.js',
  '07f_cli_settings_tab.js',
  '07g_cli_shell_ui.js',
  '08_perf_antilag.js',
  '09_export_import.js',
  '10_tokens_context.js',
  '11_pdf_tools.js',
];

export function discoverModules() {
  const entries = fs.readdirSync(MODULES_DIR, { withFileTypes: true });
  const jsFiles = entries
    .filter((e) => e.isFile() && /\.js$/i.test(e.name))
    .map((e) => e.name)
    .sort((a, b) => a.localeCompare(b, 'en'));

  const fileSet = new Set(jsFiles);
  for (const coreMod of CORE_MODULES) {
    if (!fileSet.has(coreMod)) {
      throw new Error(`Missing required core module file: ${path.join(MODULES_DIR, coreMod)}`);
    }
  }

  const coreSet = new Set(CORE_MODULES);
  const extras = jsFiles.filter((name) => !coreSet.has(name));
  return [...CORE_MODULES, ...extras];
}

export const MODULES = discoverModules();

function readLf(filePath) {
  const raw = fs.readFileSync(filePath, 'utf8');
  return raw.replace(/\r\n/g, '\n');
}

export function build() {
  const parts = [];
  const stats = [];
  const modulesToBuild = discoverModules();

  const headerText = readLf(HEADER_PATH);
  parts.push(headerText);
  stats.push({ name: 'header.js', bytes: Buffer.byteLength(headerText, 'utf8') });

  for (const modName of modulesToBuild) {
    const modPath = path.join(MODULES_DIR, modName);
    if (!fs.existsSync(modPath)) {
      throw new Error(`Missing module file: ${modPath}`);
    }
    const modText = readLf(modPath);
    parts.push(modText);
    stats.push({ name: modName, bytes: Buffer.byteLength(modText, 'utf8') });
  }

  const output = parts.join('');
  const totalBytes = Buffer.byteLength(output, 'utf8');
  const delta = totalBytes - UPSTREAM_BYTES;

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.writeFileSync(OUT_PATH, output, 'utf8');

  console.log('=== RE-Remake for AI Studio Build ===');
  for (const item of stats) {
    console.log(`  ${item.name.padEnd(22)} ${String(item.bytes).padStart(9)} B`);
  }
  const deltaStr = `${delta >= 0 ? '+' : ''}${delta}`;
  console.log('--------------------------------------');
  console.log(`  Total output:          ${String(totalBytes).padStart(9)} B`);
  console.log(`  Upstream v2.0.0:       ${String(UPSTREAM_BYTES).padStart(9)} B`);
  console.log(`  Delta vs upstream:     ${deltaStr.padStart(9)} B`);
  console.log(`  Wrote: ${path.relative(ROOT_DIR, OUT_PATH).replace(/\\/g, '/')}`);

  return { outPath: OUT_PATH, totalBytes, delta, stats };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  build();
}
