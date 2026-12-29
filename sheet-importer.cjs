'use strict';

/**
 * D&D 5e Character Sheet Importer for دژ (Dej)
 * Zero-dependency CommonJS module.
 *
 * Extraction strategies (in priority order for mode='auto'):
 *   1. JSON / D&D Beyond JSON / Dej piece JSON
 *   2. Local PDF AcroForm parser (pure JS, handles FlateDecode + ObjStm + UTF-16BE + PDFDocEncoding)
 *   3. Local PDF Text Stream parser (pure JS, handles Tj/TJ/'/", ToUnicode CMaps, layout ordering)
 *   4. Built-in Local OCR (Windows WinRT OcrEngine + PdfDocument) + Spatial D&D 5e Layout Recognizer
 *      — works 100% offline with ZERO API keys for PNG/JPG/WebP/BMP images and scanned/flattened PDFs!
 *   5. Optional Local Ollama Vision (127.0.0.1:11434) if running
 *   6. Optional AI Vision / LLM (Gemini / OpenAI / Anthropic) — ONLY when explicitly requested or key provided
 *
 * Never persists or logs API keys.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { execFile, execFileSync } = require('node:child_process');

const OCR_SCRIPT_PATH = path.join(__dirname, 'sheet-ocr.ps1');
const OLLAMA_VISION_RE = /(llava|vision|qwen2\.?5-?vl|qwen-?vl|minicpm-?v|moondream|gemma3|pixtral|granite.*vision|bakllava)/i;
let _ocrProbeCache = null;
let _ollamaCache = { ts: 0, available: false, models: [] };

const MAX_FILE_BYTES = 15 * 1024 * 1024; // 15 MB

const ABILITY_ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'];

const ABILITY_META = {
  str: { labelEn: 'Strength', labelFa: 'قدرت', short: 'STR', index: 0, aliases: ['strength', 'str', 'قدرت', 'نیرو'] },
  dex: { labelEn: 'Dexterity', labelFa: 'چابکی', short: 'DEX', index: 1, aliases: ['dexterity', 'dex', 'چابکی', 'تردستی بدنی'] },
  con: { labelEn: 'Constitution', labelFa: 'بنیه', short: 'CON', index: 2, aliases: ['constitution', 'con', 'بنیه', 'استقامت'] },
  int: { labelEn: 'Intelligence', labelFa: 'هوش', short: 'INT', index: 3, aliases: ['intelligence', 'int', 'هوش', 'ذکاوت'] },
  wis: { labelEn: 'Wisdom', labelFa: 'خرد', short: 'WIS', index: 4, aliases: ['wisdom', 'wis', 'خرد', 'حکمت'] },
  cha: { labelEn: 'Charisma', labelFa: 'کاریزما', short: 'CHA', index: 5, aliases: ['charisma', 'cha', 'کاریزما', 'جذبه'] },
};

// Exact 18-skill order matching C:\دژ\app.js lines 4251-4271
const SKILL_DEFS = [
  { key: 'athletics', ability: 'str', labelEn: 'Athletics', labelFa: 'ورزش', aliases: ['athletics', 'ورزش', 'دوومیدانی'] },
  { key: 'acrobatics', ability: 'dex', labelEn: 'Acrobatics', labelFa: 'آکروباتیک', aliases: ['acrobatics', 'آکروباتیک', 'چابکی نمایشی'] },
  { key: 'sleightOfHand', ability: 'dex', labelEn: 'Sleight of Hand', labelFa: 'تردستی', aliases: ['sleight of hand', 'sleightofhand', 'sleight', 'تردستی', 'دستی‌کاری'] },
  { key: 'stealth', ability: 'dex', labelEn: 'Stealth', labelFa: 'مخفی‌کاری', aliases: ['stealth', 'مخفی‌کاری', 'مخفی کاری', 'پنهان‌کاری'] },
  { key: 'arcana', ability: 'int', labelEn: 'Arcana', labelFa: 'جادوشناسی', aliases: ['arcana', 'جادوشناسی', 'علوم جادو'] },
  { key: 'history', ability: 'int', labelEn: 'History', labelFa: 'تاریخ', aliases: ['history', 'تاریخ'] },
  { key: 'investigation', ability: 'int', labelEn: 'Investigation', labelFa: 'تحقیق', aliases: ['investigation', 'تحقیق', 'بررسی'] },
  { key: 'nature', ability: 'int', labelEn: 'Nature', labelFa: 'طبیعت', aliases: ['nature', 'طبیعت'] },
  { key: 'religion', ability: 'int', labelEn: 'Religion', labelFa: 'دین', aliases: ['religion', 'دین', 'مذهب'] },
  { key: 'animalHandling', ability: 'wis', labelEn: 'Animal Handling', labelFa: 'حیوانات', aliases: ['animal handling', 'animalhandling', 'animal', 'حیوانات', 'مهارت با حیوانات', 'رام کردن'] },
  { key: 'insight', ability: 'wis', labelEn: 'Insight', labelFa: 'بینش', aliases: ['insight', 'بینش', 'فراست'] },
  { key: 'medicine', ability: 'wis', labelEn: 'Medicine', labelFa: 'پزشکی', aliases: ['medicine', 'پزشکی', 'درمان'] },
  { key: 'perception', ability: 'wis', labelEn: 'Perception', labelFa: 'ادراک', aliases: ['perception', 'ادراک', 'توجه'] },
  { key: 'survival', ability: 'wis', labelEn: 'Survival', labelFa: 'بقا', aliases: ['survival', 'بقا'] },
  { key: 'deception', ability: 'cha', labelEn: 'Deception', labelFa: 'فریب', aliases: ['deception', 'فریب', 'دروغ'] },
  { key: 'intimidation', ability: 'cha', labelEn: 'Intimidation', labelFa: 'ارعاب', aliases: ['intimidation', 'ارعاب', 'ترساندن'] },
  { key: 'performance', ability: 'cha', labelEn: 'Performance', labelFa: 'اجرا', aliases: ['performance', 'اجرا', 'نمایش'] },
  { key: 'persuasion', ability: 'cha', labelEn: 'Persuasion', labelFa: 'متقاعدسازی', aliases: ['persuasion', 'متقاعدسازی', 'قانع کردن'] },
];

const SKILL_ORDER = SKILL_DEFS.map((s) => s.key);
const SKILL_BY_KEY = Object.fromEntries(SKILL_DEFS.map((s) => [s.key, s]));

const DND_CLASSES = [
  'Artificer', 'Barbarian', 'Bard', 'Blood Hunter', 'Cleric', 'Druid',
  'Fighter', 'Monk', 'Paladin', 'Ranger', 'Rogue', 'Sorcerer', 'Warlock', 'Wizard',
];
const DND_CLASS_FA = {
  'بربر': 'Barbarian', 'باربارین': 'Barbarian',
  'خنیاگر': 'Bard', 'بارد': 'Bard',
  'روحانی': 'Cleric', 'کلریک': 'Cleric',
  'دروئید': 'Druid',
  'جنگجو': 'Fighter', 'فایتر': 'Fighter',
  'راهب': 'Monk', 'مانک': 'Monk',
  'پالادین': 'Paladin',
  'رنجر': 'Ranger', 'تکاور': 'Ranger',
  'روگ': 'Rogue', 'یاغی': 'Rogue', 'دزد': 'Rogue',
  'ساحر': 'Sorcerer', 'سورسرر': 'Sorcerer',
  'وارلاک': 'Warlock',
  'جادوگر': 'Wizard', 'ویزارد': 'Wizard',
  'صنعتگر': 'Artificer', 'آرتیفایسر': 'Artificer',
};

const DND_RACES = [
  'Dragonborn', 'Dwarf', 'Elf', 'Gnome', 'Half-Elf', 'Half-Orc', 'Halfling', 'Human', 'Tiefling',
  'Tortle', 'Aarakocra', 'Aasimar', 'Bugbear', 'Centaur', 'Changeling', 'Deep Gnome', 'Duergar',
  'Eladrin', 'Fairy', 'Firbolg', 'Genasi', 'Air Genasi', 'Earth Genasi', 'Fire Genasi', 'Water Genasi',
  'Githyanki', 'Githzerai', 'Goblin', 'Goliath', 'Harengon', 'Hobgoblin', 'Kalashtar', 'Kenku',
  'Kobold', 'Leonin', 'Lizardfolk', 'Loxodon', 'Minotaur', 'Orc', 'Owlin', 'Satyr', 'Shifter',
  'Simic Hybrid', 'Tabaxi', 'Triton', 'Vedalken', 'Verdan', 'Warforged', 'Yuan-ti',
  'Hill Dwarf', 'Mountain Dwarf', 'High Elf', 'Wood Elf', 'Dark Elf', 'Drow',
  'Lightfoot Halfling', 'Stout Halfling', 'Forest Gnome', 'Rock Gnome', 'Variant Human',
];

const ALIGNMENT_MAP = {
  lg: 'Lawful Good', 'lawful good': 'Lawful Good', 'قانونمند نیک': 'Lawful Good',
  ng: 'Neutral Good', 'neutral good': 'Neutral Good', 'خنثی نیک': 'Neutral Good',
  cg: 'Chaotic Good', 'chaotic good': 'Chaotic Good', 'آشوب‌گر نیک': 'Chaotic Good', 'هرج‌ومرج‌طلب نیک': 'Chaotic Good',
  ln: 'Lawful Neutral', 'lawful neutral': 'Lawful Neutral', 'قانونمند خنثی': 'Lawful Neutral',
  n: 'True Neutral', tn: 'True Neutral', neutral: 'True Neutral', 'true neutral': 'True Neutral', 'خنثی': 'True Neutral',
  cn: 'Chaotic Neutral', 'chaotic neutral': 'Chaotic Neutral', 'آشوب‌گر خنثی': 'Chaotic Neutral',
  le: 'Lawful Evil', 'lawful evil': 'Lawful Evil', 'قانونمند شرور': 'Lawful Evil',
  ne: 'Neutral Evil', 'neutral evil': 'Neutral Evil', 'خنثی شرور': 'Neutral Evil',
  ce: 'Chaotic Evil', 'chaotic evil': 'Chaotic Evil', 'آشوب‌گر شرور': 'Chaotic Evil',
};

const DDB_ALIGNMENTS = {
  1: 'Lawful Good', 2: 'Neutral Good', 3: 'Chaotic Good',
  4: 'Lawful Neutral', 5: 'True Neutral', 6: 'Chaotic Neutral',
  7: 'Lawful Evil', 8: 'Neutral Evil', 9: 'Chaotic Evil',
};

const CLASS_COLORS = {
  monk: '#69dfce',
  fighter: '#ffb860',
  barbarian: '#ff747d',
  rogue: '#a5b4fc',
  wizard: '#75baff',
  sorcerer: '#c5a4ff',
  warlock: '#b794f4',
  cleric: '#ffd469',
  paladin: '#f6e05e',
  druid: '#68d391',
  ranger: '#4fd1c5',
  bard: '#f687b3',
  artificer: '#90cdf4',
};

const CLASS_ICONS = {
  monk: 'shield',
  fighter: 'sword',
  barbarian: 'axe',
  rogue: 'swords',
  wizard: 'wand-sparkles',
  sorcerer: 'flame',
  warlock: 'ghost',
  cleric: 'heart',
  paladin: 'shield',
  druid: 'tree-pine',
  ranger: 'flag',
  bard: 'crown',
  artificer: 'castle',
};

// PDFDocEncoding table for bytes 0x80-0x9F
const PDF_DOC_EXT = {
  0x80: '\u2022', 0x81: '\u2020', 0x82: '\u2021', 0x83: '\u2026',
  0x84: '\u2014', 0x85: '\u2013', 0x86: '\u0192', 0x87: '\u2044',
  0x88: '\u2039', 0x89: '\u203a', 0x8a: '\u2212', 0x8b: '\u2030',
  0x8c: '\u201e', 0x8d: '\u201c', 0x8e: '\u201d', 0x8f: '\u2018',
  0x90: '\u2019', 0x91: '\u201a', 0x92: '\u2122', 0x93: '\ufb01',
  0x94: '\ufb02', 0x95: '\u0141', 0x96: '\u0152', 0x97: '\u0160',
  0x98: '\u0178', 0x99: '\u017d', 0x9a: '\u0131', 0x9b: '\u0142',
  0x9c: '\u0153', 0x9d: '\u0161', 0x9e: '\u017e',
};

// =============================================================================
// General Helpers
// =============================================================================

function toAsciiDigits(str) {
  return String(str ?? '')
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[−–—]/g, '-');
}

function cleanStr(val, maxLen = 4000) {
  if (val == null) return '';
  return String(val)
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .trim()
    .slice(0, maxLen);
}

function parseIntSafe(val, fallback = null) {
  if (val == null || val === '') return fallback;
  if (typeof val === 'number' && Number.isFinite(val)) return Math.trunc(val);
  const s = toAsciiDigits(String(val)).replace(/,/g, '').trim();
  const m = /[-+]?\d+/.exec(s);
  return m ? parseInt(m[0], 10) : fallback;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function calcMod(score) {
  return Math.floor((score - 10) / 2);
}

function calcProfByLevel(level) {
  const lv = clamp(Math.trunc(level || 1), 1, 20);
  return 2 + Math.floor((lv - 1) / 4);
}

function formatSigned(n) {
  const v = Number(n) || 0;
  return v >= 0 ? `+${v}` : String(v);
}

function uniqueStrings(arr) {
  const out = [];
  const seen = new Set();
  for (const item of arr || []) {
    const s = cleanStr(item, 1000);
    if (!s) continue;
    const k = s.toLowerCase();
    if (!seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

function splitList(val) {
  if (Array.isArray(val)) return uniqueStrings(val.map((v) => (typeof v === 'string' ? v : v?.name || '')));
  const s = cleanStr(val, 4000);
  if (!s) return [];
  return uniqueStrings(
    s
      .split(/[,،;\n•·|]+/)
      .map((x) => x.replace(/^[-*]\s*/, '').trim())
      .filter((x) => x && x !== '-' && x !== '—' && x.toLowerCase() !== 'none')
  );
}

function normKey(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[\s_.\-/]+/g, '')
    .trim();
}

function detectMime(input, filename) {
  const declared = String(input?.mimeType || '').toLowerCase().trim();
  if (declared) return declared;
  const buf = input?.buffer;
  if (Buffer.isBuffer(buf) && buf.length >= 4) {
    if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
    if (buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  }
  const fn = String(filename || '').toLowerCase();
  if (fn.endsWith('.pdf')) return 'application/pdf';
  if (fn.endsWith('.png')) return 'image/png';
  if (fn.endsWith('.jpg') || fn.endsWith('.jpeg')) return 'image/jpeg';
  if (fn.endsWith('.webp')) return 'image/webp';
  if (fn.endsWith('.json')) return 'application/json';
  if (fn.endsWith('.txt') || fn.endsWith('.md')) return 'text/plain';
  return 'application/octet-stream';
}

function isImageMime(mime) {
  return /^image\/(png|jpeg|jpg|webp|gif)$/i.test(mime || '');
}

function isPdfMime(mime, buf) {
  if (/pdf/i.test(mime || '')) return true;
  return Buffer.isBuffer(buf) && buf.subarray(0, 1024).includes('%PDF-');
}

function normalizeAlignment(str) {
  const s = cleanStr(str, 80);
  if (!s) return '';
  const low = s.toLowerCase().replace(/\s+/g, ' ');
  return ALIGNMENT_MAP[low] || s;
}

function normalizeClassName(str) {
  const s = cleanStr(str, 80);
  if (!s) return '';
  if (DND_CLASS_FA[s]) return DND_CLASS_FA[s];
  for (const c of DND_CLASSES) {
    if (s.toLowerCase() === c.toLowerCase()) return c;
  }
  return s;
}

function parseClassAndLevel(raw) {
  const s = toAsciiDigits(cleanStr(raw, 120));
  if (!s) return { className: '', level: null, subclass: '' };
  let subclass = '';
  const paren = /\(([^)]{2,60})\)/.exec(s);
  if (paren) subclass = paren[1].trim();
  const stripped = s.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();

  // "Level 3 Monk" or "lv 3 monk" or "سطح 3 راهب"
  let m = /(?:level|lvl|lv\.?|سطح)\s*(\d{1,2})\s+(.+)/i.exec(stripped);
  if (m) {
    return { className: normalizeClassName(m[2]), level: clamp(parseInt(m[1], 10), 1, 20), subclass };
  }
  // "Monk 1" or "Monk Level 1" or "راهب 1"
  m = /^(.+?)\s+(?:level|lvl|lv\.?|سطح)?\s*(\d{1,2})$/i.exec(stripped);
  if (m) {
    return { className: normalizeClassName(m[1]), level: clamp(parseInt(m[2], 10), 1, 20), subclass };
  }
  return { className: normalizeClassName(stripped), level: null, subclass };
}

function resolveAiKeys(options = {}) {
  const keys = {
    gemini: options.apiKeys?.gemini || (options.provider === 'gemini' ? options.apiKey : '') || process.env.GEMINI_API_KEY || '',
    openai: options.apiKeys?.openai || (options.provider === 'openai' ? options.apiKey : '') || process.env.OPENAI_API_KEY || '',
    anthropic: options.apiKeys?.anthropic || (options.provider === 'anthropic' ? options.apiKey : '') || process.env.ANTHROPIC_API_KEY || '',
  };
  if (options.apiKey && !options.provider) {
    const k = String(options.apiKey).trim();
    if (k.startsWith('sk-ant-')) keys.anthropic = k;
    else if (k.startsWith('sk-')) keys.openai = k;
    else if (k.startsWith('AIza')) keys.gemini = k;
    else keys.gemini = k;
  }
  return keys;
}

// =============================================================================
// Importer Status
// =============================================================================

function probeLocalOcr() {
  if (_ocrProbeCache) return _ocrProbeCache;
  if (process.platform !== 'win32' || !fs.existsSync(OCR_SCRIPT_PATH)) {
    _ocrProbeCache = { ok: false, engine: 'none', lang: '', languages: [], pdfRender: false, maxDim: 0 };
    return _ocrProbeCache;
  }
  try {
    const out = execFileSync(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', OCR_SCRIPT_PATH, '-ProbeOnly'],
      { encoding: 'utf8', timeout: 8000, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
    );
    const parsed = JSON.parse(String(out || '').trim());
    _ocrProbeCache = {
      ok: Boolean(parsed?.ok),
      engine: parsed?.engine || 'windows-ocr',
      lang: parsed?.lang || '',
      languages: Array.isArray(parsed?.languages) ? parsed.languages : [],
      pdfRender: Boolean(parsed?.pdfRender),
      maxDim: Number(parsed?.maxDim) || 0,
    };
  } catch {
    _ocrProbeCache = { ok: false, engine: 'none', lang: '', languages: [], pdfRender: false, maxDim: 0 };
  }
  return _ocrProbeCache;
}

function getImporterStatus(options = {}) {
  const keys = resolveAiKeys(options);
  const gemini = Boolean(keys.gemini && String(keys.gemini).trim());
  const openai = Boolean(keys.openai && String(keys.openai).trim());
  const anthropic = Boolean(keys.anthropic && String(keys.anthropic).trim());
  const activeAiProvider = gemini ? 'gemini' : openai ? 'openai' : anthropic ? 'anthropic' : null;
  const ocr = probeLocalOcr();
  return {
    ok: true,
    localPdfAcroForm: true,
    localPdfText: true,
    localText: true,
    localJson: true,
    imageOcrLocal: ocr.ok,
    pdfRenderLocal: ocr.pdfRender,
    ocrEngine: ocr.ok ? ocr.engine : 'none',
    ocrLanguages: ocr.languages,
    spatialRecognizer: ocr.ok,
    ollamaAvailable: _ollamaCache.available,
    ollamaVisionModels: _ollamaCache.models.slice(),
    aiProviders: { gemini, openai, anthropic },
    activeAiProvider,
    supportedExtensions: ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.json', '.txt'],
    maxFileBytes: MAX_FILE_BYTES,
  };
}

// =============================================================================
// Local Windows WinRT OCR Runner + Optional Ollama Vision Check
// =============================================================================

function extFromMime(mime, filename = '') {
  const fnExt = path.extname(String(filename || '')).toLowerCase();
  if (/^\.(pdf|png|jpe?g|webp|bmp|tiff?)$/.test(fnExt)) return fnExt;
  const m = String(mime || '').toLowerCase();
  if (m.includes('pdf')) return '.pdf';
  if (m.includes('png')) return '.png';
  if (m.includes('webp')) return '.webp';
  if (m.includes('bmp')) return '.bmp';
  if (m.includes('jpeg') || m.includes('jpg')) return '.jpg';
  return '.png';
}

function runLocalOcr(buffer, mimeType, options = {}) {
  return new Promise((resolve) => {
    const ocrProbe = probeLocalOcr();
    if (!ocrProbe.ok) {
      return resolve({ ok: false, engine: 'none', error: 'Windows OCR is not available on this system.', pages: [] });
    }
    const ext = extFromMime(mimeType, options.filename);
    const tmpName = `dej-ocr-${crypto.randomBytes(8).toString('hex')}${ext}`;
    const tmpPath = path.join(os.tmpdir(), tmpName);
    const cleanup = () => {
      try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    };
    try {
      fs.writeFileSync(tmpPath, buffer);
    } catch (err) {
      cleanup();
      return resolve({ ok: false, engine: ocrProbe.engine, error: `Could not stage temp OCR file: ${err.message}`, pages: [] });
    }

    const args = [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-File',
      OCR_SCRIPT_PATH,
      '-FilePath',
      tmpPath,
      '-MaxPages',
      String(clamp(parseIntSafe(options.maxPages, 4) || 4, 1, 8)),
      '-TargetWidth',
      String(clamp(parseIntSafe(options.targetWidth, 2200) || 2200, 1200, 3200)),
    ];
    if (options.ocrLang) args.push('-Lang', String(options.ocrLang));

    execFile(
      'powershell.exe',
      args,
      { encoding: 'utf8', timeout: 60000, maxBuffer: 25 * 1024 * 1024, windowsHide: true },
      (err, stdout, stderr) => {
        cleanup();
        const rawOut = String(stdout || '').trim();
        if (!rawOut) {
          return resolve({ ok: false, engine: ocrProbe.engine, error: err?.message || stderr || 'Empty OCR output.', pages: [] });
        }
        try {
          const parsed = JSON.parse(rawOut);
          return resolve(parsed);
        } catch (parseErr) {
          return resolve({ ok: false, engine: ocrProbe.engine, error: `Invalid OCR JSON: ${parseErr.message}`, pages: [] });
        }
      }
    );
  });
}

async function checkOllamaLocal(fetchFn) {
  const now = Date.now();
  if (now - _ollamaCache.ts < 30000) return _ollamaCache;
  const fn = fetchFn || globalThis.fetch;
  if (typeof fn !== 'function') return _ollamaCache;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 350);
    const res = await fn('http://127.0.0.1:11434/api/tags', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) throw new Error('status');
    const data = await res.json();
    const visionModels = (data?.models || [])
      .map((m) => String(m.name || ''))
      .filter((n) => OLLAMA_VISION_RE.test(n));
    _ollamaCache = { ts: now, available: true, models: visionModels };
  } catch {
    _ollamaCache = { ts: now, available: false, models: [] };
  }
  return _ollamaCache;
}

async function parseWithOllama({ buffer, text, mimeType }, options = {}) {
  const fn = options.fetchFn || globalThis.fetch;
  const info = await checkOllamaLocal(fn);
  const model = options.model || info.models[0];
  if (!model) {
    throw new Error('No local Ollama vision model available at http://127.0.0.1:11434.');
  }
  const msg = { role: 'user', content: AI_SYSTEM_PROMPT + (text ? `\n\nOCR text:\n${text.slice(0, 12000)}` : '') };
  if (buffer && isImageMime(mimeType)) {
    msg.images = [buffer.toString('base64')];
  }
  const res = await fn('http://127.0.0.1:11434/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, format: 'json', messages: [msg] }),
  });
  if (!res.ok) throw new Error(`Ollama API error (${res.status}).`);
  const data = await res.json();
  return { source: 'ai-ollama', raw: extractJsonFromLlmText(data?.message?.content || '') };
}

// =============================================================================
// Spatial D&D 5e Layout Recognizer (Bounding-Box Anchor Extraction for OCR)
// =============================================================================

function repairOcrDigits(str) {
  return toAsciiDigits(String(str || ''))
    .replace(/(^|[\s(])[Il|](?=d\d)/gi, '$11') // ld8 -> 1d8, ld4+3 -> 1d4+3
    .replace(/(?<=\d|^)[Oo](?=\d|$)/g, '0')
    .replace(/(?<=\d|^)[Il|](?=\d|$)/g, '1')
    .replace(/(?<=\d)S(?=\d|$)/g, '5')
    .replace(/(?<=\d|^)B(?=\d|$)/g, '8')
    .replace(/[—–−]/g, '-')
    .trim();
}

function parseOcrInt(str, fallback = null) {
  const fixed = repairOcrDigits(str);
  const m = /[-+]?\d+/.exec(fixed);
  return m ? parseInt(m[0], 10) : fallback;
}

function flattenPageWords(page) {
  const out = [];
  for (const line of page?.lines || []) {
    if (Array.isArray(line.words) && line.words.length) {
      for (const w of line.words) out.push({ ...w, cx: w.x + w.w / 2, cy: w.y + w.h / 2 });
    } else if (line.text) {
      out.push({ text: line.text, x: line.x, y: line.y, w: line.w, h: line.h, cx: line.x + line.w / 2, cy: line.y + line.h / 2 });
    }
  }
  return out;
}

function groupWordsRows(words, yTol = 0.014) {
  if (!words.length) return [];
  const sorted = words.slice().sort((a, b) => a.cy - b.cy || a.x - b.x);
  const rows = [];
  for (const w of sorted) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(w.cy - last.avgY) <= yTol) {
      last.words.push(w);
      last.avgY = last.words.reduce((s, v) => s + v.cy, 0) / last.words.length;
    } else {
      rows.push({ avgY: w.cy, words: [w] });
    }
  }
  return rows.map((r) => {
    const ws = r.words.sort((a, b) => a.x - b.x);
    return { y: r.avgY, words: ws, text: ws.map((w) => w.text).join(' ').replace(/\s+/g, ' ').trim() };
  });
}

function wordsInBox(allWords, x1, y1, x2, y2) {
  return allWords.filter((w) => w.cx >= x1 && w.cx <= x2 && w.cy >= y1 && w.cy <= y2);
}

function findAnchor(lines, re, bounds = {}) {
  const { minX = 0, maxX = 1, minY = 0, maxY = 1 } = bounds;
  for (const l of lines) {
    const cx = l.x + l.w / 2;
    const cy = l.y + l.h / 2;
    if (cx < minX || cx > maxX || cy < minY || cy > maxY) continue;
    if (re.test(l.text)) return l;
  }
  return null;
}

function findWordAnchor(allWords, re, bounds = {}) {
  const { minX = 0, maxX = 1, minY = 0, maxY = 1 } = bounds;
  for (const w of allWords) {
    if (w.cx < minX || w.cx > maxX || w.cy < minY || w.cy > maxY) continue;
    if (re.test(w.text)) return w;
  }
  return null;
}

function ocrPagesToText(ocrResult) {
  const chunks = [];
  for (const page of ocrResult?.pages || []) {
    const words = flattenPageWords(page);
    const rows = groupWordsRows(words, 0.012);
    chunks.push(rows.map((r) => r.text).join('\n'));
  }
  return chunks.join('\n\n').trim();
}

function isAnchorNoiseLine(text) {
  return /^(?:character name|class\s*&\s*level|background|player name|race|alignment|experience points|strength|dexterity|constitution|intelligence|wisdom|charisma|armor class|initiative|speed|hit point maximum|current hit points|temporary hit points|hit dice|death saves|successes|failures|saving throws|skills|passive wisdom|inspiration|proficiency bonus|attacks\s*&\s*spellcasting|equipment|other proficiencies|personality traits|ideals|bonds|flaws|features\s*&\s*traits|cp|sp|ep|gp|pp|name|atk bonus|damage\/?type|age|height|weight|eyes|skin|hair|backstory|treasure|allies)/i.test(String(text || '').trim());
}

function classifyOcrPage(lines) {
  const full = lines.map((l) => l.text).join(' ');
  const p1Score = [
    /character\s+name/i, /strength|\bstr\b/i, /dexterity|\bdex\b/i,
    /armor\s+class|\bac\b/i, /saving\s+throws/i, /\bskills\b/i,
    /hit\s+point/i, /initiative/i, /proficiency\s+bonus/i, /passive\s+wisdom/i,
  ].filter((r) => r.test(full)).length;
  const p2Score = [
    /appearance/i, /backstory/i, /\ballies\b/i, /\btreasure\b/i,
    /\bage\b/i, /\bheight\b/i, /\bweight\b/i, /\beyes\b/i, /\bskin\b/i,
  ].filter((r) => r.test(full)).length;
  const p3Score = [
    /spellcasting/i, /cantrips/i, /spell\s+save\s+dc/i, /spell\s+attack/i, /slots\s+total/i,
  ].filter((r) => r.test(full)).length;
  if (p1Score >= 3 && p1Score >= p2Score && p1Score >= p3Score) return 'core';
  if (p2Score >= 2 && p2Score >= p3Score) return 'appearance';
  if (p3Score >= 2) return 'spells';
  return 'unknown';
}

function parseOcrSpatial(ocrResult, warnings = []) {
  const pages = ocrResult?.pages || [];
  if (!pages.length) return { spatialHits: 0, raw: {}, ocrText: '' };

  const ocrText = ocrPagesToText(ocrResult);
  const heuristic = parseTextHeuristic(ocrText, []);
  const s = {
    abilities: {},
    savingThrows: {},
    skills: {},
    attacks: [],
    proficiencies: { armor: [], weapons: [], tools: [], languages: [] },
    equipment: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    features: [],
    appearance: {},
    spellcasting: { slots: Array(9).fill(0), cantrips: [], spells: [] },
  };
  let spatialHits = 0;

  for (const page of pages) {
    const lines = page.lines || [];
    const words = flattenPageWords(page);
    if (!lines.length) continue;
    const pType = classifyOcrPage(lines);

    if (pType === 'core' || pages.length === 1) {
      // --- Header Band ---
      const nameLbl = findAnchor(lines, /character\s+name/i, { maxY: 0.22 });
      const classLbl = findAnchor(lines, /class\s*(?:&|and|\/)?\s*level/i, { maxY: 0.22 });
      const bgLbl = findAnchor(lines, /\bbackground\b/i, { maxY: 0.22 });
      const plLbl = findAnchor(lines, /player\s+name/i, { maxY: 0.22 });
      const raceLbl = findAnchor(lines, /\brace\b|\bspecies\b/i, { maxY: 0.24 });
      const alignLbl = findAnchor(lines, /\balignment\b/i, { maxY: 0.24 });
      const xpLbl = findAnchor(lines, /experience|\bxp\b/i, { maxY: 0.24 });

      const cleanCharName = (raw) =>
        String(raw || '')
          .replace(/^(?:dungeons?\s*(?:&|and)?\s*dragons?®?\s*|d&d®?\s*)+/i, '')
          .replace(/\b(?:dungeons?|dragons?)\b/gi, '')
          .replace(/\s+/g, ' ')
          .trim();

      if (nameLbl) {
        const rightBound = classLbl ? classLbl.x - 0.015 : Math.min(0.45, nameLbl.x + nameLbl.w + 0.2);
        const box = wordsInBox(words, 0.01, Math.max(0, nameLbl.y - 0.048), rightBound, nameLbl.y - 0.002);
        const val = cleanCharName(groupWordsRows(box).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' '));
        if (val) { s.name = val; spatialHits++; }
      }
      if (classLbl) {
        const x1 = classLbl.x - 0.03;
        const x2 = bgLbl ? bgLbl.x - 0.01 : classLbl.x + 0.24;
        const box = wordsInBox(words, x1, Math.max(0, classLbl.y - 0.045), x2, classLbl.y - 0.002);
        const val = groupWordsRows(box).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) {
          const cl = parseClassAndLevel(val);
          if (cl.className) { s.className = cl.className; spatialHits++; }
          if (cl.level) s.level = cl.level;
          if (cl.subclass) s.subclass = cl.subclass;
        }
      }
      if (bgLbl) {
        const x1 = bgLbl.x - 0.02;
        const x2 = plLbl ? plLbl.x - 0.01 : bgLbl.x + 0.22;
        const box = wordsInBox(words, x1, Math.max(0, bgLbl.y - 0.045), x2, bgLbl.y - 0.002);
        const val = groupWordsRows(box).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) { s.background = val; spatialHits++; }
      }
      if (plLbl) {
        const box = wordsInBox(words, plLbl.x - 0.02, Math.max(0, plLbl.y - 0.045), 0.99, plLbl.y - 0.002);
        const val = groupWordsRows(box).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) s.playerName = val;
      }
      if (raceLbl) {
        const x1 = raceLbl.x - 0.02;
        const x2 = alignLbl ? alignLbl.x - 0.01 : raceLbl.x + 0.24;
        const topY = classLbl ? classLbl.y + classLbl.h + 0.001 : Math.max(0, raceLbl.y - 0.028);
        const box = wordsInBox(words, x1, topY, x2, raceLbl.y - 0.001);
        const val = groupWordsRows(box).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) { s.race = val; spatialHits++; }
      }
      if (alignLbl) {
        const x1 = alignLbl.x - 0.02;
        const x2 = xpLbl ? xpLbl.x - 0.01 : alignLbl.x + 0.22;
        const topY = bgLbl ? bgLbl.y + bgLbl.h + 0.001 : Math.max(0, alignLbl.y - 0.028);
        const box = wordsInBox(words, x1, topY, x2, alignLbl.y - 0.001);
        const val = groupWordsRows(box).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) { s.alignment = normalizeAlignment(val); spatialHits++; }
      }
      if (xpLbl) {
        const topY = plLbl ? plLbl.y + plLbl.h + 0.001 : Math.max(0, xpLbl.y - 0.028);
        const box = wordsInBox(words, xpLbl.x - 0.02, topY, 0.99, xpLbl.y - 0.001);
        const txt = box.map((w) => w.text).join(' ');
        const v = parseOcrInt(txt, null);
        if (v !== null && v >= 0) s.xp = v;
      }

      const pb = page.boxes && typeof page.boxes === 'object' ? page.boxes : {};
      const parseBoxInt = (v, min = -999, max = 9999) => {
        if (v == null) return null;
        const cleaned = repairOcrDigits(String(v)).replace(/^[•·\s.,:;]+/, '').replace(/[•·\s.,:;]+$/, '');
        const m = /([+-]?\d{1,5})/.exec(cleaned);
        if (!m) return null;
        const n = parseInt(m[1], 10);
        return n >= min && n <= max ? n : null;
      };
      if (s.xp == null || s.xp === 0) {
        const bx = parseBoxInt(pb.xp, 0, 1e7);
        if (bx !== null) s.xp = bx;
      }

      // --- Ability Score Column (prefer precision padded box OCR!) ---
      const abAnchors = {};
      for (const ab of ABILITY_ORDER) {
        const a = findAnchor(
          lines,
          new RegExp(`^(?:${ABILITY_META[ab].labelEn}|${ABILITY_META[ab].short})$`, 'i'),
          { maxX: 0.28, minY: 0.07, maxY: 0.80 }
        );
        if (a) abAnchors[ab] = a;
      }
      const ppLbl = findAnchor(lines, /passive\s+(?:wisdom|perception)/i, { maxX: 0.45, minY: 0.45, maxY: 0.85 });
      const abSorted = ABILITY_ORDER.filter((ab) => abAnchors[ab]).sort((a, b) => abAnchors[a].y - abAnchors[b].y);
      for (let i = 0; i < abSorted.length; i++) {
        const ab = abSorted[i];
        const bScore = parseBoxInt(pb[ab + 'Score'], 1, 30);
        const bMod = parseBoxInt(pb[ab + 'Mod'], -5, 10);
        if (bScore !== null) {
          s.abilities[ab] = bScore;
          spatialHits++;
          continue;
        }
        const a = abAnchors[ab];
        const floorY = ppLbl ? ppLbl.y - 0.025 : 0.725;
        const nextY = i + 1 < abSorted.length ? abAnchors[abSorted[i + 1]].y - 0.004 : Math.min(floorY, a.y + 0.088);
        const box = wordsInBox(words, Math.max(0, a.x - 0.03), a.y + a.h * 0.6, a.x + a.w + 0.03, nextY);
        const nums = [];
        for (const w of box) {
          const fixed = repairOcrDigits(w.text).replace(/[()[\]]/g, '');
          const m = /^([+-]?\d{1,2})$/.exec(fixed);
          if (m) nums.push({ raw: fixed, signed: /^[+-]/.test(fixed), val: parseInt(m[1], 10) });
        }
        if (bMod !== null && !nums.some((n) => n.signed && n.val === bMod)) {
          nums.push({ raw: String(bMod), signed: true, val: bMod });
        }
        if (nums.length) {
          let chosen = null;
          for (const cand of nums) {
            if (cand.val >= 1 && cand.val <= 30 && !cand.signed) {
              const mod = calcMod(cand.val);
              if (nums.some((o) => o !== cand && o.val === mod)) {
                chosen = cand.val;
                break;
              }
            }
          }
          if (chosen === null) {
            const unsigned = nums.find((n) => !n.signed && n.val >= 1 && n.val <= 30);
            if (unsigned) chosen = unsigned.val;
          }
          if (chosen !== null) {
            s.abilities[ab] = chosen;
            spatialHits++;
          }
        }
      }

      // --- Combat Boxes (strict horizontal bounds so Speed never leaks into AC!) ---
      const extractBoxNumber = (anchor, opts = {}) => {
        if (!anchor) return null;
        const { allowNegative = false, min = 0, max = 999 } = opts;
        const cx = anchor.x + anchor.w / 2;
        const halfW = Math.max(0.028, anchor.w * 0.72);
        const above = wordsInBox(words, cx - halfW, Math.max(0, anchor.y - 0.06), cx + halfW, anchor.y - 0.002);
        const joined = above.map((w) => repairOcrDigits(w.text)).join(' ');
        const m = allowNegative ? /([+-]?\d{1,3})/.exec(joined) : /(\d{1,3})/.exec(joined);
        if (m) {
          const v = parseInt(m[1], 10);
          if (v >= min && v <= max) return v;
        }
        return null;
      };

      const acLbl =
        findAnchor(lines, /armor\s+class|armour\s+class/i, { minX: 0.25, maxX: 0.50, minY: 0.1, maxY: 0.35 }) ||
        findAnchor(lines, /^armor$/i, { minX: 0.32, maxX: 0.46, minY: 0.15, maxY: 0.30 });
      const acBox = parseBoxInt(pb.ac, 1, 40);
      const acVal = acBox ?? extractBoxNumber(acLbl, { min: 1, max: 40 });
      if (acVal !== null) { s.ac = acVal; spatialHits++; }

      const initLbl = findAnchor(lines, /\binitiative\b/i, { minX: 0.42, maxX: 0.56, minY: 0.1, maxY: 0.35 });
      const initBox = parseBoxInt(pb.init, -10, 30);
      const initVal = initBox ?? extractBoxNumber(initLbl, { allowNegative: true, min: -10, max: 30 });
      if (initVal !== null) { s.initiative = initVal; spatialHits++; }

      const spdLbl = findAnchor(lines, /\bspeed\b/i, { minX: 0.52, maxX: 0.70, minY: 0.1, maxY: 0.35 });
      const spdBox = parseBoxInt(pb.speed, 5, 300);
      const spdVal = spdBox ?? extractBoxNumber(spdLbl, { min: 5, max: 300 });
      if (spdVal !== null) { s.speed = spdVal; spatialHits++; }

      // Proficiency bonus
      const profLbl = findAnchor(lines, /proficiency\s+bonus/i, { maxX: 0.45, minY: 0.1, maxY: 0.4 });
      const profBox = parseBoxInt(pb.prof, 2, 6);
      if (profBox !== null) {
        s.proficiencyBonus = profBox;
        spatialHits++;
      } else if (profLbl) {
        const band = wordsInBox(words, Math.max(0, profLbl.x - 0.08), profLbl.y - 0.015, profLbl.x + profLbl.w + 0.07, profLbl.y + profLbl.h + 0.015);
        for (const w of band) {
          const m = /^\+?([2-6])$/.exec(repairOcrDigits(w.text));
          if (m) { s.proficiencyBonus = parseInt(m[1], 10); spatialHits++; break; }
        }
      }

      // Passive Wisdom (Perception)
      const ppBox = parseBoxInt(pb.pp, 5, 35);
      if (ppBox !== null) {
        s.passivePerception = ppBox;
        spatialHits++;
      } else if (ppLbl) {
        const band = wordsInBox(words, Math.max(0, ppLbl.x - 0.095), ppLbl.y - 0.016, ppLbl.x + ppLbl.w + 0.07, ppLbl.y + ppLbl.h + 0.016);
        for (const w of band) {
          const m = /^(\d{1,2})$/.exec(repairOcrDigits(w.text));
          if (m) {
            const v = parseInt(m[1], 10);
            if (v >= 5 && v <= 35) { s.passivePerception = v; spatialHits++; break; }
          }
        }
      }

      // Hit Point Maximum & Current
      const hpMaxLbl = findAnchor(lines, /hit\s+point\s+maximum/i, { minX: 0.25, maxX: 0.72, minY: 0.18, maxY: 0.5 });
      const hpCurLbl = findAnchor(lines, /current\s+hit\s+points/i, { minX: 0.25, maxX: 0.72, minY: 0.22, maxY: 0.52 });
      let hpMax = parseBoxInt(pb.hpMax, 1, 999);
      let hpCur = parseBoxInt(pb.hpCur, 0, 999);
      if (hpMax === null && hpMaxLbl) {
        const right = wordsInBox(words, hpMaxLbl.x + hpMaxLbl.w * 0.75, hpMaxLbl.y - 0.012, hpMaxLbl.x + hpMaxLbl.w + 0.14, hpMaxLbl.y + hpMaxLbl.h + 0.012);
        const v = parseOcrInt(right.map((w) => w.text).join(' '), null);
        if (v !== null && v >= 1 && v <= 999) hpMax = v;
      }
      if (hpCur === null && hpCurLbl) {
        const above = wordsInBox(words, hpCurLbl.x - 0.03, hpCurLbl.y - 0.055, hpCurLbl.x + hpCurLbl.w + 0.06, hpCurLbl.y - 0.002);
        const v = parseOcrInt(above.map((w) => w.text).join(' '), null);
        if (v !== null && v >= 0 && v <= 999) hpCur = v;
      }
      if (hpMax !== null || hpCur !== null) {
        s.hp = { max: hpMax ?? hpCur, current: hpCur ?? hpMax, temp: 0 };
        spatialHits++;
      }

      // Hit Dice (Total + Die from precision box OCR)
      const hdLbl = findAnchor(lines, /hit\s+dice/i, { minX: 0.25, maxX: 0.65, minY: 0.3, maxY: 0.6 });
      const hdDieRaw = repairOcrDigits(String(pb.hdDie || '')).replace(/\bds\b|\bdB\b/gi, 'd8').replace(/l(d\d)/gi, '1$1');
      const hdDieM = /d(4|6|8|10|12|20)\b/i.exec(hdDieRaw);
      const hdTotalNum = parseBoxInt(pb.hdTotal, 1, 20) || s.level || 1;
      if (hdDieM) {
        s.hitDice = `${hdTotalNum}d${hdDieM[1]}`;
        spatialHits++;
      } else if (hdLbl) {
        const box = wordsInBox(words, hdLbl.x - 0.04, hdLbl.y - 0.055, hdLbl.x + hdLbl.w + 0.05, hdLbl.y - 0.002);
        const dm = /(\d+d\d+)/i.exec(repairOcrDigits(box.map((w) => w.text).join(' ')));
        if (dm) s.hitDice = dm[1].toLowerCase();
      }

      // --- Proficiency dot clustering (adaptive gap detector on WotC 5e circles!) ---
      const detectFilledDots = (dotMap) => {
        if (!dotMap || typeof dotMap !== 'object') return new Set();
        const entries = Object.entries(dotMap).filter(([, v]) => typeof v === 'number' && Number.isFinite(v));
        if (entries.length < 4) return new Set();
        const vals = entries.map(([, v]) => v).sort((a, b) => a - b);
        const median = vals[Math.floor(vals.length * 0.45)];
        const maxV = vals[vals.length - 1];
        const minV = vals[0];
        if (maxV - minV < 0.045) return new Set();
        // Find largest gap in the sorted upper half to cleanly separate hollow circles from filled dots
        let bestGap = 0;
        let threshold = (median + maxV) / 2;
        for (let i = Math.floor(vals.length * 0.3); i < vals.length - 1; i++) {
          const gap = vals[i + 1] - vals[i];
          if (gap > bestGap && vals[i + 1] >= median + 0.025) {
            bestGap = gap;
            threshold = (vals[i] + vals[i + 1]) / 2;
          }
        }
        if (bestGap < 0.025 && maxV - median > 0.08) threshold = median + (maxV - median) * 0.42;
        return new Set(entries.filter(([, v]) => v >= threshold).map(([k]) => k));
      };
      const filledSaves = detectFilledDots(page.saveDots);
      const filledSkills = detectFilledDots(page.skillDots);
      for (const ab of filledSaves) {
        s.savingThrows[ab] = { ...(s.savingThrows[ab] || {}), proficient: true };
        spatialHits++;
      }
      for (const skKey of filledSkills) {
        s.skills[skKey] = { ...(s.skills[skKey] || {}), proficient: true };
        spatialHits++;
      }

      // --- Saving Throws numeric cross-check ---
      const isSignedOrRealNum = (rawText) => {
        const t = toAsciiDigits(String(rawText || '')).trim();
        if (/^[Oo○●•\-_]{1,2}$/.test(t)) return false;
        return /^[+-]?\d{1,2}$/.test(t);
      };
      const stLbl = findAnchor(lines, /saving\s+throws/i, { maxX: 0.45, minY: 0.15, maxY: 0.55 });
      const skLbl = findAnchor(lines, /^skills$/i, { maxX: 0.45, minY: 0.28, maxY: 0.78 });
      const colMinX = 0.175;
      if (stLbl) {
        const stTop = profLbl ? profLbl.y + profLbl.h + 0.005 : Math.max(0.11, stLbl.y - 0.14);
        const zone = wordsInBox(words, colMinX, stTop, 0.34, stLbl.y - 0.002);
        const stRows = groupWordsRows(zone, 0.0055);
        for (const ab of ABILITY_ORDER) {
          const meta = ABILITY_META[ab];
          const abRe = new RegExp(`\\b(?:${meta.labelEn}|${meta.short})\\b`, 'i');
          const row = stRows.find((r) => abRe.test(r.text));
          if (!row) continue;
          const labelWord = row.words.find((w) => abRe.test(w.text));
          const candidates = row.words.filter((w) => w !== labelWord && w.x < (labelWord ? labelWord.x : 0.22) && isSignedOrRealNum(w.text));
          const preferred = candidates.find((w) => /^[+-]/.test(toAsciiDigits(w.text))) || candidates[0];
          if (preferred) {
            const v = parseOcrInt(preferred.text, null);
            if (v !== null && v >= -5 && v <= 20) {
              s.savingThrows[ab] = { ...(s.savingThrows[ab] || {}), value: v };
              spatialHits++;
            }
          }
        }
      }

      // --- Skills (18 skills, tight Y-band so adjacent rows never cross-bleed!) ---
      const skZoneY1 = stLbl ? stLbl.y + stLbl.h + 0.005 : (skLbl ? skLbl.y - 0.32 : 0.24);
      const skZoneY2 = skLbl ? skLbl.y - 0.002 : 0.74;
      const skZone = wordsInBox(words, colMinX, skZoneY1, 0.34, skZoneY2);
      const skRows = groupWordsRows(skZone, 0.0055);
      for (const sk of SKILL_DEFS) {
        const nameRe = new RegExp(`\\b${sk.labelEn.replace(/\s+/g, '\\s+')}\\b`, 'i');
        const row = skRows.find((r) => nameRe.test(r.text));
        if (!row) continue;
        const firstLbl = row.words.find((w) => /[A-Za-z]{3,}/.test(w.text));
        const numWords = row.words.filter((w) => w.x < (firstLbl ? firstLbl.x : 0.21) && isSignedOrRealNum(w.text));
        const preferred = numWords.find((w) => /^[+-]/.test(toAsciiDigits(w.text))) || numWords[0];
        if (preferred) {
          const v = parseOcrInt(preferred.text, null);
          if (v !== null && v >= -5 && v <= 25) {
            s.skills[sk.key] = { ...(s.skills[sk.key] || {}), value: v };
            spatialHits++;
          }
        }
      }

      // --- Attacks & Spellcasting ---
      const atkLbl = findAnchor(lines, /attacks\s*(?:&|and)?\s*spellcasting|\battacks\b/i, { minX: 0.28, maxX: 0.75, minY: 0.35, maxY: 0.78 });
      const eqLbl = findAnchor(lines, /\bequipment\b/i, { minX: 0.28, maxX: 0.75, minY: 0.55, maxY: 0.99 });
      if (atkLbl) {
        const nameHdr = findAnchor(lines, /^name$/i, { minX: 0.30, maxX: 0.45, minY: 0.44, maxY: 0.56 });
        const atkTop = nameHdr ? nameHdr.y + nameHdr.h + 0.002 : (hdLbl ? hdLbl.y + hdLbl.h + 0.015 : 0.48);
        const box = wordsInBox(words, 0.305, atkTop, 0.66, atkLbl.y - 0.002).filter(
          (w) => !/^\((?:dex|str|wis|int|cha|con)\)$/i.test(w.text),
        );
        const rows = groupWordsRows(box, 0.011).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t) && !/atk\s*r|damac/i.test(t));
        const parsedAtks = parseAttacksFromText(rows.join('\n'));
        if (parsedAtks.length) { s.attacks = parsedAtks; spatialHits++; }
      }

      // --- Equipment & Currency ---
      const eqTop = atkLbl ? atkLbl.y + atkLbl.h + 0.006 : 0.72;
      const eqBottom = eqLbl ? eqLbl.y - 0.002 : 0.95;
      for (const coin of ['cp', 'sp', 'ep', 'gp', 'pp']) {
        const bv = parseBoxInt(pb['coin_' + coin], 0, 1e6);
        if (bv !== null && bv > 0) s.currency[coin] = bv;
      }
      if (!Object.values(s.currency).some((v) => v > 0)) {
        const curZone = wordsInBox(words, 0.34, eqTop, 0.45, eqBottom);
        for (const coin of ['cp', 'sp', 'ep', 'gp', 'pp']) {
          const cw = findWordAnchor(curZone, new RegExp(`^${coin}$`, 'i'));
          if (!cw) continue;
          const near = curZone.filter((w) => w !== cw && Math.abs(w.cy - cw.cy) <= 0.016 && w.cx >= cw.x + cw.w - 0.01 && w.cx <= cw.x + cw.w + 0.09);
          if (near.length) {
            const v = parseOcrInt(near.map((w) => w.text).join(' '), null);
            if (v !== null && v >= 0) s.currency[coin] = v;
          }
        }
      }
      if (eqLbl) {
        const eqBox = wordsInBox(words, 0.435, eqTop, 0.665, eqBottom);
        const eqRows = groupWordsRows(eqBox, 0.011).map((r) => r.text).filter((t) => t && !isAnchorNoiseLine(t));
        if (eqRows.length) { s.equipment = uniqueStrings(eqRows); spatialHits++; }
      }

      // --- Personality / Ideals / Bonds / Flaws (strictly right column x >= 0.67, below Alignment!) ---
      const ptLbl = findAnchor(lines, /personality\s+traits/i, { minX: 0.65, maxY: 0.36 });
      const idLbl = findAnchor(lines, /\bideals\b/i, { minX: 0.65, maxY: 0.44 });
      const bdLbl = findAnchor(lines, /\bbonds\b/i, { minX: 0.65, maxY: 0.52 });
      const flawsLbl = findAnchor(lines, /\bflaws\b/i, { minX: 0.65, minY: 0.28, maxY: 0.65 });
      const extractRightBox = (lbl, topY) => {
        if (!lbl) return '';
        const box = wordsInBox(words, 0.67, topY, 0.99, lbl.y - 0.004);
        return groupWordsRows(box, 0.011).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
      };
      if (ptLbl) s.personalityTraits = extractRightBox(ptLbl, alignLbl ? alignLbl.y + alignLbl.h + 0.02 : 0.155);
      if (idLbl) s.ideals = extractRightBox(idLbl, ptLbl ? ptLbl.y + ptLbl.h + 0.006 : 0.25);
      if (bdLbl) s.bonds = extractRightBox(bdLbl, idLbl ? idLbl.y + idLbl.h + 0.006 : 0.315);
      if (flawsLbl) s.flaws = extractRightBox(flawsLbl, bdLbl ? bdLbl.y + bdLbl.h + 0.006 : 0.39);

      // --- Features & Traits (right column bottom, strictly x >= 0.665) ---
      const featLbl = findAnchor(lines, /features\s*(?:&|and)?\s*traits/i, { minX: 0.64, minY: 0.45, maxY: 0.99 });
      if (featLbl) {
        const y1 = flawsLbl ? flawsLbl.y + flawsLbl.h + 0.012 : 0.47;
        const box = wordsInBox(words, 0.665, y1, 0.99, featLbl.y - 0.004);
        const rows = groupWordsRows(box, 0.008).map((r) => r.text).filter((t) => t && !isAnchorNoiseLine(t));
        if (rows.length) {
          s.features = uniqueStrings(rows.map((x) => x.trim()).filter(Boolean));
          spatialHits++;
        }
      }

      // --- Proficiencies & Languages (bottom left, strictly isolated x <= 0.34, y > ppLbl) ---
      const profLangLbl =
        findAnchor(lines, /other\s+proficiencies/i, { maxX: 0.42, minY: 0.7, maxY: 0.99 }) ||
        findAnchor(lines, /^languages$/i, { maxX: 0.42, minY: 0.7, maxY: 0.99 });
      if (profLangLbl) {
        const topY = ppLbl ? ppLbl.y + ppLbl.h + 0.02 : Math.max(0.76, profLangLbl.y - 0.24);
        const box = wordsInBox(words, 0.01, topY, 0.34, profLangLbl.y - 0.002);
        const txt = groupWordsRows(box, 0.009).map((r) => r.text).join('\n');
        parseProficienciesBlock(txt, s.proficiencies);
        if (s.proficiencies.languages.length || s.proficiencies.tools.length || s.proficiencies.weapons.length) {
          spatialHits++;
        }
      }
    }

    if (pType === 'appearance') {
      // Top-right 3x2 grid: AGE | HEIGHT | WEIGHT (row 1), EYES | SKIN | HAIR (row 2)
      const ageLbl = findAnchor(lines, /^age$/i, { minX: 0.36, maxX: 0.56, maxY: 0.16 });
      const heightLbl = findAnchor(lines, /^height$/i, { minX: 0.54, maxX: 0.74, maxY: 0.16 });
      const weightLbl = findAnchor(lines, /^weight$/i, { minX: 0.70, maxX: 0.95, maxY: 0.16 });
      const eyesLbl = findAnchor(lines, /^eyes$/i, { minX: 0.36, maxX: 0.56, maxY: 0.20 });
      const skinLbl = findAnchor(lines, /^skin$/i, { minX: 0.54, maxX: 0.74, maxY: 0.20 });
      const hairLbl = findAnchor(lines, /^hair$/i, { minX: 0.70, maxX: 0.95, maxY: 0.20 });

      const readHeaderCell = (lbl, minX, maxX, minY) => {
        if (!lbl) return '';
        const box = wordsInBox(words, minX, minY, maxX, lbl.y - 0.002);
        const val = groupWordsRows(box, 0.009).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        return val;
      };
      const age = readHeaderCell(ageLbl, 0.40, heightLbl ? heightLbl.x - 0.01 : 0.60, 0.02);
      const height = readHeaderCell(heightLbl, ageLbl ? ageLbl.x + 0.12 : 0.59, weightLbl ? weightLbl.x - 0.01 : 0.76, 0.02);
      const weight = readHeaderCell(weightLbl, heightLbl ? heightLbl.x + 0.12 : 0.75, 0.96, 0.02);
      const eyesTop = ageLbl ? ageLbl.y + ageLbl.h + 0.002 : 0.088;
      const eyes = readHeaderCell(eyesLbl, 0.40, skinLbl ? skinLbl.x - 0.01 : 0.60, eyesTop);
      const skin = readHeaderCell(skinLbl, eyesLbl ? eyesLbl.x + 0.12 : 0.59, hairLbl ? hairLbl.x - 0.01 : 0.76, eyesTop);
      const hair = readHeaderCell(hairLbl, skinLbl ? skinLbl.x + 0.12 : 0.75, 0.96, eyesTop);
      for (const [k, v] of [['age', age], ['height', height], ['weight', weight], ['eyes', eyes], ['skin', skin], ['hair', hair]]) {
        if (v) { s.appearance[k] = v; spatialHits++; }
      }

      // Left column boxes: CHARACTER APPEARANCE & CHARACTER BACKSTORY
      const appLbl = findAnchor(lines, /character\s+appearance/i, { maxX: 0.40, minY: 0.25, maxY: 0.60 });
      const backLbl = findAnchor(lines, /character\s+backstory/i, { maxX: 0.40, minY: 0.70, maxY: 0.99 });
      if (appLbl) {
        const box = wordsInBox(words, 0.02, 0.145, 0.34, appLbl.y - 0.004);
        const val = groupWordsRows(box, 0.010).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) { s.appearance.description = val; spatialHits++; }
      }
      if (backLbl) {
        const box = wordsInBox(words, 0.02, appLbl ? appLbl.y + appLbl.h + 0.012 : 0.465, 0.34, backLbl.y - 0.004);
        const val = groupWordsRows(box, 0.010).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) { s.backstory = val; spatialHits++; }
      }

      // Right column boxes: ALLIES & ORGANIZATIONS, ADDITIONAL FEATURES & TRAITS, TREASURE
      const alliesLbl = findAnchor(lines, /allies\s*(?:&|and)?\s*organizations/i, { minX: 0.40, minY: 0.30, maxY: 0.60 });
      const addFeatLbl = findAnchor(lines, /additional\s+features/i, { minX: 0.40, minY: 0.55, maxY: 0.85 });
      const treasLbl = findAnchor(lines, /^treasure$/i, { minX: 0.40, minY: 0.80, maxY: 0.99 });
      if (alliesLbl) {
        const box = wordsInBox(words, 0.35, 0.15, 0.66, alliesLbl.y - 0.004);
        const val = groupWordsRows(box, 0.010).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t) && !/^symbol$/i.test(t)).join(' ').trim();
        const nameBox = wordsInBox(words, 0.67, 0.17, 0.94, 0.25);
        const org = groupWordsRows(nameBox, 0.010).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t) && !/^symbol$/i.test(t)).join(' ').trim();
        const combined = [val, org && !val.includes(org) ? `(${org})` : ''].filter(Boolean).join(' ');
        if (combined) { s.allies = combined; spatialHits++; }
      }
      if (addFeatLbl) {
        const box = wordsInBox(words, 0.35, alliesLbl ? alliesLbl.y + alliesLbl.h + 0.012 : 0.465, 0.95, addFeatLbl.y - 0.004);
        const rows = groupWordsRows(box, 0.010).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t));
        if (rows.length) s.features = uniqueStrings([...s.features, ...rows]);
      }
      if (treasLbl) {
        const box = wordsInBox(words, 0.35, addFeatLbl ? addFeatLbl.y + addFeatLbl.h + 0.012 : 0.75, 0.95, treasLbl.y - 0.004);
        const val = groupWordsRows(box, 0.010).map((r) => r.text).filter((t) => !isAnchorNoiseLine(t)).join(' ').trim();
        if (val) {
          s.treasure = val;
          const gpm = /\b(\d+)\s*gp\b/i.exec(val);
          if (gpm && !s.currency.gp) s.currency.gp = parseInt(gpm[1], 10);
          spatialHits++;
        }
      }
    }
  }

  // Merge spatial fields cleanly (prefer spatial over noisy full-page heuristic for visual boxes!)
  const merged = {
    ...heuristic,
    name: s.name || heuristic.name,
    playerName: s.playerName || heuristic.playerName,
    race: s.race || heuristic.race,
    className: s.className || heuristic.className,
    level: s.level || heuristic.level,
    subclass: s.subclass || heuristic.subclass,
    background: s.background || heuristic.background,
    alignment: s.alignment || heuristic.alignment,
    xp: s.xp ?? heuristic.xp,
    proficiencyBonus: s.proficiencyBonus ?? heuristic.proficiencyBonus,
    ac: s.ac ?? heuristic.ac,
    initiative: s.initiative ?? heuristic.initiative,
    speed: s.speed ?? heuristic.speed,
    hp: s.hp || heuristic.hp,
    hitDice: s.hitDice || heuristic.hitDice,
    passivePerception: s.passivePerception ?? heuristic.passivePerception,
    abilities: Object.keys(s.abilities).length >= 3 ? { ...s.abilities } : { ...heuristic.abilities, ...s.abilities },
    savingThrows: Object.keys(s.savingThrows).length ? { ...s.savingThrows } : { ...heuristic.savingThrows },
    skills: Object.keys(s.skills).length ? { ...s.skills } : { ...heuristic.skills },
    attacks: s.attacks.length ? s.attacks : heuristic.attacks,
    proficiencies: {
      armor: s.proficiencies.armor.length ? s.proficiencies.armor : heuristic.proficiencies.armor,
      weapons: s.proficiencies.weapons.length ? s.proficiencies.weapons : heuristic.proficiencies.weapons,
      tools: s.proficiencies.tools.length ? s.proficiencies.tools : heuristic.proficiencies.tools,
      languages: s.proficiencies.languages.length ? s.proficiencies.languages : heuristic.proficiencies.languages,
    },
    equipment: s.equipment.length ? s.equipment : heuristic.equipment,
    currency: {
      cp: s.currency.cp || heuristic.currency.cp || 0,
      sp: s.currency.sp || heuristic.currency.sp || 0,
      ep: s.currency.ep || heuristic.currency.ep || 0,
      gp: s.currency.gp || heuristic.currency.gp || 0,
      pp: s.currency.pp || heuristic.currency.pp || 0,
    },
    features: s.features.length ? s.features : heuristic.features,
    personalityTraits: s.personalityTraits || heuristic.personalityTraits,
    ideals: s.ideals || heuristic.ideals,
    bonds: s.bonds || heuristic.bonds,
    flaws: s.flaws || heuristic.flaws,
    appearance: {
      age: s.appearance.age || heuristic.appearance.age || '',
      height: s.appearance.height || heuristic.appearance.height || '',
      weight: s.appearance.weight || heuristic.appearance.weight || '',
      eyes: s.appearance.eyes || heuristic.appearance.eyes || '',
      skin: s.appearance.skin || heuristic.appearance.skin || '',
      hair: s.appearance.hair || heuristic.appearance.hair || '',
      description: s.appearance.description || heuristic.appearance.description || '',
    },
    backstory: s.backstory || heuristic.backstory || '',
    allies: s.allies || heuristic.allies || '',
    treasure: s.treasure || heuristic.treasure || '',
  };

  return { spatialHits, raw: merged, ocrText };
}

// =============================================================================
// PDF Pure-JS Decoder (AcroForm + Text Streams + FlateDecode + ObjStm + CMap)
// =============================================================================

function decodeAsciiHex(buf) {
  const hex = buf.toString('latin1').replace(/[^0-9A-Fa-f]/g, '');
  const padded = hex.length % 2 === 1 ? hex + '0' : hex;
  return Buffer.from(padded, 'hex');
}

function decodeAscii85(buf) {
  const str = buf.toString('latin1').replace(/\s+/g, '');
  const end = str.indexOf('~>');
  const body = end >= 0 ? str.slice(0, end) : str;
  const out = [];
  let i = 0;
  while (i < body.length) {
    if (body[i] === 'z') {
      out.push(0, 0, 0, 0);
      i++;
      continue;
    }
    const chunk = body.slice(i, i + 5);
    if (!chunk.length) break;
    const pad = 5 - chunk.length;
    let val = 0;
    for (let j = 0; j < 5; j++) {
      const code = j < chunk.length ? chunk.charCodeAt(j) - 33 : 84;
      val = val * 85 + clamp(code, 0, 84);
    }
    const bytes = [(val >>> 24) & 0xff, (val >>> 16) & 0xff, (val >>> 8) & 0xff, val & 0xff];
    for (let j = 0; j < 4 - pad; j++) out.push(bytes[j]);
    i += chunk.length;
  }
  return Buffer.from(out);
}

function inflateSafe(buf) {
  try {
    return zlib.inflateSync(buf);
  } catch {
    try {
      return zlib.inflateRawSync(buf);
    } catch {
      try {
        return zlib.inflateSync(buf, { finishFlush: zlib.constants.Z_SYNC_FLUSH });
      } catch {
        return null;
      }
    }
  }
}

function extractFilters(dict) {
  const arrMatch = /\/Filter\s*\[([^\]]+)\]/.exec(dict);
  if (arrMatch) {
    return [...arrMatch[1].matchAll(/\/([A-Za-z0-9]+)/g)].map((m) => m[1]);
  }
  const singleMatch = /\/Filter\s*\/([A-Za-z0-9]+)/.exec(dict);
  return singleMatch ? [singleMatch[1]] : [];
}

function decodePdfStream(rawBuf, dict) {
  const filters = extractFilters(dict);
  if (!filters.length) return rawBuf;
  let data = rawBuf;
  for (const f of filters) {
    if (f === 'FlateDecode' || f === 'Fl') {
      const inf = inflateSafe(data);
      if (!inf) return null;
      data = inf;
    } else if (f === 'ASCIIHexDecode' || f === 'AHx') {
      data = decodeAsciiHex(data);
    } else if (f === 'ASCII85Decode' || f === 'A85') {
      data = decodeAscii85(data);
    } else {
      // Unsupported filter (e.g., DCTDecode JPEG, JPXDecode, CCITTFaxDecode)
      return null;
    }
  }
  return data;
}

function parsePdfObjects(pdfBuf) {
  const latin = pdfBuf.toString('latin1');
  const objects = new Map(); // objNum -> { num, gen, dict, rawStream, stream }
  const objLengths = new Map();

  // First pass: capture indirect objects
  const reObj = /(?:^|[\r\n\s])(\d+)\s+(\d+)\s+obj\b/g;
  let m;
  while ((m = reObj.exec(latin)) !== null) {
    const num = parseInt(m[1], 10);
    const gen = parseInt(m[2], 10);
    const start = m.index + m[0].length;
    const endObjPos = latin.indexOf('endobj', start);
    if (endObjPos < 0) continue;

    // Look for "stream" keyword before endobj (and not inside a string)
    const slice = latin.slice(start, endObjPos);
    const streamKw = /\bstream(?:\r\n|\n|\r)/.exec(slice);
    if (streamKw) {
      const dict = slice.slice(0, streamKw.index);
      const dataStart = start + streamKw.index + streamKw[0].length;
      let dataEnd = -1;

      const lenMatch = /\/Length\s+(\d+)(?!\s+\d+\s+R)/.exec(dict);
      if (lenMatch) {
        const declaredLen = parseInt(lenMatch[1], 10);
        if (declaredLen >= 0 && dataStart + declaredLen <= pdfBuf.length) {
          const tail = latin.slice(dataStart + declaredLen, dataStart + declaredLen + 20);
          if (/^\s*endstream/.test(tail)) {
            dataEnd = dataStart + declaredLen;
          }
        }
      }
      if (dataEnd < 0) {
        const es = latin.indexOf('endstream', dataStart);
        if (es >= 0) {
          dataEnd = es;
          // Trim trailing CRLF / LF before endstream
          if (dataEnd >= 2 && pdfBuf[dataEnd - 2] === 0x0d && pdfBuf[dataEnd - 1] === 0x0a) dataEnd -= 2;
          else if (dataEnd >= 1 && (pdfBuf[dataEnd - 1] === 0x0a || pdfBuf[dataEnd - 1] === 0x0d)) dataEnd -= 1;
        }
      }
      if (dataEnd >= dataStart) {
        const rawStream = pdfBuf.subarray(dataStart, dataEnd);
        const obj = { num, gen, dict, rawStream, stream: null };
        objects.set(num, obj);
        objLengths.set(num, endObjPos);
        // Move regex past endstream + endobj
        const realEnd = latin.indexOf('endobj', dataEnd);
        if (realEnd > reObj.lastIndex) reObj.lastIndex = realEnd + 6;
        continue;
      }
    }

    objects.set(num, { num, gen, dict: slice, rawStream: null, stream: null });
    reObj.lastIndex = endObjPos + 6;
  }

  // Second pass: unpack PDF 1.5+ /Type /ObjStm compressed object streams
  const objStms = [];
  for (const obj of objects.values()) {
    if (obj.rawStream && /\/Type\s*\/ObjStm\b/.test(obj.dict)) {
      objStms.push(obj);
    }
  }
  for (const stm of objStms) {
    const decoded = decodePdfStream(stm.rawStream, stm.dict);
    if (!decoded) continue;
    const nMatch = /\/N\s+(\d+)/.exec(stm.dict);
    const firstMatch = /\/First\s+(\d+)/.exec(stm.dict);
    if (!nMatch || !firstMatch) continue;
    const n = parseInt(nMatch[1], 10);
    const first = parseInt(firstMatch[1], 10);
    if (first > decoded.length || n <= 0) continue;
    const header = decoded.subarray(0, first).toString('latin1').trim().split(/\s+/);
    const pairs = [];
    for (let i = 0; i + 1 < header.length && pairs.length < n; i += 2) {
      pairs.push([parseInt(header[i], 10), parseInt(header[i + 1], 10)]);
    }
    for (let i = 0; i < pairs.length; i++) {
      const [subNum, relOff] = pairs[i];
      const subStart = first + relOff;
      const subEnd = i + 1 < pairs.length ? first + pairs[i + 1][1] : decoded.length;
      if (subStart < decoded.length && subEnd <= decoded.length && subEnd > subStart) {
        if (!objects.has(subNum)) {
          objects.set(subNum, {
            num: subNum,
            gen: 0,
            dict: decoded.subarray(subStart, subEnd).toString('latin1'),
            rawStream: null,
            stream: null,
          });
        }
      }
    }
  }

  return objects;
}

function getDecodedStream(obj) {
  if (!obj || !obj.rawStream) return null;
  if (obj.stream !== null) return obj.stream;
  const decoded = decodePdfStream(obj.rawStream, obj.dict);
  obj.stream = decoded || false;
  return decoded;
}

function decodeBytesToText(bytes, cmap) {
  if (!bytes || !bytes.length) return '';

  // UTF-16BE BOM
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return out;
  }
  // UTF-16LE BOM
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    let out = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      out += String.fromCharCode(bytes[i] | (bytes[i + 1] << 8));
    }
    return out;
  }
  // UTF-8 BOM
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return bytes.subarray(3).toString('utf8');
  }

  // ToUnicode CMap lookup (supports 2-byte and 1-byte codes)
  if (cmap && cmap.size > 0) {
    let out = '';
    let i = 0;
    const isTwoByte = cmap._twoByte;
    while (i < bytes.length) {
      if (isTwoByte && i + 1 < bytes.length) {
        const code2 = (bytes[i] << 8) | bytes[i + 1];
        const key2 = code2.toString(16).toUpperCase().padStart(4, '0');
        if (cmap.has(key2)) {
          out += cmap.get(key2);
          i += 2;
          continue;
        }
      }
      const key1 = bytes[i].toString(16).toUpperCase().padStart(2, '0');
      if (cmap.has(key1)) {
        out += cmap.get(key1);
      } else if (bytes[i] >= 0x20 && bytes[i] <= 0x7e) {
        out += String.fromCharCode(bytes[i]);
      } else if (PDF_DOC_EXT[bytes[i]]) {
        out += PDF_DOC_EXT[bytes[i]];
      } else if (bytes[i] >= 0xa0) {
        out += String.fromCharCode(bytes[i]);
      }
      i++;
    }
    return out;
  }

  // Try valid UTF-8 if high bytes exist and form valid multibyte sequences
  let hasHigh = false;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] >= 0x80) { hasHigh = true; break; }
  }
  if (hasHigh) {
    try {
      const dec = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      return dec;
    } catch {
      // Fallback to PDFDocEncoding
    }
  }

  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (PDF_DOC_EXT[b]) out += PDF_DOC_EXT[b];
    else out += String.fromCharCode(b);
  }
  return out;
}

function unescapePdfLiteral(str) {
  const bytes = [];
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && i + 1 < str.length) {
      i++;
      const nxt = str[i];
      if (nxt === 'n') bytes.push(0x0a);
      else if (nxt === 'r') bytes.push(0x0d);
      else if (nxt === 't') bytes.push(0x09);
      else if (nxt === 'b') bytes.push(0x08);
      else if (nxt === 'f') bytes.push(0x0c);
      else if (nxt === '\r') {
        if (str[i + 1] === '\n') i++;
      } else if (nxt === '\n') {
        // line continuation
      } else if (nxt >= '0' && nxt <= '7') {
        let oct = nxt;
        if (i + 1 < str.length && str[i + 1] >= '0' && str[i + 1] <= '7') oct += str[++i];
        if (i + 1 < str.length && str[i + 1] >= '0' && str[i + 1] <= '7') oct += str[++i];
        bytes.push(parseInt(oct, 8) & 0xff);
      } else {
        bytes.push(nxt.charCodeAt(0) & 0xff);
      }
    } else {
      bytes.push(ch.charCodeAt(0) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

function parseHexToBuffer(hexStr) {
  const clean = hexStr.replace(/\s+/g, '');
  const padded = clean.length % 2 === 1 ? clean + '0' : clean;
  return Buffer.from(padded, 'hex');
}

function decodeHexUtf16(hexStr) {
  const buf = parseHexToBuffer(hexStr);
  let out = '';
  for (let i = 0; i + 1 < buf.length; i += 2) {
    out += String.fromCharCode((buf[i] << 8) | buf[i + 1]);
  }
  return out || (buf.length === 1 ? String.fromCharCode(buf[0]) : '');
}

function parseToUnicodeCMap(cmapText) {
  const map = new Map();
  let twoByte = false;

  // beginbfchar
  const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
  let m;
  while ((m = bfcharRe.exec(cmapText)) !== null) {
    const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
    let p;
    while ((p = pairRe.exec(m[1])) !== null) {
      const src = p[1].toUpperCase();
      if (src.length === 4) twoByte = true;
      map.set(src, decodeHexUtf16(p[2]));
    }
  }

  // beginbfrange
  const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
  while ((m = bfrangeRe.exec(cmapText)) !== null) {
    const rangeRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(?:<([0-9A-Fa-f]+)>|\[([^\]]+)\])/g;
    let r;
    while ((r = rangeRe.exec(m[1])) !== null) {
      const startHex = r[1].toUpperCase();
      const width = startHex.length;
      if (width === 4) twoByte = true;
      const start = parseInt(startHex, 16);
      const end = parseInt(r[2], 16);
      if (end - start > 4096) continue;
      if (r[3]) {
        const dstStart = parseInt(r[3], 16);
        for (let c = start; c <= end; c++) {
          const srcKey = c.toString(16).toUpperCase().padStart(width, '0');
          map.set(srcKey, String.fromCodePoint(dstStart + (c - start)));
        }
      } else if (r[4]) {
        const items = [...r[4].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
        for (let i = 0; i < items.length && start + i <= end; i++) {
          const srcKey = (start + i).toString(16).toUpperCase().padStart(width, '0');
          map.set(srcKey, decodeHexUtf16(items[i]));
        }
      }
    }
  }

  map._twoByte = twoByte;
  return map;
}

function readPdfLiteralAt(str, startIdx) {
  // str[startIdx] === '('
  let depth = 0;
  let i = startIdx + 1;
  while (i < str.length) {
    const ch = str[i];
    if (ch === '\\') {
      i += 2;
      continue;
    }
    if (ch === '(') depth++;
    else if (ch === ')') {
      if (depth === 0) return { content: str.slice(startIdx + 1, i), end: i + 1 };
      depth--;
    }
    i++;
  }
  return { content: str.slice(startIdx + 1), end: str.length };
}

function readPdfDictValue(dict, key) {
  const re = new RegExp(`/${key}(?![A-Za-z0-9])\\s*`);
  const m = re.exec(dict);
  if (!m) return null;
  const idx = m.index + m[0].length;
  const ch = dict[idx];
  if (ch === '(') {
    const lit = readPdfLiteralAt(dict, idx);
    return decodeBytesToText(unescapePdfLiteral(lit.content));
  }
  if (ch === '<' && dict[idx + 1] !== '<') {
    const close = dict.indexOf('>', idx + 1);
    if (close > idx) {
      return decodeBytesToText(parseHexToBuffer(dict.slice(idx + 1, close)));
    }
  }
  if (ch === '/') {
    const nm = /^\/([^\s/<>\[\]()]+)/.exec(dict.slice(idx));
    if (nm) return nm[1].replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
  const numM = /^([-+]?\d+(?:\.\d+)?)/.exec(dict.slice(idx));
  if (numM) return numM[1];
  return null;
}

function extractPdfAcroForm(objects) {
  const rawFields = {};
  const resolveFieldName = (obj, depth = 0) => {
    if (!obj || depth > 5) return '';
    const t = readPdfDictValue(obj.dict, 'T');
    const pm = /\/Parent\s+(\d+)\s+\d+\s+R/.exec(obj.dict);
    if (pm) {
      const parentObj = objects.get(parseInt(pm[1], 10));
      const parentName = resolveFieldName(parentObj, depth + 1);
      if (parentName && t) return `${parentName}.${t}`;
      return parentName || t || '';
    }
    return t || '';
  };

  for (const obj of objects.values()) {
    const dict = obj.dict;
    if (!dict) continue;
    if (!/\/T\s*[<(]/.test(dict) && !/\/V\s*[<(/-]/.test(dict)) continue;
    // Skip non-field objects (e.g. font/page dicts)
    if (/\/Type\s*\/(?:Page|Pages|Catalog|Font|XObject|Metadata|ObjStm|XRef)\b/.test(dict)) continue;
    const isFieldLike = /\/FT\s*\//.test(dict) || /\/Subtype\s*\/Widget\b/.test(dict) || /\/Parent\s+\d+\s+\d+\s+R/.test(dict) || /\/T\s*[<(]/.test(dict);
    if (!isFieldLike) continue;

    const name = resolveFieldName(obj);
    if (!name) continue;

    let val = readPdfDictValue(dict, 'V');
    if (val === null) {
      // Check appearance state /AS for checkboxes
      const asVal = readPdfDictValue(dict, 'AS');
      if (asVal && asVal !== 'Off') val = asVal;
    }
    if (val === null) {
      // Inherited/referenced string value: /V 12 0 R
      const refM = /\/V\s+(\d+)\s+\d+\s+R/.exec(dict);
      if (refM) {
        const refObj = objects.get(parseInt(refM[1], 10));
        if (refObj && refObj.dict) {
          const trimmed = refObj.dict.trim();
          if (trimmed.startsWith('(')) {
            val = decodeBytesToText(unescapePdfLiteral(readPdfLiteralAt(trimmed, 0).content));
          } else if (trimmed.startsWith('<') && !trimmed.startsWith('<<')) {
            const close = trimmed.indexOf('>');
            if (close > 0) val = decodeBytesToText(parseHexToBuffer(trimmed.slice(1, close)));
          }
        }
      }
    }
    if (val !== null && val !== undefined) {
      const cleaned = cleanStr(val, 4000);
      if (cleaned !== '' || !(name in rawFields)) {
        rawFields[name] = cleaned;
      }
    }
  }
  return rawFields;
}

function buildFontCMaps(objects) {
  const cmaps = new Map(); // fontObjNum -> Map
  for (const [num, obj] of objects.entries()) {
    if (!/\/ToUnicode\s+(\d+)\s+\d+\s+R/.test(obj.dict)) continue;
    const m = /\/ToUnicode\s+(\d+)\s+\d+\s+R/.exec(obj.dict);
    const tuObj = objects.get(parseInt(m[1], 10));
    const tuBuf = getDecodedStream(tuObj);
    if (!tuBuf) continue;
    const cmap = parseToUnicodeCMap(tuBuf.toString('latin1'));
    if (cmap.size > 0) cmaps.set(num, cmap);
  }
  return cmaps;
}

function buildPageFontMap(objects, fontCMaps) {
  // Global fallback map from font resource name (/F1, /TT0, etc.) -> CMap
  const byName = new Map();
  for (const obj of objects.values()) {
    if (!obj.dict || !/\/Font\s*<</.test(obj.dict)) continue;
    const fm = /\/Font\s*<<([^>]+)>>/.exec(obj.dict);
    if (!fm) continue;
    const refRe = /\/([A-Za-z0-9._+-]+)\s+(\d+)\s+\d+\s+R/g;
    let r;
    while ((r = refRe.exec(fm[1])) !== null) {
      const fnNum = parseInt(r[2], 10);
      if (fontCMaps.has(fnNum)) byName.set(r[1], fontCMaps.get(fnNum));
    }
  }
  return byName;
}

function tokenizeContentStream(str) {
  const tokens = [];
  let i = 0;
  const len = str.length;
  while (i < len) {
    const ch = str[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\0') {
      i++;
      continue;
    }
    if (ch === '%') {
      while (i < len && str[i] !== '\n' && str[i] !== '\r') i++;
      continue;
    }
    if (ch === '(') {
      const lit = readPdfLiteralAt(str, i);
      tokens.push({ type: 'str', raw: lit.content });
      i = lit.end;
      continue;
    }
    if (ch === '<' && str[i + 1] !== '<') {
      const close = str.indexOf('>', i + 1);
      if (close < 0) break;
      tokens.push({ type: 'hex', raw: str.slice(i + 1, close) });
      i = close + 1;
      continue;
    }
    if (ch === '[' || ch === ']') {
      tokens.push({ type: 'arr', raw: ch });
      i++;
      continue;
    }
    if (ch === '<' && str[i + 1] === '<') {
      i += 2;
      continue;
    }
    if (ch === '>' && str[i + 1] === '>') {
      i += 2;
      continue;
    }
    if (ch === '/') {
      let j = i + 1;
      while (j < len && !/[\s/<>\[\]()]/.test(str[j])) j++;
      tokens.push({ type: 'name', raw: str.slice(i + 1, j) });
      i = j;
      continue;
    }
    let j = i;
    while (j < len && !/[\s/<>\[\]()]/.test(str[j])) j++;
    const word = str.slice(i, j);
    if (/^[-+]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'num', val: parseFloat(word) });
    } else if (word) {
      tokens.push({ type: 'op', raw: word });
    }
    i = j > i ? j : i + 1;
  }
  return tokens;
}

function extractTextFromContentStream(streamText, fontMap, fallbackCMap) {
  const tokens = tokenizeContentStream(streamText);
  const runs = [];
  const stack = [];
  let inText = false;
  let currentFont = null;
  let tx = 0;
  let ty = 0;
  let lmY = 0;
  let leading = 0;

  const decodeTok = (tok) => {
    const cmap = (currentFont && fontMap.get(currentFont)) || fallbackCMap || null;
    if (tok.type === 'str') return decodeBytesToText(unescapePdfLiteral(tok.raw), cmap);
    if (tok.type === 'hex') return decodeBytesToText(parseHexToBuffer(tok.raw), cmap);
    return '';
  };

  let inArray = false;
  let arrayItems = [];

  for (const tok of tokens) {
    if (tok.type === 'arr' && tok.raw === '[') {
      inArray = true;
      arrayItems = [];
      continue;
    }
    if (tok.type === 'arr' && tok.raw === ']') {
      inArray = false;
      stack.push({ type: 'array', items: arrayItems });
      arrayItems = [];
      continue;
    }
    if (inArray) {
      arrayItems.push(tok);
      continue;
    }

    if (tok.type !== 'op') {
      stack.push(tok);
      continue;
    }

    const op = tok.raw;
    if (op === 'BT') {
      inText = true;
      tx = 0; ty = 0; lmY = 0;
      stack.length = 0;
    } else if (op === 'ET') {
      inText = false;
      stack.length = 0;
    } else if (inText) {
      if (op === 'Tf' && stack.length >= 2) {
        const fontTok = stack[stack.length - 2];
        if (fontTok.type === 'name') currentFont = fontTok.raw;
      } else if (op === 'TL' && stack.length >= 1) {
        const n = stack[stack.length - 1];
        if (n.type === 'num') leading = n.val;
      } else if ((op === 'Td' || op === 'TD') && stack.length >= 2) {
        const dy = stack[stack.length - 1];
        const dx = stack[stack.length - 2];
        if (dx.type === 'num' && dy.type === 'num') {
          if (op === 'TD') leading = -dy.val;
          tx += dx.val;
          ty += dy.val;
          lmY = ty;
        }
      } else if (op === 'Tm' && stack.length >= 6) {
        const e = stack[stack.length - 2];
        const f = stack[stack.length - 1];
        if (e.type === 'num' && f.type === 'num') {
          tx = e.val;
          ty = f.val;
          lmY = ty;
        }
      } else if (op === 'T*') {
        ty -= leading || 12;
        lmY = ty;
      } else if (op === 'Tj' && stack.length >= 1) {
        const txt = decodeTok(stack[stack.length - 1]);
        if (txt) runs.push({ text: txt, x: tx, y: ty });
      } else if (op === "'" && stack.length >= 1) {
        ty -= leading || 12;
        lmY = ty;
        const txt = decodeTok(stack[stack.length - 1]);
        if (txt) runs.push({ text: txt, x: tx, y: ty });
      } else if (op === '"' && stack.length >= 3) {
        ty -= leading || 12;
        lmY = ty;
        const txt = decodeTok(stack[stack.length - 1]);
        if (txt) runs.push({ text: txt, x: tx, y: ty });
      } else if (op === 'TJ' && stack.length >= 1) {
        const arrTok = stack[stack.length - 1];
        if (arrTok.type === 'array') {
          let buf = '';
          for (const item of arrTok.items) {
            if (item.type === 'num' && item.val < -120) {
              if (buf && !buf.endsWith(' ')) buf += ' ';
            } else if (item.type === 'str' || item.type === 'hex') {
              buf += decodeTok(item);
            }
          }
          if (buf) runs.push({ text: buf, x: tx, y: ty });
        }
      }
      stack.length = 0;
    } else {
      stack.length = 0;
    }
  }

  return runs;
}

function groupRunsIntoLines(runs) {
  if (!runs.length) return [];
  // Check if runs have distinct Y coordinates
  const ys = new Set(runs.map((r) => Math.round(r.y / 3)));
  if (ys.size <= 1) {
    return runs.map((r) => r.text.trim()).filter(Boolean);
  }
  const buckets = new Map();
  for (const r of runs) {
    const key = Math.round(r.y / 3) * 3;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }
  const sortedYs = [...buckets.keys()].sort((a, b) => b - a);
  const lines = [];
  for (const y of sortedYs) {
    const row = buckets.get(y).sort((a, b) => a.x - b.x);
    let line = '';
    for (const part of row) {
      const t = part.text;
      if (!t) continue;
      if (line && !line.endsWith(' ') && !t.startsWith(' ')) line += ' ';
      line += t;
    }
    const trimmed = line.replace(/\s+/g, ' ').trim();
    if (trimmed) lines.push(trimmed);
  }
  return lines;
}

function extractPdfTextStreams(objects) {
  const fontCMaps = buildFontCMaps(objects);
  const fontMap = buildPageFontMap(objects, fontCMaps);
  const allLines = [];

  for (const obj of objects.values()) {
    if (!obj.rawStream) continue;
    const d = obj.dict || '';
    if (/\/Subtype\s*\/(?:Image|XML|OpenType|Type1C|CIDFontType0C)\b/.test(d)) continue;
    if (/\/Type\s*\/(?:ObjStm|XRef|Metadata)\b/.test(d)) continue;
    if (/\/Length1\s+\d+/.test(d)) continue; // Embedded TTF font stream

    const decoded = getDecodedStream(obj);
    if (!decoded || decoded.length < 4) continue;
    const str = decoded.toString('latin1');
    if (str.includes('beginbfchar') || str.includes('beginbfrange') || str.includes('<?xpacket')) continue;
    if (!str.includes('BT') || !(str.includes('Tj') || str.includes('TJ') || str.includes("'"))) continue;

    const runs = extractTextFromContentStream(str, fontMap, null);
    if (runs.length) {
      const lines = groupRunsIntoLines(runs);
      allLines.push(...lines);
    }
  }

  return {
    lines: allLines,
    text: allLines.join('\n'),
  };
}

// =============================================================================
// AcroForm Field Mapper (WotC official 5e PDF + common variants)
// =============================================================================

function mapAcroFormFields(rawFields, warnings = []) {
  const norm = new Map();
  for (const [k, v] of Object.entries(rawFields)) {
    const cleaned = String(v ?? '').trim();
    if (!cleaned) continue;
    norm.set(normKey(k), cleaned);
    // Also index last segment after dot (e.g. "Page1.CharacterName" -> "charactername")
    if (k.includes('.')) {
      const last = k.split('.').pop();
      if (last && !norm.has(normKey(last))) norm.set(normKey(last), cleaned);
    }
  }

  const pick = (...keys) => {
    for (const k of keys) {
      const v = norm.get(normKey(k));
      if (v !== undefined && v !== '') return v;
    }
    return '';
  };

  const isChecked = (val) => {
    if (!val) return false;
    const low = String(val).toLowerCase().trim();
    return low === 'yes' || low === 'on' || low === 'true' || low === '1' || low === 'x' || low === 'checked';
  };

  const raw = {
    name: pick('CharacterName', 'CharacterName 2', 'char_name', 'name', 'character_name'),
    playerName: pick('PlayerName', 'player_name', 'player'),
    race: pick('Race', 'race', 'ancestry', 'species'),
    background: pick('Background', 'background'),
    alignment: pick('Alignment', 'alignment'),
    xp: parseIntSafe(pick('XP', 'xp', 'experience', 'experiencepoints'), 0),
    inspiration: parseIntSafe(pick('Inspiration', 'inspiration'), 0) > 0,
    proficiencyBonus: parseIntSafe(pick('ProfBonus', 'proficiencybonus', 'prof_bonus', 'profbonus'), null),
    ac: parseIntSafe(pick('AC', 'ac', 'armorclass', 'armor_class'), null),
    initiative: parseIntSafe(pick('Initiative', 'initiative', 'init'), null),
    speed: parseIntSafe(pick('Speed', 'speed'), null),
    hitDice: pick('HDTotal', 'HD', 'hitdice', 'hit_dice'),
    passivePerception: parseIntSafe(pick('Passive', 'passiveperception', 'passive_perception'), null),
    abilities: {},
    savingThrows: {},
    skills: {},
    attacks: [],
    proficiencies: { armor: [], weapons: [], tools: [], languages: [] },
    equipment: [],
    currency: {
      cp: parseIntSafe(pick('CP', 'cp'), 0),
      sp: parseIntSafe(pick('SP', 'sp'), 0),
      ep: parseIntSafe(pick('EP', 'ep'), 0),
      gp: parseIntSafe(pick('GP', 'gp'), 0),
      pp: parseIntSafe(pick('PP', 'pp'), 0),
    },
    features: [],
    personalityTraits: pick('PersonalityTraits', 'personality_traits', 'personality'),
    ideals: pick('Ideals', 'ideals'),
    bonds: pick('Bonds', 'bonds'),
    flaws: pick('Flaws', 'flaws'),
    appearance: {
      age: pick('Age', 'age'),
      height: pick('Height', 'height'),
      weight: pick('Weight', 'weight'),
      eyes: pick('Eyes', 'eyes'),
      skin: pick('Skin', 'skin'),
      hair: pick('Hair', 'hair'),
      description: pick('Appearance', 'appearance'),
    },
    backstory: pick('Backstory', 'backstory', 'history'),
    allies: pick('Allies', 'allies', 'FactionName', 'organizations'),
    treasure: pick('Treasure', 'treasure'),
    spellcasting: {
      className: pick('Spellcasting Class 2', 'SpellcastingClass', 'spellcasting_class'),
      ability: pick('SpellcastingAbility 2', 'SpellcastingAbility', 'spellcasting_ability'),
      saveDC: parseIntSafe(pick('SpellSaveDC 2', 'SpellSaveDC', 'spell_save_dc'), null),
      attackBonus: parseIntSafe(pick('SpellAtkBonus 2', 'SpellAtkBonus', 'spell_attack_bonus'), null),
      slots: Array(9).fill(0),
      cantrips: [],
      spells: [],
    },
  };

  // Class & Level
  const cl = pick('ClassLevel', 'class_level', 'classlevel');
  if (cl) {
    const parsed = parseClassAndLevel(cl);
    raw.className = parsed.className;
    raw.level = parsed.level || 1;
    raw.subclass = parsed.subclass;
  } else {
    raw.className = normalizeClassName(pick('Class', 'class', 'job'));
    raw.level = parseIntSafe(pick('Level', 'level'), 1);
    raw.subclass = pick('Subclass', 'subclass');
  }

  // HP
  const hpMax = parseIntSafe(pick('HPMax', 'hp_max', 'maxhp', 'max_hp'), null);
  const hpCur = parseIntSafe(pick('HPCurrent', 'hp_current', 'currenthp', 'hp'), null);
  const hpTemp = parseIntSafe(pick('HPTemp', 'hp_temp', 'temphp'), 0);
  raw.hp = {
    max: hpMax ?? hpCur ?? 10,
    current: hpCur ?? hpMax ?? 10,
    temp: hpTemp || 0,
  };

  // Abilities
  const wotcAbilKeys = {
    str: ['STR', 'Strength', 'str_score'],
    dex: ['DEX', 'Dexterity', 'dex_score'],
    con: ['CON', 'Constitution', 'con_score'],
    int: ['INT', 'Intelligence', 'int_score'],
    wis: ['WIS', 'Wisdom', 'wis_score'],
    cha: ['CHA', 'Charisma', 'cha_score'],
  };
  for (const ab of ABILITY_ORDER) {
    const val = parseIntSafe(pick(...wotcAbilKeys[ab]), null);
    if (val !== null) raw.abilities[ab] = val;
  }

  // Saving Throws (WotC: "ST Strength", etc.)
  const stMap = {
    str: ['ST Strength', 'SaveStr', 'st_str', 'Check Box 11'],
    dex: ['ST Dexterity', 'SaveDex', 'st_dex', 'Check Box 18'],
    con: ['ST Constitution', 'SaveCon', 'st_con', 'Check Box 19'],
    int: ['ST Intelligence', 'SaveInt', 'st_int', 'Check Box 20'],
    wis: ['ST Wisdom', 'SaveWis', 'st_wis', 'Check Box 21'],
    cha: ['ST Charisma', 'SaveCha', 'st_cha', 'Check Box 22'],
  };
  for (const ab of ABILITY_ORDER) {
    const v = parseIntSafe(pick(...stMap[ab].slice(0, 3)), null);
    const cb = isChecked(pick(stMap[ab][3]));
    if (v !== null || cb) {
      raw.savingThrows[ab] = { value: v, proficient: cb || undefined };
    }
  }

  // Skills
  for (const sk of SKILL_DEFS) {
    const v = parseIntSafe(pick(sk.labelEn, sk.key, ...sk.aliases), null);
    if (v !== null) {
      raw.skills[sk.key] = { value: v };
    }
  }

  // Attacks (WotC: Wpn Name / Wpn1 AtkBonus / Wpn1 Damage, Wpn Name 2 / Wpn2 ...)
  for (let i = 1; i <= 6; i++) {
    const nm = pick(i === 1 ? 'Wpn Name' : `Wpn Name ${i}`, `Wpn${i} Name`, `Weapon${i}`, `Attack${i}Name`);
    const atk = pick(`Wpn${i} AtkBonus`, `Attack${i}Bonus`, `Wpn${i}Atk`);
    const dmg = pick(`Wpn${i} Damage`, `Attack${i}Damage`, `Wpn${i}Dmg`);
    if (nm) {
      raw.attacks.push(parseAttackParts(nm, atk, dmg));
    }
  }
  const atkBlock = pick('AttacksSpellcasting', 'attacks_spellcasting', 'attacks');
  if (atkBlock) {
    const extra = parseAttacksFromText(atkBlock);
    for (const a of extra) {
      if (!raw.attacks.some((x) => x.name.toLowerCase() === a.name.toLowerCase())) {
        raw.attacks.push(a);
      }
    }
  }

  // Proficiencies & Languages block
  const profBlock = pick('ProficienciesLang', 'proficiencies_languages', 'proficiencies');
  if (profBlock) {
    parseProficienciesBlock(profBlock, raw.proficiencies);
  }
  const langDirect = pick('Languages', 'languages');
  if (langDirect) raw.proficiencies.languages = uniqueStrings([...raw.proficiencies.languages, ...splitList(langDirect)]);
  const toolDirect = pick('Tools', 'tools');
  if (toolDirect) raw.proficiencies.tools = uniqueStrings([...raw.proficiencies.tools, ...splitList(toolDirect)]);
  const wpnDirect = pick('Weapons', 'weapons');
  if (wpnDirect) raw.proficiencies.weapons = uniqueStrings([...raw.proficiencies.weapons, ...splitList(wpnDirect)]);
  const armDirect = pick('Armor', 'armor');
  if (armDirect) raw.proficiencies.armor = uniqueStrings([...raw.proficiencies.armor, ...splitList(armDirect)]);

  // Equipment
  const eqBlock = pick('Equipment', 'equipment', 'inventory', 'items');
  if (eqBlock) raw.equipment = splitList(eqBlock);

  // Features and Traits
  const featBlock = pick('Features and Traits', 'Feat+Traits', 'features_traits', 'features');
  if (featBlock) {
    raw.features = uniqueStrings(
      featBlock
        .split(/\n+/)
        .map((l) => l.replace(/^[-•*]\s*/, '').trim())
        .filter(Boolean)
    );
  }

  // Spell slots (WotC: SlotsTotal 19..27)
  for (let i = 0; i < 9; i++) {
    const slotVal = parseIntSafe(pick(`SlotsTotal ${19 + i}`, `SpellSlots${i + 1}`, `slot${i + 1}`), null);
    if (slotVal !== null) raw.spellcasting.slots[i] = clamp(slotVal, 0, 99);
  }

  // Collect spells listed in "Spells 1014..10112"
  for (const [k, v] of Object.entries(rawFields)) {
    if (/^spells?\s*\d+$/i.test(k.trim()) && v.trim()) {
      raw.spellcasting.spells.push(v.trim());
    }
  }
  const spellsField = pick('Spells', 'spells');
  if (spellsField) raw.spellcasting.spells = uniqueStrings([...raw.spellcasting.spells, ...splitList(spellsField)]);

  // Death saves checkboxes
  const dsSucc = [12, 13, 14].filter((n) => isChecked(pick(`Check Box ${n}`))).length;
  const dsFail = [15, 16, 17].filter((n) => isChecked(pick(`Check Box ${n}`))).length;
  raw.deathSaves = { successes: dsSucc, failures: dsFail };

  const filledCount = Object.values(rawFields).filter((v) => String(v).trim() !== '').length;
  if (filledCount === 0) warnings.push('PDF AcroForm contained no populated field values.');

  return raw;
}

// =============================================================================
// Text Heuristic Parser (English + Persian, WotC text, OCR/messy text)
// =============================================================================

function parseAttackParts(name, atkStr, dmgStr) {
  const atkBonus = parseIntSafe(atkStr, 0) ?? 0;
  let damage = '';
  let type = '';
  let notes = '';
  let s = toAsciiDigits(cleanStr(dmgStr, 200));

  // Extract parenthetical notes like "(2H)" or "(versatile 1d10)"
  const parenMatch = /\(([^)]+)\)/.exec(s);
  if (parenMatch) {
    notes = parenMatch[1].trim();
    s = s.replace(parenMatch[0], ' ').trim();
  }
  const dmgMatch = /(\d+d\d+(?:\s*[+-]\s*\d+)?|\d+)\s*(.*)/i.exec(s);
  if (dmgMatch) {
    damage = dmgMatch[1].replace(/\s+/g, '');
    type = dmgMatch[2].replace(/^[/,\s]+/, '').trim();
  } else {
    damage = s;
  }

  return {
    name: cleanStr(name, 80),
    atkBonus,
    damage: cleanStr(damage, 40),
    type: cleanStr(type, 40),
    notes: cleanStr(notes, 120),
  };
}

function parseAttacksFromText(block) {
  const attacks = [];
  const text = repairOcrDigits(cleanStr(block, 4000));
  if (!text) return attacks;

  // Split on newlines, semicolons, or bullets
  const lines = text.split(/[\n;•·]+/).map((l) => l.trim()).filter(Boolean);
  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    // Strip leading labels
    const cleaned = line.replace(/^(?:attacks?|weapons?|حملات|سلاح‌ها)\s*[:：]\s*/i, '').trim();
    // 3-line PDF cell triplet: Name \n +5 \n 1d8+3 bludgeon (2H)
    if (
      idx + 2 < lines.length &&
      /^[A-Za-z\u0600-\u06ff][A-Za-z0-9\u0600-\u06ff'’\-/ ]{1,30}$/.test(cleaned) &&
      !isAnchorNoiseLine(cleaned) &&
      /^[+-]\s*\d{1,2}$/.test(lines[idx + 1]) &&
      /^\d+d\d+/i.test(lines[idx + 2])
    ) {
      attacks.push(parseAttackParts(cleaned, lines[idx + 1].replace(/\s+/g, ''), lines[idx + 2]));
      idx += 2;
      continue;
    }
    // Pattern: Name +5 1d8+3 bludgeon (2H)
    const m = /^([A-Za-z\u0600-\u06ff][A-Za-z0-9\u0600-\u06ff'’\-/ ]{1,36}?)\s+([+-]\s*\d+)\s+(\d+d\d+(?:\s*[+-]\s*\d+)?)\s*(.*)$/.exec(cleaned);
    if (m) {
      attacks.push(parseAttackParts(m[1].trim(), m[2].replace(/\s+/g, ''), `${m[3]} ${m[4]}`));
      continue;
    }
    // Pattern with commas/pipes: Quarterstaff, +5, 1d8+3 bludgeoning
    const m2 = /^([A-Za-z\u0600-\u06ff][A-Za-z0-9\u0600-\u06ff'’\-/ ]{1,36}?)[,|]\s*([+-]?\s*\d+)[,|]\s*(\d+d\d+(?:\s*[+-]\s*\d+)?.*?)$/.exec(cleaned);
    if (m2) {
      attacks.push(parseAttackParts(m2[1].trim(), m2[2].replace(/\s+/g, ''), m2[3].trim()));
      continue;
    }
    // OCR pattern when atkBonus column was dropped: "Quarterstaff 1d8+3 bludgeon (2H)"
    const m3 = /^([A-Za-z\u0600-\u06ff][A-Za-z0-9\u0600-\u06ff'’\-/ ]{1,32}?)\s+(\d+d\d+(?:\s*[+-]\s*\d+)?)\s+([A-Za-z\u0600-\u06ff].*)$/.exec(cleaned);
    if (m3 && !/^(?:hp|hd|hit|ac|level|xp|speed|age|height|weight|dc|page)$/i.test(m3[1].trim())) {
      attacks.push(parseAttackParts(m3[1].trim(), '', `${m3[2]} ${m3[3]}`));
    }
  }
  return attacks;
}

function parseProficienciesBlock(block, out) {
  const text = cleanStr(block, 3000);
  if (!text) return;
  const rawLines = text.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  let activeKey = null;
  for (const line of rawLines) {
    let m;
    if ((m = /^(?:languages?|زبان(?:‌ها)?)\s*[:：]\s*(.+)$/i.exec(line))) {
      out.languages = uniqueStrings([...out.languages, ...splitList(m[1])]);
      activeKey = /[,،]\s*$/.test(line) ? 'languages' : null;
    } else if ((m = /^(?:tools?|ابزار(?:ها)?)\s*[:：]\s*(.+)$/i.exec(line))) {
      out.tools = uniqueStrings([...out.tools, ...splitList(m[1])]);
      activeKey = /[,،]\s*$/.test(line) ? 'tools' : null;
    } else if ((m = /^(?:weapons?|سلاح(?:‌ها)?)\s*[:：]\s*(.+)$/i.exec(line))) {
      out.weapons = uniqueStrings([...out.weapons, ...splitList(m[1])]);
      activeKey = /[,،]\s*$/.test(line) ? 'weapons' : null;
    } else if ((m = /^(?:armor|armour|زره(?:‌ها)?)\s*[:：]\s*(.+)$/i.exec(line))) {
      const val = m[1].trim();
      if (!/\bAC\s*\d/i.test(val)) {
        out.armor = uniqueStrings([...out.armor, ...splitList(val)]);
        activeKey = /[,،]\s*$/.test(line) ? 'armor' : null;
      } else {
        activeKey = null;
      }
    } else if (/^(?:saving\s+throws|skills|attacks|equipment|features|personality|ideals|bonds|flaws|age|height|weight)\s*[:：]/i.test(line)) {
      activeKey = null;
    } else if (activeKey && line.length <= 50 && !/[=.;]|\d+d\d+/i.test(line)) {
      // Continuation line of a wrapped list (e.g. "shortswords", "calligrapher's supplies", "Celestial")
      out[activeKey] = uniqueStrings([...out[activeKey], ...splitList(line)]);
      if (!/[,،]\s*$/.test(line)) activeKey = null;
    } else {
      activeKey = null;
    }
  }
}

function matchLabeledValue(text, labels) {
  const joined = labels.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const re = new RegExp(`(?:^|[\\n|;])[ \\t]*(?:${joined})[ \\t]*[:：][ \\t]*([^\\n|;]+)`, 'im');
  const m = re.exec(text);
  return m ? m[1].trim() : '';
}

function parseTextHeuristic(inputText, warnings = []) {
  const orig = cleanStr(inputText, 60000);
  const text = toAsciiDigits(orig);
  const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);

  const raw = {
    name: '',
    playerName: '',
    race: '',
    className: '',
    level: null,
    subclass: '',
    background: '',
    alignment: '',
    xp: 0,
    inspiration: false,
    proficiencyBonus: null,
    ac: null,
    initiative: null,
    speed: null,
    hp: { current: null, max: null, temp: 0 },
    hitDice: '',
    deathSaves: { successes: 0, failures: 0 },
    passivePerception: null,
    abilities: {},
    savingThrows: {},
    skills: {},
    attacks: [],
    proficiencies: { armor: [], weapons: [], tools: [], languages: [] },
    equipment: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    features: [],
    personalityTraits: '',
    ideals: '',
    bonds: '',
    flaws: '',
    appearance: { age: '', height: '', weight: '', eyes: '', skin: '', hair: '', description: '' },
    backstory: '',
    allies: '',
    treasure: '',
    spellcasting: { className: '', ability: '', saveDC: null, attackBonus: null, slots: Array(9).fill(0), cantrips: [], spells: [] },
    notes: '',
  };

  if (!text) {
    warnings.push('No readable text found.');
    return raw;
  }

  // --- Identity ---
  raw.name = matchLabeledValue(text, ['character name', 'char name', 'name', 'نام شخصیت', 'نام']);
  if (!raw.name && lines.length) {
    const first = lines[0];
    if (
      first.length >= 2 &&
      first.length <= 60 &&
      !/^(?:d&d|dungeons|character sheet|player name|class|race|str|dex|hp|ac|ability|برگه|quarterstaff|unarmed|claws?|darts?|longsword|shortsword|greatsword|greataxe|dagger|rapier|scimitar|handaxe|mace|spear|staff|bow|longbow|shortbow|crossbow|club|sling|attacks?|saving\s+throws?|skills?|weapons?|armor|tools?|languages?|equipment|features|martial\s+arts|monk|tortle|hermit)/i.test(first) &&
      !(lines[1] && /^[+-]\d{1,2}$/.test(lines[1]))
    ) {
      raw.name = first.replace(/^[#*\s]+/, '').trim();
    }
  }
  raw.playerName = matchLabeledValue(text, ['player name', 'player', 'نام بازیکن', 'بازیکن']);

  const clVal = matchLabeledValue(text, ['class & level', 'class/level', 'class and level', 'class', 'کلاس و سطح', 'کلاس']);
  if (clVal) {
    const cl = parseClassAndLevel(clVal);
    raw.className = cl.className;
    if (cl.level) raw.level = cl.level;
    if (cl.subclass) raw.subclass = cl.subclass;
  }
  if (!raw.className) {
    const classRegex = new RegExp(`\\b(${DND_CLASSES.join('|')})\\s*(?:level|lvl|lv\\.?)?\\s*(\\d{1,2})\\b`, 'i');
    const cm = classRegex.exec(text);
    if (cm) {
      raw.className = normalizeClassName(cm[1]);
      raw.level = clamp(parseInt(cm[2], 10), 1, 20);
    } else {
      for (const [fa, en] of Object.entries(DND_CLASS_FA)) {
        const fm = new RegExp(`${fa}\\s*(?:سطح)?\\s*(\\d{1,2})`).exec(text);
        if (fm) {
          raw.className = en;
          raw.level = clamp(parseInt(fm[1], 10), 1, 20);
          break;
        }
      }
    }
  }
  const levelVal = matchLabeledValue(text, ['level', 'lvl', 'سطح']);
  if (!raw.level && levelVal) {
    const lv = parseIntSafe(levelVal, null);
    if (lv !== null && lv >= 1 && lv <= 20) raw.level = lv;
  }

  raw.subclass = raw.subclass || matchLabeledValue(text, ['subclass', 'archetype', 'زیرکلاس']);
  raw.race = matchLabeledValue(text, ['race', 'species', 'ancestry', 'تبار', 'نژاد']);
  if (!raw.race) {
    // Sort longer race names first (e.g. "Half-Elf" before "Elf")
    const sortedRaces = DND_RACES.slice().sort((a, b) => b.length - a.length);
    for (const race of sortedRaces) {
      if (new RegExp(`\\b${race.replace(/-/g, '\\-')}\\b`, 'i').test(text)) {
        raw.race = race;
        break;
      }
    }
  }
  raw.background = matchLabeledValue(text, ['background', 'پیشینه']);
  raw.alignment = normalizeAlignment(matchLabeledValue(text, ['alignment', 'گرایش', 'منش']));
  if (!raw.alignment) {
    for (const [k, v] of Object.entries(ALIGNMENT_MAP)) {
      if (k.length >= 5 && new RegExp(`\\b${k.replace(/\s+/g, '\\s+')}\\b`, 'i').test(text)) {
        raw.alignment = v;
        break;
      }
    }
  }

  const xpVal = matchLabeledValue(text, ['experience points', 'experience', 'xp', 'تجربه']);
  if (xpVal) raw.xp = Math.max(0, parseIntSafe(xpVal, 0) || 0);
  else {
    const xm = /\bXP\s*[:\s]\s*([\d,]+)\b/i.exec(text);
    if (xm) raw.xp = Math.max(0, parseIntSafe(xm[1], 0) || 0);
  }

  // --- Combat Stats ---
  const acVal = matchLabeledValue(text, ['armor class', 'armour class', 'ac', 'کلاس زره', 'زره']);
  if (acVal) raw.ac = parseIntSafe(acVal, null);
  else {
    const m = /\b(?:AC|Armor Class)\s*[:=\s]?\s*(\d{1,2})\b/i.exec(text);
    if (m) raw.ac = parseInt(m[1], 10);
  }

  const initVal = matchLabeledValue(text, ['initiative', 'init', 'ابتکار عمل', 'ابتکار']);
  if (initVal) raw.initiative = parseIntSafe(initVal, null);
  else {
    const m = /\bInit(?:iative)?\s*[:=\s]?\s*([+-]?\d{1,2})\b/i.exec(text);
    if (m) raw.initiative = parseInt(m[1], 10);
  }

  const spdVal = matchLabeledValue(text, ['speed', 'سرعت']);
  if (spdVal) raw.speed = parseIntSafe(spdVal, null);
  else {
    const m = /\bSpeed\s*[:=\s]?\s*(\d{1,3})\s*(?:ft|feet|m)?\b/i.exec(text);
    if (m) raw.speed = parseInt(m[1], 10);
  }

  const profVal = matchLabeledValue(text, ['proficiency bonus', 'prof bonus', 'prof\\.?', 'بونوس مهارت', 'مهارت کلی']);
  if (profVal) raw.proficiencyBonus = parseIntSafe(profVal, null);
  else {
    const m = /\bProf(?:iciency)?(?:\s+Bonus)?\s*[:=\s]?\s*\+?\s*(\d)\b/i.exec(text);
    if (m) raw.proficiencyBonus = parseInt(m[1], 10);
  }

  if (/\binspiration\s*[:=\s]?\s*(?:yes|true|1|✓|✔|\[x\])/i.test(text)) raw.inspiration = true;

  // HP (10/10, HP: 10 / 10, Hit Points: 10 (max 10))
  const hpSlash = /\b(?:HP|Hit Points|جان)\s*[:=\s]?\s*(\d{1,4})\s*\/\s*(\d{1,4})\b/i.exec(text);
  if (hpSlash) {
    raw.hp.current = parseInt(hpSlash[1], 10);
    raw.hp.max = parseInt(hpSlash[2], 10);
  } else {
    const hpMaxStr = matchLabeledValue(text, ['hit point maximum', 'max hp', 'hp max', 'حداکثر جان']);
    const hpCurStr = matchLabeledValue(text, ['current hit points', 'current hp', 'hit points', 'hp', 'جان']);
    if (hpMaxStr) raw.hp.max = parseIntSafe(hpMaxStr, null);
    if (hpCurStr) {
      const sl = /(\d{1,4})\s*\/\s*(\d{1,4})/.exec(hpCurStr);
      if (sl) {
        raw.hp.current = parseInt(sl[1], 10);
        raw.hp.max = parseInt(sl[2], 10);
      } else {
        raw.hp.current = parseIntSafe(hpCurStr, null);
      }
    }
  }
  const hpTempStr = matchLabeledValue(text, ['temporary hit points', 'temp hp', 'جان موقت']);
  if (hpTempStr) raw.hp.temp = Math.max(0, parseIntSafe(hpTempStr, 0) || 0);

  const hdVal = matchLabeledValue(text, ['hit dice', 'hd', 'تاس جان']);
  if (hdVal) {
    const m = /(\d+d\d+)/i.exec(hdVal);
    raw.hitDice = m ? m[1].toLowerCase() : hdVal;
  } else {
    const m = /\bHit Dice\s*[:=\s]?\s*(\d+d\d+)\b/i.exec(text);
    if (m) raw.hitDice = m[1].toLowerCase();
  }

  const ppVal = matchLabeledValue(text, ['passive wisdom \\(perception\\)', 'passive perception', 'ادراک منفعل']);
  if (ppVal) raw.passivePerception = parseIntSafe(ppVal, null);
  else {
    const m = /\bPassive\s+(?:Wisdom\s*\()?Perception\)?\s*[:=\s]?\s*(\d{1,2})\b/i.exec(text);
    if (m) raw.passivePerception = parseInt(m[1], 10);
  }

  // --- Ability Scores ---
  // Try table format: "STR | DEX | CON | INT | WIS | CHA\n17 | 14 | 14 | 8 | 13 | 8"
  // Only match if header line has NO inline scores and next line has pure numbers (not AC:/HP:/Prof:).
  for (let i = 0; i < lines.length - 1; i++) {
    const hdr = lines[i];
    const nxt = lines[i + 1];
    if (
      /\bSTR\b/i.test(hdr) && /\bDEX\b/i.test(hdr) && /\bCON\b/i.test(hdr) &&
      /\bINT\b/i.test(hdr) && /\bWIS\b/i.test(hdr) && /\bCHA\b/i.test(hdr) &&
      !/\b(?:STR|DEX|CON|INT|WIS|CHA)\s*[:=]?\s*\d/i.test(hdr) &&
      !/\b(?:AC|HP|Init|Speed|Prof|XP)\b/i.test(nxt)
    ) {
      const cleanedNext = nxt.replace(/\(\s*[+-]?\d+\s*\)/g, ' ');
      const nums = cleanedNext.match(/\b(\d{1,2})\b/g);
      if (nums && nums.length === 6) {
        ABILITY_ORDER.forEach((ab, idx) => {
          const v = parseInt(nums[idx], 10);
          if (v >= 1 && v <= 30) raw.abilities[ab] = v;
        });
      }
      break;
    }
  }

  // Try inline / adjacent formats per ability
  for (const ab of ABILITY_ORDER) {
    if (raw.abilities[ab] != null) continue;
    const aliases = ABILITY_META[ab].aliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    // Inline: "STR 17 (+3)" or "Strength: 17" (NEVER match formulas like "10 + Dex + Wis = 13"!)
    const reInline = new RegExp(`(?:^|[\\n|;,])[ \\t]*(?:${aliases})(?:\\s*[:=]|\\s+)\\s*(\\d{1,2})(?!\\s*d\\d)(?:\\s*\\([+-]?\\d+\\))?`, 'im');
    const mi = reInline.exec(text);
    if (mi) {
      const v = parseInt(mi[1], 10);
      if (v >= 1 && v <= 30) {
        raw.abilities[ab] = v;
        continue;
      }
    }
    // Multi-line WotC block: "STRENGTH\n17\n+3" or "STRENGTH\n+3\n17"
    const idx = lines.findIndex((l) => new RegExp(`^(?:${aliases})$`, 'i').test(l.trim()));
    if (idx >= 0) {
      for (const offset of [1, 2]) {
        const candidate = lines[idx + offset];
        if (!candidate) continue;
        // Skip pure modifier like "+3" or "-1"
        if (/^[+-]\d+$/.test(candidate.trim())) continue;
        const nm = /^(\d{1,2})\b/.exec(candidate.trim());
        if (nm) {
          const v = parseInt(nm[1], 10);
          if (v >= 1 && v <= 30) {
            raw.abilities[ab] = v;
            break;
          }
        }
      }
    }
  }

  // --- Saving Throws ---
  const savesLine = matchLabeledValue(text, ['saving throws', 'saves', 'تاس(?:‌های)? نجات', 'نجات']);
  if (savesLine) {
    for (const ab of ABILITY_ORDER) {
      const aliases = ABILITY_META[ab].aliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      const m = new RegExp(`(?:${aliases})\\s*([+-]\\s*\\d+)`, 'i').exec(savesLine);
      if (m) {
        raw.savingThrows[ab] = { value: parseInt(m[1].replace(/\s+/g, ''), 10), proficient: true };
      } else if (new RegExp(`\\b(?:${aliases})\\b`, 'i').test(savesLine)) {
        raw.savingThrows[ab] = { proficient: true };
      }
    }
  }
  // Multi-line Saving Throws section (e.g. "Saving Throws:\nStrength +5 (proficient)\nDexterity +4 (proficient)")
  const stIdx = lines.findIndex((l) => /^(?:saving\s+throws|saves|تاس(?:‌های)?\s+نجات|نجات)\s*[:：]?$/i.test(l));
  const stPool = [];
  if (stIdx >= 0) {
    for (let i = stIdx + 1; i < Math.min(lines.length, stIdx + 8); i++) {
      const l = lines[i];
      if (/^(?:skills|attacks|weapons|armor|tools|languages|equipment|features|currency|passive|age|backstory|appearance|personality|spellcasting|مهارت|حملات|ویژگی)\b/i.test(l)) break;
      stPool.push({ line: l, inSection: true });
    }
  }
  // Also check one-per-line formats globally if not already captured
  for (const line of lines) stPool.push({ line, inSection: false });

  for (const { line, inSection } of stPool) {
    for (const ab of ABILITY_ORDER) {
      if (raw.savingThrows[ab]) continue;
      const aliases = ABILITY_META[ab].aliases.map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
      // "● +5 Strength" or "+5 STR (proficient)"
      let m = new RegExp(`^(●|•|✓|✔|\\*|\\[x\\])?\\s*([+-]\\s*\\d+)\\s+(?:${aliases})(?:\\s+save)?(?:\\s*\\((?:prof(?:icient)?|ماهر)\\))?$`, 'i').exec(line);
      if (m) {
        const hasProfMarker = Boolean(m[1]) || /\(\s*(?:prof(?:icient)?|ماهر)\s*\)/i.test(line);
        raw.savingThrows[ab] = {
          value: parseInt(m[2].replace(/\s+/g, ''), 10),
          proficient: (hasProfMarker || inSection) ? true : undefined,
        };
        continue;
      }
      // "Strength +5 (proficient)" or "STR +5"
      m = new RegExp(`^(●|•|✓|✔|\\*|\\[x\\])?\\s*(?:${aliases})(?:\\s+save)?\\s*[:=]?\\s*([+-]\\s*\\d+)(?:\\s*\\((prof(?:icient)?|ماهر)\\))?$`, 'i').exec(line);
      if (m) {
        const hasProfMarker = Boolean(m[1]) || Boolean(m[3]);
        if (inSection || hasProfMarker) {
          raw.savingThrows[ab] = {
            value: parseInt(m[2].replace(/\s+/g, ''), 10),
            proficient: hasProfMarker ? true : undefined,
          };
        }
      }
    }
  }

  // --- Skills ---
  const skillsLine = matchLabeledValue(text, ['skills', 'مهارت‌ها', 'مهارت ها']);
  const skillSearchPool = skillsLine ? [skillsLine, ...lines] : lines;
  for (const sk of SKILL_DEFS) {
    const aliasGroup = sk.aliases
      .slice()
      .sort((a, b) => b.length - a.length)
      .map((a) => a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
      .join('|');
    for (const src of skillSearchPool) {
      if (raw.skills[sk.key]) break;
      // "Athletics +5" or "Athletics: +5"
      let m = new RegExp(`(?:${aliasGroup})(?:\\s*\\([A-Za-z]{3}\\))?\\s*[:=]?\\s*([+-]\\s*\\d+)`, 'i').exec(src);
      if (m) {
        raw.skills[sk.key] = { value: parseInt(m[1].replace(/\s+/g, ''), 10) };
        break;
      }
      // "● +5 Athletics (Str)"
      m = new RegExp(`([●•✓✔]|\\[x\\])?\\s*([+-]\\s*\\d+)\\s+(?:${aliasGroup})(?:\\s*\\([A-Za-z]{3}\\))?\\b`, 'i').exec(src);
      if (m) {
        raw.skills[sk.key] = {
          value: parseInt(m[2].replace(/\s+/g, ''), 10),
          proficient: Boolean(m[1]) || undefined,
        };
        break;
      }
    }
  }

  // --- Attacks ---
  const atkSection = matchLabeledValue(text, ['attacks & spellcasting', 'attacks', 'weapons & attacks', 'حملات']);
  if (atkSection) {
    raw.attacks.push(...parseAttacksFromText(atkSection));
  }
  // Also scan all lines for attack pattern "Quarterstaff +5 1d8+3 bludgeon (2H)"
  for (const a of parseAttacksFromText(text)) {
    if (!raw.attacks.some((x) => x.name.toLowerCase() === a.name.toLowerCase())) {
      raw.attacks.push(a);
    }
  }

  // --- Currency ---
  const curLine = matchLabeledValue(text, ['currency', 'coins', 'money', 'پول', 'سکه']) || text;
  for (const coin of ['pp', 'gp', 'ep', 'sp', 'cp']) {
    const m1 = new RegExp(`\\b(\\d{1,7})\\s*${coin}\\b`, 'i').exec(curLine);
    const m2 = new RegExp(`\\b${coin}\\s*[:=]\\s*(\\d{1,7})\\b`, 'i').exec(curLine);
    if (m1) raw.currency[coin] = parseInt(m1[1], 10);
    else if (m2) raw.currency[coin] = parseInt(m2[1], 10);
  }

  // --- Proficiencies & Languages ---
  parseProficienciesBlock(text, raw.proficiencies);
  // Also catch inline "Languages: Common, Aquan, Celestial; Tools: herbalism kit"
  const inlineFields = [
    { key: 'languages', re: /\b(?:languages?|زبان(?:‌ها)?)\s*[:：]\s*([^;\n|]+)/gi },
    { key: 'tools', re: /\b(?:tools?|ابزار(?:ها)?)\s*[:：]\s*([^;\n|]+)/gi },
    { key: 'weapons', re: /\b(?:weapons?|سلاح(?:‌ها)?)\s*[:：]\s*([^;\n|]+)/gi },
    { key: 'armor', re: /\b(?:armor|armour|زره(?:‌ها)?)\s*[:：]\s*([^;\n|]+)/gi },
  ];
  for (const { key, re } of inlineFields) {
    let m;
    while ((m = re.exec(text)) !== null) {
      // Skip if looks like a weapon attack line
      if (/\d+d\d+/.test(m[1])) continue;
      raw.proficiencies[key] = uniqueStrings([...raw.proficiencies[key], ...splitList(m[1])]);
    }
  }

  // --- Equipment ---
  const eqVal = matchLabeledValue(text, ['equipment', 'inventory', 'gear', 'تجهیزات', 'وسایل']);
  if (eqVal) raw.equipment = splitList(eqVal);

  // --- Features & Traits ---
  const featVal = matchLabeledValue(text, ['features & traits', 'features and traits', 'features', 'traits', 'ویژگی‌ها', 'ویژگی ها']);
  if (featVal) {
    raw.features = uniqueStrings(
      featVal
        .split(/[,،;\n•·]+/)
        .map((x) => x.trim())
        .filter(Boolean)
    );
  }
  // Collect multi-line features section if header line exists
  const featIdx = lines.findIndex((l) => /^(?:features\s*(?:&|and)\s*traits|features|ویژگی‌ها|ویژگی ها)\s*[:：]?$/i.test(l));
  if (featIdx >= 0) {
    const featStopRe = /^(?:equipment|inventory|gear|languages|tools|weapons|armor|armour|proficiencies|currency|coins|money|passive|personality|ideals|bonds|flaws|backstory|character backstory|appearance|age|height|weight|eyes|skin|scales|hair|allies|faction|treasure|spellcasting|spells|cantrips|attacks|skills|saving throws|saves|notes|تجهیزات|زبان|ابزار|سلاح|زره|پول|سکه|داستان|سن|قد|وزن|چشم|پوست|مو|متحدان|گنج|طلسم|حملات|مهارت|نجات|یادداشت)\b/i;
    for (let i = featIdx + 1; i < Math.min(lines.length, featIdx + 25); i++) {
      const l = lines[i];
      if (featStopRe.test(l)) break;
      const cleaned = l.replace(/^[-•*]\s*/, '').trim();
      if (!cleaned) continue;
      // Split pure comma-separated lists (no ":" label prefix), keep labeled items like "Monk 1: Unarmored Defense" intact
      if (!cleaned.includes(':') && /[,،;•·]/.test(cleaned)) {
        raw.features.push(...cleaned.split(/[,،;•·]+/).map((x) => x.trim()).filter(Boolean));
      } else {
        raw.features.push(cleaned);
      }
    }
    raw.features = uniqueStrings(raw.features);
  }

  // --- Roleplay & Appearance ---
  raw.personalityTraits = matchLabeledValue(text, ['personality traits', 'personality', 'ویژگی‌های شخصیتی']);
  raw.ideals = matchLabeledValue(text, ['ideals', 'آرمان‌ها']);
  raw.bonds = matchLabeledValue(text, ['bonds', 'پیوندها']);
  raw.flaws = matchLabeledValue(text, ['flaws', 'نقاط ضعف', 'نقص‌ها']);
  raw.allies = matchLabeledValue(text, ['allies & organizations', 'allies', 'faction', 'متحدان']);
  raw.treasure = matchLabeledValue(text, ['treasure', 'گنج']);
  raw.backstory = matchLabeledValue(text, ['backstory', 'character backstory', 'پیشینه داستان', 'داستان']);

  const ageM = /\b(?:age|سن)\s*[:=]?\s*(\d{1,4})\b/i.exec(text);
  if (ageM) raw.appearance.age = ageM[1];
  const htM = /\b(?:height|قد)\s*[:=]?\s*([0-9'"\s.]+(?:ft|in|cm|m)?)\b/i.exec(text) || /\b(\d\s*ft(?:\s*\d+\s*in)?|\d'\d{1,2}"?)\b/i.exec(text);
  if (htM) raw.appearance.height = htM[1].trim();
  const wtM = /\b(?:weight|وزن)\s*[:=]?\s*(\d{1,4}\s*(?:lb|lbs|kg)?)\b/i.exec(text) || /\b(\d{2,4}\s*(?:lb|lbs|kg))\b/i.exec(text);
  if (wtM) raw.appearance.weight = wtM[1].trim();
  const eyeM = /\b(?:eyes?|چشم)\s*[:=]?\s*([A-Za-z\u0600-\u06ff\-]+)|([A-Za-z\-]+)\s+eyes\b/i.exec(text);
  if (eyeM) raw.appearance.eyes = (eyeM[1] || eyeM[2]).trim();
  const skinM = /\b(?:skin|scales|پوست|پولک)\s*[:=]?\s*([A-Za-z\u0600-\u06ff\- ]{2,25})|([A-Za-z\- ]{2,20})\s+(?:scales|skin)\b/i.exec(text);
  if (skinM) raw.appearance.skin = (skinM[1] || skinM[2]).trim();
  const hairM = /\b(?:hair|مو)\s*[:=]?\s*([A-Za-z\u0600-\u06ff\- ]{2,25})\b/i.exec(text);
  if (hairM) raw.appearance.hair = hairM[1].trim();

  // --- Spellcasting ---
  raw.spellcasting.className = matchLabeledValue(text, ['spellcasting class', 'کلاس جادوگری']);
  raw.spellcasting.ability = matchLabeledValue(text, ['spellcasting ability', 'توانایی جادو']);
  const dcVal = matchLabeledValue(text, ['spell save dc', 'dc جادو']);
  if (dcVal) raw.spellcasting.saveDC = parseIntSafe(dcVal, null);
  const sabVal = matchLabeledValue(text, ['spell attack bonus', 'spell attack', 'حمله جادویی']);
  if (sabVal) raw.spellcasting.attackBonus = parseIntSafe(sabVal, null);
  const cantVal = matchLabeledValue(text, ['cantrips', 'جادوهای پایه']);
  if (cantVal) raw.spellcasting.cantrips = splitList(cantVal);
  const spVal = matchLabeledValue(text, ['spells', 'طلسم‌ها', 'جادوها']);
  if (spVal) raw.spellcasting.spells = splitList(spVal);

  // Spell slots like "1st: 4, 2nd: 3"
  const slotSection = matchLabeledValue(text, ['spell slots', 'جایگاه جادو']) || '';
  if (slotSection) {
    for (let i = 1; i <= 9; i++) {
      const m = new RegExp(`\\b${i}(?:st|nd|rd|th)?\\s*[:=]\\s*(\\d{1,2})\\b`, 'i').exec(slotSection);
      if (m) raw.spellcasting.slots[i - 1] = clamp(parseInt(m[1], 10), 0, 99);
    }
  }

  return raw;
}

// =============================================================================
// JSON / D&D Beyond JSON / Dej Piece JSON Parser
// =============================================================================

function parseJsonCharacter(obj, warnings = []) {
  if (!obj || typeof obj !== 'object') {
    warnings.push('Invalid JSON payload.');
    return { source: 'json', raw: {} };
  }

  // Case 1: D&D Beyond API character export ({ data: { stats, classes, ... } } or direct)
  const ddb = obj.data && obj.data.stats && Array.isArray(obj.data.classes) ? obj.data
    : obj.stats && Array.isArray(obj.classes) && Array.isArray(obj.stats) ? obj
    : null;
  if (ddb) {
    const abMap = { 1: 'str', 2: 'dex', 3: 'con', 4: 'int', 5: 'wis', 6: 'cha' };
    const abilities = { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 };
    for (const s of ddb.stats || []) {
      const k = abMap[s.id];
      if (k && typeof s.value === 'number') abilities[k] = s.value;
    }
    for (const s of ddb.bonusStats || []) {
      const k = abMap[s.id];
      if (k && typeof s.value === 'number') abilities[k] += s.value;
    }
    for (const s of ddb.overrideStats || []) {
      const k = abMap[s.id];
      if (k && typeof s.value === 'number') abilities[k] = s.value;
    }

    const classes = ddb.classes || [];
    const totalLevel = classes.reduce((sum, c) => sum + (c.level || 0), 0) || 1;
    const primary = classes[0];
    const className = primary?.definition?.name || '';
    const subclass = primary?.subclassDefinition?.name || '';

    const conMod = calcMod(abilities.con);
    const baseHp = ddb.overrideHitPoints ?? ((ddb.baseHitPoints || 0) + (ddb.bonusHitPoints || 0) + conMod * totalLevel);
    const curHp = Math.max(0, baseHp - (ddb.removedHitPoints || 0));

    const modsAll = Object.values(ddb.modifiers || {}).flat();
    const languages = uniqueStrings(
      modsAll.filter((m) => m.type === 'language').map((m) => m.friendlySubtypeName || m.subType)
    );
    const profWeapons = uniqueStrings(
      modsAll.filter((m) => m.type === 'proficiency' && /weapon/i.test(m.subType || '')).map((m) => m.friendlySubtypeName)
    );
    const profArmor = uniqueStrings(
      modsAll.filter((m) => m.type === 'proficiency' && /armor|shield/i.test(m.subType || '')).map((m) => m.friendlySubtypeName)
    );
    const profTools = uniqueStrings(
      modsAll.filter((m) => m.type === 'proficiency' && /(kit|tool|supplies|instrument)/i.test(m.subType || '')).map((m) => m.friendlySubtypeName)
    );

    const savingThrows = {};
    for (const m of modsAll) {
      if (m.type === 'proficiency' && /-saving-throws$/.test(m.subType || '')) {
        const ab = m.subType.slice(0, 3);
        if (ABILITY_ORDER.includes(ab)) savingThrows[ab] = { proficient: true };
      }
    }

    const skills = {};
    for (const m of modsAll) {
      if (m.type === 'proficiency' || m.type === 'expertise') {
        const st = normKey(m.subType || '');
        const def = SKILL_DEFS.find((s) => normKey(s.key) === st || normKey(s.labelEn) === st);
        if (def) {
          skills[def.key] = {
            ...(skills[def.key] || {}),
            proficient: true,
            expertise: m.type === 'expertise' ? true : (skills[def.key]?.expertise || false),
          };
        }
      }
    }

    const equipment = uniqueStrings((ddb.inventory || []).map((it) => {
      const nm = it.definition?.name || '';
      return it.quantity > 1 ? `${nm} (x${it.quantity})` : nm;
    }));

    const features = uniqueStrings([
      ...(ddb.race?.racialTraits || []).map((t) => t.definition?.name),
      ...classes.flatMap((c) => (c.classFeatures || []).map((f) => f.definition?.name)),
    ]);

    const spells = uniqueStrings([
      ...(ddb.classSpells || []).flatMap((cs) => (cs.spells || []).map((s) => s.definition?.name)),
      ...Object.values(ddb.spells || {}).flat().map((s) => s.definition?.name),
    ]);

    const speed = ddb.race?.weightSpeeds?.normal?.walk || 30;
    const hitDie = primary?.definition?.hitDice ? `${totalLevel}d${primary.definition.hitDice}` : '';

    return {
      source: 'dndbeyond-json',
      raw: {
        name: ddb.name || '',
        race: ddb.race?.fullName || ddb.race?.baseName || '',
        className,
        subclass,
        level: totalLevel,
        background: ddb.background?.definition?.name || '',
        alignment: DDB_ALIGNMENTS[ddb.alignmentId] || '',
        xp: ddb.currentXp || 0,
        inspiration: Boolean(ddb.inspiration),
        speed,
        hp: { current: curHp, max: Math.max(1, baseHp), temp: ddb.temporaryHitPoints || 0 },
        hitDice: hitDie,
        abilities,
        savingThrows,
        skills,
        proficiencies: { armor: profArmor, weapons: profWeapons, tools: profTools, languages },
        equipment,
        currency: {
          cp: ddb.currencies?.cp || 0,
          sp: ddb.currencies?.sp || 0,
          ep: ddb.currencies?.ep || 0,
          gp: ddb.currencies?.gp || 0,
          pp: ddb.currencies?.pp || 0,
        },
        features,
        personalityTraits: ddb.traits?.personalityTraits || '',
        ideals: ddb.traits?.ideals || '',
        bonds: ddb.traits?.bonds || '',
        flaws: ddb.traits?.flaws || '',
        appearance: {
          age: ddb.age ? String(ddb.age) : '',
          height: ddb.height || '',
          weight: ddb.weight ? String(ddb.weight) : '',
          eyes: ddb.eyes || '',
          skin: ddb.skin || '',
          hair: ddb.hair || '',
          description: ddb.notes?.otherNotes || '',
        },
        backstory: ddb.notes?.backstory || '',
        allies: ddb.notes?.allies || '',
        spellcasting: { spells },
      },
    };
  }

  // Case 2: دژ piece JSON ({ name, hp, max, dnd: { scores, saves, skills, ... } })
  if (obj.dnd && typeof obj.dnd === 'object') {
    const d = obj.dnd;
    const abilities = {};
    if (Array.isArray(d.scores)) {
      ABILITY_ORDER.forEach((ab, i) => {
        if (d.scores[i] != null) abilities[ab] = Number(d.scores[i]);
      });
    }
    const savingThrows = {};
    if (Array.isArray(d.saves)) {
      ABILITY_ORDER.forEach((ab, i) => {
        if (d.saves[i]) savingThrows[ab] = { proficient: true };
      });
    }
    const skills = {};
    if (Array.isArray(d.skills)) {
      SKILL_DEFS.forEach((sk, i) => {
        const lvl = Number(d.skills[i]) || 0;
        if (lvl > 0) skills[sk.key] = { proficient: true, expertise: lvl >= 2 };
      });
    }
    return {
      source: 'json',
      raw: {
        name: obj.name || '',
        className: d.job || d.className || '',
        race: d.race || '',
        level: d.level || 1,
        xp: d.xp || 0,
        ac: d.ac ?? null,
        speed: d.speed ?? 30,
        hp: { current: obj.hp ?? obj.max ?? 10, max: obj.max ?? obj.hp ?? 10, temp: 0 },
        abilities,
        savingThrows,
        skills,
        spellcasting: {
          ability: ABILITY_ORDER[d.casting] || '',
          slots: Array.isArray(d.slots) ? d.slots.slice(0, 9) : Array(9).fill(0),
          spells: splitList(d.spells || ''),
        },
        equipment: splitList(d.items || ''),
        notes: obj.sheet || '',
      },
    };
  }

  // Case 3: Normalized or flat JSON object
  const src = obj.character && typeof obj.character === 'object' ? obj.character : obj;
  const abilities = {};
  if (src.abilities && typeof src.abilities === 'object') {
    for (const ab of ABILITY_ORDER) {
      if (src.abilities[ab] != null) abilities[ab] = parseIntSafe(src.abilities[ab], 10);
      else if (src.abilities[ab.toUpperCase()] != null) abilities[ab] = parseIntSafe(src.abilities[ab.toUpperCase()], 10);
    }
  } else {
    for (const ab of ABILITY_ORDER) {
      const v = src[ab] ?? src[ab.toUpperCase()] ?? src[ABILITY_META[ab].labelEn.toLowerCase()];
      if (v != null) abilities[ab] = parseIntSafe(v, 10);
    }
  }

  return {
    source: 'json',
    raw: {
      ...src,
      className: src.className || src.class || src.job || '',
      abilities: Object.keys(abilities).length ? abilities : src.abilities,
      hp: typeof src.hp === 'number'
        ? { current: src.hp, max: src.maxHp ?? src.max ?? src.hp, temp: src.tempHp || 0 }
        : src.hp,
      ac: src.ac ?? src.armorClass ?? null,
    },
  };
}

// =============================================================================
// Normalization, Validation & Cross-Checking
// =============================================================================

function normalizeCharacter(rawInput = {}, warnings = []) {
  const raw = rawInput && typeof rawInput === 'object' ? rawInput : {};
  const level = clamp(parseIntSafe(raw.level, 1) || 1, 1, 20);
  const expectedProf = calcProfByLevel(level);
  let proficiencyBonus = parseIntSafe(raw.proficiencyBonus, null);
  if (proficiencyBonus === null || proficiencyBonus < 1 || proficiencyBonus > 10) {
    proficiencyBonus = expectedProf;
  } else if (proficiencyBonus !== expectedProf) {
    warnings.push(`Proficiency bonus (+${proficiencyBonus}) differs from standard level ${level} value (+${expectedProf}).`);
  }

  // Abilities & modifiers
  const abilities = {};
  const abilityModifiers = {};
  const rawAb = raw.abilities || {};
  for (const ab of ABILITY_ORDER) {
    const val = parseIntSafe(rawAb[ab] ?? rawAb[ab.toUpperCase()], null);
    if (val === null) {
      abilities[ab] = 10;
    } else {
      abilities[ab] = clamp(val, 1, 30);
    }
    abilityModifiers[ab] = calcMod(abilities[ab]);
  }

  // Saving throws
  const savingThrows = {};
  const rawSaves = raw.savingThrows || {};
  for (const ab of ABILITY_ORDER) {
    const entry = rawSaves[ab] ?? rawSaves[ab.toUpperCase()];
    const base = abilityModifiers[ab];
    if (entry && typeof entry === 'object') {
      const val = parseIntSafe(entry.value, null);
      const expertise = Boolean(entry.expertise);
      let proficient = Boolean(entry.proficient);
      if (val !== null && entry.proficient === undefined) {
        if (val >= base + proficiencyBonus) proficient = true;
      }
      const computed = base + (expertise ? proficiencyBonus * 2 : proficient ? proficiencyBonus : 0);
      if (val !== null && val !== computed) {
        warnings.push(`Saving throw ${ab.toUpperCase()} value (${formatSigned(val)}) differs from computed (${formatSigned(computed)}).`);
      }
      savingThrows[ab] = { value: val ?? computed, proficient, expertise };
    } else if (typeof entry === 'boolean' && entry) {
      savingThrows[ab] = { value: base + proficiencyBonus, proficient: true, expertise: false };
    } else {
      savingThrows[ab] = { value: base, proficient: false, expertise: false };
    }
  }

  // Skills (all 18)
  const skills = {};
  const rawSkills = raw.skills || {};
  for (const sk of SKILL_DEFS) {
    const entry = rawSkills[sk.key] ?? rawSkills[sk.labelEn] ?? rawSkills[sk.labelEn.toLowerCase()];
    const base = abilityModifiers[sk.ability];
    if (entry && typeof entry === 'object') {
      const val = parseIntSafe(entry.value, null);
      let proficient = Boolean(entry.proficient);
      let expertise = Boolean(entry.expertise);
      if (val !== null) {
        if (val === base + proficiencyBonus * 2) {
          proficient = true;
          expertise = true;
        } else if (val === base + proficiencyBonus) {
          proficient = true;
        } else if (entry.proficient === undefined && val > base) {
          proficient = true;
        }
      }
      const computed = base + (expertise ? proficiencyBonus * 2 : proficient ? proficiencyBonus : 0);
      skills[sk.key] = {
        value: val ?? computed,
        proficient,
        expertise,
        ability: sk.ability,
      };
    } else if (typeof entry === 'number') {
      const proficient = entry >= 1;
      const expertise = entry >= 2;
      skills[sk.key] = {
        value: base + (expertise ? proficiencyBonus * 2 : proficient ? proficiencyBonus : 0),
        proficient,
        expertise,
        ability: sk.ability,
      };
    } else {
      skills[sk.key] = {
        value: base,
        proficient: false,
        expertise: false,
        ability: sk.ability,
      };
    }
  }

  // HP
  const hpObj = raw.hp && typeof raw.hp === 'object' ? raw.hp : {};
  let maxHp = parseIntSafe(hpObj.max, null);
  let curHp = parseIntSafe(hpObj.current, null);
  if (maxHp === null && curHp !== null) maxHp = curHp;
  if (curHp === null && maxHp !== null) curHp = maxHp;
  maxHp = clamp(maxHp ?? 10, 1, 9999);
  curHp = clamp(curHp ?? maxHp, 0, 9999);
  const tempHp = clamp(parseIntSafe(hpObj.temp, 0) || 0, 0, 9999);

  // AC, Initiative, Speed, Passive Perception
  const acRaw = parseIntSafe(raw.ac, null);
  const ac = clamp(acRaw ?? (10 + abilityModifiers.dex), 0, 99);
  const initRaw = parseIntSafe(raw.initiative, null);
  const initiative = initRaw !== null ? clamp(initRaw, -20, 50) : abilityModifiers.dex;
  const speedRaw = parseIntSafe(raw.speed, null);
  const speed = clamp(speedRaw ?? 30, 0, 999);
  const computedPP = 10 + skills.perception.value;
  const ppRaw = parseIntSafe(raw.passivePerception, null);
  const passivePerception = ppRaw !== null ? clamp(ppRaw, 1, 99) : computedPP;
  if (ppRaw !== null && ppRaw !== computedPP) {
    warnings.push(`Passive Perception (${ppRaw}) differs from computed 10 + Perception (${computedPP}).`);
  }

  // Attacks
  const attacks = [];
  if (Array.isArray(raw.attacks)) {
    for (const a of raw.attacks) {
      if (!a || !a.name) continue;
      attacks.push({
        name: cleanStr(a.name, 80),
        atkBonus: parseIntSafe(a.atkBonus, 0) ?? 0,
        damage: cleanStr(a.damage, 40),
        type: cleanStr(a.type, 40),
        notes: cleanStr(a.notes, 160),
      });
    }
  }

  // Currency
  const rc = raw.currency || {};
  const currency = {
    cp: Math.max(0, parseIntSafe(rc.cp, 0) || 0),
    sp: Math.max(0, parseIntSafe(rc.sp, 0) || 0),
    ep: Math.max(0, parseIntSafe(rc.ep, 0) || 0),
    gp: Math.max(0, parseIntSafe(rc.gp, 0) || 0),
    pp: Math.max(0, parseIntSafe(rc.pp, 0) || 0),
  };

  // Proficiencies
  const rp = raw.proficiencies || {};
  const proficiencies = {
    armor: splitList(rp.armor || []).filter(
      (x) => !/\bAC\s*\d|\bno\s+armor\b|\bspeed\b|\bclaw\b|\bft\.?\b/i.test(x),
    ),
    weapons: splitList(rp.weapons || []),
    tools: splitList(rp.tools || []),
    languages: splitList(rp.languages || []),
  };

  // Spellcasting
  const rs = raw.spellcasting || {};
  const slots = Array.from({ length: 9 }, (_, i) => clamp(parseIntSafe(rs.slots?.[i], 0) || 0, 0, 99));
  let spellAbility = cleanStr(rs.ability, 20).toLowerCase().slice(0, 3);
  if (!ABILITY_ORDER.includes(spellAbility)) spellAbility = '';
  const spellcasting = {
    className: cleanStr(rs.className, 60),
    ability: spellAbility,
    saveDC: parseIntSafe(rs.saveDC, null),
    attackBonus: parseIntSafe(rs.attackBonus, null),
    slots,
    cantrips: splitList(rs.cantrips || []),
    spells: splitList(rs.spells || []),
  };

  // Appearance
  const ra = raw.appearance || {};
  const appearance = {
    age: cleanStr(ra.age, 40),
    height: cleanStr(ra.height, 40),
    weight: cleanStr(ra.weight, 40),
    eyes: cleanStr(ra.eyes, 40),
    skin: cleanStr(ra.skin, 60),
    hair: cleanStr(ra.hair, 60),
    description: cleanStr(ra.description, 1000),
  };

  return {
    name: cleanStr(raw.name, 80),
    playerName: cleanStr(raw.playerName, 60),
    race: cleanStr(raw.race, 60),
    className: normalizeClassName(raw.className),
    level,
    subclass: cleanStr(raw.subclass, 60),
    background: cleanStr(raw.background, 60),
    alignment: normalizeAlignment(raw.alignment),
    xp: Math.max(0, parseIntSafe(raw.xp, 0) || 0),
    inspiration: Boolean(raw.inspiration),
    proficiencyBonus,
    ac,
    initiative,
    speed,
    hp: { current: curHp, max: maxHp, temp: tempHp },
    hitDice: cleanStr(raw.hitDice, 20),
    deathSaves: {
      successes: clamp(parseIntSafe(raw.deathSaves?.successes, 0) || 0, 0, 3),
      failures: clamp(parseIntSafe(raw.deathSaves?.failures, 0) || 0, 0, 3),
    },
    passivePerception,
    abilities,
    abilityModifiers,
    savingThrows,
    skills,
    attacks,
    proficiencies,
    equipment: splitList(raw.equipment || []),
    currency,
    features: uniqueStrings(Array.isArray(raw.features) ? raw.features : splitList(raw.features || '')),
    personalityTraits: cleanStr(raw.personalityTraits, 1000),
    ideals: cleanStr(raw.ideals, 1000),
    bonds: cleanStr(raw.bonds, 1000),
    flaws: cleanStr(raw.flaws, 1000),
    appearance,
    backstory: cleanStr(raw.backstory, 3000),
    allies: cleanStr(raw.allies, 1000),
    treasure: cleanStr(raw.treasure, 1000),
    spellcasting,
    notes: cleanStr(raw.notes, 2000),
  };
}

function evaluateCompleteness(character) {
  const missingFields = [];
  let score = 0;
  let total = 0;

  const check = (cond, field, weight = 1) => {
    total += weight;
    if (cond) score += weight;
    else missingFields.push(field);
  };

  const nonDefaultAb = ABILITY_ORDER.filter((ab) => character.abilities[ab] !== 10).length;
  check(Boolean(character.name), 'name', 2);
  check(Boolean(character.className), 'className', 1.5);
  check(Boolean(character.race), 'race', 1);
  check(Boolean(character.background), 'background', 0.5);
  check(nonDefaultAb >= 2, 'abilities', 3);
  check(character.ac > 0, 'ac', 0.75);
  check(character.hp.max > 0, 'hp', 0.75);
  check(character.attacks.length > 0, 'attacks', 1);
  check(Object.values(character.savingThrows).some((s) => s.proficient), 'savingThrows', 0.75);
  check(Object.values(character.skills).some((s) => s.proficient), 'skills', 0.75);
  check(character.features.length > 0, 'features', 0.5);
  check(character.proficiencies.languages.length > 0, 'languages', 0.5);

  const confidence = Math.round(clamp(score / total, 0, 1) * 100) / 100;
  return { confidence, missingFields };
}

function formatSheetSummary(c) {
  const lines = [];
  const header = [
    c.race,
    c.className ? `${c.className} ${c.level}${c.subclass ? ` (${c.subclass})` : ''}` : '',
    c.background,
    c.alignment,
  ].filter(Boolean).join(' • ');
  if (header) lines.push(header);
  lines.push(`HP: ${c.hp.current}/${c.hp.max}${c.hp.temp ? ` (+${c.hp.temp} temp)` : ''} | AC: ${c.ac} | Init: ${formatSigned(c.initiative)} | Speed: ${c.speed} ft | Prof: ${formatSigned(c.proficiencyBonus)}${c.hitDice ? ` | HD: ${c.hitDice}` : ''}`);
  lines.push(ABILITY_ORDER.map((ab) => `${ab.toUpperCase()} ${c.abilities[ab]} (${formatSigned(c.abilityModifiers[ab])})`).join(' | '));

  const profSaves = ABILITY_ORDER.filter((ab) => c.savingThrows[ab]?.proficient).map((ab) => `${ab.toUpperCase()} ${formatSigned(c.savingThrows[ab].value)}`);
  if (profSaves.length) lines.push(`Saves: ${profSaves.join(', ')}`);

  const profSkills = SKILL_DEFS.filter((sk) => c.skills[sk.key]?.proficient).map((sk) => `${sk.labelEn} ${formatSigned(c.skills[sk.key].value)}${c.skills[sk.key].expertise ? '*' : ''}`);
  if (profSkills.length) lines.push(`Skills: ${profSkills.join(', ')}`);
  lines.push(`Passive Perception: ${c.passivePerception}`);

  if (c.attacks.length) {
    lines.push('\nAttacks:');
    for (const a of c.attacks) {
      lines.push(`- ${a.name}: ${formatSigned(a.atkBonus)} to hit, ${a.damage}${a.type ? ' ' + a.type : ''}${a.notes ? ` (${a.notes})` : ''}`);
    }
  }

  const coins = Object.entries(c.currency).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`);
  if (coins.length) lines.push(`\nCurrency: ${coins.join(', ')}`);

  if (c.proficiencies.languages.length) lines.push(`Languages: ${c.proficiencies.languages.join(', ')}`);
  if (c.proficiencies.weapons.length) lines.push(`Weapons: ${c.proficiencies.weapons.join(', ')}`);
  if (c.proficiencies.armor.length) lines.push(`Armor: ${c.proficiencies.armor.join(', ')}`);
  if (c.proficiencies.tools.length) lines.push(`Tools: ${c.proficiencies.tools.join(', ')}`);

  if (c.features.length) lines.push(`\nFeatures & Traits:\n${c.features.map((f) => `- ${f}`).join('\n')}`);
  if (c.equipment.length) lines.push(`\nEquipment: ${c.equipment.join(', ')}`);

  const appParts = [
    c.appearance.age && `Age ${c.appearance.age}`,
    c.appearance.height,
    c.appearance.weight,
    c.appearance.eyes && `${c.appearance.eyes} eyes`,
    c.appearance.skin,
    c.appearance.hair && `${c.appearance.hair} hair`,
  ].filter(Boolean);
  if (appParts.length) lines.push(`\nAppearance: ${appParts.join(', ')}`);
  if (c.backstory) lines.push(`\nBackstory: ${c.backstory}`);
  if (c.notes) lines.push(`\nNotes: ${c.notes}`);

  return lines.join('\n').slice(0, 6000);
}

function toDejPiece(character) {
  const c = normalizeCharacter(character);
  const classKey = (c.className || '').toLowerCase();
  const castingIdx = ABILITY_ORDER.includes(c.spellcasting.ability)
    ? ABILITY_ORDER.indexOf(c.spellcasting.ability)
    : classKey === 'cleric' || classKey === 'druid' || classKey === 'ranger' || classKey === 'monk'
      ? 4
      : classKey === 'bard' || classKey === 'paladin' || classKey === 'sorcerer' || classKey === 'warlock'
        ? 5
        : 3;

  const spellsText = uniqueStrings([...c.spellcasting.cantrips, ...c.spellcasting.spells]).join('\n').slice(0, 2600);
  const itemsText = [
    ...c.equipment,
    ...Object.entries(c.currency).filter(([, v]) => v > 0).map(([k, v]) => `${v} ${k}`),
  ].join('\n').slice(0, 2600);

  return {
    name: c.name || 'New Hero',
    hp: c.hp.current,
    max: c.hp.max,
    init: c.initiative,
    status: '',
    icon: CLASS_ICONS[classKey] || 'shield',
    color: CLASS_COLORS[classKey] || '#69dfce',
    layer: 'character',
    size: 1,
    sheet: formatSheetSummary(c),
    dnd: {
      level: c.level,
      job: c.className || '',
      race: c.race || '',
      speed: c.speed,
      ac: c.ac,
      scores: ABILITY_ORDER.map((ab) => c.abilities[ab]),
      saves: ABILITY_ORDER.map((ab) => Boolean(c.savingThrows[ab]?.proficient)),
      skills: SKILL_DEFS.map((sk) => (c.skills[sk.key]?.expertise ? 2 : c.skills[sk.key]?.proficient ? 1 : 0)),
      casting: castingIdx,
      spells: spellsText,
      items: itemsText,
      slots: c.spellcasting.slots.slice(0, 9),
      xp: c.xp,
    },
  };
}

// =============================================================================
// AI Vision / LLM Extraction (Gemini / OpenAI / Anthropic)
// =============================================================================

const AI_SYSTEM_PROMPT = `Extract all D&D 5e character sheet data from the attached document/image/text.
Return ONLY a valid JSON object matching this exact structure (use null or empty string/array for missing fields):
{
  "name": "",
  "playerName": "",
  "race": "",
  "className": "",
  "level": 1,
  "subclass": "",
  "background": "",
  "alignment": "",
  "xp": 0,
  "inspiration": false,
  "proficiencyBonus": 2,
  "ac": 10,
  "initiative": 0,
  "speed": 30,
  "hp": { "current": 10, "max": 10, "temp": 0 },
  "hitDice": "",
  "deathSaves": { "successes": 0, "failures": 0 },
  "passivePerception": 10,
  "abilities": { "str": 10, "dex": 10, "con": 10, "int": 10, "wis": 10, "cha": 10 },
  "savingThrows": {
    "str": { "value": 0, "proficient": false },
    "dex": { "value": 0, "proficient": false },
    "con": { "value": 0, "proficient": false },
    "int": { "value": 0, "proficient": false },
    "wis": { "value": 0, "proficient": false },
    "cha": { "value": 0, "proficient": false }
  },
  "skills": {
    "athletics": { "value": 0, "proficient": false, "expertise": false },
    "acrobatics": { "value": 0, "proficient": false, "expertise": false },
    "sleightOfHand": { "value": 0, "proficient": false, "expertise": false },
    "stealth": { "value": 0, "proficient": false, "expertise": false },
    "arcana": { "value": 0, "proficient": false, "expertise": false },
    "history": { "value": 0, "proficient": false, "expertise": false },
    "investigation": { "value": 0, "proficient": false, "expertise": false },
    "nature": { "value": 0, "proficient": false, "expertise": false },
    "religion": { "value": 0, "proficient": false, "expertise": false },
    "animalHandling": { "value": 0, "proficient": false, "expertise": false },
    "insight": { "value": 0, "proficient": false, "expertise": false },
    "medicine": { "value": 0, "proficient": false, "expertise": false },
    "perception": { "value": 0, "proficient": false, "expertise": false },
    "survival": { "value": 0, "proficient": false, "expertise": false },
    "deception": { "value": 0, "proficient": false, "expertise": false },
    "intimidation": { "value": 0, "proficient": false, "expertise": false },
    "performance": { "value": 0, "proficient": false, "expertise": false },
    "persuasion": { "value": 0, "proficient": false, "expertise": false }
  },
  "attacks": [{ "name": "", "atkBonus": 0, "damage": "", "type": "", "notes": "" }],
  "proficiencies": { "armor": [], "weapons": [], "tools": [], "languages": [] },
  "equipment": [],
  "currency": { "cp": 0, "sp": 0, "ep": 0, "gp": 0, "pp": 0 },
  "features": [],
  "personalityTraits": "",
  "ideals": "",
  "bonds": "",
  "flaws": "",
  "appearance": { "age": "", "height": "", "weight": "", "eyes": "", "skin": "", "hair": "", "description": "" },
  "backstory": "",
  "allies": "",
  "treasure": "",
  "spellcasting": { "className": "", "ability": "", "saveDC": null, "attackBonus": null, "slots": [0,0,0,0,0,0,0,0,0], "cantrips": [], "spells": [] },
  "notes": ""
}`;

function extractJsonFromLlmText(text) {
  const s = String(text || '').trim();
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(s);
  const candidate = fenced ? fenced[1].trim() : s;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start >= 0 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('AI response did not contain valid JSON.');
  }
}

async function parseWithAi({ buffer, text, mimeType }, options = {}) {
  const keys = resolveAiKeys(options);
  const preferred = options.provider;
  const provider =
    preferred && keys[preferred]
      ? preferred
      : keys.gemini
        ? 'gemini'
        : keys.openai
          ? 'openai'
          : keys.anthropic
            ? 'anthropic'
            : null;

  if (!provider) {
    throw new Error('No AI provider API key configured (GEMINI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY).');
  }

  const fetchFn = options.fetchFn || globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('fetch is not available in this Node runtime.');
  }

  const apiKey = keys[provider];
  const base64 = buffer ? buffer.toString('base64') : '';

  if (provider === 'gemini') {
    const model = options.model || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;
    const parts = [{ text: AI_SYSTEM_PROMPT }];
    if (buffer && (isImageMime(mimeType) || isPdfMime(mimeType, buffer))) {
      parts.push({ inline_data: { mime_type: mimeType, data: base64 } });
    } else if (text) {
      parts.push({ text: `Character sheet text:\n${text.slice(0, 30000)}` });
    }
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ parts }],
        generationConfig: { responseMimeType: 'application/json', temperature: 0 },
      }),
    });
    if (!res.ok) throw new Error(`Gemini API error (${res.status}).`);
    const data = await res.json();
    const outText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
    return { source: 'ai-gemini', raw: extractJsonFromLlmText(outText) };
  }

  if (provider === 'openai') {
    const model = options.model || 'gpt-4o-mini';
    const content = [{ type: 'text', text: AI_SYSTEM_PROMPT }];
    if (buffer && isImageMime(mimeType)) {
      content.push({ type: 'image_url', image_url: { url: `data:${mimeType};base64,${base64}` } });
    } else if (text) {
      content.push({ type: 'text', text: `Character sheet text:\n${text.slice(0, 30000)}` });
    } else {
      throw new Error('OpenAI Vision requires an image or extracted text.');
    }
    const res = await fetchFn('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content }],
      }),
    });
    if (!res.ok) throw new Error(`OpenAI API error (${res.status}).`);
    const data = await res.json();
    const outText = data?.choices?.[0]?.message?.content || '';
    return { source: 'ai-openai', raw: extractJsonFromLlmText(outText) };
  }

  // Anthropic
  const model = options.model || 'claude-3-5-sonnet-latest';
  const content = [];
  if (buffer && isPdfMime(mimeType, buffer)) {
    content.push({ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: base64 } });
  } else if (buffer && isImageMime(mimeType)) {
    content.push({ type: 'image', source: { type: 'base64', media_type: mimeType, data: base64 } });
  } else if (text) {
    content.push({ type: 'text', text: `Character sheet text:\n${text.slice(0, 30000)}` });
  }
  content.push({ type: 'text', text: AI_SYSTEM_PROMPT });
  const res = await fetchFn('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 4096,
      temperature: 0,
      messages: [{ role: 'user', content }],
    }),
  });
  if (!res.ok) throw new Error(`Anthropic API error (${res.status}).`);
  const data = await res.json();
  const outText = data?.content?.map((c) => c.text || '').join('\n') || '';
  return { source: 'ai-anthropic', raw: extractJsonFromLlmText(outText) };
}

// =============================================================================
// Main Entry Point
// =============================================================================

async function parseCharacterSheet(input, options = {}) {
  const mode = options.mode || 'auto'; // 'auto' | 'local' | 'ai'
  const warnings = [];
  let buffer = null;
  let text = '';
  let jsonInput = null;
  const filename = options.filename || (input && !Buffer.isBuffer(input) ? input.filename : '') || '';

  if (Buffer.isBuffer(input)) {
    buffer = input;
  } else if (typeof input === 'string') {
    text = input;
  } else if (input && typeof input === 'object') {
    if (Buffer.isBuffer(input.buffer)) buffer = input.buffer;
    else if (typeof input.base64 === 'string' && input.base64.trim()) {
      const b64 = input.base64.replace(/^data:[^;]+;base64,/, '');
      buffer = Buffer.from(b64, 'base64');
    }
    if (typeof input.text === 'string') text = input.text;
    if (input.json && typeof input.json === 'object') jsonInput = input.json;
  }

  if (buffer && buffer.length > MAX_FILE_BYTES) {
    return {
      ok: false,
      source: 'none',
      confidence: 0,
      warnings: [`File exceeds maximum size (${Math.round(MAX_FILE_BYTES / 1024 / 1024)} MB).`],
      missingFields: [],
      character: normalizeCharacter({}),
      dejPiece: toDejPiece({}),
      rawTextPreview: '',
    };
  }

  const mimeType = detectMime({ mimeType: options.mimeType || input?.mimeType, buffer }, filename);
  const status = getImporterStatus(options);
  let extractedText = text;
  let chosenSource = 'none';
  let rawChar = null;

  // 1. Direct JSON input
  if (jsonInput || (!buffer && text && /^\s*\{/.test(text))) {
    try {
      const obj = jsonInput || JSON.parse(text);
      const parsed = parseJsonCharacter(obj, warnings);
      chosenSource = parsed.source;
      rawChar = parsed.raw;
      extractedText = JSON.stringify(obj, null, 2).slice(0, 2000);
    } catch {
      warnings.push('Input looked like JSON but failed to parse; falling back to text parser.');
    }
  } else if (buffer && mimeType === 'application/json') {
    try {
      const txt = buffer.toString('utf8');
      const obj = JSON.parse(txt);
      const parsed = parseJsonCharacter(obj, warnings);
      chosenSource = parsed.source;
      rawChar = parsed.raw;
      extractedText = txt.slice(0, 2000);
    } catch {
      warnings.push('JSON file could not be parsed.');
    }
  }

  // 2. Plain text file buffer
  if (!rawChar && buffer && (mimeType === 'text/plain' || mimeType === 'text/markdown')) {
    extractedText = buffer.toString('utf8');
  }

  // 3. Explicit AI modes ('ai' for cloud key, 'local-ai'/'ollama' for local Ollama)
  if (!rawChar && (mode === 'local-ai' || mode === 'ollama')) {
    try {
      const olRes = await parseWithOllama({ buffer, text: extractedText, mimeType }, options);
      chosenSource = olRes.source;
      rawChar = olRes.raw;
    } catch (err) {
      warnings.push(`Local Ollama extraction failed: ${err.message}`);
      if (mode === 'ollama') {
        return {
          ok: false,
          source: 'none',
          confidence: 0,
          warnings,
          missingFields: [],
          character: normalizeCharacter({}),
          dejPiece: toDejPiece({}),
          rawTextPreview: extractedText.slice(0, 1200),
        };
      }
    }
  }

  if (!rawChar && mode === 'ai') {
    try {
      const aiRes = await parseWithAi({ buffer, text: extractedText, mimeType }, options);
      chosenSource = aiRes.source;
      rawChar = aiRes.raw;
    } catch (err) {
      warnings.push(`AI extraction failed: ${err.message}`);
      return {
        ok: false,
        source: 'none',
        confidence: 0,
        warnings,
        missingFields: [],
        character: normalizeCharacter({}),
        dejPiece: toDejPiece({}),
        rawTextPreview: extractedText.slice(0, 1200),
      };
    }
  }

  // 4. Local PDF parsing (AcroForm + Text Streams + Built-in Windows PDF OCR + Box OCR + Dot Detection!)
  if (!rawChar && buffer && isPdfMime(mimeType, buffer)) {
    const hasEmbeddedImages = (objsMap) => {
      for (const obj of objsMap.values()) {
        if (/\/Subtype\s*\/Image\b/.test(obj.dict || '')) return true;
      }
      return false;
    };
    const countRealAbilities = (norm) =>
      ABILITY_ORDER.filter((k) => (norm?.abilities?.[k] ?? 10) !== 10).length;
    const isLikelyHybridOrIncomplete = (norm, hasImgs) => {
      if (!norm) return true;
      const ev = evaluateCompleteness(norm);
      const realAb = countRealAbilities(norm);
      if (!norm.name || realAb < 2 || ev.confidence < 0.85) return true;
      if (hasImgs && (!norm.background || !norm.alignment || !norm.hitDice || realAb < 3)) return true;
      return false;
    };
    const mergeHybrid = (visualRaw, textRaw) => {
      if (!visualRaw) return textRaw;
      if (!textRaw) return visualRaw;
      const v = normalizeCharacter(visualRaw, []);
      const t = normalizeCharacter(textRaw, []);
      const merged = structuredClone(v);
      const strFields = ['name', 'playerName', 'race', 'className', 'subclass', 'background', 'alignment', 'hitDice', 'personalityTraits', 'ideals', 'bonds', 'flaws', 'backstory', 'allies', 'treasure', 'notes'];
      for (const f of strFields) {
        if (!merged[f] && t[f]) merged[f] = t[f];
      }
      if ((merged.level || 1) === 1 && t.level > 1) merged.level = t.level;
      if (!merged.xp && t.xp) merged.xp = t.xp;
      // Prefer sharp embedded pdf-text for attacks, proficiencies, and features when available!
      if (t.attacks.length >= v.attacks.length && t.attacks.length > 0) merged.attacks = t.attacks;
      if (t.features.length > 0 && (t.features.join('').length >= v.features.join('').length * 0.5)) {
        merged.features = uniqueStrings([...t.features]);
      }
      for (const pk of ['armor', 'weapons', 'tools', 'languages']) {
        if (t.proficiencies[pk].length >= v.proficiencies[pk].length && t.proficiencies[pk].length > 0) {
          merged.proficiencies[pk] = t.proficiencies[pk];
        }
      }
      // Prefer text-layer saving throw / skill proficiencies if detected (union with visual dots!)
      for (const k of ABILITY_ORDER) {
        if (t.savingThrows[k]?.proficient && !merged.savingThrows[k]?.proficient) {
          merged.savingThrows[k] = { ...merged.savingThrows[k], proficient: true };
        }
      }
      for (const k of SKILL_ORDER) {
        if (t.skills[k]?.proficient && !merged.skills[k]?.proficient) {
          merged.skills[k] = { ...merged.skills[k], proficient: true };
        }
      }
      if (countRealAbilities(v) < 2 && countRealAbilities(t) >= 2) {
        merged.abilities = { ...t.abilities };
      }
      if (!merged.equipment.length && t.equipment.length) merged.equipment = t.equipment;
      for (const ck of ['cp', 'sp', 'ep', 'gp', 'pp']) {
        if (!merged.currency[ck] && t.currency[ck]) merged.currency[ck] = t.currency[ck];
      }
      for (const ak of ['age', 'height', 'weight', 'eyes', 'skin', 'hair', 'description']) {
        if (!merged.appearance[ak] && t.appearance[ak]) merged.appearance[ak] = t.appearance[ak];
      }
      return merged;
    };

    let objs;
    try {
      objs = parsePdfObjects(buffer);
    } catch (err) {
      warnings.push(`PDF structure warning: ${err.message}`);
      objs = new Map();
    }
    const hasImgs = hasEmbeddedImages(objs);

    let acroRaw = null;
    let acroNorm = null;
    let textRaw = null;
    let textNorm = null;
    let ocrRaw = null;
    let ocrSource = null;

    const acroFields = extractPdfAcroForm(objs);
    const acroCount = Object.values(acroFields).filter((v) => String(v).trim() !== '').length;
    if (acroCount >= 3) {
      const acroWarnings = [];
      const parsed = mapAcroFormFields(acroFields, acroWarnings);
      const norm = normalizeCharacter(parsed, []);
      if (evaluateCompleteness(norm).confidence >= 0.25) {
        acroRaw = parsed;
        acroNorm = norm;
        warnings.push(...acroWarnings);
        extractedText = Object.entries(acroFields)
          .filter(([, v]) => String(v).trim())
          .slice(0, 60)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
      }
    }

    const ts = extractPdfTextStreams(objs);
    if (ts.text && ts.text.trim().length > 10) {
      const textWarnings = [];
      textRaw = parseTextHeuristic(ts.text, textWarnings);
      textNorm = normalizeCharacter(textRaw, []);
      if (!extractedText) extractedText = ts.text;
    }

    const primarySoFar = acroNorm || textNorm;
    const shouldRunOcr =
      status.imageOcrLocal &&
      status.pdfRenderLocal &&
      (!acroRaw ? isLikelyHybridOrIncomplete(textNorm, hasImgs) : isLikelyHybridOrIncomplete(acroNorm, false));

    if (shouldRunOcr) {
      const ocrRes = await runLocalOcr(buffer, 'application/pdf', { ...options, filename, maxPages: 3 });
      if (ocrRes.ok && ocrRes.pages?.length) {
        const sp = parseOcrSpatial(ocrRes, warnings);
        if (sp.ocrText) {
          ocrRaw = sp.raw;
          ocrSource = sp.spatialHits >= 4 ? 'pdf-ocr-spatial' : 'pdf-ocr-text';
          extractedText = sp.ocrText + (extractedText ? '\n---\n' + extractedText : '');
          warnings.push(`Extracted locally via ${ocrRes.engine} (${ocrRes.lang || 'default'}, ${ocrRes.pages.length} page${ocrRes.pages.length > 1 ? 's' : ''}, ${sp.spatialHits} spatial zones) — no API key used.`);
        }
      } else if (ocrRes.error) {
        warnings.push(`Local PDF OCR warning: ${ocrRes.error}`);
      }
    }

    if (acroRaw) {
      rawChar = ocrRaw ? mergeHybrid(acroRaw, ocrRaw) : acroRaw;
      chosenSource = 'pdf-acroform';
    } else if (ocrRaw) {
      // Visual OCR is primary for hybrid/scanned PDFs; sharp embedded text fills clean attacks/features/proficiencies!
      rawChar = textRaw ? mergeHybrid(ocrRaw, textRaw) : ocrRaw;
      chosenSource = ocrSource;
    } else if (textRaw) {
      rawChar = textRaw;
      chosenSource = 'pdf-text';
    }

    // Optional cloud AI fallback ONLY if user provided an API key in mode='auto'
    if (!rawChar && mode === 'auto' && status.activeAiProvider) {
      try {
        const aiRes = await parseWithAi({ buffer, mimeType: 'application/pdf' }, options);
        chosenSource = aiRes.source;
        rawChar = aiRes.raw;
      } catch (err) {
        warnings.push(`Scanned PDF AI fallback failed: ${err.message}`);
      }
    }

    if (!rawChar) {
      warnings.push('No selectable text, AcroForm fields, or readable OCR text found in PDF.');
    }
  }

  // 5. Image uploaded (PNG / JPG / WebP / BMP) -> Built-in Windows OCR + Spatial Recognizer FIRST (ZERO API keys!)
  if (!rawChar && buffer && isImageMime(mimeType)) {
    if (status.imageOcrLocal) {
      const ocrRes = await runLocalOcr(buffer, mimeType, { ...options, filename });
      if (ocrRes.ok && ocrRes.pages?.length) {
        const sp = parseOcrSpatial(ocrRes, warnings);
        if (sp.ocrText) {
          extractedText = sp.ocrText;
          rawChar = sp.raw;
          chosenSource = sp.spatialHits >= 4 ? 'windows-ocr-spatial' : 'windows-ocr-text';
          warnings.push(`Extracted locally via ${ocrRes.engine} (${ocrRes.lang || 'default'}, ${sp.spatialHits} spatial zones) — no API key used.`);
        } else {
          warnings.push('Local OCR completed but detected no readable text in this image.');
        }
      } else if (ocrRes.error) {
        warnings.push(`Local image OCR error: ${ocrRes.error}`);
      }
    } else {
      warnings.push('Local Windows OCR is unavailable on this machine.');
    }

    // Optional bonus fallback: local Ollama vision if running and OCR found nothing
    if (!rawChar && mode === 'auto') {
      const ol = await checkOllamaLocal(options.fetchFn);
      if (ol.available && ol.models.length) {
        try {
          const olRes = await parseWithOllama({ buffer, text: extractedText, mimeType }, options);
          chosenSource = olRes.source;
          rawChar = olRes.raw;
        } catch (err) {
          warnings.push(`Local Ollama fallback failed: ${err.message}`);
        }
      }
    }

    // Optional cloud AI fallback ONLY if user explicitly supplied a key in mode='auto'
    if (!rawChar && mode === 'auto' && status.activeAiProvider) {
      try {
        const aiRes = await parseWithAi({ buffer, text: extractedText, mimeType }, options);
        chosenSource = aiRes.source;
        rawChar = aiRes.raw;
      } catch (err) {
        warnings.push(`AI image fallback failed: ${err.message}`);
      }
    }

    if (!rawChar) {
      return {
        ok: false,
        source: 'none',
        confidence: 0,
        warnings: uniqueStrings(warnings),
        missingFields: [],
        character: normalizeCharacter({}),
        dejPiece: toDejPiece({}),
        rawTextPreview: extractedText.slice(0, 1200),
      };
    }
  }

  // 6. Plain text heuristic parser
  if (!rawChar && extractedText && extractedText.trim()) {
    chosenSource = 'text';
    rawChar = parseTextHeuristic(extractedText, warnings);
  }

  if (!rawChar) {
    if (!warnings.length) warnings.push('Could not extract character data from the provided input.');
    return {
      ok: false,
      source: 'none',
      confidence: 0,
      warnings,
      missingFields: [],
      character: normalizeCharacter({}),
      dejPiece: toDejPiece({}),
      rawTextPreview: extractedText.slice(0, 1200),
    };
  }

  const character = normalizeCharacter(rawChar, warnings);
  const { confidence, missingFields } = evaluateCompleteness(character);
  const dejPiece = toDejPiece(character);

  if (confidence < 0.35) {
    warnings.push('Low extraction confidence — please review and edit fields before adding to the table.');
  }

  return {
    ok: true,
    source: chosenSource,
    confidence,
    warnings: uniqueStrings(warnings),
    missingFields,
    character,
    dejPiece,
    rawTextPreview: extractedText.slice(0, 1500),
  };
}

// =============================================================================
// Sample Character Helper (clearly labeled as sample/template)
// =============================================================================

function buildSampleCharacter() {
  const sample = {
    name: 'Master Oogway',
    playerName: 'Sample Template',
    race: 'Tortle',
    className: 'Monk',
    level: 1,
    subclass: '',
    background: 'Hermit',
    alignment: 'Lawful Good',
    xp: 0,
    inspiration: false,
    proficiencyBonus: 2,
    ac: 17,
    initiative: 2,
    speed: 30,
    hp: { current: 10, max: 10, temp: 0 },
    hitDice: '1d8',
    deathSaves: { successes: 0, failures: 0 },
    passivePerception: 11,
    abilities: { str: 17, dex: 14, con: 14, int: 8, wis: 13, cha: 8 },
    savingThrows: {
      str: { value: 5, proficient: true },
      dex: { value: 4, proficient: true },
    },
    skills: {
      athletics: { value: 5, proficient: true },
      insight: { value: 3, proficient: true },
      medicine: { value: 3, proficient: true },
      religion: { value: 1, proficient: true },
      survival: { value: 3, proficient: true },
    },
    attacks: [
      { name: 'Quarterstaff', atkBonus: 5, damage: '1d8+3', type: 'bludgeoning', notes: '2H' },
      { name: 'Unarmed Strike', atkBonus: 5, damage: '1d4+3', type: 'bludgeoning', notes: 'Martial Arts' },
      { name: 'Claws', atkBonus: 5, damage: '1d6+3', type: 'slashing', notes: 'Tortle' },
      { name: 'Dart', atkBonus: 4, damage: '1d4+2', type: 'piercing', notes: '20/60 ft' },
    ],
    proficiencies: {
      armor: [],
      weapons: ['Simple weapons', 'Shortswords'],
      tools: ['Herbalism kit', "Calligrapher's supplies"],
      languages: ['Common', 'Aquan', 'Celestial'],
    },
    equipment: ['Quarterstaff', '10 Darts', 'Herbalism kit', "Calligrapher's supplies", 'Scroll case'],
    currency: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 },
    features: [
      'Monk 1: Unarmored Defense',
      'Monk 1: Martial Arts',
      'Tortle: Natural Armor (AC 17)',
      'Tortle: Claws (1d6 slashing)',
      'Tortle: Hold Breath (1 hour)',
      "Tortle: Nature's Intuition",
      'Tortle: Shell Defense',
      'Hermit: Discovery',
    ],
    personalityTraits: 'I am serene even in chaos, and speak in quiet proverbs.',
    ideals: 'Inner peace leads to harmony in all things.',
    bonds: 'I watch over the ancient wisdom of Still Pond Monastery.',
    flaws: 'I am slow to act when speed is demanded.',
    appearance: {
      age: '48',
      height: '6 ft',
      weight: '450 lb',
      eyes: 'Amber',
      skin: 'Moss-green scales',
      hair: '',
      description: 'Elderly Tortle monk wearing worn saffron wraps.',
    },
    backstory: 'Raised and trained in seclusion at Still Pond Monastery.',
    allies: 'Still Pond Monastery',
    treasure: '',
    spellcasting: { className: '', ability: '', saveDC: null, attackBonus: null, slots: Array(9).fill(0), cantrips: [], spells: [] },
    notes: '[Sample character template — edit freely before adding to the game]',
  };

  const character = normalizeCharacter(sample);
  const { confidence, missingFields } = evaluateCompleteness(character);
  return {
    ok: true,
    source: 'sample',
    confidence,
    warnings: ['Loaded sample character template (Master Oogway). Review and edit as needed.'],
    missingFields,
    character,
    dejPiece: toDejPiece(character),
    rawTextPreview: formatSheetSummary(character),
  };
}

module.exports = {
  parseCharacterSheet,
  getImporterStatus,
  normalizeCharacter,
  toDejPiece,
  buildSampleCharacter,
  parsePdfObjects,
  extractPdfAcroForm,
  extractPdfTextStreams,
  parseOcrSpatial,
  runLocalOcr,
  probeLocalOcr,
  checkOllamaLocal,
  SKILL_ORDER,
  SKILL_DEFS,
  ABILITY_ORDER,
  MAX_FILE_BYTES,
};
