// Optional 5e (2014) table rules. All decisions are made on the authoritative scene.
const { randomInt } = require("node:crypto");
const modules = [
  "movement",
  "actions",
  "attack",
  "death",
  "defense",
  "conditions",
  "magic",
  "rest",
  "gear",
  "range",
  "vision",
  "xp",
  "sync",
  "override",
];
const types = [
  "acid",
  "bludgeoning",
  "cold",
  "fire",
  "force",
  "lightning",
  "necrotic",
  "piercing",
  "poison",
  "psychic",
  "radiant",
  "slashing",
  "thunder",
];
const states = [
  "poisoned",
  "stunned",
  "prone",
  "restrained",
  "blinded",
  "paralyzed",
  "unconscious",
  "incapacitated",
  "grappled",
  "invisible",
  "frightened",
  "charmed",
  "deafened",
  "petrified",
];
const levels = [
  0, 300, 900, 2700, 6500, 14000, 23000, 34000, 48000, 64000, 85000, 100000,
  120000, 140000, 165000, 195000, 225000, 265000, 305000, 355000,
];
const enabled = (r, k) => modules.includes(k) && r.modules?.[k] === true;
const on = (r, k, p) =>
  enabled(r, k) && !(enabled(r, "override") && p?.rules?.skip?.includes(k));
const check = (v, m = "این عمل مجاز نیست") => {
  if (!v) throw Object.assign(Error(m), { status: 409 });
};
const n = (v, min = 0, max = 99999) =>
  Math.min(max, Math.max(min, Math.trunc(Number(v) || 0)));
const text = (v) =>
  String(v || "")
    .trim()
    .slice(0, 80);
const die = (s) => randomInt(1, s + 1);
const char = (p) => p && (!p.layer || p.layer === "character");
const grid = (s) => 1536 / (s.grid || 24);
const ft = (s) =>
  (s.step || 5) * (/^(m|meter|metre|متر)$/i.test(s.unit) ? 10 / 3 : 1);
function distance(s, p, q) {
  const g = grid(s),
    x = Math.abs(q.x - p.x) / g,
    y = Math.abs(q.y - p.y) / g;
  let d =
    s.metric === "max"
      ? Math.max(x, y)
      : s.metric === "taxi"
        ? x + y
        : Math.hypot(x, y);
  if (s.metric === "hex" && ["hex", "flat"].includes(s.kind)) {
    const axial = (b) => {
      let u = (b.x - (s.dx || 0)) / g,
        v = (b.y - (s.dy || 0)) / g;
      if (s.kind === "flat") [u, v] = [v, u];
      const t = Math.round((v * 2) / Math.sqrt(3));
      return [Math.round(u - t / 2), t];
    };
    let [a, b] = axial(p),
      [c, e] = axial(q);
    d = Math.max(Math.abs(a - c), Math.abs(b - e), Math.abs(a + b - c - e));
  }
  return (
    Math.round(
      1000 * Math.hypot(d * ft(s), (p.height || 0) - (q.height || 0)),
    ) / 1000
  );
}
function covered(m, p) {
  if (m.text === "full") return true;
  const { x, y } = p,
    [a, b] = m.points?.at(-1) || [m.x, m.y],
    dx = x - m.x,
    dy = y - m.y;
  if (m.shape === "region")
    return m.spans?.some(
      ([r, i, j]) =>
        Math.floor(dy / m.unit) === r && dx >= i * m.unit && dx < j * m.unit,
    );
  if (m.shape === "rect") return dx * (x - a) <= 0 && dy * (y - b) <= 0;
  if (m.shape === "circle" || m.shape === "cone") {
    const t = Math.atan2(dy, dx) - Math.atan2(b - m.y, a - m.x);
    return (
      Math.hypot(dx, dy) <= Math.hypot(a - m.x, b - m.y) &&
      (m.shape === "circle" || Math.cos(t) >= Math.cos(0.52))
    );
  }
  const points = [[m.x, m.y], ...(m.points || [])];
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [u, v] = points[j],
      [w, h] = points[i];
    if (v > y !== h > y && x < ((w - u) * (y - v)) / (h - v) + u)
      inside = !inside;
    if (i > 0) {
      const t = Math.max(
        0,
        Math.min(
          1,
          ((x - u) * (w - u) + (y - v) * (h - v)) /
            ((w - u) ** 2 + (h - v) ** 2 || 1),
        ),
      );
      if (
        Math.hypot(x - u - t * (w - u), y - v - t * (h - v)) <=
        (m.width || 1) / 2
      )
        return true;
    }
  }
  return m.fill && inside;
}
function blocked(s, p, q) {
  const dx = q.x - p.x,
    dy = q.y - p.y;
  for (const m of s.marks) {
    if (
      !(m.type === "wall" || (m.type === "door" && !m.open)) ||
      !m.points?.length
    )
      continue;
    const [x, y] = m.points.at(-1),
      a = x - m.x,
      b = y - m.y,
      k = dx * b - dy * a;
    if (!k) continue;
    let t = ((m.x - p.x) * b - (m.y - p.y) * a) / k,
      u = ((m.x - p.x) * dy - (m.y - p.y) * dx) / k;
    const h = (p.height || 0) + t * ((q.height || 0) - (p.height || 0));
    if (
      t > 0 &&
      t < 1 &&
      u >= 0 &&
      u <= 1 &&
      (m.bottom == null || h >= m.bottom) &&
      (m.top == null || h <= m.top)
    )
      return true;
  }
  return false;
}
function has(r, p, k) {
  if((k==="unconscious"||k==="prone")&&on(r,"death",p)&&p?.hp===0&&!p.rules?.dead)return true;
  return on(r, "conditions", p) && !!p.rules?.conditions?.includes(k);
}
function visible(r, s, u, q) {
  if (u.host) return true;
  if (!q || q.hidden) return false;
  if (!char(q) || q.owner === u.pid) return true;
  if (has(r, q, "invisible")) return false;
  if (!on(r, "vision", q)) return true;
  let fog = false;
  for (const m of s.marks)
    if (!m.hidden && ["cloud", "cloud-off"].includes(m.type) && covered(m, q))
      fog = m.type === "cloud";
  if (fog) return false;
  return s.pieces.some((p) => {
    if (
      !char(p) ||
      p.hidden ||
      p.owner !== u.pid ||
      has(r, p, "blinded") ||
      has(r, p, "unconscious")
    )
      return false;
    const a =
      Math.atan2(q.y - p.y, q.x - p.x) -
      (((p.angle || 0) + (p.facing || 0)) * Math.PI) / 180;
    const rad = p.rules?.sight ?? (p.light ? p.light * ft(s) : 60);
    return (
      distance(s, p, q) <= rad &&
      Math.cos(a) >= Math.cos(((p.arc || 360) * Math.PI) / 360) - 1e-8 &&
      !blocked(s, p, q)
    );
  });
}
function stats(r, p) {
  const bag = on(r, "gear", p) ? p.rules?.bag || [] : [],
    load = bag.reduce((a, b) => a + b.qty * b.weight, 0) / 100;
  const capacity = (p.dnd?.scores?.[0] ?? 10) * 15;
  const speed =
    load > capacity ||
    [
      "stunned",
      "paralyzed",
      "petrified",
      "grappled",
      "restrained",
      "unconscious",
    ].some((k) => has(r, p, k))
      ? 0
      : (p.dnd?.speed ?? 30);
  const ac =
    (p.dnd?.ac ?? 10) + bag.reduce((a, b) => a + (b.equipped ? b.ac : 0), 0);
  return { load, capacity, speed, ac };
}
function present(r, s, u, p, v) {
  if (!v.restricted) {
    v.derived = stats(r, p);
    if (p.rules?.opportunities)
      v.rules = {
        ...p.rules,
        opportunities: p.rules.opportunities.filter((id) =>
          visible(
            r,
            s,
            u,
            s.pieces.find((b) => b.id === id),
          ),
        ),
      };
  } else delete v.rules;
  if (on(r, "vision", p) && char(p))
    v.light =
      p.owner === u.pid && !has(r, p, "blinded") && !has(r, p, "unconscious")
        ? (p.rules?.sight ?? (p.light ? p.light * ft(s) : 60)) / ft(s)
        : 0;
  return v;
}
const fresh = () => ({
  spent: 0,
  action: false,
  bonus: false,
  reaction: false,
  dash: 0,
  disengage: false,
});
function turn(r, s, all) {
  for (const p of s.pieces)
    if (char(p) && p.rules) {
      if (all || p === s.pieces[s.turn]) p.rules.turn = fresh();
      p.rules.opportunities = [];
    }
}
function ready(r, p) {
  check(
    !["stunned", "unconscious", "paralyzed", "incapacitated", "petrified"].some(
      (k) => has(r, p, k),
    ) &&
      (!on(r, "death", p) || p.hp > 0),
    "شخصیت قادر به عمل نیست",
  );
}
function spend(r, s, p, key) {
  ready(r, p);
  if (!on(r, "actions", p)) return;
  check(["action", "bonus", "reaction"].includes(key));
  check(key === "reaction" || s.pieces[s.turn] === p, "نوبت این شخصیت نیست");
  const t = (p.rules.turn ??= fresh());
  check(!t[key], "این امکان در نوبت فعلی مصرف شده است");
  t[key] = true;
  if (key === "reaction") p.rules.opportunities = [];
}
function move(r, s, p, x, y) {
  if (!char(p)) return;
  const dest = { ...p, x, y },
    d = distance(s, p, dest);
  if (!d) return;
  if (
    on(r, "movement", p) ||
    on(r, "conditions", p) ||
    on(r, "gear", p) ||
    on(r, "death", p)
  ) {
    ready(r, p);
    const speed = stats(r, p).speed;
    if (on(r, "conditions", p) || on(r, "gear", p))
      check(speed > 0, "وضعیت یا بار شخصیت مانع حرکت است");
    if (on(r, "movement", p)) {
      const t = ((p.rules ??= {}).turn ??= fresh()),
        cost = d * (has(r, p, "prone") ? 2 : 1);
      check(
        t.spent + cost <=
          speed * (1 + (on(r, "actions", p) ? t.dash : 0)) + 0.001,
        "حرکت بیشتر از سرعت باقی‌مانده است",
      );
      t.spent += cost;
    }
  }
  if (enabled(r, "range")) {
    for (const b of s.pieces)
      if (char(b) && b !== p && on(r, "range", b)) {
        const reach = b.rules?.reach ?? 5;
        if (
          (p.rules?.team || p.owner || "gm") ===
          (b.rules?.team || b.owner || "gm")
        )
          continue;
        if (on(r, "actions", p) && p.rules?.turn?.disengage) continue;
        if (
          distance(s, b, p) <= reach &&
          distance(s, b, dest) > reach &&
          !blocked(s, b, p) &&
          !has(r, b, "blinded") &&
          !has(r, p, "invisible")
        ) {
          const set = ((b.rules ??= {}).opportunities ??= []);
          if (!set.includes(p.id)) set.push(p.id);
        }
      }
  }
}
function damage(r, p, amount, type, critical, roll = die) {
  const z = (p.rules ??= {}),
    d = (p.dnd ??= {}),
    def = on(r, "defense", p) ? z.defenses?.[type] : null;
  if (def === "immune" || (type === "poison" && has(r, p, "petrified")))
    amount = 0;
  else {
    if (def === "resist" || has(r, p, "petrified"))
      amount = Math.floor(amount / 2);
    if (def === "weak") amount *= 2;
  }
  if (!amount) return "۰ آسیب";
  const absorbed = Math.min(d.tempHp || 0, amount),
    before = p.hp || 0;
  d.tempHp = (d.tempHp || 0) - absorbed;
  p.hp = Math.max(0, before - amount + absorbed);
  let msg = amount + " آسیب";
  if (on(r, "death", p) && !p.hp) {
    const ds = (d.deathSaves ??= { successes: 0, failures: 0 });
    z.stable = false;
    if (amount - absorbed - before >= p.max) ds.failures = 3;
    else if (!before)
      ds.failures = Math.min(3, ds.failures + (critical ? 2 : 1));
    if (ds.failures === 3) {
      z.dead = true;
      msg += " · مرگ";
    }
  }
  if (on(r, "magic", p) && z.concentration) {
    const dc = Math.max(10, Math.floor(amount / 2)),
      score =
        roll(20) +
        con(d) +
        (d.saves?.[2] ? 2 + Math.floor(((d.level || 1) - 1) / 4) : 0);
    if (!p.hp || score < dc) {
      z.concentration = "";
      msg += " · تمرکز شکست";
    } else msg += " · تمرکز حفظ شد";
  }
  return msg;
}
const con = (d) => Math.floor(((d.scores?.[2] ?? 10) - 10) / 2);
function reconcile(p) {
  if(p.hp>0&&p.dnd?.deathSaves)p.dnd.deathSaves={successes:0,failures:0};
  if (p.hp > 0 && p.rules) {
    p.rules.dead = false;
    p.rules.stable = false;
  }
}
function formula(raw, critical, roll) {
  const match = /^(\d{0,2})d(4|6|8|10|12|20|100)([+-]\d{1,3})?$/.exec(
    String(raw).replace(/\s/g, "").toLowerCase(),
  );
  check(match && Number(match[1] || 1) > 0, "فرمول آسیب مانند 1d8+3 باشد");
  let total = Number(match[3] || 0);
  for (let i = 0; i < Number(match[1] || 1) * (critical ? 2 : 1); i++)
    total += roll(Number(match[2]));
  return Math.max(0, total);
}

function run(r, s, u, a, sheet, roll = die) {
  const p = s.pieces.find((v) => v.id === a.id),
    k = a.module;
  check(char(p) && on(r, k, p) && k !== "sync");
  const z = (p.rules ??= {}),
    d = (p.dnd ??= sheet({})),
    t = (z.turn ??= fresh()),
    num = n(a.amount);
  let msg = "ثبت شد";
  switch (k) {
    case "vision":
      check(u.host);
      z.sight = n(a.sight, 0, 5000);
      break;
    case "movement":
      check(u.host);
      t.spent = num;
      break;
    case "actions":
      if (a.op === "reset") {
        check(u.host);
        z.turn = fresh();
        break;
      }
      if (a.op === "dash" || a.op === "disengage") {
        spend(r, s, p, "action");
        if (a.op === "dash") t.dash++;
        else t.disengage = true;
      } else spend(r, s, p, a.op);
      msg = a.op;
      break;
    case "attack":
    case "range": {
      if (k === "range" && a.op === "setup") {
        check(u.host);
        z.team = text(a.team);
        z.reach = n(a.reach, 0, 500);
        break;
      }
      const q = s.pieces.find((v) => v.id === a.target);
      check(char(q) && q !== p && visible(r, s, u, q), "هدف در دید نیست");
      const reaction = k === "range" && a.op === "opportunity",
        dist = distance(s, p, q);
      if (k === "range" && !reaction) {
        check(a.op === "measure");
        return (
          "فاصله " +
          dist +
          " ft · " +
          (dist <= num && !blocked(s, p, q)
            ? "در برد"
            : "خارج برد یا پشت دیوار")
        );
      }
      if (reaction) {
        check(z.opportunities?.includes(q.id), "فرصت حمله وجود ندارد");
        z.opportunities = [];
      } else if (on(r, "range", p))
        check(
          dist <= n(a.range ?? z.reach ?? 5, 0, 10000) && !blocked(s, p, q),
          "هدف خارج برد یا پشت دیوار است",
        );
      spend(r, s, p, reaction ? "reaction" : "action");
      const adv =
        a.mode === "adv" ||
        [
          "restrained",
          "stunned",
          "paralyzed",
          "unconscious",
          "blinded",
          "petrified",
        ].some((x) => has(r, q, x)) ||
        has(r, p, "invisible") ||
        (has(r, q, "prone") && dist <= 5);
      const dis =
        a.mode === "dis" ||
        ["poisoned", "restrained", "blinded", "prone", "frightened"].some((x) =>
          has(r, p, x),
        ) ||
        has(r, q, "invisible") ||
        (has(r, q, "prone") && dist > 5);
      let first = roll(20),
        value =
          !!adv === !!dis
            ? first
            : (adv ? Math.max : Math.min)(first, roll(20));
      const total = value + n(a.bonus, -50, 50);
      const hit = value === 20 || (value !== 1 && total >= stats(r, q).ac);
      const crit =
        hit &&
        (value === 20 ||
          (dist <= 5 && (has(r, q, "paralyzed") || has(r, q, "unconscious"))));
      const dmg = formula(a.formula, crit, roll);
      msg =
        "d20 " +
        value +
        " → " +
        total +
        " · " +
        (hit
          ? (crit ? "بحرانی · " : "اصابت · ") +
            damage(r, q, dmg, a.element, crit, roll)
          : "خطا");
      break;
    }
    case "death": {
      check(!p.hp && !z.dead && !z.stable, "نیازی به نجات مرگ نیست");
      const ds = (d.deathSaves ??= { successes: 0, failures: 0 }),
        v = roll(20);
      msg = "نجات مرگ " + v;
      if (v === 20) {
        p.hp = 1;
        msg += " · بازگشت";
      } else if (v >= 10) ds.successes++;
      else ds.failures += v === 1 ? 2 : 1;
      if (ds.failures >= 3) {
        ds.failures = 3;
        z.dead = true;
        msg += " · مرگ";
      } else if (ds.successes >= 3) {
        z.stable = true;
        msg += " · پایدار";
      }
      if (z.stable || p.hp) {
        ds.successes = ds.failures = 0;
      }
      break;
    }
    case "defense":
      check(u.host);
      z.defenses = Object.fromEntries(
        types.map((type) => [
          type,
          ["immune", "weak", "resist"].includes(a[type]) ? a[type] : "normal",
        ]),
      );
      break;
    case "conditions":
      check(u.host);
      z.conditions = states.filter((x) => a[x]);
      if (
        z.conditions.some((x) =>
          [
            "stunned",
            "paralyzed",
            "petrified",
            "incapacitated",
            "unconscious",
          ].includes(x),
        )
      )
        z.concentration = "";
      break;
    case "magic": {
      if (a.op === "stop") {
        z.concentration = "";
        break;
      }
      const lv = n(a.level, 0, 9),
        name = text(a.name);
      check(name, "نام جادو لازم است");
      spend(r, s, p, a.cost || "action");
      const used = (z.used ??= Array(9).fill(0));
      if (lv) {
        check(
          used[lv - 1] < (d.slots?.[lv - 1] || 0),
          "جایگاه جادو باقی نمانده است",
        );
        used[lv - 1]++;
      }
      if (a.focus) z.concentration = name;
      msg = name + " · " + lv;
      break;
    }
    case "rest": {
      check(!on(r, "death", p) || !z.dead, "شخصیت مرده است");
      const level = d.level || 1;
      if (a.op === "long") {
        check(p.hp > 0, "برای استراحت بلند حداقل یک جان لازم است");
        p.hp = p.max;
        d.tempHp = 0;
        z.used = Array(9).fill(0);
        z.concentration = "";
        z.hd = Math.max(0, (z.hd || 0) - Math.max(1, Math.floor(level / 2)));
        z.turn = fresh();
      } else {
        check(
          a.op === "short" && num <= level - (z.hd || 0),
          "تاس جان کافی نیست",
        );
        const sides = Number(a.die);
        check([6, 8, 10, 12].includes(sides));
        for (let i = 0; i < num; i++)
          p.hp = Math.min(p.max, p.hp + Math.max(0, roll(sides) + con(d)));
        z.hd = (z.hd || 0) + num;
      }
      for (const v of p.resources || [])
        if (v.kind === "short" || (a.op === "long" && v.kind === "long"))
          v.value = v.max;
      msg = a.op === "short" ? "استراحت کوتاه" : "استراحت بلند";
      break;
    }
    case "gear": {
      const bag = (z.bag ??= []);
      if (a.op === "add") {
        check(text(a.name) && bag.length < 100);
        bag.push({
          name: text(a.name),
          qty: n(a.qty, 1, 999),
          weight: n(Number(a.weight) * 100, 0, 1000000),
          ac: u.host ? n(a.ac, -10, 10) : 0,
          equipped: false,
        });
      } else {
        const item = bag[a.index];
        check(Number.isInteger(a.index) && item);
        if (a.op === "equip") item.equipped = !item.equipped;
        else if (a.op === "delete") bag.splice(a.index, 1);
        else {
          check(a.op === "qty");
          item.qty = n(a.qty, 1, 999);
        }
      }
      break;
    }
    case "xp": {
      check(u.host);
      const before = d.level || 1;
      d.xp = n((d.xp || 0) + n(a.amount, -10000000, 10000000), 0, 1e8);
      d.level = Math.max(before, levels.filter((v) => v <= d.xp).length);
      msg = d.xp + " XP · سطح " + d.level;
      break;
    }
    case "override": {
      check(u.host);
      z.skip = modules.filter(
        (x) => !["sync", "override"].includes(x) && a["skip_" + x],
      );
      z.sight = n(a.sight ?? 60, 0, 5000);
      z.turn = {
        spent: n(a.spent),
        action: !!a.action,
        bonus: !!a.bonus,
        reaction: !!a.reaction,
        dash: n(a.dash),
        disengage: !!a.disengage,
      };
      d.level = n(a.level, 1, 20);
      d.xp = n(a.xp, 0, 1e8);
      d.ac = n(a.ac, 0, 99);
      d.speed = n(a.speed, 0, 500);
      z.used = Array.from({ length: 9 }, (_, i) =>
        n(a["used" + i], 0, d.slots?.[i] || 0),
      );
      z.hd = n(a.hd, 0, d.level);
      z.concentration = text(a.focus);
      p.hp = n(a.hp, 0, p.max);
      z.dead = !p.hp && !!a.dead;
      z.stable = !p.hp && !z.dead && !!a.stable;
      d.deathSaves = {
        successes: n(a.successes, 0, 2),
        failures: z.dead ? 3 : n(a.failures, 0, 2),
      };
      break;
    }
    default:
      check(false);
  }
  reconcile(p);
  return msg;
}
module.exports = {
  modules,
  enabled,
  on,
  visible,
  stats,
  present,
  turn,
  move,
  damage,
  run,
  reconcile,
  check,
  distance,
  levels,
};
