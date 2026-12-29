const { test } = require("node:test"),
  assert = require("node:assert/strict"),
  rules = require("./extensions/rules.cjs");
const dm = { host: true, pid: "gm" },
  user = { host: false, pid: "alice" };
const sheet = () => ({
  ac: 12,
  level: 3,
  scores: [10, 10, 10, 10, 10, 10],
  speed: 30,
  slots: [2],
  deathSaves: { successes: 0, failures: 0 },
});
function game(...keys) {
  const r = { modules: Object.fromEntries(keys.map((k) => [k, true])) };
  const [p, q] = ["alice", "bob"].map((id, i) => ({
    id,
    owner: id,
    x: i * 64,
    y: 0,
    dnd: sheet(),
    hp: 24,
    max: 24,
  }));
  const s = { pieces: [p, q], turn: 0, marks: [] };
  const act = (module, data = {}, roll = () => 10, u = dm) =>
    rules.run(r, s, u, { id: p.id, module, ...data }, sheet, roll);
  return { r, p, q, s, act };
}
test("zero optional rules on a fresh table", () => {
  assert.equal(rules.modules.length, 14);
  const { r, p, s, act } = game();
  for (const k of rules.modules) {
    assert.equal(rules.enabled(r, k), false);
    assert.throws(() => act(k));
  }
  rules.move(r, s, p, 9999, 0);
  assert(!p.rules);
});
test("movement metric, dash, turn, reaction", () => {
  const { r, p, q, s, act } = game("movement", "actions");
  rules.move(r, s, p, 384, 0);
  assert.throws(() => rules.move(r, s, p, 1, 0));
  act("actions", { op: "dash" });
  rules.move(r, s, p, 384, 0);
  assert.throws(() => act("actions", { op: "action" }));
  act("actions", { op: "bonus" });
  act("actions", { id: q.id, op: "reaction" });
  assert.throws(() => act("actions", { id: q.id, op: "bonus" }));
  rules.turn(r, s, true);
  assert.equal(p.rules.turn.spent, 0);
  assert.equal(q.rules.turn.reaction, false);
});
test("attack and typed defense, HP and critical", () => {
  const { act, q } = game("attack", "defense");
  const hit = { target: "bob", bonus: 2, element: "fire", formula: "1d8+2" };
  act("defense", { id: q.id, fire: "resist" });
  act("attack", hit, (n) => (n === 20 ? 20 : 4));
  assert.equal(q.hp, 19);
  act("defense", { id: q.id, fire: "immune" });
  act("attack", hit, () => 15);
  assert.equal(q.hp, 19);
  act("defense", { id: q.id, fire: "weak" });
  act("attack", hit, (n) => (n === 20 ? 12 : 3));
  assert.equal(q.hp, 9);
  act("attack", { ...hit, bonus: 50 }, () => 1);
  assert.equal(q.hp, 9);
  assert.throws(() => act("defense", { fire: "weak" }, () => 1, user));
});
test("zero HP, stabilization, natural 20, massive damage", () => {
  const { act, r, p } = game("death");
  p.hp = 0;
  act("death", {}, () => 1);
  assert.equal(p.dnd.deathSaves.failures, 2);
  for (let i = 0; i < 3; i++) act("death", {}, () => 10);
  assert(p.rules.stable);
  rules.damage(r, p, 2, "", false);
  act("death", {}, () => 20);
  assert.equal(p.hp, 1);
  rules.damage(r, p, 25, "", false);
  assert(p.rules.dead);
  assert.throws(() => act("death"));
});
test("stunned and poisoned, individual exemption", () => {
  const { act, p, r, s, q } = game(
    "conditions",
    "attack",
    "override",
    "movement",
  );
  act("conditions", { stunned: true });
  assert.throws(() => rules.move(r, s, p, 10, 0));
  act("override", { skip_conditions: true, hp: 24, speed: 30 });
  rules.move(r, s, p, 10, 0);
  r.modules.override = false;
  assert.throws(() => rules.move(r, s, p, 10, 0));
  act("conditions", { poisoned: true });
  let vals = [18, 1, 5];
  act("attack", { target: q.id, formula: "1d6" }, () => vals.shift());
  assert.equal(q.hp, 24);
});
test("slots, concentration, short and long rests", () => {
  const { act, r, p } = game("magic", "rest");
  const spell = { name: "focus", focus: true, level: 1 };
  act("magic", spell);
  rules.damage(r, p, 6, "", false, () => 3);
  assert(!p.rules.concentration);
  act("magic", spell);
  assert.throws(() => act("magic", spell));
  act("rest", { op: "short", amount: 1, die: 8 }, () => 4);
  assert.equal(p.hp, 22);
  assert.equal(p.rules.hd, 1);
  act("rest", { op: "long" });
  assert.equal(p.rules.used[0], 0);
  assert.equal(p.hp, 24);
  assert.equal(p.rules.hd, 0);
});
test("capacity, armor, encounters, reach and disengage", () => {
  const { act, p, q, r, s } = game("gear", "range", "actions");
  act("gear", { op: "add", qty: 2, weight: 90, name: "shield", ac: 2 });
  assert.throws(() => rules.move(r, s, p, 10, 0));
  act("gear", { op: "qty", index: 0, qty: 1 });
  act("gear", { op: "equip", index: 0 });
  assert.equal(rules.stats(r, p).ac, 14);
  rules.move(r, s, q, 200, 0);
  assert.deepEqual(p.rules.opportunities, ["bob"]);
  act("range", { op: "opportunity", target: "bob", formula: "1d4" }, () => 2);
  assert(p.rules.turn.reaction);
  rules.turn(r, s, true);
  act("actions", { op: "disengage" });
  rules.move(r, s, p, -120, 0);
  assert.deepEqual(q.rules?.opportunities || [], []);
});
test("sight, door, fog, XP thresholds", () => {
  const { r, p, q, s, act } = game("vision", "xp");
  const sees = () => rules.visible(r, s, user, q);
  assert(sees());
  s.marks.push({ type: "door", x: 32, y: -20, points: [[32, 20]] });
  assert(!sees());
  s.marks[0].open = true;
  assert(sees());
  s.marks.push({
    type: "cloud",
    shape: "rect",
    x: 50,
    y: -10,
    points: [[70, 10]],
  });
  assert(!sees());
  s.marks.push({
    type: "cloud-off",
    shape: "circle",
    x: 64,
    y: 0,
    points: [[85, 0]],
  });
  assert(sees());
  assert.throws(() => act("xp", { amount: 9000 }, () => 1, user));
  act("xp", { amount: 6500 });
  assert.equal(p.dnd.level, 5);
});

test("A close hit on an unconscious hero counts as two failed death saves",()=>{
 const {q,act}=game("attack","death");
 q.hp=0;
 const rolls=[2,18,1,1];
 act("attack",{target:"bob",bonus:10,formula:"1d4"},()=>rolls.shift());
 assert.equal(q.dnd.deathSaves.failures,2);
 assert.equal(rolls.length,0);
});
