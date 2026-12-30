const rules=require("./extensions/rules.cjs");
const http = require("node:http"),
  fs = require("node:fs"),
  os = require("node:os"),
  nodePath = require("node:path"),
  crypto = require("node:crypto");
process.chdir(__dirname);
const mapCatalog = require("./welcome/maps.json");
const builtInMaps = new Set(mapCatalog.map(({id}) => "docs/maps/" + id + ".png"));
const mapPreviews = new Set(mapCatalog.map(({id}) => "docs/maps/preview/" + id + ".jpg"));
const bundledMap = file => file === "map.png" || builtInMaps.has(file);
const engine = require("./engine.cjs"),
  links = new Map(),
  syncFolder = process.env.DEJ_SYNC_FOLDER;
function loadImporter() {
  try {
    const resolved = nodePath.join(__dirname, "sheet-importer.cjs");
    if (!fs.existsSync(resolved)) return null;
    return require("./sheet-importer.cjs");
  } catch (err) {
    console.error("[import-sheet] Failed to load sheet-importer.cjs:", err?.message || err);
    return null;
  }
}
const readJsonFile = (file, fallback) => {
  if (!fs.existsSync(file)) return fallback;
  const raw = fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
  return raw.trim() ? JSON.parse(raw) : fallback;
};
const portal = process.env.DEJ_PUBLIC_ORIGIN || "";
if (
  portal &&
  (!portal.startsWith("https://") ||
    new URL(portal).origin !== portal ||
    !process.env.DEJ_CERT ||
    !process.env.DEJ_KEY)
)
  throw Error("Set HTTPS origin and TLS paths first");
function resolveBookPath() {
  const candidates = [];
  if (process.env.DEJ_BOOK_PATH) candidates.push(process.env.DEJ_BOOK_PATH);
  if (fs.existsSync("data/book.path")) {
    const cfg = fs
      .readFileSync("data/book.path", "utf8")
      .replace(/^\uFEFF/, "")
      .trim()
      .replace(/^["']|["']$/g, "");
    if (cfg) candidates.push(cfg);
  }
  for (const raw of candidates) {
    const abs = nodePath.isAbsolute(raw) ? raw : nodePath.resolve(__dirname, raw);
    if (
      abs.toLowerCase().endsWith(".pdf") &&
      fs.existsSync(abs) &&
      fs.statSync(abs).isFile()
    )
      return abs;
  }
  return null;
}
let book = resolveBookPath();
let syncTask,
  syncState = syncFolder ? "pending" : "off";
function mirror() {
  if (!syncFolder) return;
  clearTimeout(syncTask);
  syncTask = setTimeout(() => {
    try {
      engine.snapshot(db, nodePath.join(syncFolder, "DejMirror"));
      syncState = "ok";
    } catch {
      syncState = "failed";
    }
  }, 1000);
}
const recoveryFile="player-library/recovery.json";
const recoveries=fs.existsSync(recoveryFile)?JSON.parse(fs.readFileSync(recoveryFile,"utf8")):{};
function saveRecoveries(){
 fs.mkdirSync("player-library",{recursive:true});
 fs.writeFileSync(recoveryFile+".tmp",JSON.stringify(recoveries));
 fs.renameSync(recoveryFile+".tmp",recoveryFile);
}
const recoveryHash=code=>crypto.createHash("sha256").update(code).digest("hex");
const accounts = readJsonFile("data/profiles.json", {});
function writeProfiles() {
  fs.writeFileSync("data/profiles.json.tmp", JSON.stringify(accounts));
  fs.renameSync("data/profiles.json.tmp","data/profiles.json");
}

const id = () => crypto.randomBytes(16).toString("hex"),
  port = Number(process.env.DEJ_PORT || 4187),
  peers = new Map(),
  history = new WeakMap();
fs.mkdirSync("data", { recursive: true });
let gm;
if (fs.existsSync("data/admin.key")) {
  gm = fs.readFileSync("data/admin.key", "utf8").replace(/^\uFEFF/, "").trim();
  if (!gm) {
    gm = id();
    fs.writeFileSync("data/admin.key", gm);
  }
} else {
  gm = id();
  fs.writeFileSync("data/admin.key", gm);
}

// DM Password & Session Management (stored as scrypt hash in data/admin.pass.json)
const dmPassPath = "data/admin.pass.json";
const dmSessions = new Map(); // token -> { ip, createdAt, expiresAt }
const dmAttempts = new Map(); // ip -> { count, lockedUntil }
let dmPassCache = { mtime: -1, data: null };

function hashDmPassword(plain) {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(String(plain), salt, 64).toString("hex");
  return { salt, hash, updatedAt: Date.now() };
}
function readDmPass() {
  try {
    if (!fs.existsSync(dmPassPath)) {
      if (dmPassCache.data !== null) dmSessions.clear();
      dmPassCache = { mtime: -1, data: null };
      return null;
    }
    const st = fs.statSync(dmPassPath);
    if (st.mtimeMs === dmPassCache.mtime) return dmPassCache.data;
    const raw = fs.readFileSync(dmPassPath, "utf8").replace(/^\uFEFF/, "").trim();
    const parsed = raw ? JSON.parse(raw) : null;
    const validObj =
      parsed && typeof parsed.salt === "string" && typeof parsed.hash === "string" && parsed.salt && parsed.hash
        ? parsed
        : null;
    if (dmPassCache.mtime !== -1 && st.mtimeMs !== dmPassCache.mtime) {
      // Password changed on disk -> revoke existing DM sessions immediately
      dmSessions.clear();
    }
    dmPassCache = { mtime: st.mtimeMs, data: validObj };
    return validObj;
  } catch {
    return null;
  }
}
function verifyDmPassword(plain) {
  const rec = readDmPass();
  if (!rec || typeof plain !== "string" || !plain) return false;
  try {
    const derived = crypto.scryptSync(plain, rec.salt, 64);
    const expected = Buffer.from(rec.hash, "hex");
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
function parseCookie(req, name) {
  const raw = String(req.headers.cookie || "");
  for (const part of raw.split(";")) {
    const idx = part.indexOf("=");
    if (idx < 0) continue;
    const k = part.slice(0, idx).trim();
    if (k === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return "";
}
function hasValidDmSession(req) {
  const tok = parseCookie(req, "dej_dm");
  if (!tok) return false;
  const sess = dmSessions.get(tok);
  if (!sess) return false;
  if (sess.expiresAt < Date.now()) {
    dmSessions.delete(tok);
    return false;
  }
  return true;
}

// CLI console helpers for Start.cmd (never start HTTP server when called with --dm-*)
const cliArg = process.argv[2] || "";
if (["--dm-status", "--dm-set", "--dm-clear", "--dm-rotate-key"].includes(cliArg)) {
  if (cliArg === "--dm-status") {
    const rec = readDmPass();
    console.log(rec ? "SET" : "NOT_SET");
    process.exit(0);
  }
  if (cliArg === "--dm-set") {
    const pass = String(process.env.DEJ_DM_PASS || "");
    if (pass.length < 4) {
      console.error("Password must be at least 4 characters.");
      process.exit(1);
    }
    const rec = hashDmPassword(pass);
    fs.writeFileSync(dmPassPath + ".tmp", JSON.stringify(rec, null, 2));
    fs.renameSync(dmPassPath + ".tmp", dmPassPath);
    console.log("OK");
    process.exit(0);
  }
  if (cliArg === "--dm-clear") {
    if (fs.existsSync(dmPassPath)) fs.unlinkSync(dmPassPath);
    console.log("CLEARED");
    process.exit(0);
  }
  if (cliArg === "--dm-rotate-key") {
    const nextKey = id();
    fs.writeFileSync("data/admin.key", nextKey);
    console.log("ROTATED");
    process.exit(0);
  }
}
const scene = (name) => ({
  name,
  map: "",
  grid: 24,
  snap: true,
  turn: 0,
  round: 1,
  marks: [],
  pieces: [],
});
const starter = () => ({
  ...scene("ویرانه‌های زمرد"),
  map: "map.png",
  pieces: [
    ["آریا", "shield", "#42e6bd", 9, 7, 28, 18],
    ["تورین", "axe", "#ffb34d", 10, 9, 36, 15],
    ["سایه", "wand-sparkles", "#bf94ff", 8, 10, 21, 12],
    ["نگهبان", "skull", "#ff6868", 15, 7, 15, 9],
    ["کمین‌گر", "skull", "#ff6868", 16, 9, 15, 6],
  ].map(([name, icon, color, x, y, hp, init]) => ({
    id: id(),
    name,
    icon,
    color,
    x: (x + 0.5) * 64,
    y: (y + 0.5) * 64,
    hp,
    max: hp,
    init,
    size: 1,
  })),
});
let db = readJsonFile("data/table.json", { rooms: {} });
if (!db || typeof db !== "object" || !db.rooms || typeof db.rooms !== "object")
  db = { rooms: {} };
function save() {
  fs.writeFileSync("data/table.json.tmp", JSON.stringify(db));
  fs.renameSync("data/table.json.tmp", "data/table.json");
  mirror();
}
const defaultPerms = () => ({
  move: true,
  turnOnly: false,
  reimport: false,
  own: true,
  draw: false,
  note: false,
  stats: true,
  create: false,
  upload: false,
  avatar: true,
  importSheet: true,
  remove: false,
  change: false,
  uploadAll: false,
});
const codeAttempts=new Map();
function freshJoinCode(){
 const chars="ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
 let code;
 do{code=Array.from({length:8},()=>chars[crypto.randomInt(chars.length)]).join("")}
 while(Object.values(db.rooms).some(v=>v.joinCode===code));
 return code;
}
function create(name) {
  const key = id();
  db.rooms[key] = {
    joinCode:freshJoinCode(),name,
    scenes: [starter()],
    current: 0,
    log: [],
    edit: false,
    perms: defaultPerms(),
  };
  save();
  return key;
}
if (!Object.keys(db.rooms).length) create("ماجراجویی اول");
const addresses = () =>
  Object.values(os.networkInterfaces())
    .flat()
    .filter(
      (x) =>
        x.family === "IPv4" &&
        /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x.address),
    )
    .map((x) => x.address);
const str = (x, n = 40) =>
    String(x ?? "")
      .trim()
      .slice(0, n),
  num = (x, min = 0, max = 2000) =>
    Math.min(max, Math.max(min, Number(x) || 0)),
  xy = (x) => num(x, -1e10, 1e10),
  color = (x) => (/^#[0-9a-f]{6}$/i.test(x) ? x : "#ffbf57");
const valid = (x) => /^[a-f0-9]{32}$/.test(x),
  guard = (x) => {
    if (!x) throw Error("Invalid request");
  };
const people = (k) => [...peers.values()].filter((v) => v.key === k);
function allowed(r, u) {
  return (
    u.host ||
    (!r.banned?.includes(u.pid) && (!r.approve || r.accepted?.includes(u.pid)))
  );
}
function init(r) {
  r.assets ??= [];
  r.log ??= [];
  if (!Array.isArray(r.scenes) || !r.scenes.length) r.scenes = [starter()];
  r.current = Math.max(0, Math.min(r.scenes.length - 1, Number(r.current) | 0));
  for (let v of r.assets)
    if (v.bytes == null && /^[a-f0-9]{32}\.[a-z0-9]+$/.test(v.file))
      v.bytes =
        fs.statSync("data/" + v.file, { throwIfNoEntry: false })?.size || 0;
  r.accepted ??= [];
  r.banned ??= [];
  r.avatars ??= {};
  r.perms ??= defaultPerms();
  if (r.perms.avatar === undefined) r.perms.avatar = true;
  if (r.perms.importSheet === undefined) r.perms.importSheet = true;
  if (r.custom && typeof r.custom === "object")
    for (const c of Object.values(r.custom))
      if (c && typeof c === "object") {
        if (c.avatar === undefined) c.avatar = true;
        if (c.importSheet === undefined) c.importSheet = true;
      }
  for (const s of r.scenes) {
    s.uid ??= id();
    s.pieces ??= [];
    s.marks ??= [];
    if (!character(s.pieces[s.turn]) && s.pieces.some(character)) s.turn=s.pieces.findIndex(character);
    if (s.map && !bundledMap(s.map) && !r.assets.some((v) => v.file === s.map))
      r.assets.push({ file: s.map, name: s.name, layer: "map" });
  }
}
function permissions(r, u) {
  return r.custom?.[u.pid] || r.perms;
}
const character = p => p && (!p.layer || p.layer === "character");
function permitted(r,u,p,op) {
  if (u.host) return true;
  const policy = permissions(r,u);
  return !!p && !p.hidden && !p.lock && (!p.owner || p.owner === u.pid) &&
    (!policy.own || p.owner === u.pid) && !!policy[op] &&
    !policy["deny_" + (p.layer || "character") + "_" + op];
}
function publicPiece(r,u,p) {
  if (u.host) return p;
  const {privateNotes, ...visible} = p;
  if(p.owner!==u.pid&&p.heroKey){visible.hasHero=true;delete visible.heroKey;}
  if ((character(p) || p.dnd) && p.owner !== u.pid && !permitted(r,u,p,"stats")) {
    for (const key of ["hp","max","sheet","dnd","resources","description"]) delete visible[key];
    visible.restricted = true;
  }
  if (p.personal && p.owner && p.owner !== u.pid) visible.light = 0;
  return rules.present(r,r.scenes[r.current],u,p,visible);
}
function sortInitiative(scene,active) {
  scene.pieces.sort((a,b)=>(b.init||0)-(a.init||0));
  let index = scene.pieces.findIndex(p=>character(p) && p.id===active);
  if(index<0) index=scene.pieces.findIndex(character);
  scene.turn = Math.max(0,index);
}
function health(p) {
  p.max = Math.trunc(num(p.max ?? 1,1,99999));
  p.hp = Math.trunc(num(p.hp ?? p.max,0,p.max));
  if (p.hp && p.dnd?.deathSaves) p.dnd.deathSaves = {successes:0,failures:0};
}
function protectSheet(r,p,prev){
  if(!prev)return;
  if(rules.on(r,"xp",p)&&p.dnd){
    p.dnd.level=prev.dnd?.level||1;p.dnd.xp=prev.dnd?.xp||0
  }
  if(rules.on(r,"death",p)){
    if(prev.rules?.dead)p.hp=0;
    if(p.dnd)p.dnd.deathSaves=prev.dnd?.deathSaves||{successes:0,failures:0}
  }
}
function stale(r,a){
 if(rules.enabled(r,"sync") && a.rev!==(r.revision||0))
 rules.check(false,"تغییر هم‌زمان رخ داد. پنجره را ببندید و با اطلاعات تازه تکرار کنید.");
}
function state(r, u) {
  if (!allowed(r, u))
    return { waiting: true, blocked: r.banned.includes(u.pid) };
  const s = r.scenes[r.current],
    list = people(u.key),
    current = s.pieces[s.turn]?.id;
  const members = [
    ...new Map(
      list.map((v) => [
        v.pid,
        {
          name: v.name,
          pid: v.pid,
          host: v.host,
          color: v.color,
          avatar: r.avatars?.[v.pid] || v.avatar || "",
          custom: u.host ? r.custom?.[v.pid] : undefined,
          waiting: !allowed(r, v),
        },
      ]),
    ).values(),
  ].filter((v) => !v.waiting || u.host);
  const pieces = u.host
    ? s.pieces
    : s.pieces.filter(p=>rules.visible(r,s,u,p)).map(p=>publicPiece(r,u,p));
  const visible = new Set([
    ...(r.mix || []).map((t) => t.file),
    r.backdrop,
    s.map,
    ...Object.values(r.avatars || {}),
    ...pieces.map((p) => p.file),
    r.music?.file,
  ]);
  return {
    extensions: r.extensions || {},
    modules:r.modules||{}, revision:r.revision||0,
    syncPeers:u.host&&rules.enabled(r,"sync")?list.filter(v=>allowed(r,v)).map(v=>({name:v.name,rev:v.ack??-1})):[],
    avatars: r.avatars || {},
    prefabs: u.host
      ? (r.prefabs || []).map(({ id, name, folder, items, marks }) => ({
          id,
          name,
          folder,
          count: items.length + marks.length,
        }))
      : [],
    mix: r.mix || [],
    videos: u.host ? r.videos || {} : Object.fromEntries(Object.entries(r.videos || {}).filter(([f])=>visible.has(f))),
    packs: r.packs || [],
    background: r.background,
    backdrop: r.backdrop,
    storage: u.host ? r.assets.reduce((sum, a) => sum + (a.bytes || 0), 0) : 0,
    name: r.name,
    current: r.current,
    approve: r.approve,
    perms: permissions(r, u),
    members,
    assets: r.assets.filter(
      (a) => u.host || visible.has(a.file) || a.shared || a.uploader === u.pid,
    ),
    music: r.music,
    musicLevel:r.musicLevel??100,
    timer: r.timer,
    now: Date.now(),
    camera: r.camera?.uid===s.uid?r.camera:null,
    scenes: r.scenes.map((v, i) =>
      i === r.current
        ? {
            ...s,
            bench:undefined,
            savedHeroKeys:(s.bench||[]).filter(v=>v.owner===u.pid).map(v=>v.heroKey),
            pieces,
            turn: pieces.findIndex(p=>character(p) && p.id===current),
            active: pieces.find(p=>character(p) && p.id===current)?.id,
            marks: s.marks.filter((m) => u.host || !m.hidden),
          }
        : { name: u.host ? v.name : "",uid:u.host?v.uid:undefined },
    ),
    log: r.log.filter((x) => !x.to || [x.to, x.from].includes(u.pid)),
    pid: u.pid,
  };
}
function safeWrite(out, chunk) {
  if (!out || out.destroyed || out.writableEnded) {
    peers.delete(out);
    return false;
  }
  try {
    // A stalled browser can resubscribe to the latest state instead of queuing snapshots.
    if(out.writableLength>4*1024*1024){peers.delete(out);out.destroy();return false;}
    out.write(chunk);
    return true;
  } catch {
    peers.delete(out);
    return false;
  }
}
function broadcast(key) {
  const r = db.rooms[key];
  if (!r) return;
  init(r);
  for (const [out, u] of [...peers])
    if (u.key === key)
      safeWrite(out, "data: " + JSON.stringify(state(r, u)) + "\n\n");
}
function signal(u, value) {
  const r = db.rooms[u.key];
  if (!r) return;
  for (const [out, v] of [...peers])
    if (v.key === u.key && v !== u && allowed(r, v) &&
        (value.type!=="drag" || v.host || !rules.enabled(r,"vision") && rules.visible(r,r.scenes[r.current],v,r.scenes[r.current].pieces.find(p=>p.id===value.id))))
      safeWrite(out, "event: signal\ndata: " + JSON.stringify(value) + "\n\n");
}
const plugins = fs.existsSync("extensions")
  ? fs.readdirSync("extensions").filter((n) => /^[a-z0-9-]+\.js$/.test(n))
  : [];
const layers = [
  "map",
  "prop",
  "mount",
  "character",
  "attachment",
  "imageNote",
  "audio",
];
function detachAsset(r, file) {
  if (r.backdrop === file) r.backdrop = "";
  if (r.music?.file === file) r.music = null;
  if (Array.isArray(r.mix)) r.mix = r.mix.filter((t) => t.file !== file);
  if (r.avatars && typeof r.avatars === "object") {
    for (const [pid, av] of Object.entries(r.avatars)) {
      if (av === file) delete r.avatars[pid];
    }
    for (const v of peers.values()) {
      if (v.avatar === file) v.avatar = "";
    }
  }
  for (const sc of r.scenes || []) {
    if (sc.map === file) sc.map = "";
    for (const pc of [...(sc.pieces||[]),...(sc.bench||[])]) {
      if (pc.file === file) pc.file = "";
    }
  }
  for (const k of r.prefabs || []) {
    for (const it of k.items || []) {
      if (it.file === file) it.file = "";
    }
  }
}
function inUse(r, file) {
  return (
    r.backdrop === file ||
    Object.values(r.avatars || {}).includes(file) ||
    r.mix?.some((t) => t.file === file) ||
    r.music?.file === file ||
    r.scenes.some(
      (c) => c.map === file || [...c.pieces,...(c.bench||[])].some((b) => b.file === file),
    ) ||
    r.prefabs?.some((k) => k.items.some((v) => v.file === file))
  );
}
const abilityKeys = ["str", "dex", "con", "int", "wis", "cha"];
const skillKeys = [
  "athletics",
  "acrobatics",
  "sleightOfHand",
  "stealth",
  "arcana",
  "history",
  "investigation",
  "nature",
  "religion",
  "animalHandling",
  "insight",
  "medicine",
  "perception",
  "survival",
  "deception",
  "intimidation",
  "performance",
  "persuasion",
];
function buildDndSheet(raw = {}, prev = null) {
  const base = prev && typeof prev === "object" ? prev : {};
  const src = raw && typeof raw === "object" ? raw : {};
  const pick = (k, fallback) => (src[k] !== undefined ? src[k] : base[k] !== undefined ? base[k] : fallback);
  const rawScores = Array.isArray(src.scores)
    ? src.scores
    : src.abilities && typeof src.abilities === "object"
      ? abilityKeys.map((k) => src.abilities[k] ?? 10)
      : Array.isArray(base.scores)
        ? base.scores
        : [10, 10, 10, 10, 10, 10];
  const rawSaves = Array.isArray(src.saves)
    ? src.saves
    : src.savingThrows && typeof src.savingThrows === "object"
      ? abilityKeys.map((k) => !!src.savingThrows[k]?.proficient)
      : Array.isArray(base.saves)
        ? base.saves
        : [false, false, false, false, false, false];
  const rawSkills = Array.isArray(src.skills)
    ? src.skills
    : src.skills && typeof src.skills === "object"
      ? skillKeys.map((k) => {
          const entry = src.skills[k];
          if (!entry) return 0;
          return entry.expertise ? 2 : entry.proficient ? 1 : 0;
        })
      : Array.isArray(base.skills)
        ? base.skills
        : Array(18).fill(0);
  const rawSlots = Array.isArray(src.slots)
    ? src.slots
    : Array.isArray(src.spellcasting?.slots)
      ? src.spellcasting.slots
      : Array.isArray(base.slots)
        ? base.slots
        : Array(9).fill(0);
  const strList = (v, maxItems = 40, maxLen = 120) =>
    Array.isArray(v)
      ? v.slice(0, maxItems).map((x) => str(x, maxLen)).filter(Boolean)
      : typeof v === "string" && v.trim()
        ? v.split(/[,،;\n]+/).map((x) => str(x, maxLen)).filter(Boolean).slice(0, maxItems)
        : [];
  const rawCasting =
    src.casting !== undefined
      ? src.casting
      : src.spellcasting?.ability !== undefined
        ? src.spellcasting.ability
        : base.casting !== undefined
          ? base.casting
          : 3;
  const castingIdx =
    typeof rawCasting === "string" && abilityKeys.includes(rawCasting.toLowerCase())
      ? abilityKeys.indexOf(rawCasting.toLowerCase())
      : num(rawCasting, 0, 5) | 0;
  const level = num(pick("level", 1) || 1, 1, 20) | 0;
  const scores = Array.from({ length: 6 }, (_, i) => num(rawScores[i] ?? 10, 1, 30) | 0);
  const profObj = src.proficiencies && typeof src.proficiencies === "object"
    ? src.proficiencies
    : base.proficiencies && typeof base.proficiencies === "object"
      ? base.proficiencies
      : {};
  const currObj = src.currency && typeof src.currency === "object"
    ? src.currency
    : base.currency && typeof base.currency === "object"
      ? base.currency
      : {};
  const dsObj = src.deathSaves && typeof src.deathSaves === "object"
    ? src.deathSaves
    : base.deathSaves && typeof base.deathSaves === "object"
      ? base.deathSaves
      : {};
  const rawAttacks = src.attacks !== undefined ? src.attacks : base.attacks;
  const attacks = Array.isArray(rawAttacks)
    ? rawAttacks.slice(0, 30).filter((v) => v && typeof v === "object").map((v) => ({
        name: str(v.name, 80),
        atkBonus: str(v.atkBonus, 24),
        damage: str(v.damage, 80),
        type: str(v.type, 40),
        notes: str(v.notes, 200),
      }))
    : [];
  const rawAppearance = src.appearance !== undefined ? src.appearance : base.appearance;
  const appearance =
    rawAppearance && typeof rawAppearance === "object"
      ? {
          age: str(rawAppearance.age, 40),
          height: str(rawAppearance.height, 40),
          weight: str(rawAppearance.weight, 40),
          eyes: str(rawAppearance.eyes, 40),
          skin: str(rawAppearance.skin, 60),
          hair: str(rawAppearance.hair, 60),
          description: str(rawAppearance.description, 1000),
        }
      : str(rawAppearance, 1000);
  const out = {
    level,
    job: str(src.job !== undefined ? src.job : src.className !== undefined ? src.className : base.job, 80),
    race: str(pick("race", ""), 80),
    speed: num(pick("speed", 30), 0, 500),
    ac: num(pick("ac", 10), 0, 99),
    scores,
    saves: Array.from({ length: 6 }, (_, i) => !!rawSaves[i]),
    skills: Array.from({ length: 18 }, (_, i) => num(rawSkills[i] ?? 0, 0, 2) | 0),
    casting: castingIdx,
    spells: str(
      (() => {
        const sp =
          src.spells !== undefined
            ? src.spells
            : src.spellcasting?.spells !== undefined
              ? src.spellcasting.spells
              : base.spells ?? "";
        return Array.isArray(sp) ? sp.join("\n") : sp;
      })(),
      6000,
    ),
    items: str(
      (() => {
        const it =
          src.items !== undefined
            ? src.items
            : src.equipment !== undefined
              ? src.equipment
              : base.items ?? "";
        return Array.isArray(it) ? it.join("\n") : it;
      })(),
      6000,
    ),
    slots: Array.from({ length: 9 }, (_, i) => num(rawSlots[i] ?? 0, 0, 99) | 0),
    xp: num(pick("xp", 0), 0, 1e8),
    playerName: str(pick("playerName", ""), 80),
    subclass: str(pick("subclass", ""), 80),
    background: str(pick("background", ""), 80),
    alignment: str(pick("alignment", ""), 60),
    inspiration: !!pick("inspiration", false),
    proficiencyBonus: num(
      pick("proficiencyBonus", 2 + Math.floor((level - 1) / 4)),
      0,
      20,
    ) | 0,
    initiative: num(
      pick("initiative", Math.floor((scores[1] - 10) / 2)),
      -20,
      50,
    ),
    tempHp: num(pick("tempHp", src.hp?.temp ?? 0), 0, 9999),
    hitDice: str(pick("hitDice", ""), 40),
    deathSaves: {
      successes: num(dsObj.successes, 0, 3) | 0,
      failures: num(dsObj.failures, 0, 3) | 0,
    },
    passivePerception: num(pick("passivePerception", 10 + Math.floor((scores[4] - 10) / 2)), 0, 99),
    attacks,
    proficiencies: {
      armor: strList(profObj.armor),
      weapons: strList(profObj.weapons),
      tools: strList(profObj.tools),
      languages: strList(profObj.languages),
    },
    currency: {
      cp: num(currObj.cp, 0, 1e7) | 0,
      sp: num(currObj.sp, 0, 1e7) | 0,
      ep: num(currObj.ep, 0, 1e7) | 0,
      gp: num(currObj.gp, 0, 1e7) | 0,
      pp: num(currObj.pp, 0, 1e7) | 0,
    },
    features: str(
      Array.isArray(pick("features", ""))
        ? pick("features", []).join("\n")
        : pick("features", ""),
      6000,
    ),
    personalityTraits: str(pick("personalityTraits", ""), 2000),
    ideals: str(pick("ideals", ""), 2000),
    bonds: str(pick("bonds", ""), 2000),
    flaws: str(pick("flaws", ""), 2000),
    appearance,
    backstory: str(pick("backstory", ""), 6000),
    allies: str(pick("allies", ""), 2000),
    treasure: str(pick("treasure", ""), 2000),
    spellSaveDC: num(pick("spellSaveDC", src.spellcasting?.saveDC ?? 0), 0, 99),
    spellAttackBonus: num(pick("spellAttackBonus", src.spellcasting?.attackBonus ?? 0), -20, 99),
    cantrips: strList(pick("cantrips", src.spellcasting?.cantrips || []), 40, 100),
  };
  return out;
}
function parseMultipart(buffer, contentType) {
  const m = /boundary=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType || "");
  if (!m) throw Error("Missing multipart boundary");
  const boundary = Buffer.from("--" + (m[1] || m[2]));
  const fields = {};
  let file = null;
  let pos = buffer.indexOf(boundary);
  while (pos !== -1) {
    pos += boundary.length;
    if (buffer[pos] === 45 && buffer[pos + 1] === 45) break;
    if (buffer[pos] === 13 && buffer[pos + 1] === 10) pos += 2;
    else if (buffer[pos] === 10) pos += 1;
    const headerEnd = buffer.indexOf(Buffer.from("\r\n\r\n"), pos);
    const altEnd = headerEnd === -1 ? buffer.indexOf(Buffer.from("\n\n"), pos) : -1;
    const sepLen = headerEnd !== -1 ? 4 : 2;
    const endIdx = headerEnd !== -1 ? headerEnd : altEnd;
    if (endIdx === -1) break;
    const headerStr = buffer.subarray(pos, endIdx).toString("utf8");
    const bodyStart = endIdx + sepLen;
    const nextPos = buffer.indexOf(boundary, bodyStart);
    if (nextPos === -1) break;
    let bodyEnd = nextPos;
    if (buffer[bodyEnd - 2] === 13 && buffer[bodyEnd - 1] === 10) bodyEnd -= 2;
    else if (buffer[bodyEnd - 1] === 10) bodyEnd -= 1;
    const body = buffer.subarray(bodyStart, bodyEnd);
    const disp = /content-disposition:\s*form-data;\s*([^\r\n]+)/i.exec(headerStr);
    if (disp) {
      const nameMatch = /name="([^"]+)"/i.exec(disp[1]);
      const fnMatch = /filename="([^"]*)"/i.exec(disp[1]);
      const ctMatch = /content-type:\s*([^\r\n;]+)/i.exec(headerStr);
      const fieldName = nameMatch ? nameMatch[1] : "";
      if (fnMatch) {
        if (!file || fieldName === "file" || fieldName === "sheet") {
          file = {
            buffer: Buffer.from(body),
            filename: fnMatch[1],
            mimeType: ctMatch ? ctMatch[1].trim().toLowerCase() : "",
          };
        }
      } else if (fieldName) {
        fields[fieldName] = body.toString("utf8");
      }
    }
    pos = nextPos;
  }
  return { fields, file };
}
function isLocalRequest(req) {
  if (req.socket.encrypted) return false;
  const addr = req.socket.remoteAddress || "";
  if (!["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(addr)) return false;
  const hostHdr = String(req.headers.host || "").toLowerCase();
  return [
    "127.0.0.1:" + req.socket.localPort,
    "localhost:" + port,
    "[::1]:" + port,
  ].includes(hostHdr);
}
function readBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0,
      done = false;
    req.on("data", (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > maxBytes) {
        done = true;
        const err = Error("Payload too large");
        err.status = 413;
        err.code = "payload_too_large";
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (!done) {
        done = true;
        resolve(Buffer.concat(chunks));
      }
    });
    req.on("error", (err) => {
      if (!done) {
        done = true;
        reject(err);
      }
    });
  });
}
function action(r, u, a) {
  const host = u.host,
    t = a.type,
    s = r.scenes[r.current],
    x = xy(a.x),
    y = xy(a.y),
    p = s.pieces.find((v) => v.id === a.id);
  const has = (f) => r.assets.some((v) => v.file === f),
    log = (msg, dice) => {
      r.log.push({
        user: u.name,
        dice,
        msg,
        time: Date.now(),
        from: u.pid,
        to: valid(a.to) || a.to === "gm" ? a.to : null,
      });
      r.log = r.log.slice(-200);
    };
  guard(allowed(r, u));
  if(t==="rulesConfig"){
    guard(host && a.uid===s.uid);stale(r,a);
    const prev=r.modules||{};
    r.modules=Object.fromEntries(rules.modules.map(k=>[k,a.settings?.[k]===true]));
    for(const scene of r.scenes){
      for(const token of scene.pieces)if(token.rules){
        if(!prev.actions&&r.modules.actions || !prev.movement&&r.modules.movement) {
          const turn=token.rules.turn||{};
          token.rules.turn={spent:prev.movement?turn.spent||0:0,...(prev.actions?{action:turn.action,bonus:turn.bonus,reaction:turn.reaction,dash:turn.dash||0,disengage:turn.disengage}:{dash:0})};
        }
        if(!r.modules.range)token.rules.opportunities=[];
      }
    }
    return;
  }
  if(t==="rulesRefresh"){guard(rules.enabled(r,"sync"));broadcast(u.key);return "signal"}
  if(t==="rulesAck"){
    guard(rules.enabled(r,"sync") && Number.isInteger(a.rev));
    for(const v of people(u.key))if(v.pid===u.pid)v.ack=a.rev;
    return "signal"
  }
  const rights = permissions(r, u);
  const can = (item,op) => permitted(r,u,item,op) &&
    (host || op !== "move" || !rights.turnOnly || (character(item) && s.pieces[s.turn] === item));
  if (host && t === "follow") {
    signal(u, { type: "follow", uid: s.uid, x, y, w: num(a.w, 10, 1e6) });
    return "signal";
  }
  if (t === "syncAsk") {
    if (!host)
      for (const [out, v] of peers)
        if (v.host && v.key === u.key)
          safeWrite(out,
            "event: signal\ndata: " +
              JSON.stringify({ type: "syncAsk" }) +
              "\n\n",
          );
    return "signal";
  }
  if (t === "drag") {
    if(p)guard(rules.visible(r,s,u,p));
    guard(a.uid === s.uid && p && !p.lock && !p.hidden && can(p, "move"));
    signal(u, { type: "drag", id: p.id, x, y });
    return "signal";
  }
  const isValidImageAsset = (file) =>
    !file ||
    (/^[a-f0-9]{32}\.(png|jpe?g|webp|gif)$/i.test(file) &&
      r.assets.some((v) => v.file === file && (host || v.shared || v.uploader === u.pid)));
  if (t === "profile") {
    let avatarChanged = false;
    r.avatars ??= {};
    if (a.avatar !== undefined) {
      const av = str(a.avatar, 64);
      const prevAv = r.avatars[u.pid] || "";
      if(a.portraitTarget){
        const target=s.pieces.find(v=>v.id===a.portraitTarget);
        guard(a.uid===s.uid && character(target) && target.owner===u.pid && can(target,"change") && (rights.avatar||rights.upload) && (!av||isValidImageAsset(av)));
        stale(r,a);
        target.file=av;target.ratio=1;
      }
      if (!a.portraitTarget && av !== prevAv) {
        guard(host || rights.avatar || rights.upload);
        guard(!av || isValidImageAsset(av));
        if (av) r.avatars[u.pid] = av;
        else delete r.avatars[u.pid];
        avatarChanged = true;
      }
    }
    for (let v of people(u.key))
      if (v.pid === u.pid) {
        v.name = str(a.name, 24);
        v.color = color(a.color);
        if (avatarChanged) v.avatar = r.avatars[u.pid] || "";
      }
    const account=u.account;
    if(account&&recoveries[account]){
      Object.assign(recoveries[account],{name:str(a.name,24),color:color(a.color)});
      saveRecoveries();
    }
    // The action handler persists profile and token changes once.
    return;
  }
  if (t === "pointer" || t === "distance") {
    signal(u, {
      type: t,
      name: u.name,
      color: u.color,
      x,
      y,
      x2: xy(a.x2),
      y2: xy(a.y2),
      label: str(a.label),
    });
    return "signal";
  }
  if (t === "chat") {
    if (str(a.text)) log(str(a.text, 1600));
    return;
  }
  if (t === "roll") {
    log(...engine.roll(a.formula, a.mode, u.color));
    return;
  }
  if (host) {
    switch (t) {
      case "custom":
      case "policy": {
        const policy = Object.fromEntries(
          [
            "move", "turnOnly", "reimport",
            "draw",
            "note",
            "stats",
            "create",
            "own",
            "remove",
            "upload",
            "avatar",
            "importSheet",
            "change",
            "uploadAll",
            ...layers.flatMap((v) =>
              ["move", "stats", "create", "remove", "change"].map(
                (k) => "deny_" + v + "_" + k,
              ),
            ),
          ].map((k) => [k, !!a[k]]),
        );
        if (t === "custom") {
          guard(valid(a.pid));
          r.custom ??= {};
          if (a.reset) delete r.custom[a.pid];
          else r.custom[a.pid] = policy;
        } else {
          r.perms = policy;
          r.approve = !!a.approve;
        }
        return;
      }
      case "enablePack": {
        r.packs ??= [];
        if (a.remove) r.packs = r.packs.filter((p) => p.id !== a.id);
        else {
          guard(
            Array.isArray(a.entries) &&
              a.entries.length &&
              a.entries.length <= 60 &&
              r.packs.length < 24,
          );
          r.packs.push({
            id: id(),
            title: str(a.title),
            entries: a.entries
              .filter((v) => v && typeof v === "object")
              .map((v) => ({
                name: str(v.name),
                formula: str(v.formula, 96),
                text: str(v.text, 500),
              })),
          });
        }
        return;
      }
      case "useAsset": {
        const other = db.rooms[a.other];
        guard(valid(a.other) && other);
        const v = other.assets?.find((b) => b.file === a.file);
        guard(v && !has(a.file));
        r.assets.push({ ...v, shared: false });
        return;
      }
      case "video": {
        guard(has(a.file) && /\.(mp4|webm)$/.test(a.file));
        r.videos ??= {};
        r.videos[a.file] = {
          paused: !!a.paused,
          muted: !!a.muted,
          loop: !!a.loop,
          rate: num(a.rate, 0.25, 3),
          at: Date.now(),
          offset: num(a.offset, 0, 1e6),
        };
        return;
      }
      case "mix": {
        guard(a.uid===s.uid&&Array.isArray(a.tracks) && a.tracks.length <= 6);
        r.mix = a.tracks.map((t) => {
          guard(r.assets.some((f) => f.file === t.file && f.layer === "audio"));
          let old = r.mix?.find((v) => v.file === t.file);
          return {
            file: t.file,
            gain: num(t.gain, 0, 100),
            loop: !!t.loop,
            paused: !!t.paused,
            offset: num(t.offset, 0, 1e6),
            time: Date.now(),
          };
        });
        return;
      }
      case "generate": {
        const stage = scene(str(a.name) || "سیاه‌چال");
        stage.uid = id();
        engine.layout(stage, a, id);
        r.current = r.scenes.push(stage) - 1;
        return;
      }
      case "preset": {
        const stage = scene(str(a.name));
        stage.uid = id();
        let variants = [
          ["shield", "axe", "wand-sparkles", "heart"],
          ["skull", "skull", "ghost", "bug"],
          ["tree-pine", "tent", "flag", "flame"],
        ];
        let variant = num(a.variant, 0, 2) | 0;
        let icons = variants[variant];
        stage.pieces = icons.map((icon, i) => ({
          id: id(),
          name: ["گروه", "دشمن", "شیء"][variant] + " " + (i + 1),
          icon,
          x: 592 + (i % 2) * 250,
          y: 415 + Math.floor(i / 2) * 185,
          color: ["#77ebc7", "#fb8981", "#ffca86"][variant] || "#a399ef",
          size: 1,
          layer: variant === 2 ? "prop" : "character",
          hp: 12,
          max: 12,
          init: 12 - i,
        }));
        r.current = r.scenes.push(stage) - 1;
        return;
      }
      case "background":
        guard(!a.file || a.file === "map.png" || has(a.file));
        r.backdrop = a.file || "";
        r.background = color(a.color);
        return;
      case "saveKit": {
        guard(a.uid === s.uid && Array.isArray(a.ids));
        r.prefabs ??= [];
        let items = structuredClone(
            s.pieces.filter((b) => a.ids.includes(b.id)),
          ),
          marks = structuredClone(s.marks.filter((b) => a.ids.includes(b.id)));
        guard(items.length + marks.length > 0 && str(a.name));
        r.prefabs.push({
          id: id(),
          name: str(a.name),
          folder: str(a.folder),
          items,
          marks,
        });
        return;
      }
      case "removeKit":
        r.prefabs = (r.prefabs || []).filter((b) => b.id !== a.id);
        return;
      case "manageFiles": {
        guard(Array.isArray(a.files));
        let group = r.assets.filter((v) => a.files.includes(v.file));
        if (a.remove) {
          if (a.force) {
            for (const v of group) detachAsset(r, v.file);
          } else {
            guard(group.every((v) => !inUse(r, v.file)));
          }
          r.assets = r.assets.filter((v) => !group.includes(v));
        } else
          for (let v of group) {
            if (a.folder !== undefined) v.folder = str(a.folder);
            if (a.access) v.shared = a.access === "share";
          }
        return;
      }
      case "admit":
      case "ban":
        guard(valid(a.pid));
        r.banned = r.banned.filter((v) => v !== a.pid);
        r.accepted = r.accepted.filter((v) => v !== a.pid);
        (t === "admit" ? r.accepted : r.banned).push(a.pid);
        return;
      case "resetAccess":
        r.banned = [];
        r.accepted = [];
        return;
      case "renameRoom":
        r.name = str(a.name);
        return;
      case "camera":
        guard(a.uid===s.uid);
        r.camera = { uid:s.uid,x, y, w: num(a.w, 10, 1e6), time: Date.now() };
        return;
      case "stopRoomAudio": {
        guard(a.uid===s.uid);
        const now=Date.now();
        if(r.music?.playing){
          r.music.offset=(r.music.offset||0)+Math.max(0,now-r.music.time)/1000;
          r.music.playing=false;
        }
        for(const track of r.mix||[])if(!track.paused){
          track.offset+=Math.max(0,now-track.time)/1000;
          track.paused=true;
        }
        if(s.weather)s.weather.ambience="off";
        return;
      }
      case "musicLevel":
        guard(a.uid===s.uid);
        r.musicLevel=num(a.value,0,100);
        return;
      case "ambience":
        guard(a.uid===s.uid&&["auto","rain","snow","off"].includes(a.kind));
        s.weather??={kind:"clear"};
        s.weather.ambience=a.kind;
        s.weather.ambienceVolume=num(a.value,0,100);
        return;
      case "music":
        guard(a.uid===s.uid&&(!a.file||r.assets.some(v=>v.file===a.file&&v.layer==="audio")));
        r.music = {
          file: a.file,
          playing: !!a.playing,
          time: Date.now(),
          offset: num(a.offset, 0, 1e6),
        };
        return;
      case "timer":
        r.timer = a.seconds ? Date.now() + num(a.seconds, 1, 86400) * 1000 : 0;
        return;
      case "asset": {
        const v = r.assets.find((v) => v.file === a.file);
        guard(v);
        if (a.remove) {
          if (a.force) detachAsset(r, v.file);
          else guard(!inUse(r, v.file));
          r.assets.splice(r.assets.indexOf(v), 1);
        } else
          Object.assign(v, {
            name: str(a.name),
            tags: str(a.tags, 200),
            collection: str(a.collection),
            description: str(a.description, 300),
            defaultSize: num(a.defaultSize || 1, 0.1, 100),
            folder: str(a.folder),
            shared: !!a.shared,
            ...(a.purpose !== undefined ? { purpose: str(a.purpose, 24) } : {}),
          });
        return;
      }
      case "importScene": {
        guard(valid(a.source) && db.rooms[a.source]);
        let source = db.rooms[a.source];
        init(source);
        let copy = structuredClone(source.scenes[Number(a.i)]);
        guard(copy);
        copy.uid = id();
        const used = new Set([copy.map, ...copy.pieces.map((p) => p.file)]);
        for (const v of source.assets)
          if (used.has(v.file) && !has(v.file))
            r.assets.push({ ...v, shared: false });
        delete copy.bench;
        for (const p of copy.pieces){ p.owner = "";delete p.heroKey; }
        r.current = r.scenes.push(copy) - 1;
        return;
      }
      case "transferParty":{
        stale(r,a);
        guard(a.uid===s.uid && Array.isArray(a.ids));
        const dest=r.scenes.find(v=>v.uid===a.destination);
        rules.check(dest && dest!==s,"صحنهٔ مقصد را انتخاب کنید");
        const ids=new Set(a.ids);
        const party=s.pieces.filter(v=>ids.has(v.id)&&character(v));
        rules.check(party.length && party.length===ids.size,"حداقل یک شخصیت انتخاب کنید");
        rules.check(![...dest.pieces,...(dest.bench||[])].some(v=>ids.has(v.id)),"نسخه‌ای با همین شناسه در مقصد وجود دارد. صحنهٔ دیگری انتخاب کنید.");
        rules.check(!party.some(v=>v.heroKey&&[...dest.pieces,...(dest.bench||[])].some(b=>b.owner===v.owner&&(b.heroKey===v.heroKey||(b.heroKey&&dest.pieces.includes(b))))),"این شخصیت از قبل در مقصد وجود دارد.");
        const fromActive=s.pieces[s.turn]?.id,toActive=dest.pieces[dest.turn]?.id;
        const x=(dest.mapX||0)+(dest.mapW||1536)/2,y=(dest.mapY||0)+(dest.mapH||1024)/2;
        const g=1536/(dest.grid||24),columns=Math.ceil(Math.sqrt(party.length));
        const groups=new Map();
        const moved=structuredClone(party);
        for(const [i,v] of moved.entries()){
          if(!ids.has(v.parent))v.parent="";
          if(v.group){if(!groups.has(v.group))groups.set(v.group,id());v.group=groups.get(v.group)}
          if(v.rules)v.rules.opportunities=[];
          if(!a.keep){
            v.x=x+(i%columns-(columns-1)/2)*g;
            v.y=y+(Math.floor(i/columns)-(Math.ceil(party.length/columns)-1)/2)*g
          }
        }
        s.pieces=s.pieces.filter(v=>!ids.has(v.id));
        for(const v of s.pieces){
          if(ids.has(v.parent))v.parent="";
          if(v.rules?.opportunities)v.rules.opportunities=v.rules.opportunities.filter(key=>!ids.has(key))
        }
        dest.pieces.push(...moved);
        sortInitiative(s,fromActive);sortInitiative(dest,toActive||fromActive);
        history.delete(s);history.delete(dest);r.current=r.scenes.indexOf(dest);return;
      }
      case "scene":
        r.current = num(a.i, 0, r.scenes.length - 1) | 0;
        return;
      case "new":
      case "duplicateScene": {
        let c = t === "new" ? scene(str(a.name)) : structuredClone(s);
        c.uid = id();
        c.name = str(a.name);
        if (t === "new" && a.map) {
          guard(bundledMap(a.map) || has(a.map));
          c.map = a.map;
          c.mapW = 1536;
          c.mapH = builtInMaps.has(a.map) ? 1024 : num(Math.round(1536 / num(a.ratio, 0.01, 100)), 5, 50000);
        }
        r.current = r.scenes.push(c) - 1;
        return;
      }
      case "removeScene":
        guard(r.scenes.length > 1);
        r.scenes.splice(r.current, 1);
        r.current = 0;
        return;
    }
  }
  guard(a.uid === s.uid);
  if (!host) {
    if(t==="libraryHero") guard(valid(a.heroKey));
    else if (t==="rule") guard(character(p)&&can(p,"stats"));
    else if (t === "piece")
      guard(
        !p &&
          rights.create &&
          (!a.layer || layers.slice(0, -1).includes(a.layer)) &&
          !rights["deny_" + (a.layer || "character") + "_create"],
      );
    else if (t === "character" || t === "health") guard(character(p) && can(p, "stats"));
    else if (t === "adjust") guard(p && !p.lock && can(p, "change"));
    else if (["move", "stats", "remove", "resource"].includes(t))
      guard(p && can(p, t === "resource" ? "stats" : t));
    else
      guard(
        (["draw", "note"].includes(t) && rights[t]) ||
          (t === "measure" && rights.draw),
      );
  }
  stale(r,a);
  if(!host&&p)guard(rules.visible(r,s,u,p));
  if (!history.has(s)) history.set(s, [[], []]);
  const [past, future] = history.get(s);
  if (t === "undo" || t === "redo") {
    const [from, to] = t === "undo" ? [past, future] : [future, past];
    if (from.length) {
      to.push(structuredClone(s));
      for (const k of Object.keys(s)) delete s[k];
      Object.assign(s, from.pop());
    }
    return;
  }
  if (p && (t === "character" || t === "stats") && a.file !== undefined) {
    const file = str(a.file,64);
    guard(!file || file===p.file || file==="map.png" || isValidImageAsset(file));
    if(!host && file!==p.file) guard(can(p,"change"));
  }
  const old = structuredClone(s);
  const active = s.pieces[s.turn]?.id;
  const ids = new Set(host && Array.isArray(a.ids) ? a.ids : [a.id]);
  const selected = () => s.pieces.filter((b) => ids.has(b.id));
  const clampTurn = () => {
    s.turn = Math.max(
      0,
      s.pieces.findIndex((b) => b.id === active),
    );
  };
  switch (t) {
    case "libraryHero": {
      guard(!host && valid(a.heroKey) && typeof a.heroKey==="string");
      const owned=s.pieces.filter(v=>character(v)&&v.owner===u.pid);
      const current=owned.find(v=>v.heroKey);
      const match=owned.find(v=>v.heroKey===a.heroKey);
      const stored=(s.bench||[]).find(v=>v.owner===u.pid&&v.heroKey===a.heroKey);
      const allowedToCreate=(rights.create||rights.importSheet)&&!rights.deny_character_create;
      const assertFree=v=>{
        rules.check(!v.lock&&!v.hidden,"این شخصیت مخفی یا قفل است.");
        rules.check(!v.parent&&!s.pieces.some(b=>b.parent===v.id),"ابتدا اتصال مهره را جدا کنید.");
      };
      if(a.linkId){
        const source=owned.find(v=>v.id===a.linkId);
        guard(source&&!source.heroKey&&!current&&!stored&&!source.lock&&!source.hidden&&can(source,"stats")&&allowedToCreate);
        source.heroKey=a.heroKey;
        break;
      }
      if(match&&!a.refresh) return "signal";
      if(match){
        guard(!match.lock&&!match.hidden&&can(match,"stats")&&can(match,"change"));
      }else{
        rules.check(allowedToCreate,"گرداننده باید مجوز ورود برگه یا ایجاد شخصیت را فعال کند.");
        rules.check(rights.create||owned.length===(current?1:0),"مهرهٔ فعلی را ابتدا به فهرست شخصیت‌ها اضافه کنید.");
        if(current){
          assertFree(current);
          guard(!rights.deny_character_stats);
          rules.check((s.bench||[]).filter(v=>v.owner===u.pid).length<50||stored,"ظرفیت شخصیت‌های ذخیره‌شدهٔ صحنه پر است.");
        }
      }
      const offset=s.pieces.filter(character).length;
      let target=match||stored;
      if(!target||a.refresh){
        guard(!a.refresh||match);
        const file=str(a.file,64);
        guard(!file||file===match?.file||((rights.avatar||rights.upload)&&isValidImageAsset(file)));
        guard(str(a.name)&&a.dnd&&typeof a.dnd==="object");
        const values={
          name:str(a.name),dnd:buildDndSheet(a.dnd,match?.dnd),hp:num(a.hp??a.max??1,0,99999),
          max:num(a.max??1,1,99999),init:num(a.init,-99,999),sheet:str(a.sheet,6000),
          file,ratio:1,color:color(a.color),icon:/^[a-z-]{1,24}$/.test(a.icon)?a.icon:"shield"
        };
        if(match){
          target={...match,...values};protectSheet(r,target,match);
        }else{
          target={...values,id:id(),owner:u.pid,heroKey:a.heroKey,layer:"character",size:1,
            x:(s.mapX||0)+Math.min((s.mapW||1536)/2,560)+(offset%5)*64,
            y:(s.mapY||0)+Math.min((s.mapH||1024)/2,480)+Math.floor(offset/5)*64,
            order:0,angle:0,flip:false,hidden:false,labelSize:13,opacity:100,lock:false,status:"",privateNotes:"",light:0,parent:""};
        }
        health(target);rules.reconcile(target);
      }
      if(match)Object.assign(match,target);
      else {
        const bench=(s.bench||[]).filter(v=>v!==stored);
        if(current){
          target.x=current.x;target.y=current.y;
          bench.push(current);
          s.pieces=s.pieces.filter(v=>v!==current);
        }
        s.bench=bench;
        s.pieces.push(target);
        for(const v of s.pieces)if(v.rules?.opportunities&&current)v.rules.opportunities=v.rules.opportunities.filter(key=>key!==current.id);
      }
      sortInitiative(s,current&&current.id===active?target.id:active);
      break;
    }

    case "rule":{
      const draft=structuredClone(s);
      const message=rules.run(r,draft,u,a,buildDndSheet);
      Object.assign(s,draft);
      a.to="gm";log(p.name+" · "+message);
      break
    }
    case "placeKit": {
      let k = r.prefabs?.find((v) => v.id === a.id);
      guard(k);
      const all = [...k.items, ...k.marks];
      guard(all.length > 0);
      const cx = all.reduce((v, b) => v + b.x, 0) / all.length,
        cy = all.reduce((v, b) => v + b.y, 0) / all.length;
      let dx = x - cx,
        dy = y - cy,
        map = new Map(k.items.map((v) => [v.id, id()])),
        groups = new Map();
      for (let b of structuredClone(k.items)) {
        if (b.group && !groups.has(b.group)) groups.set(b.group, id());
        s.pieces.push({
          ...b,
          heroKey:undefined,
          id: map.get(b.id),
          x: b.x + dx,
          y: b.y + dy,
          parent: map.get(b.parent) || "",
          group: groups.get(b.group) || "",
        });
      }
      for (let m of k.marks)
        s.marks.push({
          ...structuredClone(m),
          id: id(),
          x: m.x + dx,
          y: m.y + dy,
          points: m.points.map(([x, y]) => [x + dx, y + dy]),
        });
      break;
    }
    case "remove":
      guard(p && !p.lock);
      s.pieces = s.pieces.filter((b) => b !== p);
      clampTurn();
      break;
    case "effects": {
      guard(p);
      p.rings = Array.isArray(a.rings) ? a.rings.slice(0, 6).map(color) : [];
      p.height = num(a.height, -9999, 9999);
      p.heightLabel = !!a.heightLabel;
      p.range = num(a.range, 0, 9999);
      p.rangeColor = color(a.rangeColor);
      p.rangeShape = str(a.rangeShape);
      p.arc = num(a.arc || 360, 1, 360);
      p.facing = num(a.facing, -360, 360);
      p.secondary = !!a.secondary;
      p.light = num(a.light, 0, 100);
      p.personal = !!a.personal;
      break;
    }
    case "resource": {
      guard(p);
      p.resources ??= [];
      const v = p.resources.find((b) => b.id === a.resource);
      if (a.remove) {
        guard(host);
        p.resources = p.resources.filter((b) => b !== v);
      } else if (v) {
        const hasVal = a.value !== undefined && a.value !== null && a.value !== "";
        v.value = num(
          hasVal ? a.value : v.value + num(a.delta, -99999, 99999),
          0,
          v.max,
        );
      } else {
        guard(host && str(a.name) && p.resources.length < 12);
        let max = num(a.max, 1, 99999);
        p.resources.push({
          id: id(),
          name: str(a.name),
          color: color(a.color),
          value: num(a.value, 0, max),
          max,
          kind: str(a.kind),
        });
      }
      break;
    }
    case "weather":
      s.weather = {
        ambience:["auto","rain","snow","off"].includes(a.ambience)?a.ambience:"auto",
        ambienceVolume:num(a.weatherLevel??35,0,100),
        kind: str(a.kind),
        density: num(a.density, 0, 100),
        wind: num(a.wind, -100, 100),
        speed: num(a.speed, 1, 10),
        opacity: num(a.opacity, 1, 100),
        mapOnly: !!a.mapOnly,
      };
      break;
    case "regions": {
      guard(Array.isArray(a.regions) && a.regions.length <= 80);
      const clean = a.regions.map((spans) => ({
        id: id(),
        type: "cloud",
        shape: "region",
        points: [],
        unit: num(a.unit, 0.01, 500),
        x,
        y,
        spans: (Array.isArray(spans) ? spans : []).map(([j, start, end]) => [
          num(j, 0, 400),
          num(start, 0, 260),
          num(end, 0, 260),
        ]),
      }));
      s.marks.push(...clean);
      break;
    }
    case "walls": {
      guard(a.lines?.length > 0 && a.lines.length <= 700);
      let marks = a.lines.map(([x, y, a, b]) => ({
        id: id(),
        type: "wall",
        x: xy(x),
        y: xy(y),
        width: 5,
        points: [[xy(a), xy(b)]],
        auto: true,
      }));
      if (a.replace) s.marks = s.marks.filter((m) => !m.auto);
      s.marks.push(...marks);
      break;
    }
    case "fogEdit": {
      const m = s.marks.find(
        (m) => m.id === a.id && m.type.startsWith("cloud"),
      );
      guard(m);
      if (a.op === "invert")
        m.type = m.type === "cloud" ? "cloud-off" : "cloud";
      if (a.op === "front") {
        s.marks = s.marks.filter((v) => v !== m);
        s.marks.push(m);
      }
      if (a.op === "back") {
        s.marks = s.marks.filter((v) => v !== m);
        s.marks.unshift(m);
      }
      break;
    }
    case "rename":
      s.name = str(a.name);
      break;
    case "map":
      guard(!a.file || bundledMap(a.file) || has(a.file));
      s.map = a.file;
      s.mapW = num(a.w || 1536, 5, 50000);
      s.mapH = num(a.h || 1024, 5, 50000);
      s.mapX = x;
      s.mapY = y;
      break;
    case "grid":
      Object.assign(s, {
        grid: num(a.grid, 0, 300),
        snap: !!a.snap,
        kind: str(a.kind),
        dx: xy(a.dx),
        dy: xy(a.dy),
        gridColor: color(a.gridColor),
        alpha: num(a.alpha, 0, 100),
        unit: str(a.unit, 12),
        step: num(a.step, 0.01, 1000),
        metric: str(a.metric),
        bg: color(a.bg),
        gridWidth: num(a.gridWidth || 1, 0.25, 8),
        lineStyle: str(a.lineStyle),
        fogColor: color(a.fogColor || "#131526"),
        fogOpacity: num(a.fogOpacity ?? 55, 5, 100),
        dynamic: !!a.dynamic,
        useFogWalls: !!a.useFogWalls,
      });
      break;
    case "move": {
      guard(p && !p.lock);
      let dx = x - p.x,
        dy = y - p.y;
      if (p.group)
        for (let b of s.pieces)
          if (b.group === p.group && !b.lock && can(b,"move"))
            ids.add(b.id);
      for (let j = 0; j < s.pieces.length; j++) {
        let before = ids.size;
        for (let b of s.pieces) if (ids.has(b.parent) && !b.lock && (host || can(b,"move"))) ids.add(b.id);
        if (before === ids.size) break;
      }
      if(["movement","range","gear","death","conditions"].some(k=>rules.enabled(r,k))){
      const planned=structuredClone(s);
      for(const b of planned.pieces)if(ids.has(b.id)&&!b.lock&&can(s.pieces.find(v=>v.id===b.id),"move")){
        rules.move(r,planned,b,b.x+dx,b.y+dy)
      }
      for(const b of s.pieces){const after=planned.pieces.find(v=>v.id===b.id);if(after.rules)b.rules=after.rules}}
      for (let b of selected())
        if (!b.lock && can(b,"move")) {
          b.x += dx;
          b.y += dy;
        }
      break;
    }
    case "adjust": {
      guard(p);
      Object.assign(p, {
        size: num(a.size, 0.1, 200),
        angle: num(a.angle, -360, 360),
        flip: !!a.flip,
        color: color(a.color),
        opacity: num(a.opacity, 5, 100),
        name: str(a.name),
        description: str(a.description, 300),
      });
      break;
    }
    case "barrier": {
      let wall = s.marks.find(
        (m) => m.id === a.id && ["wall", "door"].includes(m.type),
      );
      guard(wall);
      const top = a.top === "" ? null : num(a.top,-9999,9999);
      const bottom = a.bottom === "" ? null : num(a.bottom,-9999,9999);
      guard(top == null || bottom == null || top >= bottom);
      Object.assign(wall,{top,bottom});
      break;
    }
    case "health": {
      guard(character(p) && ["damage","heal","temp"].includes(a.mode));
      const amount=Number(a.amount);
      guard(Number.isInteger(amount) && amount>=0 && amount<=99999);
      rules.check(host||!rules.on(r,"death",p)||!p.rules?.dead,"بازگرداندن شخصیت مرده با گرداننده است");
      health(p);
      const temp=p.dnd?.tempHp||0;
      if(a.mode==="temp"){
        p.dnd ??= buildDndSheet({});
        p.dnd.tempHp=Math.min(9999,amount);
      } else if(a.mode==="heal") p.hp+=amount;
      else if(["defense","conditions","death","magic"].some(k=>rules.on(r,k,p))){
        const msg=rules.damage(r,p,amount,a.element,!!a.critical);a.to="gm";log(p.name+" · "+msg);
      }else {
        const used=Math.min(temp,amount);
        if(used) p.dnd.tempHp-=used;
        p.hp-=amount-used;
      }
      health(p);
      break;
    }
    case "character": {
      guard(p);
      p.dnd = buildDndSheet(a, p.dnd);
      if (a.hp !== undefined && a.hp !== null && a.hp !== "") p.hp = num(a.hp,0,99999);
      if (a.max !== undefined && a.max !== null && a.max !== "")
        p.max = num(a.max, 1,99999);
      if (a.init !== undefined && a.init !== null && a.init !== "")
        p.init = num(a.init, -99, 999);
      if (can(p,"change") && a.name !== undefined && str(a.name)) p.name = str(a.name);
      if (a.sheet !== undefined) p.sheet = str(a.sheet, 6000);
      if (a.file !== undefined) {
        const img = str(a.file, 64);

        p.file = img;
        if ((host || can(p,"change")) && a.ratio !== undefined) p.ratio = num(a.ratio || 1, 0.01, 100);
      }
      break;
    }
    case "stats":
      guard(p);
      Object.assign(p, {
        hp: num(a.hp ?? p.hp,0,99999),
        status: str(a.status ?? p.status),
        sheet: str(a.sheet ?? p.sheet, 6000),
      });
      if (a.file !== undefined) {
        const img = str(a.file, 64);

        p.file = img;
        if ((host || can(p,"change")) && a.ratio !== undefined) p.ratio = num(a.ratio || 1, 0.01, 100);
      }
      break;
    case "piece": {
      guard(host || !p);
      guard(
        !a.file ||
          a.file === "map.png" ||
          r.assets.some((v) => v.file === a.file && (host || v.shared)),
      );
      const item = {
        ...(a.dnd && typeof a.dnd === "object"
          ? {
              dnd: buildDndSheet(a.dnd, p?.dnd),
            }
          : {}),
        name: str(a.name),
        description: str(a.description, 300),
        icon: /^[a-z-]{1,24}$/.test(a.icon) ? a.icon : "shield",
        color: color(a.color),
        max: num(a.max ?? 1, 1,99999),
        hp: num(a.hp ?? a.max ?? 1,0,99999),
        init: num(a.init, -99, 999),
        size: a.size === undefined || a.size === null || a.size === "" ? 1 : num(a.size, 0.1, 200),
        labelSize: num(a.labelSize || 13, 8, 72),
        ratio: num(a.ratio || 1, 0.01, 100),
        lock: host && !!a.lock,
        layer: layers.slice(0, -1).includes(a.layer) ? a.layer : "character",
        file: a.file || "",
        angle: num(a.angle, -360, 360),
        flip: !!a.flip,
        hidden: host && !!a.hidden,
        owner: host ? str(a.owner) : u.pid,
        status: str(a.status),
        sheet: str(a.sheet, 6000),
        privateNotes: host ? str(a.privateNotes, 6000) : "",
        light: host ? num(a.light, 0, 100) : 0,
        parent: host && a.parent !== a.id ? str(a.parent) : "",
        opacity: num(a.opacity ?? 100, 5, 100),
        order: num(a.order, -5000, 5000),
      };
      if(character(item)) {
        if(!item.dnd && p?.dnd) item.dnd=structuredClone(p.dnd);
        health(item);
      }
      if (p && item.parent) {
        let b = s.pieces.find((v) => v.id === item.parent);
        const visited = new Set([p.id]);
        while (b) {
          guard(!visited.has(b.id));
          visited.add(b.id);
          b = s.pieces.find((v) => v.id === b.parent);
        }
      }
      if(p&&(p.owner!==item.owner||!character(item)))delete p.heroKey;
      if (p) Object.assign(p, item);
      else s.pieces.push({ ...item, x, y, id: id() });
      s.pieces.sort((a, b) => b.init - a.init);
      clampTurn();
      if (
        !s.pieces[s.turn] ||
        (s.pieces[s.turn].layer && s.pieces[s.turn].layer !== "character")
      )
        s.turn = Math.max(
          0,
          s.pieces.findIndex((v) => !v.layer || v.layer === "character"),
        );
      break;
    }
    case "batch": {
      let group = id();
      if (a.op === "delete") s.pieces = s.pieces.filter((b) => !ids.has(b.id));
      else if (a.op === "copy") {
        let map = new Map(selected().map((b) => [b.id, id()]));
        for (let b of selected())
          s.pieces.push({
            ...structuredClone(b),
            heroKey:undefined,
            id: map.get(b.id),
            group: "",
            parent: map.get(b.parent) || "",
            x: b.x + 64,
            y: b.y + 64,
          });
      } else
        for (let b of selected()) {
          if (["hidden", "flip", "lock"].includes(a.op)) b[a.op] = !b[a.op];
          if (a.op === "group" || a.op === "ungroup")
            b.group = a.op === "group" ? group : "";
          if (a.op === "rotate") b.angle = ((b.angle || 0) + 45) % 360;
          if (a.op === "back")
            b.order = Math.max(
              -5000,
              Math.min(0, ...s.pieces.map((v) => v.order || 0)) - 1,
            );
          if (a.op === "front")
            b.order = 1 + Math.max(0, ...s.pieces.map((v) => v.order || 0));
        }
      clampTurn();
      break;
    }
    case "next": {
      const chars = s.pieces.filter((v) => !v.layer || v.layer === "character");
      if (chars.length) {
        let i = chars.findIndex((v) => v.id === active) + 1;
        if (i >= chars.length) {
          i = 0;
          s.round++;
        }
        s.turn = s.pieces.indexOf(chars[i]);
      }
      break;
    }
    case "round":
      s.round = 1;
      s.turn = Math.max(
        0,
        s.pieces.findIndex((v) => !v.layer || v.layer === "character"),
      );
      break;
    case "erase":
      s.marks = s.marks.filter((m) => m.id !== a.id);
      break;
    case "toggleDoor": {
      const m = s.marks.find((m) => m.id === a.id && m.type === "door");
      if (m) m.open = !m.open;
      break;
    }
    case "clear":
      s.marks = s.marks.filter((m) => !m.type.startsWith("cloud"));
      break;
    case "measure":
    case "draw":
    case "cloud":
    case "cloud-off":
    case "note":
    case "wall":
    case "door": {
      let m = {
        id: id(),
        type: t,
        x,
        y,
        text: str(a.text, 2000),
        color: color(a.color),
        points: (a.points || [])
          .slice(0, 5000)
          .map((v) => [xy(v[0]), xy(v[1])]),
        shape: str(a.shape),
        width: num(a.width, 1, 500),
        fill: !!a.fill,
        hidden: host && !!a.hidden,
        bold: !!a.bold,
        italic: !!a.italic,
        sticky: !!a.sticky,
        list: str(a.list),
        outline: color(a.outline || "#111321"),
        border: num(a.border ?? 4, 0, 26),
        rotation: num(a.rotation, -360, 360),
        underline: !!a.underline,
        strike: !!a.strike,
        align: str(a.align),
        font: str(a.font),
        opacity: num(a.opacity ?? 100, 1, 100),
      };
      if (t === "measure") guard(m.points.length === 1);
      if (host && m.shape === "region" && t.startsWith("cloud")) {
        m.spans = Array.isArray(a.spans)
          ? a.spans
              .slice(0, 12000)
              .filter((v) => Array.isArray(v))
              .map((v) => v.slice(0, 3).map((n) => num(n, 0, 321)))
          : [];
        m.unit = num(a.unit, 0.01, 500);
      }
      if (
        host &&
        a.replace &&
        s.marks.some((v) => v.id === a.replace && v.type === t)
      )
        s.marks = s.marks.filter((v) => v.id !== a.replace);
      s.marks.push(m);
      break;
    }
    default:
      throw Error();
  }
  if (
    t === "piece" ||
    t === "adjust" ||
    (t === "batch" && ["rotate", "flip"].includes(a.op))
  )
    engine.propagate(s, old, ids, child => can(child, "change"));
  if ((t==="stats" || t==="character") && character(p)) {
    if(!host) protectSheet(r,p,old.pieces.find(b=>b.id===p.id));
    health(p);
  }
  if(p&&["health","character","stats","piece"].includes(t))rules.reconcile(p);
  if(t==="next"||t==="round")rules.turn(r,s,t==="round");
  if (["character","batch","remove","placeKit"].includes(t)) {
    const next = old.pieces.slice(old.turn+1).find(v=>character(v) && s.pieces.some(b=>b.id===v.id));
    sortInitiative(s,s.pieces.some(v=>v.id===active) ? active : next?.id);
  }
  past.push(old);
  if (past.length > 40) past.shift();
  future.length = 0;
}

const mimes = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  pdf: "application/pdf",
  woff2: "font/woff2",
  svg: "image/svg+xml; charset=utf-8",
  jpeg: "image/jpeg",
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  webm: "video/webm",
  mp4: "video/mp4",
  m4a: "audio/mp4",
};
setInterval(() => {
  for (let out of [...peers.keys()]) safeWrite(out, ": ping\n\n");
}, 18000).unref();
async function serve(req, res) {
  function send(data = "", status = 200, mime = "text/plain; charset=utf-8") {
    res.writeHead(status, {
      "Content-Type": mime,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    });
    res.end(data);
  }
  function sendJson(data, status = 200) {
    return send(JSON.stringify(data), status, mimes.json);
  }
  function sendErr(status, code, message) {
    return sendJson({ ok: false, code, error: message }, status);
  }
  function serveFile(filePath, mime) {
    if (!fs.existsSync(filePath)) return send("Not found", 404);
    return send(fs.readFileSync(filePath), 200, mime);
  }
  try {
    const external = !!req.socket.encrypted;
    if (external && req.headers.host !== new URL(portal).host)
      return send("Forbidden", 403);
    const local = isLocalRequest(req);
    const dmPassActive = !!readDmPass();
    const url = new URL(req.url, "http://localhost"),
      path = decodeURIComponent(url.pathname).slice(1),
      get = (n) => url.searchParams.get(n),
      key = get("room"),
      room = db.rooms[key],
      host = !url.searchParams.has("cast") && (dmPassActive ? hasValidDmSession(req) : local && get("gm") === gm),
      isApi = path.startsWith("api/");
    if (
      req.headers.origin &&
      req.headers.origin !== (external ? portal : "http://" + req.headers.host)
    )
      return isApi
        ? sendErr(403, "origin_forbidden", "Cross-origin request blocked")
        : send("Forbidden", 403);
    // Welcome and the game share one Node process and one room database.
    const landing = path==="welcome" || path==="welcome/";
    const redirect=location=>{res.writeHead(302,{Location:location,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});return res.end()};
    if(!path&&!key)return redirect("/welcome");
    if(landing)return serveFile("welcome/index.html",mimes.html);
    const preferred=get("lang")==="en"?"en":get("lang")==="fa"?"fa":"";
    const suffix=preferred?"&lang="+preferred:"";
    if(path==="welcome/status")return sendJson({local,manager:host||local&&!dmPassActive,canCreate:local||host||dmPassActive,loginForBook:local && dmPassActive && !host && !!resolveBookPath()});
    if(path==="welcome/create"||path==="welcome/join"){
      if(req.method!=="POST"||!req.headers["content-type"]?.startsWith("application/json"))return sendJson({},405);
      const data=JSON.parse((await readBody(req,2048)).toString("utf8"));
      if(path==="welcome/create"){
        if(!host&&!(local&&!dmPassActive))return sendJson({},403);
        const name=str(data.name,60);
        if(!name)return sendJson({},400);
        const k=create(name);
        return sendJson({key:k,code:db.rooms[k].joinCode,name,play:dmPassActive?"/?room="+k:"/play?room="+k});
      }
      const ip=req.socket.remoteAddress, now=Date.now();
      for(const [addr,rec] of codeAttempts)if(rec.until<now)codeAttempts.delete(addr);
      const rec=codeAttempts.get(ip)||{count:0,until:now+60000};
      if(rec.count>=20)return sendJson({},429);
      const code=String(data.code||"").replace(/[\s-]/g,"").toUpperCase();
      const found=/^[A-HJ-NP-Z2-9]{8}$/.test(code)&&Object.entries(db.rooms).find(([,v])=>v.joinCode===code);
      if(!found){rec.count++;codeAttempts.set(ip,rec);return sendJson({},404)}
      return sendJson({key:found[0]});
    }
    if(/^welcome\/(board|sheet|turn|dice|guide)-(fa|en)\.jpg$/.test(path))return serveFile(path,mimes.jpg);
    if (builtInMaps.has(path) || mapPreviews.has(path)) {
      // Stream the bundled files so simultaneous joins do not block the game loop.
      const file = fs.createReadStream(path);
      file.once("error", () => res.headersSent ? res.destroy() : send("Not found", 404));
      res.once("close", () => file.destroy());
      file.once("open", () => {
        res.writeHead(200, {
          "Content-Type": builtInMaps.has(path) ? mimes.png : mimes.jpg,
          "Cache-Control": "private, max-age=3600",
          "X-Content-Type-Options": "nosniff",
        });
        file.pipe(res);
      });
      return;
    }
    if(["welcome/maps.json","welcome/atlas.js","welcome/atlas.css","welcome/pixel.css","welcome/entry.css","welcome/guide.css","welcome/home.css","welcome/home.js","welcome/dnd.svg","welcome/dragon.png"].includes(path))
      return serveFile(path,mimes[path.split(".").pop()]);
    if(path==="library" && (!(host || (local && !dmPassActive)) || !resolveBookPath()))return redirect("/Guide.html?tab=book"+suffix);
    if(path==="play" && !local)return redirect("/welcome");
    if (path === "api/dm/status" && req.method === "GET") {
      return sendJson({ ok: true, passwordSet: dmPassActive, host });
    }
    if (path === "api/dm/login" && req.method === "POST") {
      if (!dmPassActive) {
        return sendErr(400, "dm_pass_not_set", "DM password is not set. Configure it from Start.cmd.");
      }
      const ip = String(req.socket.remoteAddress || "local");
      const now = Date.now();
      const att = dmAttempts.get(ip) || { count: 0, lockedUntil: 0 };
      if (att.lockedUntil > now) {
        const waitSec = Math.ceil((att.lockedUntil - now) / 1000);
        return sendErr(429, "dm_locked", `Too many failed attempts. Wait ${waitSec}s.`);
      }
      const rawBuf = await readBody(req, 8 * 1024);
      let body = {};
      try {
        body = JSON.parse(rawBuf.toString("utf8").replace(/^\uFEFF/, ""));
      } catch {
        return sendErr(400, "invalid_json", "Invalid JSON payload.");
      }
      if (!verifyDmPassword(String(body.password || ""))) {
        att.count += 1;
        if (att.count >= 5) {
          att.lockedUntil = now + 30000;
          att.count = 0;
        }
        dmAttempts.set(ip, att);
        return sendErr(401, "dm_wrong_password", "Incorrect DM password.");
      }
      dmAttempts.delete(ip);
      const token = crypto.randomBytes(24).toString("hex");
      dmSessions.set(token, { ip, createdAt: now, expiresAt: now + 7 * 24 * 3600 * 1000 });
      res.writeHead(200, {
        "Content-Type": mimes.json,
        "Set-Cookie": `dej_dm=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${7 * 24 * 3600}`,
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (path === "api/dm/logout" && req.method === "POST") {
      const tok = parseCookie(req, "dej_dm");
      if (tok) {
        dmSessions.delete(tok);
        for(const [out,peer] of peers) if(peer.session===tok) out.end();
      }
      res.writeHead(200, {
        "Content-Type": mimes.json,
        "Set-Cookie": "dej_dm=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
      });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (path === "api/import-sheet/status" && req.method === "GET") {
      const importer = loadImporter();
      if (!importer || typeof importer.getImporterStatus !== "function")
        return sendErr(503, "importer_unavailable", "Character sheet importer module is not available.");
      return sendJson(importer.getImporterStatus());
    }
    if (plugins.some((n) => path === "extensions/" + n))
      return serveFile(path, mimes.js);
    if (path === "fflate.js" || path === "i18n.js")
      return serveFile(path, mimes.js);
    if (path === "Guide.html" || path === "Features.html")
      return serveFile(path, mimes.html);
    if (path === "Guide.txt" || path === "Reference-license.txt")
      return serveFile(path, mimes.txt);
    if (path === "reference.json")
      return serveFile(path, mimes.json);
    if ((path === "book" && host) || path==="library") {
      book = book || resolveBookPath();
      if (!book || !fs.existsSync(book))
        return send("Reference PDF not found.", 404);
      const size = fs.statSync(book).size,
        m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ""),
        start = m ? +m[1] : 0,
        end = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (start > end) return send("", 416);
      res.writeHead(m ? 206 : 200, {
        "Accept-Ranges": "bytes",
        "Content-Type": mimes.pdf,
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": end - start + 1,
        ...(m
          ? { "Content-Range": "bytes " + start + "-" + end + "/" + size }
          : {}),
      });
      return fs
        .createReadStream(book, { start, end })
        .on("error", () => res.destroy())
        .pipe(res);
    }
    if (path === "favicon.ico") return send("", 204);
    if (!path && key && local && !url.searchParams.has("cast") && get("gm") && !host && valid(key) && room) {
      res.writeHead(302, {
        Location: dmPassActive ? "/?room=" + key : "/?room=" + key + "&gm=" + gm,
      });
      return res.end();
    }
    if (path==="play" && local) {
      const firstRoom = valid(key)&&room?key:Object.keys(db.rooms)[0];
      res.writeHead(302, {
        Location: "/?room="+firstRoom+(dmPassActive?"":"&gm="+gm)+suffix,
      });
      return res.end();
    }
    if (
      /^(app\.js|style\.css|map\.png|font\.woff2|icons\/[a-z0-9-]+\.svg)$/.test(
        path,
      )
    )
      return serveFile(path, mimes[path.split(".").pop()]);
    if (!room || !valid(key))
      return isApi
        ? sendErr(403, "missing_room", "Open the invitation link from the host.")
        : send("Open the invitation link from the host.", 403);
    init(room);
    if (!host && ["live","act","upload","api/import-sheet","api/import-sheet/apply"].includes(path) && !valid(get("client"))) return sendErr(403,"missing_client","Reload the invitation link.");
    const identity = valid(get("client"))
      ? accounts[get("client")]?.id || get("client")
      : get("client");
    const pid = host
      ? "gm"
      : crypto
          .createHash("sha256")
          .update(String(identity) + key)
          .digest("hex")
          .slice(0, 32);
    const u = {
      key,
      host,
      pid,
      color: color(get("color")),
      name: str(get("name"), 24) || (host ? "گرداننده" : "بازیکن"),
    };
    // Private library follows the same identity as linkStart/linkFinish across rooms.
    if(path==="api/heroes"){
      if(req.method!=="POST"||host||!valid(get("client"))||!valid(identity)||room.banned.includes(pid))
        return sendErr(403,"not_allowed","Invalid player");
      const folder="player-library/"+crypto.createHash("sha256").update(identity).digest("hex");
      const payload=JSON.parse((await readBody(req,11200000)).toString());
      const files=fs.existsSync(folder)?fs.readdirSync(folder).filter(n=>/^[a-f0-9]{32}[.]json$/.test(n)):[];
      if(payload.method==="getAll"){
        return sendJson(files.map(n=>JSON.parse(fs.readFileSync(folder+"/"+n,"utf8"))));
      }
      const h=payload.value;
      if(typeof h?.key!=="string"||!valid(h.key))return sendErr(400,"invalid","Invalid character");
      const file=folder+"/"+h.key+".json";
      if(payload.method==="delete"){
        if(fs.existsSync(file)){
          const saved=JSON.parse(fs.readFileSync(file,"utf8"));
          if((payload.version??0)!==(saved.version??0))return sendErr(409,"hero_changed","Another device updated this character.");
          fs.unlinkSync(file);
        }
        return sendJson(true)
      }
      if(payload.method!=="put"||typeof h.name!=="string"||!h.name.trim()||typeof h.dnd!=="object"||!h.dnd||
         (h.photo&&(!/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(h.photo)||typeof h.photo!=="string")))
        return sendErr(400,"invalid","Invalid character");
      // Detect edits from a second linked device before overwriting a sheet.
      const prior=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,"utf8")):null;
      if((payload.version??0)!==(prior?.version??0))return sendErr(409,"hero_changed","Another device updated this character.");
      h.version=(Number(prior?.version)||0)+1;
      const json=JSON.stringify(h);
      const used=files.filter(n=>n!==h.key+".json").reduce((n,f)=>n+fs.statSync(folder+"/"+f).size,0);
      if(used+Buffer.byteLength(json)>96000000)return sendErr(413,"quota","Library full");
      fs.mkdirSync(folder,{recursive:true});
      fs.writeFileSync(file+".tmp",json);
      fs.renameSync(file+".tmp",file);
      return sendJson(true);
    }
    if(!host)Object.defineProperty(u,"account",{value:identity});
    const joined=()=>people(key).some(v=>v.pid===pid);
    if(["api/import-sheet","api/import-sheet/apply"].includes(path)&&!joined())
      return sendErr(403,"join_first","Join the table first.");
    if (path === "api/import-sheet" && req.method === "POST") {
      if (!allowed(room, u))
        return sendErr(403, "not_allowed", "Waiting for host approval.");
      const rights = permissions(room, u);
      if (
        !host &&
        !(rights.create && !rights.deny_character_create) &&
        !rights.importSheet &&
        !rights.stats
      )
        return sendErr(
          403,
          "not_allowed",
          "Character sheet import requires DM permission.",
        );
      const importer = loadImporter();
      if (!importer || typeof importer.parseCharacterSheet !== "function")
        return sendErr(503, "importer_unavailable", "Character sheet importer module is not available.");
      const rawBuf = await readBody(req, 24 * 1024 * 1024);
      const ctFull = String(req.headers["content-type"] || "");
      const ctBase = ctFull.split(";")[0].trim().toLowerCase();
      let input = {};
      let opts = {
        mode: get("mode") || "auto",
        filename: get("filename") || String(req.headers["x-filename"] || ""),
        mimeType: get("mimeType") || "",
        provider: get("provider") || undefined,
        model: get("model") || undefined,
        lang: get("lang") === "en" ? "en" : "fa",
      };
      if (ctBase === "application/json") {
        let body;
        try {
          body = JSON.parse(rawBuf.toString("utf8").replace(/^\uFEFF/, ""));
        } catch {
          return sendErr(400, "invalid_json", "Invalid JSON payload.");
        }
        if (body.sample === true && typeof importer.buildSampleCharacter === "function") {
          const sampleRes = importer.buildSampleCharacter();
          return sendJson({ ...sampleRes, parsed: sampleRes.character });
        }
        if (body.mode) opts.mode = str(body.mode, 16);
        if (body.filename) opts.filename = str(body.filename, 180);
        if (body.mimeType) opts.mimeType = str(body.mimeType, 100);
        if (body.provider) opts.provider = str(body.provider, 24);
        if (body.model) opts.model = str(body.model, 80);
        if (body.lang === "en" || body.lang === "fa") opts.lang = body.lang;
        if (typeof body.apiKey === "string" && body.apiKey.trim())
          opts.apiKey = body.apiKey.trim();
        input = {
          base64: typeof body.base64 === "string" ? body.base64 : undefined,
          text: typeof body.text === "string" ? body.text : undefined,
          json: body.json !== undefined ? body.json : undefined,
          filename: opts.filename,
          mimeType: opts.mimeType,
        };
        if (typeof body.data === "string" && !input.base64 && !input.text) {
          input.base64 = body.data;
        }
      } else if (ctBase === "multipart/form-data") {
        const parsedMp = parseMultipart(rawBuf, ctFull);
        const f = parsedMp.fields;
        if (f.mode) opts.mode = str(f.mode, 16);
        if (f.provider) opts.provider = str(f.provider, 24);
        if (f.model) opts.model = str(f.model, 80);
        if (f.lang === "en" || f.lang === "fa") opts.lang = f.lang;
        if (typeof f.apiKey === "string" && f.apiKey.trim())
          opts.apiKey = f.apiKey.trim();
        if (f.filename) opts.filename = str(f.filename, 180);
        if (parsedMp.file) {
          input = {
            buffer: parsedMp.file.buffer,
            filename: parsedMp.file.filename || opts.filename,
            mimeType: parsedMp.file.mimeType || opts.mimeType,
          };
          opts.filename = input.filename;
          opts.mimeType = input.mimeType;
        } else if (typeof f.text === "string") {
          input = { text: f.text, filename: opts.filename || "sheet.txt", mimeType: "text/plain" };
        } else {
          return sendErr(400, "missing_file", "No character sheet file or text was uploaded.");
        }
      } else {
        if (!rawBuf.length)
          return sendErr(400, "missing_file", "Empty request body.");
        input = {
          buffer: rawBuf,
          filename: opts.filename,
          mimeType: opts.mimeType || ctBase,
        };
        if (!opts.mimeType && ctBase) opts.mimeType = ctBase;
      }
      if (!["auto", "local", "local-ai", "ollama", "ai"].includes(opts.mode)) opts.mode = "auto";
      if (typeof req.headers["x-ai-key"] === "string" && req.headers["x-ai-key"].trim() && !opts.apiKey)
        opts.apiKey = req.headers["x-ai-key"].trim();
      const result = await importer.parseCharacterSheet(input, opts);
      return sendJson({
        ...result,
        parsed: result?.character || null,
      });
    }
    if (path === "api/import-sheet/apply" && req.method === "POST") {
      if (!allowed(room, u))
        return sendErr(403, "not_allowed", "Waiting for host approval.");
      const rawBuf = await readBody(req, 512 * 1024);
      let body;
      try {
        body = JSON.parse(rawBuf.toString("utf8").replace(/^\uFEFF/, ""));
      } catch {
        return sendErr(400, "invalid_json", "Invalid JSON payload.");
      }
      const s = room.scenes[room.current];
      if (body.uid && body.uid !== s.uid)
        return sendErr(409, "scene_mismatch", "Active scene changed; please try again.");
      const rights = permissions(room, u);
      stale(room,body);
      const existing = body.id ? s.pieces.find((v) => v.id === body.id) : null;
      if (body.id && !existing)
        return sendErr(404, "piece_not_found", "Target character token was not found.");
      if(existing&&!rules.visible(room,s,u,existing))return sendErr(403,"not_allowed","Not visible");
      if (existing) {
        const isOwnUnlockedChar =
          !existing.hidden &&
          !existing.lock &&
          existing.owner === u.pid &&
          (!existing.layer || existing.layer === "character");
        const canUpdate =
          host ||
          (!existing.hidden &&
            !existing.lock &&
            (!existing.owner || existing.owner === u.pid) &&
            (!rights.own || existing.owner === u.pid) &&
            !!rights.stats &&
            !rights["deny_" + (existing.layer || "character") + "_stats"]) ||
          (isOwnUnlockedChar && !!rights.reimport &&
            !!rights.importSheet &&
            !rights.deny_character_stats);
        if (!canUpdate || !character(existing))
          return sendErr(403, "not_allowed", "You do not have permission to update this character.");
      } else if (!host) {
        if (rights.deny_character_create)
          return sendErr(403, "not_allowed", "You do not have permission to create characters.");
        if (!rights.create) {
          if (!rights.importSheet)
            return sendErr(403, "not_allowed", "You do not have permission to create characters.");
          const ownedCount = s.pieces.filter(
            (v) => v.owner === u.pid && (!v.layer || v.layer === "character"),
          ).length;
          if (ownedCount >= 1)
            return sendErr(
              403,
              "character_limit",
              "You already have a character in this scene. Select it to update instead, or ask the DM for Create permission.",
            );
        }
      }
      const importer = loadImporter();
      const charInput = body.character && typeof body.character === "object" ? body.character : null;
      let pieceBase = body.dejPiece && typeof body.dejPiece === "object" ? body.dejPiece : null;
      if (charInput && importer && typeof importer.toDejPiece === "function") {
        const generated = importer.toDejPiece(charInput);
        pieceBase = pieceBase ? { ...generated, ...pieceBase, dnd: { ...generated.dnd, ...(pieceBase.dnd || {}) } } : generated;
      }
      const mergedDnd = buildDndSheet(
        {
          ...(pieceBase?.dnd || {}),
          ...(charInput || {}),
          ...(body.dnd || {}),
        },
        existing?.dnd,
      );
      const hpMax = num(
        body.max ?? pieceBase?.max ?? charInput?.hp?.max ?? existing?.max ?? 1,
        1,
        99999,
      );
      const hpCur = num(
        body.hp ?? pieceBase?.hp ?? charInput?.hp?.current ?? existing?.hp ?? hpMax,
        0,
        99999,
      );
      const initVal = num(
        body.init ?? pieceBase?.init ?? charInput?.initiative ?? mergedDnd.initiative ?? existing?.init ?? 0,
        -99,
        999,
      );
      const charName =
        str(body.name || pieceBase?.name || charInput?.name || existing?.name, 40) ||
        (host ? "Character" : u.name);
      const pieceColor = color(body.color || pieceBase?.color || existing?.color || u.color);
      const pieceIcon = /^[a-z-]{1,24}$/.test(body.icon || pieceBase?.icon || "")
        ? (body.icon || pieceBase.icon)
        : existing?.icon || "shield";
      const sheetText = str(body.sheet ?? pieceBase?.sheet ?? existing?.sheet ?? "", 6000);
      const validAssetFile = (f) =>
        f &&
        /^[a-f0-9]{32}\.(png|jpe?g|webp|gif)$/i.test(f) &&
        room.assets.some((v) => v.file === f && (host || v.shared || v.uploader === u.pid));
      const reqFile = body.file !== undefined ? str(body.file, 64) : undefined;
      const safeFile =
        reqFile === ""
          ? ""
          : reqFile && validAssetFile(reqFile)
            ? reqFile
            : existing?.file || "";
      const safeRatio =
        body.ratio !== undefined
          ? num(body.ratio || 1, 0.01, 100)
          : existing?.ratio || 1;
      const beforeImport = structuredClone(s);
      let target;
      if (existing) {
        const appearance = {name:existing.name,color:existing.color,icon:existing.icon,file:existing.file,ratio:existing.ratio};
        Object.assign(existing, {
          name: charName,
          hp: hpCur,
          max: hpMax,
          init: initVal,
          color: pieceColor,
          icon: pieceIcon,
          sheet: sheetText,
          file: safeFile,
          ratio: safeRatio,
          dnd: mergedDnd,
        });
        if (body.status !== undefined) existing.status = str(body.status);
        if(!permitted(room,u,existing,"change")) Object.assign(existing,appearance);
        target = existing;
      } else {
        const offsetCount = s.pieces.filter((v) => !v.layer || v.layer === "character").length;
        const defaultX = 560 + (offsetCount % 5) * 64;
        const defaultY = 480 + Math.floor(offsetCount / 5) * 64;
        target = {
          id: id(),
          name: charName,
          description: str(body.description || pieceBase?.description || "", 300),
          icon: pieceIcon,
          color: pieceColor,
          x: body.x !== undefined ? xy(body.x) : defaultX,
          y: body.y !== undefined ? xy(body.y) : defaultY,
          hp: hpCur,
          max: hpMax,
          init: initVal,
          size: body.size !== undefined ? num(body.size, 0.1, 200) : num(pieceBase?.size || 1, 0.1, 200),
          labelSize: 13,
          ratio: safeRatio,
          layer: "character",
          file: safeFile,
          angle: 0,
          flip: false,
          hidden: host && !!body.hidden,
          lock: false,
          owner: host && body.owner !== undefined ? str(body.owner) : u.pid,
          status: str(body.status || pieceBase?.status || ""),
          sheet: sheetText,
          privateNotes: "",
          light: 0,
          parent: "",
          opacity: 100,
          order: 0,
          dnd: mergedDnd,
        };
        s.pieces.push(target);
      }
      if(!host)protectSheet(room,target,beforeImport.pieces.find(b=>b.id===target.id));
      health(target);rules.reconcile(target);room.revision=(room.revision||0)+1;
      sortInitiative(s,beforeImport.pieces[beforeImport.turn]?.id);
      if(!history.has(s)) history.set(s,[[],[]]);
      const [undo,redo]=history.get(s);
      undo.push(beforeImport);
      if(undo.length>40)undo.shift();
      redo.length=0;
      save();
      broadcast(key);
      return sendJson({
        ok: true,
        id: target.id,
        piece: publicPiece(room,u,target),
        sceneUid: s.uid,
        updated: !!existing,
      });
    }
    if (host && path === "sharedFiles")
      return sendJson(
        Object.entries(db.rooms)
          .filter(([k]) => k !== key)
          .flatMap(([k, v]) =>
            (v.assets || [])
              .filter((a) => !room.assets.some((b) => b.file === a.file))
              .map((a) => ({
                other: k,
                room: v.name,
                name: a.name,
                layer: a.layer,
                file: a.file,
              })),
          ),
      );
    if (host && path === "unused")
      return sendJson(engine.orphans(db));
    if (host && path === "snapshots") {
      const snapshots = fs.existsSync("backups")
        ? fs
            .readdirSync("backups")
            .filter((f) => /^\d{13}$/.test(f))
            .reverse()
        : [];
      return sendJson(
        snapshots.flatMap((f) =>
          Object.entries(
            readJsonFile("backups/" + f + "/table.json", { rooms: {} }).rooms,
          ).map(([room, r]) => ({
            room,
            name: r.name,
            folder: f,
            date: new Date(+f).toLocaleString("fa-IR"),
          })),
        ),
      );
    }
    if (!path) return serveFile("index.html", mimes.html);
    if (host && path === "catalog")
      return sendJson(
        Object.entries(db.rooms)
          .filter(([k]) => k !== key)
          .flatMap(([k, v]) =>
            v.scenes.map((s, i) => ({
              source: k,
              i,
              name: v.name + " • " + s.name,
            })),
          ),
      );
    if (path === "info") {
      book = book || resolveBookPath();
      return sendJson({
        host,
        dmPasswordSet: dmPassActive,
        plugins,
        book: host && !!book,
        roomName: room.name,
        joinCode:host?room.joinCode:null,
        background: room.background,
        backdrop: room.backdrop || null,
        remote: host ? portal : null,
        mirror: host ? syncState : null,
        ips: host ? addresses() : [],
        rooms: host
          ? Object.entries(db.rooms).map(([k, v]) => [k, v.name])
          : [],
      });
    }
    if (path === "live") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream; charset=utf-8",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "X-Accel-Buffering": "no",
      });
      if(host && dmPassActive) {
        u.session=parseCookie(req,"dej_dm");
        const timer=setTimeout(()=>res.end(),Math.max(1,dmSessions.get(u.session).expiresAt-Date.now()));
        res.once("close",()=>clearTimeout(timer));
      }
      peers.set(res, u);
      res.on("close", () => {
        peers.delete(res);
        if (db.rooms[key]) broadcast(key);
      });
      return broadcast(key);
    }
    if (
      path === "upload" &&
      allowed(room, u) &&
      req.method === "POST"
    ) {
      const layer = get("layer") || "character",
        purpose = get("purpose") || "",
        ext = String(get("ext") || "").toLowerCase();
      const isImgExt = /^(png|jpe?g|webp|gif)$/.test(ext);
      const isAvatarUpload = isImgExt && purpose === "avatar" && layer === "character";
      const isSelfPortrait = isImgExt && (purpose === "avatar" || layer === "character");
      const rights = permissions(room, u);
      guard(
        host ||
          rights.upload ||
          (isAvatarUpload && !!rights.avatar),
      );
      guard(
        layers.includes(layer) &&
          /^(png|jpe?g|webp|gif|mp4|webm|mp3|ogg|wav|m4a)$/.test(ext),
      );
      if (!host)
        guard(
          rights.uploadAll || isSelfPortrait,
        );
      const limit = host || rights.uploadAll ? 80000000 : 8000000;
      const buf = await readBody(req, limit);
      const hash = crypto.createHash("sha256").update(buf).digest("hex");
      const existingAsset = room.assets.find((a) => {
        if (!a.file || (a.bytes != null && a.bytes !== buf.length)) return false;
        if (a.sha256) return a.sha256 === hash;
        try {
          const fp = "data/" + a.file;
          if (!fs.existsSync(fp)) return false;
          const prevHash = crypto.createHash("sha256").update(fs.readFileSync(fp)).digest("hex");
          a.sha256 = prevHash;
          return prevHash === hash;
        } catch {
          return false;
        }
      });
      if (existingAsset) {
        if (purpose === "" && (existingAsset.purpose === "avatar" || existingAsset.purpose === "portrait")) {
          // User explicitly uploaded it as a reusable tray token now
          existingAsset.purpose = "";
          existingAsset.layer = layer;
          save();
          broadcast(key);
        } else if (
          purpose === "avatar" &&
          !host &&
          !existingAsset.shared &&
          existingAsset.uploader &&
          existingAsset.uploader !== u.pid
        ) {
          existingAsset.shared = true;
          save();
          broadcast(key);
        }
        return send(existingAsset.file);
      }
      const file = id() + "." + ext;
      fs.writeFileSync("data/" + file, buf);
      room.assets.push({
        file,
        name: str(get("title"), 70),
        bytes: buf.length,
        sha256: hash,
        created: Date.now(),
        uploader: u.pid,
        shared: !host && purpose !== "avatar",
        layer,
        purpose: purpose === "avatar" || purpose === "portrait" ? purpose : "",
        folder: str(get("folder")),
        ratio: num(get("ratio") || 1, 0.01, 100),
      });
      save();
      broadcast(key);
      return send(file);
    }
    if (
      path === "act" &&
      req.method === "POST" &&
      String(req.headers["content-type"] || "")
        .split(";")[0]
        .trim()
        .toLowerCase() === "application/json"
    ) {
      const rawBuf = await readBody(req, 512 * 1024);
      let a;
      try {
        a = JSON.parse(rawBuf.toString("utf8").replace(/^\uFEFF/, ""));
      } catch {
        return sendErr(400, "invalid_json", "Invalid JSON payload.");
      }
      if (!a || typeof a !== "object")
        return sendErr(400, "invalid_request", "Invalid request body.");
      if(!host&&valid(get("client"))&&valid(identity)){
        if(a.type==="issueRecovery"||a.type==="ensureRecovery"){
          guard(joined()&&allowed(room,u));
          if(a.type==="ensureRecovery"&&recoveries[identity])return send("");

          const code=id();
          const previous=recoveries[identity];
          recoveries[identity]={hash:recoveryHash(code),name:u.name,color:u.color};
          try{saveRecoveries()}catch(err){
            if(previous)recoveries[identity]=previous;else delete recoveries[identity];
            throw err;
          }
          return send(code.match(/.{4}/g).join("-"));
        }
        if(a.type==="recoverPlayer"){
          const code=String(a.token||"").replace(/[-\s]/g,"").toLowerCase();
          const hash=recoveryHash(code);
          const owner=valid(code)&&Object.keys(recoveries).find(k=>recoveries[k].hash===hash);
          if(!owner)return sendErr(403,"invalid_code","کد بازیابی معتبر نیست / Invalid recovery code");
          const restored=crypto.createHash("sha256").update(owner+key).digest("hex").slice(0,32);
          guard(!room.banned.includes(restored)&&!room.banned.includes(pid));
          const newClient=id();
          accounts[newClient]={id:owner};writeProfiles();
          const {name,color}=recoveries[owner];
          return sendJson({client:newClient,name,color});
        }
      }
      if (
        !host &&
        a.type === "linkStart" &&
        allowed(room, u) &&
        valid(get("client"))
      ) {
        const token = id();
        for (let [k, v] of links) if (v.dead < Date.now()||(v.id===identity&&v.key===key)) links.delete(k);
        links.set(token, {
          key,
          id: identity,
          dead: Date.now() + 180000,
          name: u.name,
          color: u.color,
        });
        return send(token);
      }
      if (!host && a.type === "linkFinish" && valid(get("client")) && !room.banned.includes(u.pid)) {
        const v = links.get(a.token);
        guard(v && v.key === key && v.dead > Date.now());
        const linkedPid=crypto.createHash("sha256").update(v.id+key).digest("hex").slice(0,32);
        guard(!room.banned.includes(linkedPid));
        const newClient = id();
        accounts[newClient] = { id: v.id };
        writeProfiles();
        links.delete(a.token);
        return sendJson({ client: newClient, name: v.name, color: v.color });
      }
      if (host && a.type === "purge") {
        guard(Array.isArray(a.files));
        const list = engine.orphans(db).filter((t) => a.files.includes(t.file));
        for (let v of list)
          if (fs.existsSync("data/" + v.file)) fs.unlinkSync("data/" + v.file);
        for (let room of Object.values(db.rooms))
          for (let s of room.scenes) history.delete(s);
        return send("ok");
      }
      if(host && a.type==="issueCode"){
        room.joinCode=freshJoinCode();save();return send(room.joinCode);
      }
      if (host && a.type === "room") return send(create(str(a.name)));
      if (host && a.type === "extension") {
        guard(
          plugins.includes(a.file) &&
            str(a.name) &&
            a.name !== "__proto__" &&
            a.value !== undefined &&
            JSON.stringify(a.value).length < 16000,
        );
        room.extensions ??= {};
        const items = (room.extensions[a.file] ??= {});
        if (a.value === null) delete items[str(a.name)];
        else items[str(a.name)] = a.value;
        save();
        broadcast(key);
        return sendJson(items);
      }
      if (host && a.type === "backup") {
        const f = String(Date.now()),
          dir = "backups/" + f;
        fs.mkdirSync(dir, { recursive: true });
        save();
        for (let n of fs.readdirSync("data"))
          if (n === "table.json" || /^[a-f0-9]{32}\.[a-z0-9]+$/.test(n))
            fs.copyFileSync("data/" + n, dir + "/" + n);
        return send(f);
      }
      if (host && a.type === "restore") {
        guard(/^\d{13}$/.test(a.folder) && valid(a.room));
        const dir = "backups/" + a.folder + "/",
          r = readJsonFile(dir + "table.json", { rooms: {} }).rooms[a.room];
        guard(r);
        init(r);
        for (let v of r.assets) {
          guard(/^[a-f0-9]{32}\.[a-z0-9]+$/.test(v.file));
          if (!fs.existsSync("data/" + v.file) && fs.existsSync(dir + v.file))
            fs.copyFileSync(dir + v.file, "data/" + v.file);
        }
        const k = id();
        r.name += " (بازیابی)";
        r.approve = true;
        r.accepted = [];
        r.banned = [];
        r.joinCode=freshJoinCode();db.rooms[k] = r;
        save();
        return send(k);
      }
      if (host && a.type === "removeRoom") {
        guard(Object.keys(db.rooms).length > 1);
        const f = String(Date.now()),
          dir = "backups/" + f;
        fs.mkdirSync(dir, { recursive: true });
        fs.writeFileSync(
          dir + "/table.json",
          JSON.stringify({ rooms: { [key]: room } }),
        );
        for (let v of room.assets)
          if (
            /^[a-f0-9]{32}\.[a-z0-9]+$/.test(v.file) &&
            fs.existsSync("data/" + v.file)
          )
            fs.copyFileSync("data/" + v.file, dir + "/" + v.file);
        delete db.rooms[key];
        save();
        for (let [out, v] of peers) if (v.key === key) out.end();
        return send("ok");
      }
      const previousScene=room.scenes[room.current]?.uid;
      const result = action(room, u, a);
      if(previousScene!==room.scenes[room.current]?.uid)delete room.camera;
      if (!result) {
        if(a.uid && (a.portraitTarget||!["chat","roll","profile","admit","ban","syncAsk"].includes(a.type)))room.revision=(room.revision||0)+1;
        save();
        broadcast(key);
      }
      return send("ok");
    }
    if (
      path === "media" &&
      (allowed(room, u) || get("file") === room.backdrop)
    ) {
      const file = get("file"),
        s = room.scenes[room.current];
      guard(
        /^[a-f0-9]{32}\.[a-z0-9]+$/.test(file) &&
          room.assets.some(
            (a) =>
              a.file === file &&
              (host ||
                a.shared || a.uploader === u.pid ||
                room.backdrop === file ||
                room.mix?.some((t) => t.file === file) ||
                s.map === file ||
                room.music?.file === file ||
                Object.values(room.avatars || {}).includes(file) ||
                s.pieces.some(p=>p.file===file&&rules.visible(room,s,u,p))),
          ),
      );
      const src = "data/" + file;
      if (!fs.existsSync(src)) return send("Media not found", 404);
      const size = fs.statSync(src).size,
        m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ""),
        start = m ? +m[1] : 0,
        end = m && m[2] ? Math.min(+m[2], size - 1) : size - 1;
      if (start > end) return send("", 416);
      res.writeHead(m ? 206 : 200, {
        "Accept-Ranges": "bytes",
        "Content-Type": mimes[file.split(".").pop()] || "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Length": end - start + 1,
        ...(m
          ? { "Content-Range": "bytes " + start + "-" + end + "/" + size }
          : {}),
      });
      return fs
        .createReadStream(src, { start, end })
        .on("error", () => res.destroy())
        .pipe(res);
    }
    return isApi
      ? sendErr(404, "not_found", "Endpoint not found.")
      : send("Not found", 404);
  } catch (err) {
    const status = err?.status || 400;
    const code = err?.code || "invalid_request";
    const msg = err?.message || "Invalid request";
    if (status >= 500 || (msg !== "Invalid request" && msg !== "Invalid input" && !err?.status))
      console.error("[server]", req.method, req.url, "->", err?.message || err);
    if (String(req.url || "").startsWith("/api/"))
      return sendErr(status, code, msg);
    send(msg, status);
  }
}
const server = http.createServer(serve);
server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`[Dej] Port ${port} is already in use. Close the existing instance or set DEJ_PORT.`);
  } else {
    console.error("[Dej] Server error:", err?.message || err);
  }
  process.exit(1);
});
server.listen(port, port === 0 ? "127.0.0.1" : "0.0.0.0", () => {
  if(port === 0) return console.log("Test port " + server.address().port);
  console.log("[Dej] Local: http://127.0.0.1:" + port + "/welcome");
  if(port===4187){
    const landing=http.createServer((req,res)=>{
      let url;try{url=new URL(req.url,"http://127.0.0.1:4288")}catch{res.writeHead(400);return res.end()}
      if(url.pathname==="/api/dm/login"||url.pathname.startsWith("/welcome")||url.pathname.startsWith("/docs/maps/")||url.pathname.startsWith("/icons/")||url.pathname==="/font.woff2"||url.pathname==="/favicon.ico"||url.pathname==="/"&&!url.searchParams.has("room"))return serve(req,res);
      if(req.method!=="GET"&&req.method!=="HEAD"){res.writeHead(405);return res.end()}
      res.writeHead(302,{Location:"http://127.0.0.1:4187"+url.pathname+url.search,"Cache-Control":"no-store","Referrer-Policy":"no-referrer"});
      res.end()
    });
    landing.on("error",e=>console.warn("[Dej] Welcome alias unavailable:",e.code));
    landing.listen(4288,"127.0.0.1",()=>console.log("[Dej] Welcome: http://127.0.0.1:4288/welcome"))
  }
  const lans = addresses();
  if (lans.length)
    console.log(
      "[Dej] LAN:   " + lans.map((ip) => `http://${ip}:${port}/`).join("  "),
    );
});
if (portal)
  require("node:https")
    .createServer(
      {
        cert: fs.readFileSync(process.env.DEJ_CERT),
        key: fs.readFileSync(process.env.DEJ_KEY),
      },
      serve,
    )
    .listen(Number(process.env.DEJ_TLS_PORT || new URL(portal).port || 443));
mirror();


