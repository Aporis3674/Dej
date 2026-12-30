// No dependencies or network. Run from a checkout or an extracted release.
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const { Script } = require("node:vm");
process.chdir(__dirname);

function checkFile(file) {
  assert(fs.statSync(file).isFile() && fs.statSync(file).size, file);
}
for (const file of [
  "Start.cmd", "LICENSE", "font-license.txt", "icons/LICENSE", "Reference-license.txt",
  "fflate-license.txt", "NOTICE.md", "font.woff2", "map.png", "welcome/dragon.png",
  "welcome/pixel.css", "docs/MAPS.md", "docs/USAGE.md", "reference.json",
]) checkFile(file);
JSON.parse(fs.readFileSync("reference.json", "utf8"));

for (const dir of [".", "extensions", "welcome"]) {
  for (const name of fs.readdirSync(dir).filter(n => /\.c?js$/.test(n))) {
    const file = path.join(dir,name);
    if (name.endsWith(".cjs")) execFileSync(process.execPath, ["--check", file]);
    else execFileSync(process.execPath, ["--input-type=module", "--check"], {input:fs.readFileSync(file)});
  }
}
for (const file of ["README.md","NOTICE.md","docs/USAGE.md","docs/MAPS.md","CONTRIBUTING.md","SUPPORT.md","SECURITY.md","CODE_OF_CONDUCT.md"]) {
  const md = fs.readFileSync(file,"utf8");
  for (const match of md.matchAll(/(?:\]\(|(?:href|src|srcset)=")([^")\s#]+)/g)) {
    if (!/^https?:/.test(match[1])) checkFile(path.join(path.dirname(file),match[1]));
  }
}
for (const file of ["index.html","welcome/index.html","Guide.html","Features.html"]) {
  const html = fs.readFileSync(file,"utf8");
  assert(html.includes("/welcome/pixel.css"),file);
  for (const [,code] of html.matchAll(/<script>([\s\S]*?)<\/script>/gi)) new Script(code,{filename:file});
  for (const [,asset] of html.matchAll(/(?:src|href)="(\/?[\w./-]+\.(?:jpg|svg|js|css|txt|png|html))"/gi)) {
    checkFile(asset.startsWith("/") ? asset.slice(1) : path.join(path.dirname(file),asset));
  }
}
for (const item of ["board","turn","sheet","dice","guide"]) {
  for (const lang of ["fa","en"]) {
    const file = "welcome/"+item+"-"+lang+".jpg";
    const data = fs.readFileSync(file);
    assert.equal(data.readUInt16BE(),0xffd8,file);
    assert.equal(data.readUInt16BE(data.length-2),0xffd9,file);
    assert(data.length < 750000,file);
  }
}
console.log("Scripts, documentation links, notices and gallery assets verified.");
