const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { fork } = require("node:child_process");
const { once } = require("node:events");

test("serve the offline handbook, gallery and attribution from a fresh install", {timeout:30000}, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dej-gallery-"));
  for (const file of [
    "server.cjs", "engine.cjs", "extensions", "welcome", "style.css",
    "Reference-license.txt", "Guide.html", "Features.html", "font.woff2",
  ]) fs.cpSync(path.join(__dirname,file),path.join(dir,file),{recursive:true});

  const catalog = require("./welcome/maps.json");
  assert.equal(new Set(catalog.map(map => map.id)).size, 24);
  fs.cpSync(path.join(__dirname, "docs/maps"), path.join(dir, "docs/maps"), {recursive:true});
  const server = fork(path.join(dir,"server.cjs"),[],{
    cwd:dir, silent:true,
    env:{...process.env, DEJ_PORT:"0", DEJ_SYNC_FOLDER:"", DEJ_PUBLIC_ORIGIN:"", DEJ_BOOK_PATH:""},
  });
  t.after(async () => {
    if (server.exitCode === null && server.signalCode === null) {
      const closed = once(server,"exit");
      server.kill();
      await closed;
    }
    fs.rmSync(dir,{recursive:true,force:true,maxRetries:3});
  });
  const [msg] = await once(server.stdout,"data",{signal:AbortSignal.timeout(10000)});
  const port = String(msg).match(/Test port (\d+)/)[1];
  async function get(url) {
    const response = await fetch("http://127.0.0.1:"+port+"/"+url);
    assert.equal(response.status,200,url);
    const data = Buffer.from(await response.arrayBuffer());
    if (url !== "welcome") assert.deepEqual(data,fs.readFileSync(path.join(dir,url)),url);
    return url.startsWith("docs/maps/") ? data : data.toString();
  }
  for (const page of ["welcome","Guide.html","Features.html"]) {
    const html = await get(page);
    assert.match(html, /data-map-gallery/);
    assert.match(html,/welcome\/pixel\.css/);
    if (page !== "welcome") assert.equal((html.match(/<img loading="lazy" src="\/welcome\//g)||[]).length,8);
  }
  for (const url of ["style.css","welcome/home.css","welcome/entry.css","welcome/pixel.css","welcome/guide.css"]) {
    assert.doesNotMatch(await get(url), /(?:box|text)-shadow\s*:|drop-shadow\(/);
  }
  for (const file of fs.readdirSync(path.join(dir,"welcome")).filter(x=>x.endsWith(".jpg"))) {
    await get("welcome/"+file);
  }
  for (const file of ["atlas.css", "atlas.js", "maps.json"]) await get("welcome/" + file);
  for (const {id, fa, en} of catalog) {
    assert.match(id, /^\d{2}_[a-z_]+$/);
    assert(fa && en);
    await get("docs/maps/preview/" + id + ".jpg");
    await get("docs/maps/" + id + ".png");
  }
  assert.equal((await fetch("http://127.0.0.1:" + port + "/docs/maps/00_unknown.png")).ok, false);
  await get("font.woff2");
  await get("Reference-license.txt");
});
