const crypto = require("node:crypto"),
  fs = require("node:fs"),
  path = require("node:path");
const fail = () => {
  throw Error("Invalid input");
};
function roll(input, mode, color) {
  if (input == null) fail();
  const formula = String(input).replace(/\s/g, "").toLowerCase();
  if (!formula || formula.length > 96 || !formula.includes("d")) fail();
  const normMode =
    mode === "high" || mode === "adv" || mode === "advantage"
      ? "high"
      : mode === "low" || mode === "dis" || mode === "disadvantage"
        ? "low"
        : mode === "" || mode == null
          ? ""
          : null;
  if (normMode === null) fail();
  const terms = formula.match(/[+-]?[^+-]+/g) || [];
  if (terms.join("") !== formula || terms.length > 15) fail();
  const evaluate = () => {
    let total = 0,
      groups = [],
      summary = [];
    for (const term of terms) {
      const sign = term[0] === "-" ? -1 : 1,
        body = term.replace(/^[+-]/, "");
      if (/^\d{1,5}$/.test(body)) {
        total += sign * +body;
        continue;
      }
      const m = /^(\d{0,2})d(%|\d{1,4})(!)?(?:(kh|kl|dh|dl)(\d{1,2}))?$/.exec(
        body,
      );
      if (!m) fail();
      let n = +(m[1] || 1),
        sides = m[2] === "%" ? 100 : +m[2],
        count = +m[5];
      if (!n || n > 50 || sides < 2 || count > n || count === 0) fail();
      let batches = [];
      for (let i = 0; i < n; i++) {
        let values = [];
        do {
          values.push(crypto.randomInt(1, sides + 1));
        } while (m[3] && values.at(-1) === sides && values.length < 15);
        batches.push({ values, sum: values.reduce((a, b) => a + b, 0) });
      }
      const sorted = batches.slice().sort((a, b) => a.sum - b.sum);
      let kept =
        m[4] === "kh"
          ? sorted.slice(-count)
          : m[4] === "kl"
            ? sorted.slice(0, count)
            : m[4] === "dh"
              ? sorted.slice(0, -count)
              : m[4] === "dl"
                ? sorted.slice(count)
                : batches;
      if (!kept.length) fail();
      total += sign * kept.reduce((v, b) => v + b.sum, 0);
      groups.push({ sides, values: kept.flatMap((b) => b.values) });
      summary.push(
        "[" +
          batches
            .map((b) =>
              kept.includes(b)
                ? b.values.join("+")
                : "(" + b.values.join("+") + ")",
            )
            .join(", ") +
          "]",
      );
    }
    return { total, groups, summary: summary.join(" ") };
  };
  const a = evaluate(),
    b = normMode ? evaluate() : null;
  const pick =
    b && (normMode === "high" ? b.total > a.total : b.total < a.total) ? b : a;
  return [
    formula +
      " " +
      a.summary +
      (b ? (normMode === "high" ? " ↑ " : " ↓ ") + b.summary : "") +
      " = " +
      pick.total,
    { ...pick.groups[0], groups: pick.groups, total: pick.total, color },
  ];
}
function propagate(scene, before, ids, allowed = () => true) {
  const old = new Map(before.pieces.map((p) => [p.id, p])),
    parents = new Map(scene.pieces.map((p) => [p.id, p])),
    done = new Set();
  function apply(p) {
    if (!p || done.has(p.id)) return;
    done.add(p.id);
    let b = parents.get(p.parent),
      a = old.get(p.parent),
      v = old.get(p.id);
    if (!b || !a || !v || ids.has(p.id) || p.lock || !allowed(p)) return;
    apply(b);
    const scale = (b.size || 1) / (a.size || 1),
      delta = (b.angle || 0) - (a.angle || 0),
      theta = (delta * Math.PI) / 180;
    let x = (v.x - a.x) * scale,
      y = (v.y - a.y) * scale;
    if (!!a.flip !== !!b.flip) {
      let angle = (-2 * (a.angle || 0) * Math.PI) / 180;
      let c = Math.cos(angle),
        s = Math.sin(angle);
      [x, y] = [-c * x + s * y, s * x + c * y];
      p.flip = !p.flip;
    }
    p.x = b.x + x * Math.cos(theta) - y * Math.sin(theta);
    p.y = b.y + x * Math.sin(theta) + y * Math.cos(theta);
    p.angle = ((v.angle || 0) + delta) % 360;
    p.size = Math.min(200, Math.max(0.1, v.size * scale));
  }
  scene.pieces.forEach(apply);
}
function layout(s, a, id) {
  const cols = Math.max(2, Math.min(7, +a.cols | 0)),
    rows = Math.max(2, Math.min(6, +a.rows | 0)),
    seed = String(a.seed || "Dej");
  let state = 1;
  for (let char of seed)
    state = (Math.imul(state, 31) + char.charCodeAt(0)) >>> 0;
  const random = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
  const n = rows * cols,
    seen = new Set([0]),
    stack = [0],
    pass = new Set();
  const key = (a, b) => Math.min(a, b) + "/" + Math.max(a, b);
  while (stack.length) {
    const i = stack.at(-1),
      x = i % cols,
      neighbors = [
        x > 0 ? i - 1 : -1,
        x < cols - 1 ? i + 1 : -1,
        i - cols,
        i + cols,
      ].filter((v) => v >= 0 && v < n && !seen.has(v));
    if (!neighbors.length) {
      stack.pop();
      continue;
    }
    const j = neighbors[Math.floor(random() * neighbors.length)];
    pass.add(key(i, j));
    seen.add(j);
    stack.push(j);
  }
  const W = 1536 / cols,
    H = 1024 / rows;
  function edge(x, y, a, b, door) {
    function line(x, y, tx, ty, type = "wall") {
      s.marks.push({
        id: id(),
        type,
        x,
        y,
        points: [[tx, ty]],
        width: 4,
        color: "#cfbfff",
      });
    }
    if (!door) return line(x, y, a, b);
    const dx = (a - x) * 0.38,
      dy = (b - y) * 0.38;
    line(x, y, x + dx, y + dy);
    line(x + dx, y + dy, a - dx, b - dy, "door");
    line(a - dx, b - dy, a, b);
  }
  for (let i = 0; i < n; i++) {
    const c = i % cols,
      r = Math.floor(i / cols),
      x = c * W,
      y = r * H;
    if (!c) edge(x, y, x, y + H);
    if (!r) edge(x, y, x + W, y);
    edge(x + W, y, x + W, y + H, c < cols - 1 && pass.has(key(i, i + 1)));
    edge(x, y + H, x + W, y + H, r < rows - 1 && pass.has(key(i, i + cols)));
    s.marks.push({
      id: id(),
      type: "note",
      x: x + W / 2,
      y: y + H * 0.28,
      points: [],
      text: i === 0 ? "ورود" : i === n - 1 ? "خروج" : String(i + 1),
      width: 24,
      color: "#efeaff",
    });
  }
  s.grid = cols * 5;
  s.dynamic = true;
  s.pieces.push({
    id: id(),
    name: "پیشاهنگ",
    icon: "shield",
    x: W / 2,
    y: H / 2,
    size: 0.9,
    light: 6,
    hp: 20,
    max: 20,
    color: "#80e7dd",
    init: 15,
  });
}
const mediaPattern =
  /^[a-f0-9]{32}\.(png|jpg|jpeg|webp|gif|mp4|webm|mp3|ogg|wav|m4a)$/;
function used(db) {
  return new Set(
    Object.values(db.rooms).flatMap((r) => (r.assets || []).map((a) => a.file)),
  );
}
function orphans(db) {
  if (!fs.existsSync("data")) return [];
  let referenced = used(db);
  return fs
    .readdirSync("data")
    .filter((v) => mediaPattern.test(v) && !referenced.has(v))
    .map((file) => ({ file, bytes: fs.statSync("data/" + file).size }));
}
function snapshot(db, output) {
  const dir = path.resolve(output);
  fs.mkdirSync(dir, { recursive: true });
  for (const file of used(db))
    if (
      mediaPattern.test(file) &&
      fs.existsSync("data/" + file) &&
      !fs.existsSync(path.join(dir, file))
    )
      fs.copyFileSync("data/" + file, path.join(dir, file));
  fs.writeFileSync(path.join(dir, "next.tmp"), JSON.stringify(db));
  fs.renameSync(path.join(dir, "next.tmp"), path.join(dir, "table.json"));
}
module.exports = { roll, propagate, layout, orphans, snapshot, mediaPattern };
