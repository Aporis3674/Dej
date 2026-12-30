const assert = require("node:assert/strict"),
  fs = require("node:fs"),
  path = require("node:path"),
  { fork } = require("node:child_process");
const test = require("node:test");
test("DM and two players: privacy, initiative, combat and permissions", async (t) => {
  const dir = fs.mkdtempSync(
    path.join(require("node:os").tmpdir(), "dej-test-"),
  );
  for (const file of ["engine.cjs", "server.cjs"])
    fs.copyFileSync(path.join(__dirname, file), path.join(dir, file));
  fs.mkdirSync(path.join(dir, "welcome"));
  fs.copyFileSync(path.join(__dirname, "welcome/maps.json"), path.join(dir, "welcome/maps.json"));
  fs.mkdirSync(path.join(dir, "extensions"));
  fs.copyFileSync(
    path.join(__dirname, "extensions/rules.cjs"),
    path.join(dir, "extensions/rules.cjs"),
  );
  const server = fork(path.join(dir, "server.cjs"), [], {
    silent: true,
    env: {
      ...process.env,
      DEJ_PORT: "0",
      DEJ_PUBLIC_ORIGIN: "",
      DEJ_SYNC_FOLDER: "",
    },
  });
  t.after(() => server.kill());
  server.stderr.pipe(process.stderr);
  const output = await new Promise((ok, fail) => {
    server.once("exit", () => fail(Error("startup")));
    server.stdout.once("data", ok);
  });
  const root =
    "http://127.0.0.1:" + Number(String(output).match(/Test port (\d+)/)[1]);
  const initial = JSON.parse(
    fs.readFileSync(path.join(dir, "data/table.json")),
  );
  const key = Object.keys(initial.rooms)[0],
    dm =
      "?room=" +
      key +
      "&gm=" +
      fs.readFileSync(path.join(dir, "data/admin.key"), "utf8");
  const A = "?room=" + key + "&client=" + "a".repeat(32),
    B = A.slice(0, -32) + "b".repeat(32);
  const blocked = await fetch(root+"/api/import-sheet/apply"+A,{method:"POST",body:"{}"});
  assert.equal((await blocked.json()).code,"join_first");
  const sessions = await Promise.all([A,B,dm].map(who=>fetch(root+"/live"+who)));
  t.after(()=>Promise.all(sessions.map(res=>res.body.cancel().catch(()=>{}))));
  const state = async (who) => {
    const res = await fetch(root + "/live" + who);
    const reader = res.body.getReader();
    // A read can split UTF-8 characters or contain several SSE events.
    const decoder = new TextDecoder();
    let text = "";
    try {
      while (!text.includes("\n\n")) {
        const { done, value } = await reader.read();
        assert(!done, "Connection closed before the first state event");
        text += decoder.decode(value, { stream: true });
      }
      const event = text.slice(0, text.indexOf("\n\n"));
      assert.match(event, /^data: /);
      return JSON.parse(event.slice(6));
    } finally {
      await reader.cancel();
    }
  };
  const a = await state(A),
    b = await state(B),
    uid = a.scenes[0].uid;
  const call = async (who, type, data = {}, ok = true) => {
    const res = await fetch(
      root + (type === "apply" ? "/api/import-sheet/apply" : "/act") + who,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, type, ...data }),
      },
    );
    const body = await res.text();
    assert.equal(
      res.ok,
      ok,
      type + " " + res.status + " " + body.slice(0, 100),
    );
    return body;
  };
  const scene = async (who = dm) => {
    const v = await state(who);
    return v.scenes[v.current];
  };
  const map = "docs/maps/01_foggy_bridge.png";
  await call(A, "map", {file: map}, false);
  await call(B, "new", {name: "Bridge", map}, false);
  await call(dm, "map", {file: "docs/maps/00_unknown.png"}, false);
  await call(dm, "map", {file: map});
  assert.equal((await scene(A)).map, map);
  assert.equal((await scene(B)).map, map);
  await call(dm, "new", {name: "Bridge", map, ratio: 2});
  const fresh = await scene(A);
  assert.deepEqual([fresh.map, fresh.mapW, fresh.mapH, fresh.grid, fresh.pieces.length], [map,1536,1024,24,0]);
  await call(dm, "removeScene", {uid: fresh.uid});
  await call(dm, "map", {file: "map.png"});
  const [one, two, three] = (await scene()).pieces;
  const id = one.id,
    find = async (who = dm) =>
      (await scene(who)).pieces.find((p) => p.id === id);
  await call(dm, "piece", {
    ...one,
    owner: a.pid,
    privateNotes: "dm-only",
    sheet: "secret",
  });
  await call(dm, "piece", { ...two, owner: b.pid, parent: id });
  await call(dm, "piece", { ...three, hidden: true });
  assert.equal((await find(A)).sheet, "secret");
  assert.equal((await find(A)).privateNotes, undefined);
  assert.equal((await find(B)).hp, undefined);
  assert.equal((await find(B)).sheet, undefined);
  assert.equal(
    (await scene(B)).pieces.some((p) => p.id === three.id),
    false,
  );
  assert.equal(
    (await find(dm + "&cast=1&client=" + "c".repeat(32))).privateNotes,
    undefined,
  );
  for (const type of [
    "move",
    "stats",
    "character",
    "remove",
    "health",
    "next",
    "undo",
    "policy",
    "apply",
  ])
    await call(B, type, { id, mode: "damage", amount: 5 }, false);
  await call(A, "move", { id, x: 3, y: 7 });
  assert.equal((await scene()).pieces.find((p) => p.id === two.id).x, two.x);
  await call(A, "character", {
    id,
    init: 1,
    max: 20,
    hp: 30,
    name: "changed",
    tempHp: 4,
  });
  assert.equal((await find()).hp, 20);
  assert.equal((await find()).name, one.name);
  assert.equal((await scene()).active, id);
  assert.equal((await scene()).pieces.at(-1).id, id);
  await call(A, "health", { id, mode: "damage", amount: 9 });
  assert.equal((await find()).hp, 15);
  assert.equal((await find()).dnd.tempHp, 0);
  await call(A, "health", { id, mode: "heal", amount: 30 });
  assert.equal((await find()).hp, 20);
  await call(A, "stats", { id, hp: 2, file: "invalid" }, false);
  assert.equal((await find()).hp, 20);
  const policy = {
    own: true,
    move: true,
    stats: true,
    turnOnly: true,
    importSheet: true,
  };
  await call(dm, "policy", policy);
  await call(dm, "round");
  await call(A, "move", { id, x: 8, y: 4 }, false);
  await call(B, "move", { id: two.id, x: 5, y: 1 });
  await call(dm, "next");
  assert.equal((await scene(A)).active, undefined);
  const result = JSON.parse(await call(A, "apply", { id, hp: 10, max: 20 }));
  assert.equal(result.piece.privateNotes, undefined);
  await call(dm, "undo");
  assert.equal((await find()).hp, 20);
  await call(dm, "batch", { ids: [id], op: "lock" });
  for (const type of ["stats", "apply", "character", "health"])
    await call(A, type, { id, hp: 9, mode: "damage", amount: 1 }, false);
  await call(dm, "undo");
  await call(dm, "custom", { ...policy, pid: a.pid, stats: false });
  await call(A, "apply", { id }, false);
  await call(dm, "custom", {
    ...policy,
    pid: a.pid,
    deny_character_stats: true,
    reimport: true,
  });
  await call(A, "apply", { id }, false);
  await call(dm, "policy", { stats: true, own: false, move: true });
  await call(dm, "piece", { ...one, owner: "gm", sheet: "npc secret" });
  assert.equal((await find(B)).sheet, undefined);
  await call(B, "stats", { id, hp: 3 }, false);

  assert.deepEqual((await state(A)).modules, {});
  await call(A, "rulesConfig", { settings: { xp: true } }, false);
  await call(dm, "custom", { pid: a.pid, reset: true });
  await call(dm, "policy", { stats: true, own: true, move: true });
  await call(dm, "piece", { ...one, owner: a.pid });
  const settings = {
    sync: true,
    xp: true,
    vision: true,
    actions: true,
    movement: true,
  };
  await call(dm, "rulesConfig", { settings });
  let rev = (await state(A)).revision;
  await call(B, "rulesConfig", { settings: {}, rev }, false);
  await call(A, "rule", { id, module: "xp", amount: 1000, rev }, false);
  await call(dm, "rule", { id, module: "xp", amount: 1000, rev });
  assert.equal((await find()).dnd.level, 3);
  await call(A, "stats", { id, hp: 3, rev }, false);
  await call(dm, "rulesConfig", { settings: {}, rev }, false);
  rev = (await state(dm)).revision;
  const posts = await Promise.all(
    [5, 6].map((hp) =>
      fetch(root + "/act" + A, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uid, id, rev, hp, type: "stats" }),
      }),
    ),
  );
  assert.deepEqual(posts.map((res) => res.status).sort(), [200, 409]);
  rev = (await state(dm)).revision;
  await call(dm, "cloud", { text: "full", points: [], rev });
  assert(!(await scene(B)).pieces.some((p) => p.id === id));
  rev = (await state(dm)).revision;
  await call(dm, "rulesConfig", { settings: {}, rev });
  assert((await scene(B)).pieces.some((p) => p.id === id));
  await call(dm, "rule", { id, module: "xp", amount: 2000 }, false);

  // Private libraries are shared only by linked identities; reject stale writes.
  const store=(who,method,value,version)=>fetch(root+"/api/heroes"+who,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({method,value,version})
  });
  const hero={key:"c".repeat(32),name:"Mira",dnd:{level:2}};
  assert.equal((await store(A,"put",hero,0)).status,200);
  assert.deepEqual(await (await store(B,"getAll")).json(),[]);
  const token=await call(A,"linkStart");
  const linked=JSON.parse(await call(B,"linkFinish",{token}));
  const second="?room="+key+"&client="+linked.client;
  const [copy]=await (await store(second,"getAll")).json();
  assert.equal(copy.name,"Mira");
  assert.equal((await store(A,"put",{...hero,name:"Mira II"},copy.version)).status,200);
  for(const method of ["delete","put"])assert.equal((await store(second,method,copy,copy.version)).status,409);
  await call(B,"linkFinish",{token},false);
  for(const type of ["musicLevel","ambience","stopRoomAudio","camera"])await call(B,type,{value:0,kind:"rain"},false);
  await call(dm,"camera",{x:10,y:30,w:500});
  assert.equal((await state(A)).camera.uid,uid);
  const beforeTrip = await find();
  await call(dm, "new", { name: "Camp" });
  const camp = (await scene(A)).uid;
  assert.notEqual(camp, uid);
  assert.equal((await state(B)).camera,null);
  await call(dm,"camera",{x:0,y:0,w:300},false);
  await call(dm,"musicLevel",{value:0},false);
  assert.equal((await scene(B)).pieces.length, 0);
  await call(dm, "scene", { i: 0, uid: camp });
  assert.equal((await state(A)).camera,null);
  const trip = { ids: [id], destination: camp };
  await call(A, "transferParty", trip, false);
  await call(dm, "transferParty", trip);
  assert.equal((await scene(A)).uid, camp);
  assert.equal((await scene(B)).uid, camp);
  assert.equal((await find()).owner, a.pid);
  assert.deepEqual((await find()).dnd, beforeTrip.dnd);
  await call(dm, "scene", { i: 0, uid: camp });
  assert(!(await find()));
  await call(dm, "undo");
  assert(!(await find()));
  await call(dm, "ban", { pid: b.pid });
  assert.equal((await state(B)).blocked, true);
});

