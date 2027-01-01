import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CORE_DIR = path.join(ROOT_DIR, 'core');
const HEADER_PATH = path.join(CORE_DIR, 'header.js');
const CORE_00_PATH = path.join(CORE_DIR, 'modules', '00_core.js');
const DIST_PATH = path.join(ROOT_DIR, 'dist', 'RE-Remake_for_AI_Studio.user.js');

const FORBIDDEN_PATTERNS = [
  { label: 'innerHTML', regex: /\binnerHTML\b/ },
  { label: 'insertAdjacentHTML', regex: /\binsertAdjacentHTML\b/ },
  { label: 'outerHTML', regex: /\bouterHTML\b/ },
  { label: 'eval(', regex: /\beval\s*\(/ },
  { label: 'new Function', regex: /\bnew\s+Function\b/ },
];

const REQUIRED_DIRECTIVES = [
  { label: '@name RE-Remake for AI Studio', regex: /^\/\/\s+@name\s+RE-Remake for AI Studio\s*$/m },
  { label: '@namespace RE-Remake-AI-Studio', regex: /^\/\/\s+@namespace\s+RE-Remake-AI-Studio\s*$/m },
  { label: '@version SemVer', regex: /^\/\/\s+@version\s+\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\s*$/m },
  { label: '@license PolyForm-Noncommercial-1.0.0', regex: /^\/\/\s+@license\s+PolyForm-Noncommercial-1\.0\.0\s*$/m },
  { label: '@grant none', regex: /^\/\/\s+@grant\s+none\s*$/m },
  { label: '@noframes', regex: /^\/\/\s+@noframes\s*$/m },
  { label: '@run-at document-start', regex: /^\/\/\s+@run-at\s+document-start\s*$/m },
  { label: '@match https://aistudio.google.com/*', regex: /^\/\/\s+@match\s+https:\/\/aistudio\.google\.com\/\*\s*$/m },
];

const FORBIDDEN_DIRECTIVES = [
  { label: '@downloadURL', regex: /^\/\/\s+@downloadURL\b/ },
  { label: '@updateURL', regex: /^\/\/\s+@updateURL\b/ },
  { label: 'legacy 2.0.0-re version', regex: /^\/\/\s+@version\s+2\.0\.0-re\b/ },
  { label: 'upstream @supportURL', regex: /^\/\/\s+@supportURL\s+https:\/\/github\.com\/darthalex2014\/Remake-For-Ai-Studio/ },
  { label: 'upstream @homepageURL', regex: /^\/\/\s+@homepageURL\s+https:\/\/github\.com\/darthalex2014\/Remake-For-Ai-Studio/ },
];

const REQUIRED_LICENSE_MARKERS = [
  'SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0',
  'https://polyformproject.org/licenses/noncommercial/1.0.0',
  'Required Notice: Copyright (c) 2026 WyccStreams aka Alex(GoD) aka darthalex2014 (https://github.com/darthalex2014/Remake-For-Ai-Studio)',
];

const TOP_FRAME_GUARD_REGEX = /if\s*\(\s*window\.top\s*!==\s*window\.self\s*\)\s*return\s*;/;
const CYRILLIC_REGEX = /[\u0410-\u042F\u0430-\u044F\u0401\u0451]/;

function collectJsFiles(dirPath) {
  const out = [];
  if (!fs.existsSync(dirPath)) return out;
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const entry of entries) {
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectJsFiles(full));
    } else if (entry.isFile() && /\.(m?js)$/i.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function relPath(absPath) {
  return path.relative(ROOT_DIR, absPath).replace(/\\/g, '/');
}

function extractUserScriptBlock(text) {
  const match = text.match(/\/\/ ==UserScript==[\s\S]*?\/\/ ==\/UserScript==/);
  return match ? match[0] : '';
}

function main() {
  const strictNoCyrillic = process.argv.includes('--strict-no-cyrillic');
  const violations = [];

  if (!fs.existsSync(HEADER_PATH)) {
    violations.push(`${relPath(HEADER_PATH)}:1: Missing core/header.js`);
  }
  if (!fs.existsSync(DIST_PATH)) {
    violations.push(`${relPath(DIST_PATH)}:1: Missing built bundle (run node core/build.mjs first)`);
  }

  const coreFiles = collectJsFiles(CORE_DIR);
  if (coreFiles.length === 0) {
    violations.push('core/:1: No .js/.mjs files found');
  }

  const allTargets = [...coreFiles];
  if (fs.existsSync(DIST_PATH)) {
    allTargets.push(DIST_PATH);
  }

  // 1. Line-by-line checks on core/ and dist/
  for (const filePath of allTargets) {
    const text = fs.readFileSync(filePath, 'utf8');
    const rel = relPath(filePath);
    const lines = text.split('\n');

    if (text.includes('\r\n')) {
      const crlfLine = lines.findIndex((l) => l.endsWith('\r')) + 1;
      violations.push(`${rel}:${crlfLine || 1}: CRLF line ending detected (expected LF)`);
    }

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const lineNo = i + 1;

      for (const pat of FORBIDDEN_PATTERNS) {
        if (pat.regex.test(line)) {
          violations.push(`${rel}:${lineNo}: Forbidden pattern "${pat.label}"`);
        }
      }

      for (const dir of FORBIDDEN_DIRECTIVES) {
        if (dir.regex.test(line)) {
          violations.push(`${rel}:${lineNo}: Forbidden directive "${dir.label}"`);
        }
      }

      if (strictNoCyrillic && filePath.startsWith(CORE_DIR + path.sep) && CYRILLIC_REGEX.test(line)) {
        violations.push(`${rel}:${lineNo}: Cyrillic character detected (--strict-no-cyrillic)`);
      }
    }
  }

  // 2. Header, license, and top-frame guard checks on core/header.js, 00_core.js, and dist bundle
  const headerTargets = [HEADER_PATH, DIST_PATH].filter((p) => fs.existsSync(p));
  for (const target of headerTargets) {
    const text = fs.readFileSync(target, 'utf8');
    const rel = relPath(target);
    const metaBlock = extractUserScriptBlock(text);

    if (!metaBlock) {
      violations.push(`${rel}:1: Missing ==UserScript== metadata block`);
      continue;
    }

    for (const req of REQUIRED_DIRECTIVES) {
      if (!req.regex.test(metaBlock)) {
        violations.push(`${rel}:1: Missing required directive "${req.label}"`);
      }
    }

    for (const marker of REQUIRED_LICENSE_MARKERS) {
      if (!text.includes(marker)) {
        violations.push(`${rel}:1: Missing required license/notice text "${marker}"`);
      }
    }
  }

  const guardTargets = [CORE_00_PATH, DIST_PATH].filter((p) => fs.existsSync(p));
  for (const target of guardTargets) {
    const text = fs.readFileSync(target, 'utf8');
    const rel = relPath(target);
    if (!TOP_FRAME_GUARD_REGEX.test(text)) {
      violations.push(`${rel}:1: Missing top-frame guard "if (window.top !== window.self) return;"`);
    }
  }

  // 3. Version parity across core/header.js, 00_core.js, 07a_workspace_controller.js, and dist bundle
  const CORE_07A_PATH = path.join(CORE_DIR, 'modules', '07a_workspace_controller.js');
  if (fs.existsSync(HEADER_PATH) && fs.existsSync(CORE_00_PATH)) {
    const hdrVer = (fs.readFileSync(HEADER_PATH, 'utf8').match(/^\/\/\s+@version\s+(\S+)\s*$/m) || [])[1] || '';
    const core00Ver = (fs.readFileSync(CORE_00_PATH, 'utf8').match(/\bversion\s*:\s*'([^']+)'/) || [])[1] || '';
    if (!hdrVer || !core00Ver || hdrVer !== core00Ver) {
      violations.push(`core/modules/00_core.js:1: Z.version ("${core00Ver}") does not match core/header.js @version ("${hdrVer}")`);
    }
    if (fs.existsSync(CORE_07A_PATH)) {
      const neoMatch = fs.readFileSync(CORE_07A_PATH, 'utf8').match(/Z\.version\s*\|\|\s*'([^']+)'/);
      if (!neoMatch || neoMatch[1] !== hdrVer) {
        violations.push(`core/modules/07a_workspace_controller.js:1: Neofetch fallback version ("${neoMatch ? neoMatch[1] : ''}") does not match core/header.js @version ("${hdrVer}")`);
      }
    }
    if (fs.existsSync(DIST_PATH)) {
      const distText = fs.readFileSync(DIST_PATH, 'utf8');
      const distHdrVer = (distText.match(/^\/\/\s+@version\s+(\S+)\s*$/m) || [])[1] || '';
      const distCoreVer = (distText.match(/\bversion\s*:\s*'([^']+)'/) || [])[1] || '';
      if (distHdrVer !== hdrVer || distCoreVer !== hdrVer) {
        violations.push(`${relPath(DIST_PATH)}:1: Built bundle version (@version="${distHdrVer}", Z.version="${distCoreVer}") does not match core/header.js @version ("${hdrVer}") — run node core/build.mjs`);
      }
    }
  }

  if (violations.length > 0) {
    console.error(`INVARIANTS FAILED (${violations.length} violation(s)):`);
    for (const v of violations) {
      console.error(`  ${v}`);
    }
    process.exit(1);
  }

  console.log(
    `INVARIANTS PASSED: checked ${coreFiles.length} core file(s) + dist bundle` +
      (strictNoCyrillic ? ' (strict-no-cyrillic)' : '') +
      '.'
  );
}

main();
