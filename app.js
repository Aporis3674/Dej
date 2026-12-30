import {
  getLang,
  setLang,
  applyDocumentLang,
  t as i18nT,
  translateLegacy,
  translateHtml,
  DICT,
  TERMS,
} from "./i18n.js";

import { renderAtlas } from "./welcome/atlas.js";

let lang = getLang();
applyDocumentLang(lang);
const tr = (text, vars) => {
  if (typeof text !== "string" || !text) return text ?? "";
  if (DICT[lang]?.[text]) return i18nT(text, vars, lang);
  return translateLegacy(text, lang);
};

let sessionAiKey = "";
let sessionAiProvider = "gemini";

const $ = (n) => document.getElementById(n),
  url = new URL(location),
  q = location.search,
  cast = url.searchParams.has("cast");
let info = { host: false, ips: [], rooms: [], plugins: [], mirror: "off" };
try {
  const res = await fetch("/info" + q);
  if (!res.ok) throw Error("info HTTP " + res.status);
  info = await res.json();
} catch (err) {
  console.error("Failed to load /info:", err);
}
const key = url.searchParams.get("room") || info.rooms?.[0]?.[0] || "",
  host = !!info.host;
const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const role = host ? "gm" : "guest",
  client = (localStorage.client ??= uid());
let user = localStorage[role] || (host ? "گرداننده" : cast ? "نمایشگر" : ""),
  color = localStorage[role + "color"] || "#eac48a",
  myAvatar = "";
const qs = (extra) => {
  const p = new URLSearchParams(location.search);
  if (key && !p.has("room")) p.set("room", key);
  for (const [k, v] of Object.entries(extra))
    if (v !== undefined && v !== null) p.set(k, String(v));
  return "?" + p.toString();
};
const query = () => qs({ client, name: user, color });
const media = (f) =>
  f === "map.png" || /^docs\/maps\/\d{2}_[a-z_]+\.png$/.test(f) ? f : "/media" + qs({ client, file: f });
const isImageAsset = (f) => /\.(png|jpe?g|webp|gif)$/i.test(String(f || ""));
const getAvatarForPid = (pid) => {
  if (!pid) return "";

  return r?.avatars?.[pid] || r?.members?.find((m) => m.pid === pid)?.avatar || "";
};
async function uploadSingleImage(file, layer = "character", purpose = "") {
  const ext = (file?.name?.split(".").pop() || "").toLowerCase();
  if (!file || !/^(png|jpe?g|webp|gif)$/.test(ext) || file.size > 8000000) {
    toast(tr("media.invalidImage"));
    return null;
  }
  let ratio = 1;
  const tmpUrl = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = tmpUrl;
    await img.decode();
    ratio = img.naturalHeight > 0 ? img.naturalWidth / img.naturalHeight : 1;
  } catch {toast(tr("media.invalidImage"));return null}
  finally {URL.revokeObjectURL(tmpUrl)}
  const res = await fetch(
    "/upload" +
      qs({
        client,
        name: user,
        color,
        layer,
        purpose,
        ext,
        title: file.name.slice(0, 70),
        ratio,
      }),
    { method: "POST", body: file },
  );
  if (!res.ok) {
    toast(tr("media.uploadFailed"));
    return null;
  }
  const savedFile = (await res.text()).trim();
  if (r && !r.assets.some((a) => a.file === savedFile)) {
    r.assets.push({
      file: savedFile,
      name: file.name.slice(0, 70),
      layer,
      purpose: purpose === "avatar" || purpose === "portrait" ? purpose : "",
      ratio,
      shared: true,
    });
  }
  return { file: savedFile, ratio };
}
function mountImagePicker(container, opts = {}) {
  if (!container) return;
  let currentFile = opts.file || "";
  let currentRatio = opts.ratio || 1;
  const fallbackIcon = opts.icon || "user-round";
  const accentColor = opts.color || "var(--accent)";
  const editable = opts.editable !== false;
  const layer = opts.layer || "character";
  const purpose = opts.purpose || "";
  const hint = opts.hint || "";

  const wrap = document.createElement("div");
  const rowEl = document.createElement("div");
  rowEl.className = "avatarRow";
  const prev = document.createElement("div");
  prev.className = "avatarPreview";
  const actions = document.createElement("div");
  actions.className = "avatarActions";
  const btns = document.createElement("div");
  btns.className = "wrap";
  const note = document.createElement("small");
  note.textContent = hint;
  const gallery = document.createElement("div");
  gallery.className = "imgGallery";
  gallery.hidden = true;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".png,.jpg,.jpeg,.webp,.gif,image/*";
  input.hidden = true;

  const paintPreview = () => {
    prev.style.borderColor = accentColor;
    prev.style.color = accentColor;
    const previewFile=currentFile||opts.fallbackFile;
    prev.innerHTML =
      previewFile && isImageAsset(previewFile)
        ? '<img alt="" src="' + esc(media(previewFile)) + '">'
        : icon(fallbackIcon);
    if (rmBtn) rmBtn.hidden = !currentFile;
  };
  let rmBtn = null;
  if (editable) {
    btn(
      btns,
      "image-up",
      tr("media.uploadPhoto"),
      () => input.click(),
      tr("media.uploadPhoto"),
      "secondary",
    );
    if (r?.assets) {
      btn(
        btns,
        "images",
        tr("media.chooseLibrary"),
        () => {
          gallery.hidden = !gallery.hidden;
          if (gallery.hidden) return;
          gallery.replaceChildren();
          const seen = new Set();
          const imgs = (r.assets || []).filter((a) => {
            if (!isImageAsset(a.file) || seen.has(a.file)) return false;
            if (!host && !a.shared && a.uploader !== r.pid) return false;
            seen.add(a.file);
            return true;
          });
          if (!imgs.length) {
            const sm = document.createElement("small");
            sm.textContent = tr("media.libraryEmpty");
            gallery.append(sm);
            return;
          }
          for (const a of imgs) {
            const b = document.createElement("button");
            b.type = "button";
            b.innerHTML =
              '<img alt="" src="' +
              esc(media(a.file)) +
              '"><span>' +
              esc(a.name || a.file) +
              "</span>";
            b.onclick = () => {
              currentFile = a.file;
              currentRatio = a.ratio || 1;
              gallery.hidden = true;
              paintPreview();
              opts.onChange?.({ file: currentFile, ratio: currentRatio });
            };
            gallery.append(b);
          }
        },
        tr("media.chooseLibrary"),
        "secondary",
      );
    }
    rmBtn = btn(
      btns,
      "trash-2",
      tr("media.removePhoto"),
      () => {
        currentFile = "";
        currentRatio = 1;
        paintPreview();
        opts.onChange?.({ file: "", ratio: 1 });
      },
      tr("media.removePhoto"),
      "secondary",
    );
    input.onchange = async () => {
      const f = input.files?.[0];
      input.value = "";
      if (!f) return;
      note.textContent = tr("media.uploading");
      const submit=container.closest("form")?.querySelector('[type=submit]');
      if(submit)submit.disabled=true;
      let up;
      try{up=await uploadSingleImage(f,layer,purpose)}
      catch{toast(tr("media.uploadFailed"))}
      finally{if(submit)submit.disabled=false}
      if (up) {
        currentFile = up.file;
        currentRatio = up.ratio;
        paintPreview();
        opts.onChange?.(up);
        note.textContent = tr("media.uploaded");
      } else {
        note.textContent = hint;
      }
    };
  }
  paintPreview();
  actions.append(btns);
  if (hint) actions.append(note);
  rowEl.append(prev, actions, input);
  wrap.append(rowEl, gallery);
  container.append(wrap);
}
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const icon = (n) => '<i style="--icon:url(icons/' + n + '.svg)"></i>';
function btn(parent, n, label, fn, text = "", cls = "") {
  let b = document.createElement("button");
  b.type = "button";
  const tl = tr(label);
  const tt = text ? tr(text) : "";
  b.title = tl;
  b.ariaLabel = tl;
  b.className = cls;
  b.innerHTML = (n ? icon(n) : "") + esc(tt);
  b.onclick = fn;
  (typeof parent === "string" ? $(parent) : parent).append(b);
  return b;
}
const sep = (n) => $(n).insertAdjacentHTML("beforeend", "<hr>"),
  add = (n, s) => $(n).insertAdjacentHTML("beforeend", translateHtml(s, lang));
const field = (l, n, v = "", t = "text", attr = "") =>
  "<label>" +
  esc(tr(l)) +
  '<input name="' +
  n +
  '" value="' +
  esc(v) +
  '" type="' +
  t +
  '" ' +
  attr +
  "></label>";
const check = (l, n, v) =>
  '<label><input type="checkbox" name="' +
  n +
  '" ' +
  (v ? "checked" : "") +
  "> " +
  esc(tr(l)) +
  "</label>";
const number = (l, n, v, min = 0, max = 10000) =>
  field(
    l,
    n,
    v,
    "number",
    'required step="any" min="' + min + '" max="' + max + '"',
  );
const numOpt = (l, n, v, min = 0, max = 10000) =>
  field(
    l,
    n,
    v,
    "number",
    'step="any" min="' + min + '" max="' + max + '"',
  );
const area = (l, n, v) =>
  "<label>" +
  esc(tr(l)) +
  '<textarea name="' +
  n +
  '" maxlength="6000">' +
  esc(v) +
  "</textarea></label>";
const row = (...v) => '<div class="row">' + v.join("") + "</div>";
const select = (l, n, v, options) =>
  "<label>" +
  esc(tr(l)) +
  '<select name="' +
  n +
  '">' +
  Object.entries(options)
    .map(
      ([k, label]) =>
        '<option value="' +
        esc(k) +
        '" ' +
        (k === String(v) ? "selected" : "") +
        ">" +
        esc(tr(label)) +
        "</option>",
    )
    .join("") +
  "</select></label>";
let r,
  s,
  drag,
  tool = "mouse-pointer-2",
  shape = "free",
  brush = "#ffb355",
  width = 5,
  fill = false,
  preview = false,
  selected = new Set(),
  panel = "",
  tab = "character",
  packed = innerWidth < 760,
  dialog = $("modal"),
  toastID,
  events,
  clock = 0;
let ox = 0,
  oy = 0,
  z = 1,
  overlays = [],
  path = [],
  sound = localStorage.tableMuted!=='yes';
const board = $("board"),
  ctx = $("lines").getContext("2d"),
  fog = $("mist").getContext("2d"),
  fx = $("signals").getContext("2d"),
  audio = $("audio");
const layers = {
    map: "نقشه",
    prop: "اشیا",
    mount: "مرکب",
    character: "شخصیت",
    attachment: "ضمیمه",
    imageNote: "یادداشت تصویری",
    audio: "صدا",
  },
  symbols = {
    map: "map",
    prop: "package",
    mount: "footprints",
    character: "user-round",
    attachment: "paperclip",
    imageNote: "sticky-note",
    audio: "music",
  };
const classes = {
  shield: "سپر",
  axe: "تبر",
  "wand-sparkles": "جادو",
  skull: "جمجمه",
  crown: "تاج",
  swords: "شمشیر",
  flame: "آتش",
  heart: "قلب",
  sword: "جنگجو",
  ghost: "روح",
  tent: "چادر",
  flag: "پرچم",
  "tree-pine": "درخت",
  bug: "حشره",
  anchor: "لنگر",
  castle: "قلعه",
};
const starters = Object.entries(classes).map(([icon, name], i) => ({
  icon,
  name,
  color: ["#69dfce", "#ffb860", "#c5a4ff", "#ff747d", "#ffd469", "#75baff"][
    i % 6
  ],
  layer: i < 10 ? "character" : "prop",
}));
const base = {
  name: "ویرانه‌های زمرد",
  file: "map.png",
  layer: "map",
  ratio: 1.5,
};
const assets = () => [base, ...starters, ...r.assets],
  viewGM = () => host && !preview,
  grid = () => 1536 / (s.grid || 24);
function toast(msg) {
  $("toast").hidden = false;
  $("toast").textContent = tr(msg);
  clearTimeout(toastID);
  toastID = setTimeout(() => ($("toast").hidden = true), 3400);
}
let rulePanel,formRevision;
async function act(type, data = {}) {
  try {
    let res = await fetch("/act" + query(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({rev:r?.revision||0, ...data, type, uid: s?.uid }),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const raw = await res.text();
        if (raw) {
          try {
            const j = JSON.parse(raw);
            detail = j.error || j.message || raw;
          } catch {
            detail = raw;
          }
        }
      } catch {}
      throw Error(detail || "HTTP " + res.status);
    }
    return await res.text();
  } catch (err) {
    if (type !== "pointer") {
      const base =
        "عملیات انجام نشد. اتصال، مجوز یا استفاده از فایل را بررسی کنید.";
      const extra =
        err?.message && !/^HTTP \d+$/.test(err.message)
          ? " (" + String(err.message).slice(0, 120) + ")"
          : "";
      toast(tr(base) + extra);
    }
    if (s) render();
  }
}
function open(title, html = "", submit, label = "ذخیره", wide = false) {
  if($("fields").sheetListener){
    $("fields").removeEventListener("input",$("fields").sheetListener);
    $("fields").sheetListener=null;
  }
  formRevision=r?.revision||0;
  watcher = null;
  dialog.classList.remove("scanPane", "importModal");
  const ha = $("headingActions");
  if (ha) ha.replaceChildren();
  $("heading").textContent = tr(title);
  $("fields").innerHTML =
    translateHtml(html, lang) +
    (submit
      ? '<button class="main" type="submit">' + esc(tr(label)) + "</button>"
      : "");
  $("form").onsubmit = (e) => {
    e.preventDefault();
    if (submit) {
      const data = Object.fromEntries(new FormData(e.target));
      if(r?.modules?.sync)data.rev=formRevision;
      dialog.close();
      submit(data);
    }
  };
  dialog.classList.toggle("large", wide);
  if (!dialog.open) dialog.showModal();
}
$("close").innerHTML = $("hidePanel").innerHTML = icon("x");
$("close").onclick = () => dialog.close();
$("hidePanel").onclick = () => show("");
function ask(label, cb, v = "") {
  open(label, field("", "value", v, "text", 'required maxlength="70"'), (a) =>
    cb(a.value),
  );
  $("fields").querySelector("input").select();
}
function yes(label, fn) {
  open("تأیید", "<p>" + esc(tr(label)) + "</p>", fn, "تأیید");
}
const guestLink = (ip) =>
  location.protocol +
  "//" +
  ip +
  (location.port ? ":" + location.port : "") +
  (key ? "/?room=" + encodeURIComponent(key) : "/");
function invite() {
  open(
    "دعوت بازیکنان",
    "<p>بازیکن‌ها باید به شبکهٔ شما متصل باشند. لینک را فقط برای گروه خود بفرستید.</p>",
  );
  if(host){
    const showCode=()=>{
      if(!info.joinCode)return;
      const code=info.joinCode.slice(0,4)+"-"+info.joinCode.slice(4);
      const el=document.createElement("input");el.readOnly=true;el.dir="ltr";el.value=code;el.onclick=()=>el.select();
      el.style.cssText="font-size:21px;text-align:center;letter-spacing:3px";
      add("fields","<small>"+(lang==="en"?"Room code":"کد اتاق")+"</small>");
      $("fields").append(el);
    };
    showCode();
    const label=info.joinCode?(lang==="en"?"Replace room code":"تعویض کد اتاق"):(lang==="en"?"Create room code":"ایجاد کد اتاق");
    const issue=async()=>{const result=await act("issueCode");if(result){info.joinCode=result;invite()}};
    btn("fields","dices",label,()=>info.joinCode?yes(lang==="en"?"The previous code will stop working. Continue?":"کد قبلی از کار می‌افتد. ادامه می‌دهید؟",issue):issue(),label);
  }
  if (info.remote) {
    let f = document.createElement("input");
    f.value = info.remote + "/?room=" + key;
    f.dir = "ltr";
    f.readOnly = true;
    f.onclick = () => f.select();
    add("fields", "<small>دعوت از راه دور</small>");
    $("fields").append(f);
  }
  for (let ip of info.ips.length ? info.ips : [location.hostname]) {
    const link = guestLink(ip),
      f = document.createElement("input");
    f.dir = "ltr";
    f.value = link;
    f.readOnly = true;
    f.onclick = () => f.select();
    $("fields").append(f);
    btn(
      "fields",
      "copy",
      "کپی",
      async () => {
        f.select();
        try {
          await navigator.clipboard.writeText(link);
        } catch {
          if (!document.execCommand("copy")) return;
        }
        $("heading").textContent = tr("لینک کپی شد");
      },
      "کپی لینک",
      "main",
    );
  }
}
let stagedIcon=null,iconPreview="",uploadingIcon=false;
function clearStagedIcon(){
 if(iconPreview)URL.revokeObjectURL(iconPreview);
 stagedIcon=null;iconPreview="";
}
async function commitEntryIcon(){
 if(!stagedIcon||uploadingIcon||!r||host)return;
 uploadingIcon=true;
 try{
   if(!r.perms.avatar&&!r.perms.upload){toast(lang==="en"?"The DM has disabled player images.":"گرداننده بارگذاری تصویر را بسته است.");return}
   const item=await uploadSingleImage(stagedIcon,"character","avatar");
   if(item)await act("profile",{name:user,color,avatar:item.file});
 }catch{toast(tr("media.uploadFailed"))}
 finally{clearStagedIcon();uploadingIcon=false}
}
function entryIconPicker(card,en){
 const box=document.createElement("div");box.className="portraitControls";
 const file=document.createElement("input");file.type="file";file.accept="image/png,image/jpeg,image/gif,image/webp";file.id="entryImage";file.hidden=true;
 const label=document.createElement("span");label.className="portraitHelp";label.setAttribute("role","status");
 const panel=card.querySelector(".sigil div");
 const pick=btn(box,"image-up",en?"Character icon":"آیکون شخصیت",()=>file.click()," ");
 const remove=btn(box,"x",en?"Remove icon":"حذف آیکون",()=>{clearStagedIcon();paint()});
 function paint(){
   pick.lastChild.textContent=stagedIcon?(en?"Change icon":"تغییر آیکون"):(en?"Upload icon":"آپلود آیکون");
   remove.hidden=!stagedIcon;
   label.textContent=stagedIcon?(en?"Saved when you join":"هنگام ورود ذخیره می‌شود"):"PNG · JPG · GIF · WebP · 8 MB";
   panel.innerHTML=icon("shield");panel.classList.toggle("portrait",!!iconPreview);
   if(iconPreview){const img=new Image();img.alt="";img.src=iconPreview;panel.replaceChildren(img)}
 }
 file.onchange=async()=>{
   const f=file.files?.[0];file.value="";if(!f)return;
   const bad=()=>{label.textContent=en?"Choose an image up to 8 MB.":"تصویر معتبر تا ۸ مگابایت انتخاب کنید."};
   if(!/\.(png|jpe?g|webp|gif)$/i.test(f.name)||f.size>8000000)return bad();
   const test=new Image(),url=URL.createObjectURL(f);test.src=url;
   const submit=$("form").querySelector("button.main");
   pick.disabled=submit.disabled=true;
   try{await test.decode();if(!file.isConnected){URL.revokeObjectURL(url);return}clearStagedIcon();stagedIcon=f;iconPreview=url;paint()}
   catch{URL.revokeObjectURL(url);bad()}
   finally{pick.disabled=submit.disabled=false}
 };
 box.append(file);card.append(box,label);paint()
}
// Private templates follow the linked player identity. Live scene state stays on the server.
let chosenHero=null, joiningHero=false, libraryView=false;
const ht=(fa,en)=>lang==="en"?en:fa;
const heroesLabel=()=>ht("شخصیت‌های من","My characters");
const heroIcons=["shield","sword","axe","crown","wand-sparkles","skull","ghost","flame","moon","castle","user-round","mountain"];
async function heroStore(method,value,version=value?.version??0){
 if(method==="delete")value={key:value};
 if(method==="put"&&value.photo){
   const photo=await new Promise((ok,fail)=>{
     const reader=new FileReader();
     reader.onload=()=>ok(reader.result);reader.onerror=()=>fail(reader.error);
     reader.readAsDataURL(value.photo)
   });
   value={...value,photo}
 }
 const res=await fetch("/api/heroes"+qs({client}),{
   method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({method,value,version:method==="getAll"?undefined:version})
 });
 if(res.status===409){
    libraryMenu();
    throw Object.assign(Error("hero changed"),{conflict:true});
 }
 if(!res.ok)throw Error("Library "+res.status);
 const rows=await res.json();
 if(method!=="getAll")return rows;
 for(const h of rows)if(h.photo){
   const [meta,data]=h.photo.split(",");
   const type=meta.slice(5,-7);
   const bytes=Uint8Array.from(atob(data),c=>c.charCodeAt(0));
   h.photo=new File([bytes],"portrait."+type.split("/")[1],{type})
 }
 return rows
}
function libraryError(err){if(err?.conflict)return toast(ht("این شخصیت در دستگاه دیگری تغییر کرده. نسخهٔ تازه را بررسی کن.","This character changed on another device. Review the latest copy."));toast(ht("ذخیره انجام نشد. اتصال و ظرفیت سرور را بررسی کنید.","Save failed. Check server connection and storage."))}
function paintHero(el,h){
 el.style.color=h.color||color;
 el.innerHTML=icon(heroIcons.includes(h.icon)?h.icon:"shield");
 if(h.photo){
   const img=new Image(),src=URL.createObjectURL(h.photo);
   img.onload=img.onerror=()=>URL.revokeObjectURL(src);
   img.alt="";img.src=src;el.replaceChildren(img)
 }
}
function heroCard(h){
 const el=document.createElement("section");el.className="heroItem";
 el.innerHTML='<div class="heroLine"><div class="heroPortrait"></div><div><b dir="auto"></b><small></small></div></div><div class="heroButtons"></div>';
 paintHero(el.querySelector(".heroPortrait"),h);
 el.querySelector("b").textContent=h.name;
 el.querySelector("small").textContent=[h.dnd?.job,h.dnd?.race,ht("سطح ","Level ")+(h.dnd?.level||1),h.hp+" / "+h.max+" HP"].filter(Boolean).join(" · ");
 return el
}
function rememberEntry(){
 if(!r&&$("form").elements.name){user=$("form").elements.name.value;color=$("form").elements.color.value}
}
function backToEntry(){
 libraryView=false;
 if(!r)profile(true);else dialog.close()
}
function entryLibrary(){
 const root=document.createElement("div");root.id="entryRoster";
 const label=heroesLabel();
 const selectBtn=btn(root,"users",label,()=>{rememberEntry();libraryMenu()},chosenHero?chosenHero.name:label);
 selectBtn.id="myCharacters";
 if(chosenHero){
  const pic=document.createElement("span");pic.className="heroPortrait";paintHero(pic,chosenHero);selectBtn.firstChild.replaceWith(pic);
  btn(root,"x",ht("لغو انتخاب","Clear selection"),()=>{rememberEntry();chosenHero=null;profile(true)})
 }
 const slot=$("fields").querySelector(".welcomeHero");slot.after(root);
 const skip=btn("fields","user-round",ht("ویرایش بعد از ورود","Set up later"),()=>{
   rememberEntry();chosenHero=null;clearStagedIcon();
   user=user.trim()||ht("بازیکن","Player");
   dialog.close();connect()
 },ht("ورود و تکمیل پروفایل بعداً","Join and set up later"));
 skip.id="skipSetup";
}
async function libraryMenu(){
 libraryView=true;
 const before=!r;
 $("close").hidden=false;
 open(heroesLabel(),'<div class="heroHint"></div><div id="heroMenu"></div><div id="heroList"></div>',null,"",true);
 const list=$("heroList");
 $("fields").querySelector(".heroHint").textContent=ht("برگه‌ها و آیکون‌ها روی سرور ذخیره می‌شوند. با کد دستگاه قبلی به آن‌ها دسترسی دارید. هر صحنه وضعیت بازی خودش را نگه می‌دارد. انتخاب شخصیت دیگر، مهرهٔ فعلی فهرست را در این صحنه کنار می‌گذارد.","Sheets and icons are saved on the server and shared with your linked devices. Each scene keeps its own progress. Switching characters sets aside your current library token in this scene.");
 const add=(parent,symbol,text,fn,cls="secondary")=>btn(parent,symbol,text,fn,text,cls);
 add("heroMenu","plus",ht("شخصیت جدید","New character"),()=>editHero({key:uid(),name:"",color,icon:"shield",hp:10,max:10,init:0,dnd:{level:1,ac:10,speed:30}}),"main").id="createHero";
 if(before)add("heroMenu","chevron-left",ht("بازگشت به ورود","Back to join"),backToEntry);
 else add("heroMenu","user-round",ht("ویرایش پروفایل","Edit profile"),()=>{libraryView=false;profile()});
 let rows;
 try{rows=await heroStore("getAll")}catch{list.textContent=ht("دریافت شخصیت‌ها از سرور ممکن نشد.","Server library unavailable.");return}
 if(!list.isConnected)return;
 rows.sort((a,b)=>b.modified-a.modified);
 const owned=before?[]:s.pieces.filter(p=>isChar(p)&&p.owner===r.pid);
 for(const p of owned){
   const title=p.heroKey&&rows.some(h=>h.key===p.heroKey)?ht("ذخیرهٔ وضعیت میز در فهرست","Save table progress to library"):ht("افزودن از میز","Add from table");
   const line=document.createElement("div");line.className="heroSave";
   const name=document.createElement("b");name.textContent=p.name;line.append(name);
   add(line,"file-down",title,()=>yes(title+" — "+p.name+"؟",()=>saveFromTable(p,rows.find(h=>h.key===p.heroKey)?.version??0)));
   list.append(line)
 }
 if(!rows.length){
   const empty=document.createElement("p");empty.textContent=ht("با «شخصیت جدید» اولین برگه را بسازید. پس از ورود، شخصیت‌های واردشده از فایل را هم می‌توانید به فهرست اضافه کنید.","Create a character to get started. You can also save imported tokens after joining.");list.append(empty)
 }
 for(const h of rows){
   const el=heroCard(h),opts=el.querySelector(".heroButtons"),live=owned.find(v=>v.heroKey===h.key);
   const label=before?ht("انتخاب برای ورود","Select to join"):live?ht("برگهٔ روی میز","Live sheet"):ht("بازی با این شخصیت","Play as this character");
   add(opts,"check",label,()=>{
      if(before){chosenHero=h;if(!user.trim())user=h.name.slice(0,24);backToEntry()}
      else if(live){libraryView=false;charSheet(live)}
      else{dialog.close();libraryView=false;activateHero(h)}
   },"main").classList.add("chooseHero");
   add(opts,"pencil",ht("ویرایش","Edit"),()=>editHero(h)).classList.add("editHero");
   if(live&&canEdit(live,"change")&&canEdit(live,"stats"))add(opts,"file-up",ht("اعمال روی میز","Apply to table"),()=>yes(ht("برگه و جان فعلی میز با نسخهٔ فهرست جایگزین شوند؟","Replace the live sheet and HP with this template?"),()=>activateHero(h,true)));
   const del=btn(opts,"trash-2",ht("حذف از فهرست","Delete template"),()=>yes(ht("از فهرست همهٔ دستگاه‌های متصل حذف شود؟ مهرهٔ میز باقی می‌ماند.","Delete from all linked devices? The table token stays."),async()=>{
      try{await heroStore("delete",h.key,h.version??0);if(chosenHero?.key===h.key)chosenHero=null;libraryMenu()}catch(err){libraryError(err)}
   }));
   del.classList.add("deleteHero");list.append(el)
 }
}
async function saveFromTable(p,version){
 const h={key:p.heroKey||uid(),name:p.name,icon:p.icon||"shield",color:p.color,hp:p.hp,max:p.max,init:p.init||0,dnd:p.dnd||{},sheet:p.sheet||"",modified:Date.now()};
 try{
  const file=p.file||playerPortrait(p);
  if(file&&isImageAsset(file)){
    const res=await fetch(media(file));if(!res.ok)throw Error();
    const blob=await res.blob();h.photo=new File([blob],"portrait."+file.split(".").pop(),{type:blob.type})
  }
  await heroStore("put",h,version);
  if(!p.heroKey&&canEdit(p,"stats")&&(r.perms.create||r.perms.importSheet)&&!r.perms.deny_character_create){
    await act("libraryHero",{heroKey:h.key,linkId:p.id})
  }
  libraryMenu()
 }catch(err){libraryError(err)}
}
function editHero(h){
 libraryView=true;
 const draft=structuredClone(h);
 charSheet({...draft,id:h.key},async data=>{
   const name=String(data.name||"").trim().slice(0,40);
   if(!name){toast(ht("یک نام وارد کنید.","Enter a name."));return editHero(draft)}
   const {hp,max,init,file,ratio,id,mode,rev,heroColor,heroIcon,heroNote,...dnd}=data;
   Object.assign(draft,{name,dnd,modified:Date.now(),hp:Math.min(+hp,+max),max:+max,init:+init,color:heroColor,icon:heroIcon,sheet:heroNote});
   try{
    await heroStore("put",draft);
    if(chosenHero?.key===draft.key)chosenHero=draft;
    libraryMenu()
   }catch(err){libraryError(err)}
 });
 const slot=$("sheetPortraitSlot");
 slot.innerHTML='<div class="heroLine"><div class="heroPortrait"></div><div class="heroButtons"></div></div>'+row(field(ht("رنگ مهره","Token color"),"heroColor",draft.color,"color"),select(ht("نماد","Symbol"),"heroIcon",draft.icon,Object.fromEntries(heroIcons.map(k=>[k,k]))))+area(ht("یادداشت شخصیت","Character notes"),"heroNote",draft.sheet||"");
 const pic=slot.querySelector(".heroPortrait"),opts=slot.querySelector(".heroButtons"),form=$("form").elements;
 const paint=()=>paintHero(pic,draft);paint();
 form.heroColor.oninput=()=>{draft.color=form.heroColor.value;paint()};
 form.heroIcon.onchange=()=>{draft.icon=form.heroIcon.value;delete draft.photo;paint()};
 form.name.required=true;form.name.pattern=".*\\S.*";form.name.maxLength=40;
 const input=document.createElement("input");input.type="file";input.hidden=true;input.id="heroUpload";input.accept="image/png,image/jpeg,image/gif,image/webp";opts.append(input);
 const upload=ht("آپلود آیکون","Upload icon");
 btn(opts,"image-up",upload,()=>input.click(),upload);
 btn(opts,"x",ht("پاک کردن تصویر","Remove image"),()=>{delete draft.photo;paint()});
 input.onchange=async()=>{
   const f=input.files[0];input.value="";if(!f)return;
   const submit=$("fields").querySelector("button[type=submit]");submit.disabled=true;
   const src=URL.createObjectURL(f);
   try{
    if(!/\.(png|jpe?g|webp|gif)$/i.test(f.name)||f.size>8000000)throw Error();
    const img=new Image();img.src=src;await img.decode();draft.photo=f;paint();
   }catch{toast(tr("media.invalidImage"))}finally{URL.revokeObjectURL(src);submit.disabled=false}
 };
 btn("headingActions","chevron-left",heroesLabel(),libraryMenu,heroesLabel());
 $("heading").textContent=h.name||ht("شخصیت جدید","New character");
 $("fields").querySelector("button[type=submit]").textContent=ht("ذخیره در شخصیت‌های من","Save to my characters");
}
async function activateHero(h,refresh=false){
 if(!r||!s||host)return;
 const sceneUid=s.uid;
 const current=s.pieces.find(v=>v.owner===r.pid&&v.heroKey===h.key);
 if(current&&!refresh)return;
 const resume=s.savedHeroKeys?.includes(h.key);
 let file="";
 if(!resume&&h.photo&&(r.perms.avatar||r.perms.upload)){
   try{const item=await uploadSingleImage(h.photo,"character","avatar");if(item)file=item.file;else return}
   catch{toast(tr("media.uploadFailed"));return}
 }
 if(sceneUid!==s?.uid)return toast(ht("صحنه تغییر کرد. شخصیت را دوباره انتخاب کنید.","Scene changed. Select the character again."));
 const {key:heroKey,name,icon,color,hp,max,init,sheet,dnd}=h;
 const ok=await act("libraryHero",{heroKey,name,icon,color,hp,max,init,sheet,dnd,file,refresh});
 if(ok)toast(ht("شخصیت فعال شد","Character ready")+" · "+name);
}


function styleEntry(){
 const en=lang==="en",name=$("form").elements.name,colorField=$("form").elements.color;
 const card=document.createElement("div");card.className="playerCard";
 card.innerHTML='<a href="/welcome?lang='+lang+'">'+icon("chevron-left")+(en?"Home":"خانه")+'</a><div class="sigil"><div>'+icon("shield")+'</div></div><b dir="auto"></b><small>'+(en?"PLAYER":"بازیکن")+'</small>';
 $("fields").prepend(card);
 entryIconPicker(card,en);
 const top=document.querySelector(".welcomeTop b");
 top.textContent=info.roomName||ht("ورود به میز بازی","Join the table");
 document.querySelector(".welcomeHero p").textContent=en?"Pick a name and a color for this table.":"سر میز چی صدات کنیم؟";
 name.placeholder=en?"Your name":"نام شما";name.dir="auto";name.pattern=".*\\S.*";
 name.autocomplete="nickname";
 const palette=document.createElement("div");palette.className="entryPalette";
 const options=["#eac48a","#ed685c","#ffa951","#b99aff","#75c2ff","#73d5ad"];
 const labels=en?["Gold","Red","Amber","Lilac","Sky","Mint"]:["طلایی","قرمز","نارنجی","یاسی","آسمانی","نعنایی"];
 const update=()=>{
 card.style.setProperty("--player",colorField.value);
 card.querySelector("b").textContent=name.value.trim()||(en?"Adventurer":"ماجراجو");
 palette.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.color===colorField.value))
 };
 options.forEach((v,i)=>{const b=document.createElement("button");b.type="button";b.dataset.color=v;b.ariaLabel=b.title=labels[i];b.style.setProperty("--swatch",v);b.onclick=()=>{colorField.value=v;update()};palette.append(b)});
 colorField.before(palette);palette.append(colorField);colorField.title=en?"Custom color":"رنگ دلخواه";
 name.oninput=colorField.oninput=update;update();

 $("joinGuideBtn").lastChild.textContent=en?"Game guide":"راهنمای بازی";
}
function profile(join = false) {
  const welcomeHtml = join
    ? '<div class="welcomeHero">' +
      '<div class="welcomeTop"><b>' +
      esc(tr("guide.welcomeTitle")) +
      "</b>" +
      '<button type="button" id="joinLangBtn" class="langToggle" title="' +
      esc(tr("meta.langSwitchTitle")) +
      '">' +
      (lang === "fa" ? "EN" : "فا") +
      "</button></div>" +
      "<p>" +
      esc(ht("نام و رنگ خود را انتخاب کنید.","Choose your name and color.")) +
      "</p>" +
      '<div class="welcomeActions">' +
      '<button type="button" id="joinGuideBtn">' +
      icon("book-open") +
      esc(tr("guide.openGuideCta")) +
      "</button>" +
      (!host && info.dmPasswordSet
        ? '<button type="button" id="joinDmBtn">' +
          icon("crown") +
          esc(tr("dm.loginBtn")) +
          "</button>"
        : "") +
      "</div></div>"
    : "";
  let draftAvatar = myAvatar,portraitEdited=false;
  const ownedPortraits=join||host?[]:s.pieces.filter(p=>isChar(p)&&p.owner===r.pid&&canEdit(p,"change"));
  const portraitTarget=ownedPortraits.length&&(r.perms.avatar||r.perms.upload)?select(
    lang==="en"?"Apply icon to":"محل استفاده از آیکون","portraitTarget","",{
      "":lang==="en"?"Profile and tokens without a portrait":"نمایه و مهره‌های بدون تصویر",
      ...Object.fromEntries(ownedPortraits.map(p=>[p.id,p.name]))
    }):"";
  open(
    join ? tr("profile.joinTitle") : tr("profile.title"),
    welcomeHtml +
      (join ? "" : '<div id="profileAvatarSlot"></div>'+portraitTarget) +
      row(
        field("نام", "name", user, "text", 'required maxlength="24"'),
        field("رنگ", "color", color, "color"),
      ),
    (a) => {
      user = localStorage[role] = a.name.trim() || a.name;
      color = localStorage[role + "color"] = a.color;
      if (join) {joiningHero=!!chosenHero;connect()}
      else {
        if(!portraitEdited)delete a.portraitTarget;
        act("profile", { ...a, ...(portraitEdited?{avatar:draftAvatar||""}:{}) });
      }
    },
    join ? tr("profile.enter") : tr("common.save"),
  );
  if (!join) {
    mountImagePicker($("profileAvatarSlot"), {
      file: draftAvatar,
      icon: host ? "crown" : "user-round",
      color,
      layer: "character",
      purpose: "avatar",
      editable: host || !!r?.perms?.avatar || !!r?.perms?.upload,
      hint: tr("media.avatarHint")+(host?"":lang==="en"?" Tokens without their own picture use this icon.":" مهره‌های شما که عکس اختصاصی ندارند، از این آیکون استفاده می‌کنند."),
      onChange: ({ file }) => {
        portraitEdited=true;draftAvatar = file;
      },
    });
  }
  if (join) {
    $("close").hidden = true;
    $("heading").textContent = info.roomName || tr("profile.joinTitle");
    board.style.background = info.background || "#181926";
    if (info.backdrop)
      board.style.backgroundImage = 'url("' + media(info.backdrop) + '")';
    styleEntry();entryLibrary();
    const jl = $("joinLangBtn");
    if (jl)
      jl.onclick = () => {
        const curName = $("form").elements.name?.value ?? user;
        const curColor = $("form").elements.color?.value ?? color;
        user = curName;
        color = curColor;
        switchLang();
        profile(true);
      };
    const jg = $("joinGuideBtn");
    if (jg)
      jg.onclick = () => {
        window.open(
          "/Guide.html?lang=" + encodeURIComponent(lang),
          "_blank",
          "noopener",
        );
      };
    const jd = $("joinDmBtn");
    if (jd) jd.onclick = () => dmLogin();
  }
  if (!host) {
    if(join){
      btn("fields","shield",ht("بازیابی پروفایل","Recover profile"),recoverPlayer,ht("ورود با کد بازیابی دائمی","Use permanent recovery code")).id="recoverPlayer";
    }else{
      btn("fields","shield",ht("بازیابی","Recovery"),issueRecovery,ht("کد بازیابی دائمی","Permanent recovery code")).id="issueRecovery";
    }
    if (!join)
      btn(
        "fields",
        "link",
        "اتصال دستگاه",
        connectDevice,
        "ورود در دستگاه دوم",
      );
    const deviceButton=btn(
      "fields",
      "user-round",
      "اتصال پروفایل",
      redeem,
      "ورود با کد دستگاه قبلی",
    );
    if(join){
      const fields=$("fields"),card=fields.querySelector(".playerCard");
      const nav=document.createElement("div");nav.className="joinNav";
      const logo=new Image();logo.src="/welcome/dnd.svg";logo.alt="Dungeons & Dragons";
      nav.append(card.querySelector("a"),logo,$("joinLangBtn"));fields.prepend(nav);
      const row=fields.querySelector('input[name=name]').closest(".row");
      row.prepend(card);
      card.querySelector("b").hidden=true;card.querySelector("small").hidden=true;
      const label=card.querySelector(".portraitHelp");
      const pick=card.querySelector(".portraitControls button");
      pick.title=ht("انتخاب تصویر پروفایل","Choose a profile picture");
      pick.setAttribute("aria-label",pick.title);
      const updateHint=()=>{label.hidden=!stagedIcon&&label.textContent.startsWith("PNG");};
      pick.title+=" · PNG, JPG, GIF, WebP · 8 MB";
      new MutationObserver(updateHint).observe(label,{childList:true});
      row.append(label);updateHint();
      const details=document.createElement("details");details.className="entryRecovery";
      const summary=document.createElement("summary");
      summary.textContent=ht("قبلاً بازی کردی؟ ورود با کد","Played before? Use a code");
      details.append(summary,$("recoverPlayer"),deviceButton);
      fields.append(details);
      if($("joinDmBtn"))$("joinDmBtn").lastChild.textContent=ht("ورود گرداننده","DM sign-in");
      $("skipSetup").lastChild.textContent=ht("ورود بدون تکمیل پروفایل","Set up my profile later");
    }
  }
}
let reconnectTimer, disconnected=false;
function connect() {
  clearTimeout(reconnectTimer);
  $("close").hidden = false;
  events?.close();
  const source=events=new EventSource("/live"+query());
  let firstState=true;
  events.onmessage = (e) => {
    if(source!==events)return;
    let data;
    try {
      data = JSON.parse(e.data);
    } catch {
      return;
    }
    if (data.waiting) {
      $("status").hidden = false;
      $("status").textContent = data.blocked
        ? ht("گرداننده دسترسی به این اتاق را بسته است.","The DM has blocked access to this room.")
        : ht("منتظر تأیید گرداننده هستیم…","Waiting for the DM to let you in…");
      $("ui").hidden = board.hidden = true;
      dialog.close();
      mediaStop();
      audio.pause();
      r = s = null;
      return;
    }
    const resumed=disconnected;
    disconnected=false;
    if(resumed){drag=null;selected.clear()}
    if(resumed)toast(ht("دوباره به میز وصل شدی","Back at the table"));
    $("status").hidden = true;
    $("ui").hidden = cast;
    board.hidden = false;
    let old = r,
      prev = s;
    r = data;
    myAvatar=r.avatars?.[r.pid]||"";
    if(stagedIcon&&!uploadingIcon)void commitEntryIcon();
    if(r.modules?.sync && (!old||old.revision!==r.revision))act("rulesAck");
    if ((!old||firstState||resumed) && !host) act("syncAsk");
    firstState=false;
    if(!old&&!host&&!cast)void act("ensureRecovery").then(code=>{
      if(code)showRecoveryCode(code);
    });
    s = r.scenes[r.current];
    if(joiningHero&&chosenHero){
      joiningHero=false;
      const selection=chosenHero;
      chosenHero=null;
      void activateHero(selection);
    }
    if(!host && prev && dialog.open) {
      const readable=new Set(s.pieces.filter(b=>!b.restricted).map(b=>b.id));
      if(JSON.stringify(old.perms)!==JSON.stringify(r.perms) || prev.pieces.some(p=>!p.restricted && !readable.has(p.id))) {
      dialog.close(); drag=null; selected.clear();
      }
    }
    clock = r.now - Date.now();
    if(old && JSON.stringify(old.modules)!==JSON.stringify(r.modules))dialog.close();
    if (s.uid !== prev?.uid) {
      drag = null;
      selected.clear();
      path = [];
      if (prev) dialog.close();
      rangeCenter = null;
      fit(false);
      document.title = tr("meta.titleScene", { scene: s.name });
    }
    if (
      old &&
      r.members.some(
        (v) =>
          v.waiting && !old.members.some((b) => b.pid === v.pid && b.waiting),
      )
    )
      toast("درخواست ورود در فهرست بازیکنان");
    if (
      !host &&
      r.camera?.uid===s.uid && !resumed && localStorage.freeView!=="yes" &&
      old?.camera?.time !== r.camera.time &&
      (old || cast)
    ) {
      z = innerWidth / r.camera.w;
      ox = innerWidth / 2 - r.camera.x * z;
      oy = innerHeight / 2 - r.camera.y * z;
    }
    if (!drag) render();
    if (r.log.length && old && old.log.at(-1)?.time !== r.log.at(-1).time) {
      let a = r.log.at(-1);
      toast(a.user + "  " + a.msg);
      rollView(a.dice);
      if ($("sheetLog")) $("sheetLog").textContent = a.user + " • " + a.msg;
    }
    updateResources(prev);
    syncAudio();
    mediaSync();
    if (
      dialog.open &&
      watcher &&
      JSON.stringify(old?.extensions) !== JSON.stringify(r.extensions)
    ) {
      let fn = watcher;
      fn();
      watcher = fn;
    }
  };
  events.addEventListener("signal", (e) => pulse(JSON.parse(e.data)));
  events.onerror = () => {
    if(source!==events)return;
    if(!disconnected)toast(ht("ارتباط قطع شد. دارم دوباره وصل می‌شم…","Connection lost. Rejoining…"));
    disconnected=true;
    if(source.readyState===EventSource.CLOSED){
      clearTimeout(reconnectTimer);
      reconnectTimer=setTimeout(connect,5000);
    }
  };
}
function pulse(m) {
  if (!s) return;
  if (m.type === "syncAsk") return cameraMoved();
  if (m.type === "follow") {
    if (!host && m.uid === s.uid && localStorage.freeView !== "yes") {
      z = innerWidth / m.w;
      ox = innerWidth / 2 - m.x * z;
      oy = innerHeight / 2 - m.y * z;
      view();
    }
    return;
  }
  if (m.type === "drag") {
    let e = $(m.id);
    if (!e || drag) return;
    clearTimeout(e._delay);
    e.style.left = ox + z * m.x + "px";
    e.style.top = oy + z * m.y + "px";
    e._delay = setTimeout(() => {
      if (!drag) view();
    }, 1200);
    return;
  }
  overlays.push({ ...m, end: performance.now() + 1300 });
  if (overlays.length === 1) requestAnimationFrame(signals);
}
function signals() {
  const now = performance.now();
  overlays = overlays.filter((o) => o.end > now);
  fx.clearRect(0, 0, innerWidth, innerHeight);
  for (const m of overlays) {
    fx.save();
    fx.translate(ox + m.x * z, oy + m.y * z);
    fx.globalAlpha = Math.min(1, (m.end - now) / 500);
    fx.fillStyle = fx.strokeStyle = m.color;
    fx.beginPath();
    fx.lineWidth = 3;
    if (m.type === "distance") {
      fx.moveTo(0, 0);
      fx.lineTo((m.x2 - m.x) * z, (m.y2 - m.y) * z);
    } else fx.arc(0, 0, 7 + (1300 - m.end + now) / 65, 0, 7);
    fx.stroke();
    fx.font = "bold 15px v";
    fx.fillText(m.name + " " + (m.label || ""), 10, -16);
    fx.restore();
  }
  if (overlays.length) requestAnimationFrame(signals);
}
function fit(full = true) {
  let w = s?.mapW || 1536,
    h = s?.mapH || 1024;
  z = (full ? Math.min : Math.max)(innerWidth / w, innerHeight / h);
  ox = (innerWidth - w * z) / 2 - (s?.mapX || 0) * z;
  oy = (innerHeight - h * z) / 2 - (s?.mapY || 0) * z;
  if (s) view();
}
function zoom(f, x = innerWidth / 2, y = innerHeight / 2) {
  const a = Math.min(32, Math.max(0.0001, z * f)) / z;
  ox = x - (x - ox) * a;
  oy = y - (y - oy) * a;
  z *= a;
  view();
}
const at = (x = innerWidth / 2, y = innerHeight / 2) => [
    (x - ox) / z,
    (y - oy) / z,
  ],
  point = (e) => at(e.clientX, e.clientY);
function resize() {
  for (let c of [ctx, fog, fx]) {
    c.canvas.width = innerWidth;
    c.canvas.height = innerHeight;
  }
  if (s) view();
}
window.onresize = resize;
resize();
function visual(v) {
  if (!v.file) return icon(v.icon || symbols[v.layer]);
  return /\.(mp4|webm)$/.test(v.file)
    ? '<video autoplay muted loop playsinline src="' +
        media(v.file) +
        '"></video>'
    : '<img draggable="false" src="' + media(v.file) + '">';
}
const isChar = (p) => !p.layer || p.layer === "character";
const playerPortrait = p => isChar(p) && !p.heroKey && !p.hasHero && p.owner && p.owner!=="gm" ? getAvatarForPid(p.owner) : "";
const face = (p) =>
  '<div class="face ' +
  (p.file && !isChar(p) ? "flat" : "") +
  '" style="color:' +
  p.color +
  ";transform:rotate(" +
  (p.angle || 0) +
  "deg) scaleX(" +
  (p.flip ? -1 : 1) +
  ')">' +
  visual(p.file?p:{...p,file:playerPortrait(p)}) +
  "</div>";
function render() {
  if (!s) return;
  $("zoomBar").dataset.scene = s.name;
  const t = $("terrain");
  if (t.dataset.map !== s.map) {
    t.dataset.map = s.map;
    t.innerHTML = s.map ? visual({ file: s.map }) : "";
  }
  board.style.backgroundColor = s.bg || r.background || "#181926";
  board.style.backgroundImage = r.backdrop
    ? 'url("' + media(r.backdrop) + '")'
    : "none";
  document.title = tr("meta.titleRoom", { scene: s.name, room: r.name });
  const remain = new Set([...$("pieces").children, ...$("under").children]);
  for (let p of s.pieces) {
    if (p.hidden && !viewGM()) continue;
    const container = p.layer === "map" ? $("under") : $("pieces");
    let node = $(p.id);
    if (!node) {
      node = document.createElement("div");
      node.id = p.id;
      node.dataset.id = p.id;
      container.append(node);
    }
    if (node.parentElement !== container) container.append(node);
    remain.delete(node);
    node.className =
      "token" +
      (selected.has(p.id) ? " selected" : "") +
      (p.id === s.active ? " active" : "");
    node.setAttribute("role", "button");
    node.setAttribute(
      "aria-label",
      p.name + (p.description ? ", " + p.description : ""),
    );
    node.tabIndex = 0;
    node.onkeydown = (e) => {
      if (e.key === "Enter") {
        e.stopPropagation();
        piece(p);
      }
    };
    node.style.zIndex = String(
      1 +
        Object.keys(layers).indexOf(p.layer || "character") * 20000 +
        (p.order || 0) +
        6000,
    );
    node.style.opacity = ((p.hidden ? 0.4 : 1) * (p.opacity ?? 100)) / 100;
    node.style.pointerEvents = p.lock && !host ? "none" : "auto";
    const html =
      face(p) +
      (p.rings || [])
        .map(
          (c, i) =>
            '<div class="ring" style="border-color:' +
            c +
            ";inset:-" +
            (8 + 4 * i) +
            'px"></div>',
        )
        .join("") +
      (p.layer === "imageNote"
        ? '<span class="noteBody">' + esc(p.sheet || p.name) + "</span>"
        : "") +
      (isChar(p)
        ? "<label>" +
          esc(p.name) +
          (p.lock ? " •" : "") +
          (p.heightLabel ? " ↑ " + p.height + " " + esc(s.unit || "ft") : "") +
          '</label>' + (p.restricted ? '' : '<small style="width:' +
          Math.max(0, Math.min(100, ((p.hp || 0) / Math.max(1, p.max || 1)) * 100)) +
          '%"></small>')
        : "") +
      ([p.status,rulePanel?.tags(p,r.modules)].filter(Boolean).length ? '<label class="tag">' + esc([p.status,rulePanel?.tags(p,r.modules)].filter(Boolean).join(" · ")) + "</label>" : "");
    if (node._html !== html) {
      node.innerHTML = html;
      node._html = html;
    }
  }
  for (let n of remain) n.remove();
  for (let id of selected) if (!$(id)) selected.delete(id);
  $("pieces").style.isolation = "isolate";
  if (dialog.open && $("resources"))
    resourceList(s.pieces.find((v) => v.id === trackerId));
  view();
  context();
  dock();
  options();
  if (panel) refresh();
}
function view() {
  if (!s) return;
  $("zoom").textContent = Math.round(z * 100) + "%";
  const t = $("terrain").firstChild;
  if (t)
    t.style.cssText =
      "left:" +
      (ox + (s.mapX || 0) * z) +
      "px;top:" +
      (oy + (s.mapY || 0) * z) +
      "px;width:" +
      (s.mapW || 1536) * z +
      "px;height:" +
      (s.mapH || 1024) * z +
      "px;object-fit:fill";
  for (let p of s.pieces) {
    const b = $(p.id);
    if (!b) continue;
    let w = 64 * p.size * z;
    b.style.width = w + "px";
    b.style.height = w / (p.ratio || 1) + "px";
    b.style.left = ox + p.x * z + "px";
    b.style.top = oy + p.y * z + "px";
    for (let l of b.querySelectorAll("label,small")) {
      l.hidden = w < 23;
      l.style.fontSize = (p.labelSize || 13) + "px";
    }
    const note = b.querySelector(".noteBody");
    if (note)
      note.style.fontSize =
        Math.max(8, Math.min(54, (p.labelSize || 13) * z)) + "px";
  }
  paint();
  updateWeather();
  cameraMoved();
}

function snap(x, y) {
  if (!s.snap || !s.grid) return [x, y];
  const w = grid(),
    dx = s.dx || 0,
    dy = s.dy || 0;
  x = (x - dx) / w;
  y = (y - dy) / w;
  if (s.kind === "iso") {
    let a = Math.round(x + 2 * y),
      b = Math.round(x - 2 * y);
    return [dx + (w * (a + b)) / 2, dy + (w * (a - b)) / 4];
  }
  if (s.kind === "hex" || s.kind === "flat") {
    let flip = s.kind === "flat";
    if (flip) [x, y] = [y, x];
    let b = Math.round(y / 0.8660254),
      a = Math.round(x - b / 2) + b / 2;
    return flip
      ? [dx + w * b * 0.8660254, dy + w * a]
      : [dx + w * a, dy + w * b * 0.8660254];
  }
  return [dx + (Math.floor(x) + 0.5) * w, dy + (Math.floor(y) + 0.5) * w];
}
function drawGrid() {
  if (!s.grid) return;
  const w = grid(),
    d = w * z;
  if (d < 9) return;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.translate(
    (ox + (s.dx || 0) * z) % (d * 2),
    (oy + (s.dy || 0) * z) % (d * (s.kind === "hex" ? Math.sqrt(3) : 2)),
  );
  let W = innerWidth,
    H = innerHeight;
  ctx.beginPath();
  ctx.lineWidth = s.gridWidth || 1;
  if (s.lineStyle === "dashed") ctx.setLineDash([7, 5]);
  if (s.lineStyle === "dotted") {
    ctx.setLineDash([0.1, Math.max(5, ctx.lineWidth * 2.5)]);
    ctx.lineCap = "round";
  }
  ctx.strokeStyle = s.gridColor || "#ffffff";
  ctx.globalAlpha = (s.alpha ?? 20) / 100;
  if (s.kind === "iso") {
    for (let i = -W - 6 * d; i < 2 * H + W + 6 * d; i += d) {
      ctx.moveTo(-3 * d, (i - 3 * d) / 2);
      ctx.lineTo(W + 3 * d, (i + W + 3 * d) / 2);
      ctx.moveTo(-3 * d, (i + 3 * d) / 2);
      ctx.lineTo(W + 3 * d, (i - W - 3 * d) / 2);
    }
  } else if (["hex", "flat"].includes(s.kind)) {
    if (s.kind === "flat") {
      ctx.setTransform(
        0,
        1,
        1,
        0,
        (ox + (s.dx || 0) * z) % (d * Math.sqrt(3)),
        (oy + (s.dy || 0) * z) % (d * 2),
      );
      [W, H] = [H, W];
    }
    for (let j = -5; j <= H / (d * 0.866) + 4; j++)
      for (let i = -5; i < W / d + 4; i++) {
        let x = (i + (j % 2) / 2) * d,
          y = (j * d * Math.sqrt(3)) / 2,
          h = d / Math.sqrt(3);
        ctx.moveTo(x, y - h);
        ctx.lineTo(x + d / 2, y - h / 2);
        ctx.lineTo(x + d / 2, y + h / 2);
        ctx.lineTo(x, y + h);
      }
  } else {
    for (let x = -2 * d; x < W + 3 * d; x += d) {
      ctx.moveTo(x, -3 * d);
      ctx.lineTo(x, H + 3 * d);
    }
    for (let y = -2 * d; y < H + 3 * d; y += d) {
      ctx.moveTo(-3 * d, y);
      ctx.lineTo(W + 3 * d, y);
    }
  }
  ctx.stroke();
  ctx.restore();
}
function trace(c, m) {
  let { x, y, points: ps } = m,
    [a, b] = ps.at(-1) || [x, y];
  c.beginPath();
  c.moveTo(x, y);
  if (m.shape === "rect") c.rect(x, y, a - x, b - y);
  else if (m.shape === "curve" && ps.length >= 2) {
    for (let i = 0; i < ps.length - 1; i++) {
      let [x1, y1] = ps[i],
        [x2, y2] = ps[i + 1];
      c.quadraticCurveTo(x1, y1, (x1 + x2) / 2, (y1 + y2) / 2);
    }
    c.lineTo(a, b);
  } else if (m.shape === "circle") {
    c.beginPath();
    c.arc(x, y, Math.hypot(a - x, b - y), 0, Math.PI * 2);
  } else if (m.shape === "cone") {
    let angle = Math.atan2(b - y, a - x);
    c.arc(x, y, Math.hypot(a - x, b - y), angle - 0.52, angle + 0.52);
    c.closePath();
  } else {
    for (let p of ps) c.lineTo(...p);
    if (m.shape === "polygon") c.closePath();
  }
}
function draw(c, m) {
  const { x, y } = m;
  let mist = c === fog;
  c.save();
  c.lineCap = c.lineJoin = "round";
  c.globalAlpha = (m.opacity ?? 100) / 100;
  c.fillStyle = c.strokeStyle = mist ? s.fogColor || "#131526" : m.color;
  c.lineWidth = m.width || (mist ? 110 : 5);
  if (mist && m.shape === "region" && m.spans) {
    for (let [row, start, end] of m.spans)
      c.fillRect(
        m.x + start * m.unit,
        m.y + row * m.unit,
        (end - start) * m.unit + 0.7 / z,
        m.unit + 0.7 / z,
      );
  } else if (m.type === "note") {
    let h = m.width || 25;
    if (m.rotation) {
      c.translate(x, y);
      c.rotate((m.rotation * Math.PI) / 180);
      c.translate(-x, -y);
    }
    c.font =
      (m.italic ? "italic " : "") +
      (m.bold ? "bold " : "") +
      h +
      "px " +
      (["monospace", "serif"].includes(m.font) ? m.font : "v");
    c.textAlign = "center";
    let lines = String(m.text ?? "")
        .split("\n")
        .map((v, i) =>
          m.list === "bullet"
            ? "• " + v
            : m.list === "ordered"
              ? i + 1 + ". " + v
              : v,
        ),
      w = Math.max(...lines.map((l) => c.measureText(l).width)) + 26;
    if (m.sticky) {
      c.fillRect(x - w / 2, y - h - 6, w, lines.length * h * 1.45 + 12);
      c.fillStyle = "#191825";
    }
    if (["right", "left"].includes(m.align)) {
      c.textAlign = m.align;
    }
    const tx =
      x +
      (c.textAlign === "right" ? 1 : c.textAlign === "left" ? -1 : 0) *
        (w / 2 - 13);
    lines.forEach((l, i) => {
      if (/\[(b|u|i|color=#[0-9a-f]{6})\]/i.test(l)) {
        const style = {
          bold: m.bold,
          italic: m.italic,
          underline: m.underline,
          color: c.fillStyle,
        };
        const runs = [];
        for (let chunk of l.split(
          /(\[\/?(?:b|i|u|color(?:=#[0-9a-f]{6})?)\])/gi,
        )) {
          if (!chunk) continue;
          if (chunk === "[b]" || chunk === "[/b]") {
            style.bold = chunk === "[b]" || m.bold;
            continue;
          }
          if (chunk === "[i]" || chunk === "[/i]") {
            style.italic = chunk === "[i]" || m.italic;
            continue;
          }
          if (chunk === "[u]" || chunk === "[/u]") {
            style.underline = chunk === "[u]" || m.underline;
            continue;
          }
          if (chunk.startsWith("[color=#") && chunk.endsWith("]")) {
            style.color = chunk.slice(7, -1);
            continue;
          }
          if (chunk === "[/color]") {
            style.color = c.fillStyle;
            continue;
          }
          let font =
            (style.italic ? "italic " : "") +
            (style.bold ? "bold " : "") +
            h +
            "px " +
            (["monospace", "serif"].includes(m.font) ? m.font : "v");
          c.save();
          c.font = font;
          runs.push({
            text: chunk,
            ...style,
            font,
            len: c.measureText(chunk).width,
          });
          c.restore();
        }
        const len = runs.reduce((v, t) => v + t.len, 0);
        let left =
          tx -
          (c.textAlign === "right"
            ? len
            : c.textAlign === "left"
              ? 0
              : len / 2);
        const baseline = y + i * h * 1.45;
        if (/[ء-ی]/.test(l)) runs.reverse();
        c.save();
        c.textAlign = "left";
        for (let run of runs) {
          c.font = run.font;
          c.fillStyle = run.color;
          if (!m.sticky && m.border !== 0) {
            c.lineWidth = m.border ?? 4;
            c.strokeStyle = m.outline || "#111321";
            c.strokeText(run.text, left, baseline);
          }
          c.fillText(run.text, left, baseline);
          if (run.underline)
            c.fillRect(left, baseline + 0.15 * h, run.len, 0.065 * h);
          if (m.strike)
            c.fillRect(left, baseline - 0.3 * h, run.len, 0.065 * h);
          left += run.len;
        }
        c.restore();
        return;
      }
      if (!m.sticky && m.border !== 0) {
        c.lineWidth = m.border ?? 4;
        c.strokeStyle = m.outline || "#111321";
        c.strokeText(l, tx, y + i * h * 1.45);
      }
      c.fillText(l, tx, y + i * h * 1.45);
      let len = c.measureText(l).width,
        left =
          tx -
          (c.textAlign === "right"
            ? len
            : c.textAlign === "left"
              ? 0
              : len / 2);
      if (m.underline)
        c.fillRect(left, y + i * h * 1.45 + h * 0.15, len, h * 0.065);
      if (m.strike)
        c.fillRect(left, y + i * h * 1.45 - h * 0.3, len, h * 0.065);
    });
  } else if (m.text === "full" && mist)
    c.fillRect(-ox / z, -oy / z, innerWidth / z, innerHeight / z);
  else {
    if (m.type === "wall" || m.type === "door") {
      c.strokeStyle =
        m.type === "wall" ? "#ddbfff" : m.open ? "#67fcc1" : "#ffae62";
      c.lineWidth = 6;
      if (m.open) c.setLineDash([7, 6]);
    }
    trace(c, m);
    if (m.fill) {
      if (!mist) c.globalAlpha *= 0.38;
      c.fill();
      if (!mist) c.globalAlpha /= 0.38;
    }
    if (!mist || !m.fill) c.stroke();
  }
  c.restore();
}
function light() {
  const barriers = visionWalls();
  const within = (m, h) =>
    (m.top == null || h <= m.top) && (m.bottom == null || h >= m.bottom);
  fog.fillStyle = s.fogColor || "#111222";
  fog.fillRect(-ox / z, -oy / z, innerWidth / z, innerHeight / z);
  fog.globalCompositeOperation = "destination-out";
  const lights = s.pieces.filter(
    (p) =>
      p.light &&
      !p.hidden &&
      (!p.personal || !p.owner || p.owner === r.pid || host || cast),
  );
  for (let p of lights.filter((b) => visibleLight(b, lights, barriers))) {
    const walls = barriers.filter((m) => within(m, p.height || 0));
    let R = p.light * grid(),
      angles = Array.from({ length: 150 }, (_, i) => (i * 2 * Math.PI) / 150);
    for (let m of walls)
      for (let [x, y] of [[m.x, m.y], m.points.at(-1)]) {
        let a = Math.atan2(y - p.y, x - p.x);
        angles.push(a - 0.0001, a + 0.0001);
      }
    angles = angles
      .map((a) => (a + Math.PI * 2) % (Math.PI * 2))
      .sort((a, b) => a - b);
    const arc = ((p.arc || 360) * Math.PI) / 180,
      center = (((p.angle || 0) + (p.facing || 0)) * Math.PI) / 180;
    if (arc < Math.PI * 2)
      angles = angles
        .map((a) => Math.atan2(Math.sin(a - center), Math.cos(a - center)))
        .filter((b) => Math.abs(b) < arc / 2)
        .sort((a, b) => a - b)
        .map((b) => b + center);
    fog.beginPath();
    if (arc < Math.PI * 2) {
      fog.moveTo(p.x, p.y);
      angles.unshift(center - arc / 2);
      angles.push(center + arc / 2);
    }
    for (let a of angles) {
      let dx = Math.cos(a),
        dy = Math.sin(a),
        d = R;
      for (let m of walls) {
        let [x, y] = m.points.at(-1),
          wx = x - m.x,
          wy = y - m.y,
          k = dx * wy - dy * wx;
        if (Math.abs(k) < 1e-8) continue;
        let u = m.x - p.x,
          v = m.y - p.y,
          t = (u * wy - v * wx) / k,
          b = (u * dy - v * dx) / k;
        if (t >= 0 && b >= 0 && b <= 1) d = Math.min(d, t);
      }
      fog.lineTo(p.x + d * dx, p.y + d * dy);
    }
    fog.closePath();
    fog.fill();
  }
  fog.globalCompositeOperation = "source-over";
}
function paint() {
  for (let c of [ctx, fog]) {
    c.resetTransform();
    c.clearRect(0, 0, innerWidth, innerHeight);
    c.setTransform(z, 0, 0, z, ox, oy);
  }
  drawGrid();
  if (s.dynamic || !host && r.modules?.vision) light();
  for (let p of s.pieces)
    if (p.range && (!p.hidden || viewGM()))
      drawRange(
        p.x,
        p.y,
        p.range,
        p.rangeColor,
        p.rangeShape,
        (((p.angle || 0) + (p.facing || 0)) * Math.PI) / 180,
      );
  if (rangeCenter && tool === "ruler" && lineMode === "reach")
    drawRange(...rangeCenter, rangeStep, color, "circle");
  if (forecast)
    for (let [x, y, a, b] of forecast)
      draw(ctx, { type: "wall", x, y, points: [[a, b]] });
  for (let m of [
    ...s.marks,
    ...(drag?.m ? [drag.m] : []),
    ...(path.length ? [{ ...draft(...path[0]), points: path.slice(1) }] : []),
  ]) {
    if (!viewGM() && (m.hidden || m.type === "wall" || m.type === "door"))
      continue;
    if (m.type === "measure") {
      const [a, b] = m.points[0];
      draw(ctx, { ...m, width: 3 / z });
      draw(ctx, {
        type: "note",
        x: (m.x + a) / 2,
        y: (m.y + b) / 2 - 8 / z,
        text: measure(m.x, m.y, a, b),
        color: m.color,
        width: 17 / z,
      });
      continue;
    }
    if (m.type.startsWith("cloud")) {
      fog.globalCompositeOperation =
        m.type === "cloud" ? "source-over" : "destination-out";
      draw(fog, m);
      fog.globalCompositeOperation = "source-over";
    } else draw(ctx, m);
  }
  $("mist").style.opacity = viewGM() ? (s.fogOpacity ?? 55) / 100 : 1;
  if (lasso.length)
    draw(ctx, {
      type: "draw",
      x: lasso[0][0],
      y: lasso[0][1],
      shape: "polygon",
      points: lasso,
      color: "#c6b5ff",
      width: 2 / z,
      fill: true,
    });
  if (route.length) {
    let [x, y] = route.at(-1);
    draw(ctx, {
      type: "draw",
      x: route[0][0],
      y: route[0][1],
      points: route,
      color,
      width: 3 / z,
    });
    draw(ctx, {
      type: "note",
      x,
      y: y - 14 / z,
      color: "#fff",
      width: 20 / z,
      text: total(),
    });
  }
  if (drag?.measure) {
    const {
      x,
      y,
      end: [a, b],
    } = drag;
    draw(ctx, {
      type: "draw",
      x,
      y,
      shape: lineMode,
      fill: lineMode !== "line",
      points: [[a, b]],
      width: 3 / z,
      color: color,
    });
    draw(ctx, {
      type: "note",
      x: a,
      y: b - 16 / z,
      color: "#fff",
      width: 20 / z,
      text: measure(x, y, a, b),
    });
  }
}
function total() {
  return (
    +route
      .slice(1)
      .reduce((sum, p, i) => sum + parseFloat(measure(...route[i], ...p)), 0)
      .toFixed(2) +
    " " +
    (s.unit || "ft")
  );
}
function measure(x, y, a, b) {
  if ((s.kind === "hex" || s.kind === "flat") && s.metric === "hex") {
    function axial(x, y) {
      x = (x - (s.dx || 0)) / grid();
      y = (y - (s.dy || 0)) / grid();
      if (s.kind === "flat") [x, y] = [y, x];
      let r = Math.round((y * 2) / Math.sqrt(3));
      return [Math.round(x - r / 2), r];
    }
    let [q, r] = axial(x, y),
      [v, w] = axial(a, b),
      dx = q - v,
      dy = r - w;
    return (
      +(
        Math.max(Math.abs(dx), Math.abs(dy), Math.abs(dx + dy)) * (s.step || 5)
      ).toFixed(2) +
      " " +
      (s.unit || "ft")
    );
  }
  let u = Math.abs(a - x),
    v = Math.abs(b - y),
    dist =
      s.metric === "max"
        ? Math.max(u, v)
        : s.metric === "taxi"
          ? u + v
          : Math.hypot(u, v);
  return +((dist / grid()) * (s.step || 5)).toFixed(2) + " " + (s.unit || "ft");
}
function hit(x, y) {
  return s.marks.findLast((m) => {
    if (m.text === "full" || (m.hidden && !host)) return false;
    if (m.shape === "region" && m.spans) {
      const row = Math.floor((y - m.y) / m.unit),
        col = Math.floor((x - m.x) / m.unit);
      return m.spans.some(([r, a, b]) => r === row && col >= a && col < b);
    }
    if (m.type === "note")
      return (
        Math.abs(x - m.x) <
          Math.max(35, (m.text.length * (m.width || 24)) / 3) &&
        Math.abs(y - m.y) < (m.width || 24) * 1.5
      );
    ctx.save();
    ctx.resetTransform();
    trace(ctx, m);
    ctx.lineWidth = (m.width || 5) + 16 / z;
    let ok = ctx.isPointInStroke(x, y) || (m.fill && ctx.isPointInPath(x, y));
    ctx.restore();
    return ok;
  });
}

function dock() {
  $("tabs").replaceChildren();
  $("tray").replaceChildren();
  btn("tabs", "search", "جست‌وجو", () => library(tab));
  for (let [n, l] of Object.entries(layers))
    btn(
      "tabs",
      symbols[n],
      l,
      () => {
        tab = n;
        packed = false;
        dock();
      },
      "",
      n === tab && !packed ? "on" : "",
    );
  sep("tabs");
  if (host) btn("tabs", "blocks", "قالب‌ها", kits);
  btn("tabs", "folder-open", "مدیریت دارایی‌ها", () => library(tab));
  btn("tabs", packed ? "chevron-down" : "minus", "باز و بسته کردن", () => {
    packed = !packed;
    dock();
  });
  $("tray").hidden = packed;
  if (packed) return;
  const list = assets().filter(
    (a) =>
      a.layer === tab &&
      a.purpose !== "avatar" &&
      a.purpose !== "portrait",
  );
  for (let a of list) {
    let b = btn("tray", "", a.name, () => place(a), "", "asset");
    b.oncontextmenu = (e) => {
      e.preventDefault();
      if (!host) return;
      if (a.layer === "map" && a !== base) {
        open(
          a.name,
          "<small>" + esc(lang === "en" ? "Map asset actions" : "عملیات نقشه") + "</small>",
        );
        btn("fields", "plus", "صحنه از نقشه", () => fromMap(a), "صحنه از نقشه", "main");
        btn(
          "fields",
          "trash-2",
          "حذف",
          () =>
            yes(
              lang === "en"
                ? "Delete this image from the library and detach it from any token/map/avatar?"
                : "این عکس از کتابخانه حذف شود؟ (اگر روی مهره یا آواتاری باشد جدا می‌شود، خود مهره حذف نمی‌شود)",
              () => act("asset", { file: a.file, remove: true, force: true }),
            ),
          "حذف",
          "danger",
        );
        return;
      }
      if (a.layer === "map") return fromMap(a);
      if (a.file && a !== base) {
        yes(
          lang === "en"
            ? `Delete "${a.name}" from the library and detach it from any token/avatar?`
            : `عکس «${a.name}» از کتابخانه حذف شود؟ (اگر روی مهره یا آواتاری باشد جدا می‌شود، خود مهره حذف نمی‌شود)`,
          () => act("asset", { file: a.file, remove: true, force: true }),
        );
      }
    };
    b.innerHTML = visual(a);
    b.style.color = a.color || "var(--accent)";
    b.draggable = true;
    b.ondragstart = (e) =>
      e.dataTransfer.setData(
        "text/plain",
        String(
          assets().findIndex((v) =>
            v.file ? v.file === a.file : v.icon === a.icon,
          ),
        ),
      );
  }
  if (!list.length) add("tray", "<small>فایلی نیست</small>");
  if (host || (r.perms.upload && (tab === "character" || r.perms.uploadAll)))
    btn("tray", "plus", "افزودن فایل", () => upload(tab), "", "library");
}
board.ondragover = (e) => e.preventDefault();
board.ondrop = (e) => {
  e.preventDefault();
  if (
    e.dataTransfer.files.length &&
    (host || (r.perms.upload && (tab === "character" || r.perms.uploadAll)))
  )
    return sendFiles(e.dataTransfer.files, tab, "", point(e));
  const n = e.dataTransfer.getData("text/plain");
  if (host && n.startsWith("kit:")) {
    let [x, y] = point(e);
    return act("placeKit", { id: n.slice(4), x, y });
  }
  if (n && assets()[n])
    place(assets()[n], point(e), e.target.closest(".token")?.id);
};
async function fromMap(a) {
  dialog.close();
  await act("new", {
    name: a.name.replace(/\.[^.]+$/, ""),
    map: a.file,
    ratio: a.ratio || 1.5,
  });
}
function place(a, coords, parent) {
  dialog.close();
  if (a.layer === "audio")
    return host ? act("music", { file: a.file, playing: true }) : show("music");
  if (a.layer === "map" && !coords)
    return host ? align(a) : toast("تغییر نقشه در اختیار گرداننده است");
  if (!host && (!r.perms.create || r.perms["deny_" + a.layer + "_create"]))
    return toast("افزودن مهره بسته است");
  let [x, y] = snap(...(coords || at())),
    item = {
      ...a,
      x,
      y,
      icon: a.icon || "shield",
      name: a.name.replace(/\.[^.]+$/, ""),
      hp: 20,
      max: 20,
      color: a.color || "#afa2ff",
      size:
        (grid() / 64) *
        (a.defaultSize || 1) *
        (a.layer === "map" ? 12 : a.layer === "attachment" ? 0.6 : 1),
      ratio: a.layer === "character" ? 1 : a.ratio || 1,
      parent: parent || "",
      lock: a.layer === "map",
    };
  if (coords) act("piece", item);
  else piece(item);
}
function align(a) {
  let cur = s.map === a.file,
    h = cur ? s.mapH || 1024 : 1536 / (a.ratio || 1.5);
  open(
    "board.mapAlignTitle",
    row(
      number("عرض", "w", cur ? s.mapW || 1536 : 1536, 5, 50000),
      number("ارتفاع", "h", Math.round(h), 5, 50000),
    ) +
      row(
        number("X", "x", cur ? s.mapX || 0 : 0, -1e10, 1e10),
        number("Y", "y", cur ? s.mapY || 0 : 0, -1e10, 1e10),
      ) +
      check("حفظ نسبت هنگام تغییر عرض", "ratio", true),
    (v) => act("map", { ...v, file: a.file }),
    "اعمال نقشه",
  );
  let f = $("form").elements;
  f.w.oninput = () => {
    if (f.ratio.checked) f.h.value = Math.round(f.w.value / (a.ratio || 1.5));
  };
  if (s.map)
    btn(
      "fields",
      "x",
      "حذف پس‌زمینه",
      () => {
        dialog.close();
        act("map", { file: "" });
      },
      "حذف پس‌زمینه",
      "danger",
    );
}
function upload(layer, folder = "") {
  let inp = $("upload");
  inp.accept =
    layer === "audio"
      ? ".mp3,.wav,.ogg,.m4a"
      : ".jpg,.jpeg,.png,.webp,.gif,.mp4,.webm";
  inp.value = "";
  inp.onchange = () => sendFiles([...inp.files], layer, folder);
  inp.click();
}
async function sendFiles(files, layer, folder, coords) {
  let reopen = dialog.open;
  dialog.close();
  for (let f of files) {
    if (
      !host &&
      !r.perms.uploadAll &&
      (f.size > 8000000 || !/^image\/(jpeg|gif|png|webp)$/.test(f.type))
    ) {
      toast("تصویر شخصیت تا ۸ مگابایت انتخاب کنید");
      continue;
    }
    let ext = f.name.split(".").pop().toLowerCase();
    if (
      f.size > 80000000 ||
      !f.size ||
      !/^(mp3|wav|ogg|m4a|png|gif|webp|jpe?g|mp4|webm)$/.test(ext)
    ) {
      toast("فرمت پشتیبانی نمی‌شود یا حجم بیش از ۸۰ مگابایت است");
      continue;
    }
    let ratio = 1;
    if (f.type.startsWith("image/")) {
      let img = new Image();
      img.src = URL.createObjectURL(f);
      try {
        await img.decode();
        ratio = img.naturalHeight ? img.naturalWidth / img.naturalHeight : 1;
      } catch {
        continue;
      } finally {
        URL.revokeObjectURL(img.src);
      }
    }
    let title = f.name,
      a = /^(mp3|wav|ogg|m4a)$/.test(ext)
        ? "audio"
        : layer === "audio"
          ? "prop"
          : layer;
    toast("بارگذاری " + title);
    try {
      let res = await fetch(
        "/upload" +
          qs({ client, name: user, color, title, layer: a, folder, ext, ratio }),
        { method: "POST", body: f },
      );
      if (!res.ok) throw Error();
      let file = await res.text();
      if (coords) place({ name: title, layer: a, file, ratio }, coords);
      toast("فایل اضافه شد");
    } catch {
      toast("بارگذاری انجام نشد");
    }
  }
  if (reopen) setTimeout(() => library(layer), 150);
}
function mapShelf() {
  if (!host) return;
  const label = ht("۲۴ نقشهٔ آماده", "24 battle maps");
  const button = btn("fields", "map", label, () => {
    const source = s.uid;
    open(label, '<div class="dejAtlas" id="mapShelf"></div>', null, "", true);
    renderAtlas($("mapShelf"), (asset, create) => {
      if (s.uid !== source) {
        dialog.close();
        return toast(ht("صحنه عوض شده. دوباره نقشه رو انتخاب کن.", "Scene changed. Pick a map again."));
      }
      if (create) fromMap(asset);
      else align(asset);
    });
  }, label, "main");
  button.dataset.atlas = "open";
}
function library(layer) {
  const folders = [...new Set(r.assets.map((a) => a.folder).filter(Boolean))];
  open(
    "مدیریت دارایی‌ها",
    row(
      select("نوع", "layer", layer, layers),
      select("پوشه", "folder", "", {
        "": "همه",
        ...Object.fromEntries(folders.map((n) => [n, n])),
      }),
      field("جست‌وجو", "find"),
    ) +
      row(
        select("مجموعه", "collection", "", {
          "": "همه",
          ...Object.fromEntries(
            r.assets
              .filter((v) => v.collection)
              .map((v) => [v.collection, v.collection]),
          ),
        }),
        select("مرتب‌سازی", "sort", "", {
          "": "پیش‌فرض",
          name: "نام",
          new: "تازه‌ترین",
          size: "حجم",
        }),
      ) +
      '<div class="list" id="assets"></div>',
    null,
    "",
    true,
  );
  let f = $("form").elements;
  if (host)
    btn(
      "fields",
      "download",
      "انتقال آرشیو",
      archiveMenu,
      "ورود و خروج دارایی‌های OB2 / ZIP",
    );
  mapShelf();
  const files = new Set();
  if (host)
    btn(
      "fields",
      "folder-open",
      "همهٔ اتاق‌ها",
      globalFiles,
      "همهٔ اتاق‌ها و پاک‌سازی",
    );
  if (host) {
    add(
      "fields",
      "<small>حجم فایل‌های اتاق • " +
        (r.storage / 1048576).toFixed(2) +
        " MB</small>",
    );
    btn(
      "fields",
      "folder-open",
      "مدیریت گروهی",
      () => fileBatch(files),
      "انتقال یا حذف گروهی",
    );
  }
  const drawList = () => {
    $("assets").replaceChildren();
    for (let a of assets()
      .sort((a, b) =>
        f.sort.value === "name"
          ? a.name.localeCompare(b.name, lang === "en" ? "en" : "fa")
          : f.sort.value === "new"
            ? (b.created || 0) - (a.created || 0)
            : f.sort.value === "size"
              ? (b.bytes || 0) - (a.bytes || 0)
              : 0,
      )
      .filter(
        (a) =>
          a.layer === f.layer.value &&
          (!f.folder.value || a.folder === f.folder.value) &&
          (!f.collection.value || a.collection === f.collection.value) &&
          [a.name, a.tags, a.description, a.folder]
            .join(" ")
            .toLowerCase()
            .includes(f.find.value.toLowerCase()),
      )) {
      let d = document.createElement("div");
      d.className = "tile";
      if (host && a.file && a !== base) {
        const c = document.createElement("input");
        c.type = "checkbox";
        c.checked = files.has(a.file);
        c.onchange = () =>
          c.checked ? files.add(a.file) : files.delete(a.file);
        d.append(c);
      }
      $("assets").append(d);
      const b = btn(d, "", a.name, () => place(a), "", "thumb");
      if (host && a.layer === "map")
        btn(d, "plus", "صحنه از نقشه", () => fromMap(a));
      b.innerHTML = visual(a);
      b.style.color = a.color || "var(--accent)";
      d.insertAdjacentHTML(
        "beforeend",
        '<span title="' + esc(a.name) + '">' + esc(a.name) + "</span>",
      );
      if (host && /\.(webm|mp4)$/.test(a.file))
        btn(d, "video", "پخش ویدئو", () => videoMenu(a.file));
      if (host && a.file && a !== base) {
        btn(d, "trash-2", "حذف", () =>
          yes(
            lang === "en"
              ? `Delete "${a.name}" from the library and detach it from any token/map/avatar?`
              : `فایل «${a.name}» حذف شود؟ (اگر روی مهره یا آواتاری باشد جدا می‌شود، خود مهره حذف نمی‌شود)`,
            () => act("asset", { file: a.file, remove: true, force: true }),
          ),
        );
        btn(d, "pencil", "asset.editTitle", () => {
          open(
            "asset.editTitle",
            field("نام", "name", a.name) +
              row(
                field("مجموعه", "collection", a.collection),
                field("برچسب‌ها", "tags", a.tags),
              ) +
              field("توضیحات دسترس‌پذیری", "description", a.description) +
              number(
                "اندازهٔ پیش‌فرض به خانه",
                "defaultSize",
                a.defaultSize || 1,
                0.1,
                100,
              ) +
              field("پوشه", "folder", a.folder) +
              check("اشتراک در کتابخانهٔ بازیکنان", "shared", a.shared),
            (v) => act("asset", { ...v, file: a.file }),
          );
          btn(
            "fields",
            "trash-2",
            "حذف",
            () =>
              yes(
                lang === "en"
                  ? "Delete this file from the library and detach it from any token/map/avatar?"
                  : "این فایل از کتابخانه حذف شود؟ (اگر روی مهره یا آواتاری باشد جدا می‌شود، خود مهره حذف نمی‌شود)",
                () => act("asset", { file: a.file, remove: true, force: true }),
              ),
            "حذف از کتابخانه",
            "danger",
          );
        });
      }
    }
    if (!$("assets").childElementCount)
      add("assets", "<small>موردی پیدا نشد</small>");
  };
  f.sort.onchange =
    f.collection.onchange =
    f.layer.onchange =
    f.folder.onchange =
    f.find.oninput =
      drawList;
  drawList();
  if (host || (r.perms.upload && (layer === "character" || r.perms.uploadAll)))
    btn(
      "fields",
      "upload",
      "افزودن فایل",
      () => upload(f.layer.value, f.folder.value),
      "افزودن از دستگاه",
      "main",
    );
}
function piece(p) {
  if (p.restricted) return open(p.name,"<p>"+esc(p.status || "")+"</p><small>"+(lang==="en"?"Private character sheet":"برگه و جان این شخصیت خصوصی است.")+"</small>");
  if (!host && p.id) {
    let can = canEdit(p, "stats");
    let draftFile = p.file || "";
    let draftRatio = p.ratio || 1;
    open(
      p.name,
      '<div id="piecePhotoSlot"></div>' +
        number("جان", "hp", p.hp) +
        field("وضعیت", "status", p.status) +
        area("برگهٔ شخصیت", "sheet", p.sheet),
      can
        ? (a) =>
            act("stats", {
              ...a,
              id: p.id,
              file: draftFile,
              ratio: draftRatio,
            })
        : null,
    );
    mountImagePicker($("piecePhotoSlot"), {
      file: draftFile,
      ratio: draftRatio,
      fallbackFile:playerPortrait(p),
      icon: p.icon || "shield",
      color: p.color || color,
      layer: p.layer || "character",
      purpose: "portrait",
      editable: can && canEdit(p,"change"),
      hint: tr("media.tokenPhotoHint"),
      onChange: ({ file, ratio }) => {
        draftFile = file;
        draftRatio = ratio;
      },
    });
    btn(
      "fields",
      "book-open",
      "برگهٔ D&D",
      () => charSheet(p),
      "برگهٔ D&D",
      "secondary",
    );
    return;
  }
  let draftFile = p.file || "";
  let draftRatio = p.ratio || 1;
  const opts = Object.fromEntries(
    r.members.filter((v) => !v.host).map((v) => [v.pid, v.name]),
  );
  opts.gm=lang==="en"?"DM only":"فقط گرداننده";
  if (p.owner && !opts[p.owner]) opts[p.owner] = "بازیکن آفلاین";
  open(
    p.id ? "ویرایش مهره" : "افزودن به میز",
    '<div id="piecePhotoSlot"></div>' +
      row(
        field("نام", "name", p.name),
        field("رنگ", "color", p.color, "color"),
        select("نماد", "icon", p.icon, classes),
      ) +
      row(
        number("جان", "hp", p.hp),
        number("حداکثر", "max", p.max, 1),
        number("ابتکار", "init", p.init || 0, -99, 999),
      ) +
      row(
        number("اندازه × ۶۴", "size", p.size, 0.1, 200),
        number("چرخش", "angle", p.angle || 0, -360, 360),
        number("شفافیت ٪", "opacity", p.opacity ?? 100, 5, 100),
      ) +
      row(
        field("وضعیت", "status", p.status),
        number("شعاع نور (خانه)", "light", p.light || 0, 0, 100),
      ) +
      (host
        ? row(
            select(
              "لایه",
              "layer",
              p.layer || "character",
              Object.fromEntries(Object.entries(layers).slice(0, -1)),
            ),
            select("مالک", "owner", p.owner, { "": "گروه", ...opts }),
          ) +
          select("اتصال به", "parent", p.parent, {
            "": "بدون اتصال",
            ...Object.fromEntries(
              s.pieces.filter((b) => b.id !== p.id).map((b) => [b.id, b.name]),
            ),
          }) +
          row(
            check("قفل", "lock", p.lock),
            check("مخفی", "hidden", p.hidden),
            check("قرینه", "flip", p.flip),
          )
        : "") +
      row(
        field("توضیحات دسترس‌پذیری", "description", p.description),
        number("اندازهٔ برچسب", "labelSize", p.labelSize || 13, 8, 72),
      ) +
      "<details><summary>برگهٔ شخصیت</summary>" +
      area("اطلاعات و منابع", "sheet", p.sheet) +
      (host
        ? area("یادداشت خصوصی گرداننده", "privateNotes", p.privateNotes)
        : "") +
      "</details>",
    (v) =>
      act("piece", {
        ...v,
        layer: v.layer || p.layer,
        id: p.id,
        x: p.x,
        y: p.y,
        file: draftFile,
        ratio: draftRatio,
        order: p.order,
      }),
  );
  mountImagePicker($("piecePhotoSlot"), {
    file: draftFile,
    ratio: draftRatio,
    fallbackFile:playerPortrait(p),
    icon: p.icon || "shield",
    color: p.color || color,
    layer: p.layer || "character",
    purpose: "portrait",
    hint: tr("media.tokenPhotoHint"),
    onChange: ({ file, ratio }) => {
      draftFile = file;
      draftRatio = ratio;
    },
  });
  if (p.id) {
    btn(
      "fields",
      "book-open",
      "برگهٔ D&D",
      () => charSheet(p),
      "برگهٔ D&D",
      "secondary",
    );
  }
  if (host && p.id) {
    btn(
      "fields",
      "circle-dashed",
      "ظاهر و دید",
      () => effects(p),
      "حلقه، نور و برد",
    );
    btn("fields", "gauge", "منابع مهره", () => resourceMenu(p.id), "منابع");
  }
  if (host && p.id)
    btn(
      "fields",
      "trash-2",
      "حذف",
      () => {
        dialog.close();
        batch("delete", [p.id]);
      },
      "حذف",
      "danger",
    );
}
function batch(op, ids = [...selected]) {
  act("batch", { op, ids });
  if (op === "delete") selected.clear();
}
function context() {
  const list = s.pieces.filter((p) => selected.has(p.id)),
    p = list[0];
  $("context").replaceChildren();
  $("context").hidden = !p;
  if (!p) return;
  if (list.length === 1) {
    if(rulePanel && isChar(p) && !p.restricted && Object.values(r.modules||{}).some(Boolean))
      btn("context","puzzle","قواعد شخصیت",()=>rulePanel.piece(p.id));
    if(!p.restricted) btn("context", "book-open", "برگهٔ D&D", () => charSheet(p));
    if(isChar(p) && canEdit(p,"stats")){
      const label=lang==="en"?"Damage and healing":"آسیب و درمان";
      btn("context","heart",label,()=>open(label,
        "<p>"+esc(p.name)+" · "+p.hp+" / "+p.max+" HP · "+(p.dnd?.tempHp||0)+" THP</p>"+
        select(lang==="en"?"Action":"عمل","mode","damage",{damage:lang==="en"?"Damage":"آسیب",heal:lang==="en"?"Healing":"درمان",temp:lang==="en"?"Replace temporary HP":"جایگزینی جان موقت"})+
        (r.modules?.defense && rulePanel ? rulePanel.damageTypes() : "")+
        (r.modules?.death?check("ضربهٔ بحرانی","critical",false):"")+
        number(lang==="en"?"Amount":"مقدار","amount",1,0,99999).replace('step="any"','step="1"'),
        a=>act("health",{id:p.id,...a})));
    }
    if (!host && canEdit(p, "change") && !p.lock)
      btn("context", "sliders-horizontal", "تغییر ظاهر", () => adjustPiece(p));
  }
  if (host && list.length === 1)
    btn("context", "circle-dashed", "حلقه، نور و برد", () => effects(p));
  if (list.length === 2)
    btn("context", "ruler", "فاصله با ارتفاع", () => {
      const [a, b] = list,
        flat = (Math.hypot(a.x - b.x, a.y - b.y) / grid()) * (s.step || 5),
        dh = Math.abs((a.height || 0) - (b.height || 0));
      open(
        "فاصلهٔ سه‌بعدی",
        "<p>" +
          esc(a.name) +
          " ← " +
          esc(b.name) +
          "</p><p>فاصلهٔ افقی " +
          flat.toFixed(2) +
          "<br>اختلاف ارتفاع " +
          dh +
          "<br>فاصلهٔ مستقیم " +
          Math.hypot(flat, dh).toFixed(2) +
          " " +
          esc(s.unit || "ft") +
          "</p>",
      );
    });
  if (list.length === 1)
    btn("context", "gauge", "منابع", () => resourceMenu(p.id));
  if (host) btn("context", "blocks", "ساخت قالب", () => saveKit([...selected]));
  if (!host && list.length === 1 && canEdit(p, "remove") && !p.lock)
    btn("context", "trash-2", "حذف مهره", () => act("remove", { id: p.id }));
  if (list.length === 1)
    btn("context", "pencil", "ویرایش و برگه", () => piece(p));
  if (host) {
    for (let [op, n, l] of [
      ["copy", "copy", "تکثیر"],
      ["lock", p.lock ? "lock-open" : "lock", "تغییر قفل"],
      ["hidden", p.hidden ? "eye" : "eye-off", "مخفی یا نمایان"],
      ["rotate", "rotate-cw", "چرخاندن"],
      ["flip", "flip-horizontal", "قرینه"],
      ["front", "arrow-up", "جلوی لایه"],
      ["back", "arrow-down", "پشت لایه"],
      ...(list.length > 1 ? [["group", "group", "گروه‌بندی"]] : []),
      ["ungroup", "ungroup", "جداسازی"],
      ["delete", "trash-2", "حذف"],
    ])
      btn("context", n, l, () => batch(op));
  }
  btn("context", "x", "بستن", () => {
    selected.clear();
    render();
  });
}
function transferParty(){
  const targets=Object.fromEntries(r.scenes.filter(v=>v.uid!==s.uid).map(v=>[v.uid,v.name]));
  const people=s.pieces.filter(isChar);
  if(!people.length)return toast("در این صحنه شخصیتی نیست");
  if(!Object.keys(targets).length)return toast("ابتدا یک صحنهٔ مقصد بسازید و به مبدأ برگردید");
  const source=s.uid;
  open("انتقال گروه",select("صحنهٔ مقصد","destination","",targets)+
    "<small>فقط موارد علامت‌خورده از مبدأ به مقصد می‌روند. برگه، مالک، تجهیزات و منابع حفظ می‌شوند. همهٔ بازیکنان اتاق به مقصد می‌روند.</small>"+
    people.map(p=>check(p.name+" · "+(r.members.find(v=>v.pid===p.owner)?.name || (p.owner==="gm"?"گرداننده":p.owner?"آفلاین":"گروه"))+(p.hidden?" · مخفی":""),"send_"+p.id,selected.has(p.id)||!!p.owner&&p.owner!=="gm")).join("")+
    "<hr>"+check("مختصات فعلی حفظ شود؛ در غیر این صورت گروه وسط مقصد قرار می‌گیرد","keep",false)+
    "<small>سابقهٔ واگرد هر دو صحنه پاک می‌شود. برای برگشت از همین گزینه استفاده کنید. اشیای متصلِ انتخاب‌نشده در مبدأ می‌مانند.</small>",
    a=>{
      const ids=people.filter(p=>a["send_"+p.id]).map(p=>p.id);
      if(!ids.length)return toast("شخصیتی انتخاب نشد");
      if(s.uid!==source)return toast("صحنه تغییر کرد");
      yes("انتقال "+ids.length+" شخصیت به "+targets[a.destination]+"؟",()=>{
        if(s.uid===source)act("transferParty",{ids,destination:a.destination,keep:!!a.keep,rev:a.rev??r.revision})
      })
    },"بررسی انتقال")
}
function scenes() {
  open("صحنه‌های بازی");
  if (host) {
    mapShelf();
    btn("fields","map","انتقال گروه",transferParty,"انتقال گروه","main");
    btn("fields", "blocks", "مجموعه‌های آغازین", starterSets, "صحنه‌های آماده");
    btn("fields", "grid-3x3", "چیدمان سیاه‌چال", roomLayout, "چیدمان سیاه‌چال");
  }
  if (host && info.rooms.length > 1)
    btn(
      "fields",
      "copy",
      "وارد کردن صحنه",
      async () => {
        const items = await fetch("/catalog" + query()).then((v) => v.json());
        open("board.copyFromRoomTitle");
        for (const item of items)
          btn(
            "fields",
            "map",
            item.name,
            () => {
              dialog.close();
              act("importScene", item);
            },
            item.name,
          );
      },
      "کپی صحنه از اتاق دیگر",
    );
  r.scenes.forEach((v, i) =>
    btn(
      "fields",
      r.current === i ? "check" : "map",
      v.name,
      () => {
        if (host) act("scene", { i });
        dialog.close();
      },
      v.name,
      r.current === i ? "on" : "",
    ),
  );
  if (!host) return;
  sep("fields");
  for (let [n, l, t, v] of [
    ["plus", "صحنهٔ جدید", "new", ""],
    ["copy", "تکثیر صحنه", "duplicateScene", s.name + " ۲"],
    ["pencil", "تغییر نام", "rename", s.name],
  ])
    btn("fields", n, l, () => ask(l, (name) => act(t, { name }), v), l);
  btn("fields", "image", "انتخاب نقشه", () => library("map"), "انتخاب نقشه");
  if (s.map)
    btn(
      "fields",
      "scan",
      "تنظیم نقشه",
      () => align(assets().find((a) => a.file === s.map) || { file: s.map }),
      "اندازه و تراز",
    );
  if (r.scenes.length > 1)
    btn(
      "fields",
      "trash-2",
      "حذف صحنه",
      () => yes("صحنهٔ جاری حذف شود؟", () => act("removeScene")),
      "حذف صحنه",
      "danger",
    );
}
function setup() {
  open(
    "شبکه و روشنایی",
    row(
      select("نوع شبکه", "kind", s.kind, {
        square: "مربعی",
        hex: "شش‌ضلعی",
        flat: "شش‌ضلعی افقی",
        iso: "ایزومتریک",
      }),
      number("ستون در ۱۵۳۶ پیکسل", "grid", s.grid, 0, 300),
    ) +
      row(
        number("جابجایی X", "dx", s.dx || 0, -1e10, 1e10),
        number("جابجایی Y", "dy", s.dy || 0, -1e10, 1e10),
      ) +
      row(
        field("رنگ شبکه", "gridColor", s.gridColor || "#ffffff", "color"),
        field("زمینه", "bg", s.bg || "#181926", "color"),
        number("شدت ٪", "alpha", s.alpha ?? 20, 0, 100),
      ) +
      row(
        number("هر خانه", "step", s.step || 5, 0.01, 1000),
        field("واحد", "unit", s.unit || "ft"),
        select("سنجش", "metric", s.metric, {
          euclid: "مستقیم",
          max: "قطری",
          taxi: "محوری",
          hex: "شمارش شش‌ضلعی",
        }),
      ) +
      row(
        select("نوع خط", "lineStyle", s.lineStyle, {
          solid: "پیوسته",
          dashed: "خط‌چین",
          dotted: "نقطه‌چین",
        }),
        number("ضخامت شبکه", "gridWidth", s.gridWidth || 1, 0.25, 8),
      ) +
      row(
        field("رنگ مه", "fogColor", s.fogColor || "#131526", "color"),
        number(
          "شدت مه برای گرداننده ٪",
          "fogOpacity",
          s.fogOpacity ?? 55,
          5,
          100,
        ),
      ) +
      check("چسبیدن به خانه‌ها", "snap", s.snap) +
      check("تبدیل مرز شکل‌های مه به دیوار", "useFogWalls", s.useFogWalls) +
      check("دید پویا با شعاع نور مهره‌ها، دیوار و در", "dynamic", s.dynamic) +
      "<small>پیش از فعال کردن دید پویا، برای مهره‌ها شعاع نور تعیین کنید.</small>",
    (a) => act("grid", a),
  );
  btn("fields", "ruler", "تراز دو نقطه", gridAssist, "تراز با دو تقاطع");
  if (s.map)
    btn("fields", "scan-search", "تراز خودکار", autoGrid, "تشخیص شبکه از نقشه");
}

const modes = {
  "mouse-pointer-2": "انتخاب (V)",
  lasso: "انتخاب آزاد",
  hand: "حرکت صفحه (H)",
  pointer: "اشاره‌گر (P)",
  ruler: "خط‌کش (M)",
  pencil: "طراحی (D)",
  type: "متن (T)",
  "sticky-note": "یادداشت",
  ...(host
    ? {
        eraser: "پاک‌کن (E)",
        cloud: "مه (F)",
        "cloud-off": "حذف مه",
        lamp: "دیوار و در",
      }
    : {}),
};
let route = [],
  lineMode = "line",
  lasso = [],
  wall = "wall",
  gap = 0,
  space = false,
  touches = new Map(),
  pinch;
function choose(n) {
  if (!modes[n]) return;
  tool = n;
  path = [];
  route = [];
  lasso = [];
  shape = "free";
  width = n.startsWith("cloud") ? 110 : 5;
  selected.clear();
  board.style.cursor =
    n === "mouse-pointer-2" ? "default" : n === "hand" ? "grab" : "crosshair";
  for (let b of $("tools").children)
    b.classList.toggle("on", b.dataset.mode === n);
  render();
}
function options() {
  let dest = "options";
  $(dest).replaceChildren();
  if (tool === "ruler") {
    for (let [k, n, l] of [
      ["line", "ruler", "خط‌کش"],
      ["move", "footprints", "حرکت"],
      ["permanent", "map-pin", "خط‌کش ثابت"],
      ["reach", "radar", "برد"],
      ["path", "route", "مسیر"],
      ["circle", "circle", "شعاع"],
      ["cone", "triangle", "مخروط"],
    ])
      btn(
        dest,
        n,
        l,
        () => {
          lineMode = k;
          route = [];
          options();
          paint();
        },
        l,
        lineMode === k ? "on" : "",
      );
    if (lineMode === "reach") {
      btn(dest, "settings", "برد حرکت", rangeMenu);
      btn(dest, "x", "پاک کردن برد", () => {
        rangeCenter = null;
        paint();
      });
    }
    if (lineMode === "path") {
      btn(dest, "undo-2", "حذف نقطه", () => {
        route.pop();
        paint();
      });
      btn(dest, "x", "پاک کردن مسیر", () => {
        route = [];
        paint();
      });
    }
  } else if (tool === "pencil" || tool.startsWith("cloud")) {
    for (let [k, n, l] of [
      ["free", "pencil", "آزاد"],
      ["line", "minus", "خط"],
      ["rect", "square", "مستطیل"],
      ["circle", "circle", "دایره"],
      ["polygon", "pentagon", "چندضلعی"],
      ["curve", "spline", "منحنی"],
      ["cone", "triangle", "مخروط"],
    ])
      btn(
        dest,
        n,
        l,
        () => {
          shape = k;
          path = [];
          options();
          paint();
        },
        "",
        shape === k ? "on" : "",
      );
    if (["polygon", "curve"].includes(shape))
      btn(dest, "check", "ثبت چندضلعی (Enter)", finish);
    if (tool === "pencil") {
      btn(
        dest,
        "paint-bucket",
        "پر کردن",
        () => {
          fill = !fill;
          options();
        },
        "",
        fill ? "on" : "",
      );
      add(
        dest,
        '<input id="brush" title="رنگ" type="color" value="' + brush + '">',
      );
      $("brush").oninput = (e) => (brush = e.target.value);
    } else {
      btn(
        dest,
        "scan-search",
        "انتخاب ناحیهٔ هم‌رنگ",
        () => {
          shape = "region";
          width = 34;
          options();
        },
        "",
        shape === "region" ? "on" : "",
      );
      btn(dest, "cloud", "مه کامل", () => act("cloud", { text: "full" }));
      btn(dest, "x", "پاک کردن مه", () => act("clear"));
    }
    add(
      dest,
      '<input type="range" id="width" title="ضخامت" min="1" max="' +
        (tool === "pencil" ? 70 : 500) +
        '" value="' +
        width +
        '">',
    );
    $("width").oninput = (e) => (width = +e.target.value);
  } else if (tool === "lamp") {
    for (let [k, n, l] of [
      ["wall", "minus", "دیوار"],
      ["door", "door-closed", "در"],
      ["toggle", "door-open", "باز و بسته کردن"],
    ])
      btn(
        dest,
        n,
        l,
        () => {
          wall = k;
          options();
        },
        l,
        wall === k ? "on" : "",
      );
    btn(dest, "settings", "دید پویا", setup);
    btn(dest, "scan-search", "تشخیص خطوط دیوار", scanWalls);
    btn(dest, "square-dashed", "تشخیص اتاق‌های بسته", detectRooms);
  } else {
    btn(dest, "map", s.name, scenes);
    add(dest, '<b dir="auto" id="title">' + esc(s.name) + "</b>");
    $("title").onclick = scenes;
    if (host) {
      btn(dest, "cloud-rain", "آب‌وهوا", weatherMenu);
      btn(dest, "grid-3x3", "تنظیمات شبکه", setup);
      btn(
        dest,
        preview ? "eye-off" : "eye",
        "نمای بازیکن",
        () => {
          preview = !preview;
          render();
        },
        "",
        preview ? "on" : "",
      );
      btn(
        dest,
        "radio",
        "همگام‌سازی دوربین بازیکنان",
        syncMenu,
        "",
        follow ? "on" : "",
      );
    }
  }
}
function draft(x, y) {
  return {
    x,
    y,
    type: tool === "pencil" ? "draw" : tool === "lamp" ? wall : tool,
    points: [[x, y]],
    color: brush,
    shape: tool === "lamp" ? "line" : shape,
    width,
    fill: tool.startsWith("cloud") ? !["free", "line"].includes(shape) : fill,
  };
}
function finish() {
  if (path.length >= 3) {
    const m = draft(...path[0]);
    m.points = path.slice(1);
    act(m.type, m);
  }
  path = [];
  paint();
}
function editMark(m) {
  open(
    lang === "en" ? "Edit Drawing" : "ویرایش طرح",
    row(
      field("رنگ", "color", m.color, "color"),
      number("ضخامت", "width", m.width || 5, 1, 500),
      number("شدت ٪", "opacity", m.opacity ?? 100, 1, 100),
    ) +
      row(
        number("جابجایی افقی", "dx", 0, -1e10, 1e10),
        number("جابجایی عمودی", "dy", 0, -1e10, 1e10),
      ) +
      row(
        check("پر کردن", "fill", m.fill),
        check("مخفی", "hidden", m.hidden),
        check("کپی", "copy", false),
      ),
    (v) =>
      act("draw", {
        ...v,
        x: m.x + +v.dx,
        y: m.y + +v.dy,
        shape: m.shape,
        points: m.points.map(([x, y]) => [x + +v.dx, y + +v.dy]),
        replace: v.copy ? "" : m.id,
      }),
  );
  btn(
    "fields",
    "trash-2",
    "حذف",
    () => {
      dialog.close();
      act("erase", { id: m.id });
    },
    "حذف",
    "danger",
  );
}
function note(x, y, m = {}) {
  let sticky = m.sticky || tool === "sticky-note";
  open(
    sticky ? "یادداشت" : "متن",
    area("متن", "text", m.text) +
      row(
        field(
          "رنگ",
          "color",
          m.color || (sticky ? "#ffda88" : "#ffffff"),
          "color",
        ),
        number("اندازه", "width", m.width || 25, 8, 160),
      ) +
      row(
        check("ضخیم", "bold", m.bold),
        check("مایل", "italic", m.italic),
        host ? check("خصوصی", "hidden", m.hidden) : "",
      ) +
      row(
        check("زیرخط", "underline", m.underline),
        check("خط‌خورده", "strike", m.strike),
      ) +
      row(
        select("چینش", "align", m.align || "center", {
          center: "وسط",
          right: "راست",
          left: "چپ",
        }),
        select("قلم", "font", m.font, {
          v: "وزیر",
          serif: "سریف",
          monospace: "تک‌فاصله",
        }),
      ) +
      row(
        select("فهرست", "list", m.list, {
          "": "متن عادی",
          bullet: "نشانه‌دار",
          ordered: "شماره‌دار",
        }),
        number("زاویه", "rotation", m.rotation || 0, -360, 360),
      ) +
      row(
        field("رنگ حاشیه", "outline", m.outline || "#111321", "color"),
        number("حاشیه", "border", m.border ?? 4, 0, 26),
      ),
    (a) => act("note", { ...a, x, y, sticky, replace: m.id }),
  );
  const fieldText = $("fields").querySelector("textarea");
  fieldText.onkeydown = (e) => {
    if (e.shiftKey && e.key === "Enter") {
      e.preventDefault();
      $("form").requestSubmit();
    }
  };
  const toolbar = document.createElement("div");
  toolbar.className = "wrap";
  fieldText.parentNode.after(toolbar);
  for (let [label, tag] of [
    ["ضخیم", "b"],
    ["مایل", "i"],
    ["زیرخط", "u"],
    ["رنگ", "color"],
  ])
    btn(
      toolbar,
      "",
      label + " برای قسمت انتخابی",
      () => {
        const a = fieldText.selectionStart,
          b = fieldText.selectionEnd;
        if (a === b) return fieldText.focus();
        const start =
            "[" +
            tag +
            (tag === "color" ? "=" + $("form").elements.color.value : "") +
            "]",
          end = "[/" + tag + "]";
        fieldText.setRangeText(
          start + fieldText.value.slice(a, b) + end,
          a,
          b,
          "select",
        );
        fieldText.focus();
      },
      label,
    );
  add(
    "fields",
    "<small>برای قالب‌بندی بخشی از نوشته، متن را انتخاب و دکمهٔ بالای آن را بزنید.</small>",
  );
  for (let value of ["⚔️", "🛡️", "💀", "⭐", "🔥", "❤️", "⚡", "📍"])
    btn(
      toolbar,
      "",
      value,
      () => {
        fieldText.setRangeText(
          value,
          fieldText.selectionStart,
          fieldText.selectionEnd,
          "end",
        );
        fieldText.focus();
      },
      value,
    );
  for (let size of [34, 48])
    btn(
      toolbar,
      "",
      "عنوان " + size,
      () => {
        $("form").elements.width.value = size;
        $("form").elements.bold.checked = true;
      },
      size === 34 ? "عنوان ۲" : "عنوان ۱",
    );
}
function ping(x, y) {
  pulse({ name: user, color, x, y });
  act("pointer", { x, y });
}
board.onwheel = (e) => {
  e.preventDefault();
  zoom(e.deltaY > 0 ? 0.9 : 1 / 0.9, e.clientX, e.clientY);
};
board.oncontextmenu = (e) => e.preventDefault();
board.onpointerdown = (e) => {
  if (!s || cast) return;
  if (calibration) return calibrate(...point(e));
  touches.set(e.pointerId, [e.clientX, e.clientY]);
  board.setPointerCapture(e.pointerId);
  if (touches.size === 2) {
    let [a, b] = [...touches.values()];
    pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z };
    drag = null;
    return;
  }
  if (drag) return;
  const [x, y] = point(e),
    p = s.pieces.find((v) => v.id === e.target.closest(".token")?.id),
    t = space || e.button === 1 ? "hand" : tool;
  const start = { x, y, cx: e.clientX, cy: e.clientY, pointer: e.pointerId };
  if (t === "hand" || (e.button === 2 && !p)) {
    drag = { ...start, pan: true, ox, oy };
    return;
  }
  if (t === "lasso") {
    lasso = [[x, y]];
    drag = { ...start, lasso: true };
    return;
  }
  if (t === "ruler" && lineMode === "reach") {
    rangeCenter = p ? [p.x, p.y] : [x, y];
    if (p) drag = { ...start, p };
    selected.clear();
    if (p) selected.add(p.id);
    render();
    return;
  }
  if (t === "ruler" && lineMode === "move") {
    if (!p) return toast("یک مهره را بکشید");
    selected = new Set([p.id]);
    drag = { ...start, p, x: p.x, y: p.y, measure: true, end: [p.x, p.y] };
    render();
    return;
  }
  if (t === "ruler" && lineMode === "path") {
    route.push([x, y]);
    if (route.length > 1) {
      const [a, b] = route.at(-2);
      act("distance", { x, y, x2: a, y2: b, label: total() });
    }
    paint();
    return;
  }
  if (t === "ruler") {
    drag = { ...start, measure: true, end: [x, y] };
    return;
  }
  if (t === "pointer") {
    ping(x, y);
    drag = { ...start, ping: true };
    return;
  }
  if (t === "mouse-pointer-2") {
    if (p) {
      if (e.button === 2) return piece(p);
      if (e.shiftKey && selected.has(p.id)) selected.delete(p.id);
      else {
        if (!e.shiftKey && !selected.has(p.id)) selected.clear();
        selected.add(p.id);
      }
      drag = { ...start, p };
      render();
    } else {
      let m = hit(x, y);
      if (host && m?.type === "measure") return editRuler(m);
      if (host && m?.type.startsWith("cloud")) return fogMenu(m);
      if (m?.type === "note" && host) return note(m.x, m.y, m);
      if (m?.type === "draw" && host) return editMark(m);
      if (m?.type === "door" && host) return act("toggleDoor", { id: m.id });
      if (!e.shiftKey) selected.clear();
      drag = e.shiftKey
        ? { ...start, box: true }
        : { ...start, pan: true, ox, oy };
      render();
    }
    return;
  }
  if (t === "eraser" || (t === "lamp" && wall === "toggle")) {
    let m = hit(x, y);
    if (m) act(t === "eraser" ? "erase" : "toggleDoor", { id: m.id });
    return;
  }
  if (t === "type" || t === "sticky-note") return note(x, y);
  if (shape === "region") return flood(x, y);
  if (["polygon", "curve"].includes(shape)) {
    path.push([x, y]);
    paint();
    return;
  }
  drag = { ...start, m: draft(x, y) };
};
board.onpointermove = (e) => {
  if (touches.has(e.pointerId))
    touches.set(e.pointerId, [e.clientX, e.clientY]);
  if (pinch && touches.size === 2) {
    let [a, b] = [...touches.values()];
    zoom(
      (pinch.z * Math.hypot(a[0] - b[0], a[1] - b[1])) /
        Math.max(1, pinch.d) /
        z,
      (a[0] + b[0]) / 2,
      (a[1] + b[1]) / 2,
    );
    return;
  }
  let d = drag;
  if (!d || d.pointer !== e.pointerId) return;
  let [x, y] = point(e),
    dx = e.clientX - d.cx,
    dy = e.clientY - d.cy,
    send = performance.now() - gap > 110;
  if (d.lasso) {
    lasso.push([x, y]);
    paint();
  } else if (d.pan) {
    ox = d.ox + dx;
    oy = d.oy + dy;
    view();
  } else if (d.box) {
    let b = $("box");
    b.hidden = false;
    b.style.cssText =
      "left:" +
      Math.min(d.cx, e.clientX) +
      "px;top:" +
      Math.min(d.cy, e.clientY) +
      "px;width:" +
      Math.abs(dx) +
      "px;height:" +
      Math.abs(dy) +
      "px";
  } else if (d.p && !d.p.lock && canEdit(d.p,"move")) {
    if (d.measure) {
      d.end = e.altKey ? [x, y] : snap(x, y);
      paint();
    }
    if (
      send &&
      !d.p.hidden &&
      canEdit(d.p,"move")
    ) {
      gap = performance.now();
      act("drag", { id: d.p.id, x, y });
    }
    for (let p of s.pieces)
      if (selected.has(p.id) && !p.lock && canEdit(p,"move") && $(p.id))
        $(p.id).style.translate = dx + "px " + dy + "px";
  } else if (d.measure) {
    d.end = [x, y];
    paint();
    if (send) {
      gap = performance.now();
      act("distance", {
        x,
        y,
        x2: d.x,
        y2: d.y,
        label: measure(x, y, d.x, d.y),
      });
    }
  } else if (d.ping && send) {
    gap = performance.now();
    ping(x, y);
  } else if (d.m) {
    if (d.m.shape === "free") d.m.points.push([x, y]);
    else d.m.points = [[x, y]];
    paint();
  }
};
function released(e) {
  touches.delete(e.pointerId);
  if (touches.size < 2) pinch = null;
  $("box").hidden = true;
  for (let n of [...$("pieces").children, ...$("under").children])
    n.style.translate = "";
}
board.onpointercancel = (e) => {
  released(e);
  drag = null;
  render();
};
board.onpointerup = (e) => {
  released(e);
  let d = drag;
  if (!d || d.pointer !== e.pointerId) return;
  drag = null;
  let [x, y] = point(e);
  if (d.lasso) {
    ctx.save();
    ctx.resetTransform();
    trace(ctx, { x: d.x, y: d.y, shape: "polygon", points: lasso });
    if (!e.shiftKey) selected.clear();
    for (let p of s.pieces)
      if ((!p.hidden || viewGM()) && ctx.isPointInPath(p.x, p.y))
        selected.add(p.id);
    ctx.restore();
    lasso = [];
  } else if (d.box) {
    for (let p of s.pieces)
      if (
        (!p.hidden || viewGM()) &&
        (p.x - d.x) * (p.x - x) <= 0 &&
        (p.y - d.y) * (p.y - y) <= 0
      )
        selected.add(p.id);
  } else if (
    d.p &&
    !d.p.lock && canEdit(d.p,"move") &&
    Math.hypot(d.cx - e.clientX, d.cy - e.clientY) > 4
  ) {
    let [a, b] = e.altKey ? [x, y] : snap(x, y);
    act("move", { id: d.p.id, ids: [...selected], x: a, y: b });
  } else if (d.measure && lineMode === "permanent")
    act("measure", { x: d.x, y: d.y, color, points: [[x, y]], width: 4 });
  else if (d.m) act(d.m.type, d.m);
  render();
};
window.onkeyup = (e) => {
  if (e.code === "Space") space = false;
};
window.onblur = () => (space = false);
window.onkeydown = (e) => {
  if (
    dialog.open ||
    ["INPUT", "TEXTAREA", "SELECT"].includes(e.target.tagName) ||
    !s ||
    cast
  )
    return;
  if (e.code === "Space") {
    space = true;
    e.preventDefault();
    return;
  }
  if (e.key === "F1") {
    e.preventDefault();
    guide();
    return;
  }
  if (e.key === "Escape") {
    calibration = null;
    choose("mouse-pointer-2");
    show("");
    return;
  }
  if (e.key === "Enter" && path.length) return finish();
  if (e.ctrlKey || e.metaKey) {
    if (host && ["KeyZ", "KeyY", "KeyD"].includes(e.code)) {
      e.preventDefault();
      if (e.code === "KeyD") batch("copy");
      else act(e.code === "KeyY" || e.shiftKey ? "redo" : "undo");
    }
    return;
  }
  if (e.key === "Delete" && host && selected.size) return batch("delete");
  if (e.code === "Digit0") return fit();
  const n = {
    KeyV: "mouse-pointer-2",
    KeyD: "pencil",
    KeyM: "ruler",
    KeyH: "hand",
    KeyF: "cloud",
    KeyT: "type",
    KeyP: "pointer",
    KeyE: "eraser",
  }[e.code];
  if (n) choose(n);
};

function show(name) {
  panel = panel === name ? "" : name;
  $("panel").hidden = !panel;
  refresh();
}
function refresh() {
  for (let b of $("actions").children)
    b.classList.toggle("on", !!panel && b.dataset.name === panel);
  if (!panel || !r) return;
  if ($("body").dataset.last !== panel || $("body").dataset.lang !== lang) {
    const keepMsg = panel === "chat" ? $("msg")?.value || "" : "";
    const keepFormula = panel === "dice" ? $("formula")?.value || "" : "";
    $("body").replaceChildren();
    $("body").dataset.last = panel;
    $("body").dataset.lang = lang;
    if (keepMsg) $("body").dataset.keepMsg = keepMsg;
    if (keepFormula) $("body").dataset.keepFormula = keepFormula;
  }
  const root = $("body");
  if (panel === "chat") {
    if (!$("logs")) {
      root.innerHTML =
        '<div id="logs"></div>' +
        select("ارسال به", "target", "", { "": "همه" }) +
        row(
          '<input id="msg" placeholder="' +
            esc(tr("chat.placeholder")) +
            '" maxlength="1600">',
          '<button id="send" aria-label="' +
            esc(lang === "en" ? "Send" : "ارسال") +
            '">' +
            icon("send") +
            "</button>",
        );
      if (root.dataset.keepMsg) {
        $("msg").value = root.dataset.keepMsg;
        delete root.dataset.keepMsg;
      }
      $("msg").onkeydown = (e) => {
        if (e.key === "Enter") $("send").click();
      };
      $("send").onclick = () => {
        let f = $("msg");
        if (f.value.trim())
          act("chat", {
            text: f.value,
            to: root.querySelector("select").value,
          });
        f.value = "";
        f.focus();
      };
    }
    let target = root.querySelector("select"),
      old = target.value;
    target.innerHTML =
      '<option value="">' +
      esc(tr("common.all")) +
      "</option>" +
      r.members
        .filter((v) => v.pid !== r.pid)
        .map(
          (v) => '<option value="' + v.pid + '">' + esc(v.name) + "</option>",
        )
        .join("");
    target.value = old || "";
    $("logs").innerHTML =
      r.log
        .map((a) => {
          const av = getAvatarForPid(a.from);
          const avHtml = av
            ? '<img class="chatAvatar" alt="" src="' + esc(media(av)) + '">'
            : "";
          return (
            '<p><b class="chatSender">' +
            avHtml +
            esc(a.user) +
            (a.to ? " • " + esc(tr("chat.private")) : "") +
            "</b>　<bdi>" +
            esc(a.msg) +
            "</bdi></p>"
          );
        })
        .join("") || "<small>" + esc(tr("chat.empty")) + "</small>";
    $("logs").scrollTop = $("logs").scrollHeight;
    return;
  }
  if (panel === "dice" && $("formula")) return;
  root.replaceChildren();
  if (panel === "dice") {
    add("body", '<div id="dice" class="wrap" dir="ltr"></div>');
    for (let d of [4, 6, 8, 10, 12, 20, 100])
      btn("dice", "", "d" + d, () => roll("1d" + d), "D" + d, "on");
    add(
      "body",
      '<input dir="ltr" id="formula" value="' +
        esc(root.dataset.keepFormula || "2d6+3") +
        '" maxlength="30">' +
        select("حالت", "mode", "", {
          "": "عادی",
          high: "بیشترین دو پرتاب",
          low: "کمترین دو پرتاب",
        }) +
        '<label><input type="checkbox" id="dicePrivate" name="private"> ' +
        esc(tr("dice.privateOnly")) +
        "</label>",
    );
    delete root.dataset.keepFormula;
    function roll(formula) {
      act("roll", {
        formula,
        mode: root.querySelector("select").value,
        to: $("dicePrivate")?.checked ? r.pid : "",
      });
    }
    btn(
      "body",
      "dices",
      "پرتاب",
      () => roll($("formula").value),
      "پرتاب",
      "main",
    );
    $("formula").onkeydown = (e) => {
      if (e.key === "Enter") roll(e.target.value);
    };
    add(
      "body",
      '<small dir="ltr">4d6dl1 · 2d20kh1+3 · 1d8+2d6+3 · 2d6!</small>',
    );
    for (let a of shortcuts())
      btn(
        "body",
        "bolt",
        a.formula,
        () => roll(a.formula),
        a.name + "  " + a.formula,
      );
    btn(
      "body",
      "history",
      "سابقه",
      () => openPanel("chat"),
      "تاریخچهٔ تاس و گفتگو",
    );
  }
  if (panel === "turn") {
    btn(
      "body",
      "file-up",
      tr("import.btn"),
      () => openSheetImporter(),
      tr("import.btn"),
      "main",
    );
    add("body", "<small>" + esc(tr("turn.round", { n: s.round })) + "</small>");
    for (let p of s.pieces.filter(
      (p) => isChar(p) && (!p.hidden || viewGM()),
    )) {
      let b = btn(
        "body",
        "",
        p.name,
        () => piece(p),
        "",
        "entry" + (p.id === s.active ? " on" : ""),
      );
      b.innerHTML =
        face(p) +
        "<span>" +
        esc(p.name) +
        '<small dir="ltr">' +
        (p.restricted ? "" : p.hp+" / "+p.max+" HP") +
        "</small></span><em>" +
        p.init +
        "</em>";
    }
    if (host) {
      btn(
        "body",
        "chevron-left",
        "نوبت بعد",
        () => act("next"),
        "نوبت بعد",
        "main",
      );
      btn("body", "plus", "مهره جدید", () => place(starters[0]), "مهره جدید");
      btn("body", "rotate-ccw", "دور اول", () => act("round"), "شروع دوباره");
    }
  }
  if (panel === "party") {
    for (let v of r.members) {
      const d = document.createElement("div");
      d.className = "row";
      const av = v.avatar || r?.avatars?.[v.pid] || "";
      d.innerHTML =
        '<span class="memberChip" style="color:' +
        esc(v.color) +
        '">' +
        (av
          ? '<img class="memberAvatar" alt="" src="' + esc(media(av)) + '">'
          : icon(v.host ? "crown" : "user-round")) +
        "<span>" +
        esc(v.name) +
        "</span></span>";
      root.append(d);
      if (host && !v.host) {
        if (!v.waiting) btn(d, "settings-2", "مجوز اختصاصی", () => policy(v));
        if (v.waiting)
          btn(d, "check", "پذیرش", () => act("admit", { pid: v.pid }), "پذیرش");
        btn(d, "x", "مسدود کردن", () => act("ban", { pid: v.pid }));
      }
    }
    sep("body");
    btn("body", "link", "دعوت", invite, "دعوت به اتاق", "main");
    if(!host)btn("body","users",heroesLabel(),libraryMenu,heroesLabel(),"main").id="partyHeroes";
    btn("body","user-round",ht("ویرایش پروفایل","Edit profile"),()=>profile(),ht("ویرایش پروفایل","Edit profile")).id="editMyProfile";
    if (host)
      if(rulePanel)btn("body","puzzle","افزونه‌های قوانین",rulePanel.config,"افزونه‌های قوانین D&D");
    if(host)btn("body", "shield", "مجوزها", () => policy(), "دسترسی بازیکنان");
  }
  if (panel === "music") {
    const a = r.assets.find((a) => a.file === r.music?.file);
    add(
      "body",
      "<p>" +
        esc(a?.name || tr("هنوز قطعه‌ای انتخاب نشده")) +
        '</p><input type="range" id="volume" min="0" max="1" step=".01" value="' +
        localLevel +
        '">',
    );
    $("volume").before(document.createTextNode(ht("صدای دستگاه من","My device volume")));
    $("volume").oninput = (e) => {
      localLevel = +e.target.value;
      mediaSync();
    };
    btn(
      "body",
      sound ? "pause" : "play",
      "صدا",
      () => {
        sound = !sound;
        localStorage.tableMuted=sound?"no":"yes";
        if(sound)unlockTable();else $("listenTable")?.remove();
        mediaSync();
        syncAudio();
        refresh();
      },
      sound ? "قطع صدای من" : "فعال کردن صدا",
    );
    if(host)dmLevels();
    if (host)
      btn("body", "sliders-horizontal", "میکسر", mixer, "میکس شش کانال");
    if (host) {
      btn(
        "body",
        "folder-open",
        "کتابخانه",
        () => library("audio"),
        "انتخاب موسیقی",
      );
      if (a) {
        btn(
          "body",
          r.music.playing ? "pause" : "play",
          "پخش گروهی",
          () =>
            act("music", {
              file: a.file,
              playing: !r.music.playing,
              offset: position(),
            }),
          r.music.playing ? "توقف برای همه" : "ادامه برای همه",
          "main",
        );
        btn(
          "body",
          "x",
          "پایان",
          () => act("music", { file: "" }),
          "پایان پخش",
        );
      }
    }
  }
  if (panel === "layers") outline();
}
function policy(v) {
  open(
    v ? "مجوزهای " + v.name : "دسترسی بازیکنان",
    (v ? "" : check("تأیید ورود توسط گرداننده", "approve", r.approve)) +
      "<hr>" +
      Object.entries({
        move: "حرکت مهره",
        turnOnly: lang==="en" ? "Movement only on the active character’s turn" : "حرکت فقط برای شخصیت صاحب نوبت",
        reimport: lang==="en" ? "Allow replacing own sheet even without stat editing (requires import)" : "با مجوز ورود برگه، جایگزینی برگهٔ خود حتی بدون ویرایش جان",
        own: "فقط ویرایش مهرهٔ متعلق به خود",
        draw: "طراحی",
        note: "نوشتن متن",
        stats: "ویرایش جان و برگه",
        create: "افزودن مهره",
        upload: "بارگذاری تصویر شخصیت (تا ۸ مگابایت)",
        avatar: "آپلود و تغییر عکس پروفایل خود",
        importSheet: "ایمپورت و ساخت کارکتر شیت خود (حداکثر ۱ شخصیت)",
        remove: "حذف مهره",
        change: "تغییر ظاهر، نام و چرخش",
        uploadAll: "با مجوز بارگذاری، همهٔ نوع‌ها تا ۸۰ مگابایت",
      })
        .map(([k, l]) => check(l, k, (v?.custom || r.perms)[k]))
        .join("") +
      permissionGrid(v),
    (a) => act(v ? "custom" : "policy", { ...a, pid: v?.pid }),
  );
  const presetLabel=lang==="en"?"Set player defaults":"تنظیم دسترسی بازیکن عادی";
  btn("fields","shield",presetLabel,()=>{
    const enabled=new Set(["move","own","stats","avatar","importSheet"]);
    for(const input of $("fields").querySelectorAll('input[type="checkbox"]'))
      if(input.name!=="approve" && !input.name.startsWith("deny_")) input.checked=enabled.has(input.name);
  },presetLabel,"secondary");
  if (v)
    return btn(
      "fields",
      "rotate-ccw",
      "پیش‌فرض",
      () => {
        dialog.close();
        act("custom", { pid: v.pid, reset: true });
      },
      "استفاده از دسترسی گروه",
    );
  btn(
    "fields",
    "rotate-ccw",
    "بازنشانی",
    () => {
      dialog.close();
      act("resetAccess");
    },
    "پاک کردن فهرست پذیرش و مسدودی",
  );
}
// Room controls belong to the DM. Local volume and mute stay on this device.
let localLevel=1, storm, stormContext;
const musicLevel=()=>localLevel*(r?.musicLevel??100)/100;
function requestAudio(){
 if(!sound||$("listenTable")||!r)return;
 const b=document.createElement("button");
 b.id="listenTable";b.className="main";
 b.textContent=ht("شنیدن صدای میز","Enable table audio");
 b.style.cssText="position:fixed;z-index:9999;top:12%;left:50%;transform:translateX(-50%);padding:12px 20px;border:1px solid var(--accent)";
 b.onclick=unlockTable;
 document.body.append(b);
}
function unlockTable(){
 if(!sound)return;
 $("listenTable")?.remove();
 if(window.AudioContext){
   stormContext??=new AudioContext();
   if(stormContext.state==="suspended")stormContext.resume().catch(requestAudio);
 }
 if(r&&s){syncAudio();mediaSync()}
}
for(const ev of ["click","keydown"])window.addEventListener(ev,()=>{
 if(sound&&(!stormContext||stormContext.state==="suspended"||$("listenTable")))unlockTable();
},{capture:true});
function playTable(node){
 node.play().catch(err=>{
   if(!sound||err.name==="AbortError")return;
   if(err.name==="NotAllowedError")requestAudio();
   else if(node.dataset.failed!==node.src){
     node.dataset.failed=node.src;toast(ht("این فایل صوتی قابل پخش نیست","Cannot play this audio file"))
   }
 });
}
function stopStorm(){
 if(!storm)return;
 const old=storm;storm=null;
 old.gain.gain.setTargetAtTime(0,stormContext.currentTime,.045);
 old.source.stop(stormContext.currentTime+.25);
 old.wind.stop(stormContext.currentTime+.25);
}
function syncStorm(){
 const w=s?.weather||{}, kind=w.ambience==="auto"||!w.ambience?w.kind:w.ambience;
 const level=localLevel*(w.ambienceVolume??35)/100;
 if(!sound||!level||!["rain","snow"].includes(kind)||!window.AudioContext){stopStorm();return}
 const ctx=stormContext??=new AudioContext();
 if(ctx.state==="suspended")requestAudio();
 if(storm?.kind!==kind){
   stopStorm();
   const rain=kind==="rain", buffer=ctx.createBuffer(2,ctx.sampleRate*8,ctx.sampleRate);
   // Stereo noise bed with individually decaying drops or soft gusts.
   for(let c=0;c<2;c++){
     const data=buffer.getChannelData(c);
     let drop=0;
     for(let i=0;i<data.length;i++){
       if(rain&&Math.random()<28/ctx.sampleRate)drop=Math.random()*.55;
       drop*=.997;
       data[i]=(Math.random()*2-1)*(.35+drop);
     }
   }
   const source=ctx.createBufferSource(),filter=ctx.createBiquadFilter(),gain=ctx.createGain(),wind=ctx.createOscillator(),depth=ctx.createGain();
   source.buffer=buffer;source.loop=true;
   filter.type="lowpass";filter.frequency.value=rain?6500:520;filter.Q.value=rain?-.5:2;
   wind.frequency.value=rain ? .19 : .085;depth.gain.value=rain?950:270;
   wind.connect(depth).connect(filter.frequency);
   gain.gain.value=0;source.connect(filter).connect(gain).connect(ctx.destination);
   source.onended=()=>{source.disconnect();filter.disconnect();gain.disconnect();wind.disconnect();depth.disconnect()};
   source.start();wind.start();storm={kind,source,gain,wind};
 }
 storm.gain.gain.setTargetAtTime(level*(kind==="rain" ? .55 : 1.55),ctx.currentTime,.09);
}
function volumeSlider(id,title,value){
 return '<label style="display:grid;gap:6px;margin:10px 0">'+esc(title)+' <input style="width:100%" type="range" min="0" max="100" step="1" id="'+id+'" name="'+id+'" value="'+value+'"></label>';
}
function dmLevels(){
 const w=s.weather||{};
 add("body",volumeSlider("musicLevel",ht("موسیقی و میکسر برای همه","Music and mixer for everyone"),r.musicLevel??100)+
 select(ht("صدای محیط برای همه","Ambience for everyone"),"ambience",w.ambience||"auto",{
 auto:ht("همراه آب‌وهوا","Follow weather"),off:ht("خاموش","Off"),rain:ht("باران","Rain"),snow:ht("باد و برف","Snow and wind")})+
 volumeSlider("ambienceVolume",ht("بلندی صدای محیط","Ambience volume"),w.ambienceVolume??35));
 const mode=$("body").querySelector('[name=ambience]');
 $("musicLevel").onchange=e=>act("musicLevel",{value:+e.target.value});
 mode.onchange=$("ambienceVolume").onchange=()=>act("ambience",{kind:mode.value,value:+$("ambienceVolume").value});
 btn("body","pause",ht("توقف گروهی","Stop playback"),()=>act("stopRoomAudio"),ht("توقف موسیقی، میکسر و محیط","Stop music, mixer and ambience"));
 btn("body","cloud-rain",ht("آب‌وهوا","Weather"),weatherMenu,ht("آب‌وهوای صحنه","Scene weather"));
}

function position() {
  return (
    (r.music?.offset || 0) +
    (r.music?.playing ? (Date.now() + clock - r.music.time) / 1000 : 0)
  );
}
function syncAudio() {
  audio.volume=musicLevel();
  const m = r.music;
  if(!m?.file&&audio.dataset.file){audio.pause();audio.removeAttribute("src");delete audio.dataset.file;audio.load()}
  if (!sound || !m?.file || !m.playing) {
    audio.pause();
    return;
  }
  if (audio.dataset.file !== m.file) {
    audio.dataset.file = m.file;
    audio.src = media(m.file);
  }
  const seek = () => {
    if (audio.duration) {
      if(!r||r.music?.file!==m.file)return;
      const t = Math.max(0, position()) % audio.duration;
      if (Math.abs(audio.currentTime - t) > 1) audio.currentTime = t;
    }
  };
  audio.onloadedmetadata = seek;
  seek();
  if (audio.paused)
    playTable(audio);
}
function dmLogin() {
  open(
    tr("dm.loginTitle"),
    "<small>" +
      esc(tr("dm.loginDesc")) +
      '</small><div id="dmErr"></div>' +
      field("dm.passwordLabel", "password", "", "password", 'required autocomplete="current-password"'),
    null,
    "",
  );
  const f = $("form");
  const submitBtn = document.createElement("button");
  submitBtn.type = "submit";
  submitBtn.className = "main";
  submitBtn.textContent = tr("dm.loginSubmit");
  $("fields").append(submitBtn);
  f.onsubmit = async (e) => {
    e.preventDefault();
    submitBtn.disabled = true;
    $("dmErr").innerHTML = "";
    try {
      const res = await fetch("/api/dm/login" + qs({}), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password: f.elements.password.value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        submitBtn.disabled = false;
        const msg =
          data?.code === "dm_locked"
            ? tr("dm.lockedOut")
            : data?.code === "dm_wrong_password"
              ? tr("dm.wrongPass")
              : data?.error || tr("dm.wrongPass");
        $("dmErr").innerHTML = '<div class="dialogBanner err">' + esc(msg) + "</div>";
        f.elements.password.select();
        return;
      }
      location.href = key ? "/?room=" + encodeURIComponent(key) : "/";
    } catch {
      submitBtn.disabled = false;
      $("dmErr").innerHTML = '<div class="dialogBanner err">' + esc(tr("import.networkError")) + "</div>";
    }
  };
  setTimeout(() => f.elements.password?.focus(), 40);
}
async function dmLogout() {
  await fetch("/api/dm/logout", { method: "POST" }).catch(() => {});
  location.href = key ? "/?room=" + encodeURIComponent(key) : "/";
}
function extras() {
  open("تنظیمات و امکانات");
  if (!host && info.dmPasswordSet)
    btn("fields", "crown", tr("dm.loginBtn"), dmLogin, tr("dm.loginBtn"), "main");
  if (host && info.dmPasswordSet)
    btn(
      "fields",
      "lock",
      tr("dm.logoutBtn"),
      () => yes(tr("dm.logoutConfirm"), dmLogout),
      tr("dm.logoutBtn"),
      "danger",
    );
  btn(
    "fields",
    "file-up",
    tr("import.btn"),
    () => openSheetImporter(),
    tr("import.btn"),
    "main",
  );
  btn(
    "fields",
    "book-open",
    "راهنمای بازی",
    () => guide(),
    tr("guide.title"),
  );
  btn(
    "fields",
    "",
    tr("meta.langSwitchTitle"),
    () => {
      switchLang();
      extras();
    },
    lang === "fa" ? "English (LTR)" : "فارسی (RTL)",
    "langToggle",
  );
  btn(
    "fields",
    "book-open",
    "فهرست کامل امکانات",
    () =>
      window.open(
        "/Features.html?lang=" + encodeURIComponent(lang),
        "_blank",
        "noopener",
      ),
    "فهرست امکانات و محدودیت‌ها",
  );
  for (let [n, l, fn] of [
    ...(!host?[["users",heroesLabel(),libraryMenu]]:[]),
    ["user-round", ht("ویرایش پروفایل","Edit profile"), () => profile()],
    [
      "moon",
      "تغییر پوسته",
      () => {
        localStorage.light = document.body.classList.toggle("light");
        dialog.close();
      },
    ],
    [
      "maximize",
      "تمام‌صفحه",
      () => {
        dialog.close();
        if (document.fullscreenElement) document.exitFullscreen();
        else document.documentElement.requestFullscreen();
      },
    ],
    ["folder-open", "مدیریت دارایی‌ها", () => library(tab)],
    ["castle", lang==="en"?"Dej home":"صفحهٔ اصلی دژ", () => location.assign("/welcome?lang="+lang)],
    ["map", "صحنه‌ها", scenes],
    ["timer", "زمان‌سنج", timer],
    ["puzzle", "افزونه‌های محلی", extensionList],
    ["bolt", "میان‌برهای بازی", macros],
    ["database", "پشتیبان‌گیری", backup],
    ["monitor", "نمای نمایشگر دوم", castScreen],
    ["settings-2", "تنظیم نوار ابزار", features],
    ["book-open", "میانبرهای صفحه‌کلید", help],
  ])
    if (host || !["database", "timer"].includes(n)) btn("fields", n, l, fn, l);
  if (host) {
    btn("fields", "castle", "اتاق‌ها", rooms, "مدیریت اتاق‌ها");
    btn("fields", "shield", "مجوزها", () => policy(), "مجوزهای بازیکنان");
  }
}
function shortcuts() {
  try {
    const parsed = JSON.parse(localStorage["macros" + key] || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function macros() {
  let items = shortcuts();
  open(
    "میان‌برهای بازی",
    "<p>پرتاب‌های پرکاربرد را به پنل تاس اضافه کنید.</p>" +
      row(
        field("نام", "name", "", "text", 'required maxlength="30"'),
        field("فرمول", "formula", "1d20+4", "text", 'required dir="ltr"'),
      ),
    (a) => {
      if (!/^[0-9d%+!klh-]{1,96}$/i.test(a.formula))
        return toast("فرمول معتبر وارد کنید");
      items.push(a);
      localStorage["macros" + key] = JSON.stringify(items);
      $("body").dataset.last = "";
      show("");
      openPanel("dice");
    },
    "افزودن میان‌بر",
  );
  items.forEach((a, i) =>
    btn(
      "fields",
      "trash-2",
      "حذف",
      () => {
        items.splice(i, 1);
        localStorage["macros" + key] = JSON.stringify(items);
        $("body").dataset.last = "";
        show("");
        macros();
      },
      a.name + "  " + a.formula,
    ),
  );
}
function backup() {
  open(
    "پشتیبان‌گیری",
    "<p>نسخهٔ پشتیبان همهٔ اتاق‌ها و فایل‌ها را در پوشهٔ backups کنار سرور ذخیره می‌کند. این فایل‌ها شامل گفتگوها و یادداشت‌های خصوصی هستند.</p>",
  );
  btn(
    "fields",
    "database",
    "ذخیره",
    async () => {
      let name = await act("backup");
      if (name) {
        dialog.close();
        toast("ذخیره شد • backups/" + name);
      }
    },
    "ذخیره روی رایانهٔ میزبان",
    "main",
  );
  add(
    "fields",
    "<small>همگام‌سازی با پوشهٔ میزبان • " +
      ({
        off: "تنظیم نشده",
        ok: "به‌روز",
        pending: "در انتظار",
        failed: "خطای ذخیره",
      }[info.mirror] || "محلی") +
      "</small>",
  );
  btn(
    "fields",
    "download",
    "بازیابی",
    async () => {
      let list = await fetch("/snapshots" + query()).then((res) => res.json());
      open(
        "بازیابی اتاق",
        "<p>نسخهٔ انتخابی به شکل اتاق جدید افزوده می‌شود.</p>",
      );
      for (let a of list)
        btn(
          "fields",
          "castle",
          a.name,
          () =>
            yes("اتاق پشتیبان به میزها اضافه شود؟", async () => {
              const k = await act("restore", a);
              if (k) {
                url.searchParams.set("room", k);
                location.href = url.href;
              }
            }),
          a.name + " • " + a.date,
        );
      if (!list.length) add("fields", "<small>نسخه‌ای ذخیره نشده است</small>");
    },
    "بازیابی از پشتیبان",
  );
}
function features() {
  open(
    "toolbar.title",
    Object.entries(panels)
      .filter(([n]) => n !== "party")
      .map(([n, [i, l]]) => check(l, n, !disabled.includes(n)))
      .join(""),
    (v) => {
      localStorage.disabled = JSON.stringify(
        Object.keys(panels).filter((n) => n !== "party" && !v[n]),
      );
      location.reload();
    },
  );
}
function timer() {
  open(
    "زمان‌سنج مشترک",
    number("ثانیه", "seconds", 60, 1, 86400),
    (v) => act("timer", v),
    "شروع",
  );
  btn(
    "fields",
    "x",
    "توقف",
    () => {
      act("timer");
      dialog.close();
    },
    "توقف",
  );
}
setInterval(() => {
  const t = Math.ceil((r?.timer - Date.now() - clock) / 1000);
  if(!r?.timer&&!$("count").textContent)return;
  $("count").textContent =
    t > 0
      ? Math.floor(t / 60) + ":" + String(t % 60).padStart(2, "0")
      : t >= -3
        ? "00:00"
        : "";
}, 500);
function rooms() {
  open("اتاق‌ها");
  btn("fields", "palette", "رنگ اتاق", () => backdropMenu(), "رنگ زمینهٔ اتاق");
  for (let [k, name] of info.rooms)
    btn(
      "fields",
      k === key ? "check" : "castle",
      name,
      () => {
        const next = new URL(location);
        next.searchParams.set("room", k);
        location.href = next.href;
      },
      k === key ? r.name : name,
    );
  btn(
    "fields",
    "plus",
    "اتاق",
    () =>
      ask("اتاق جدید", async (name) => {
        let k = await act("room", { name });
        if (k) {
          url.searchParams.set("room", k);
          location.href = url.href;
        }
      }),
    "ساخت اتاق",
    "main",
  );
  btn(
    "fields",
    "pencil",
    "تغییر نام",
    () => ask("نام اتاق", (name) => act("renameRoom", { name }), r.name),
    "تغییر نام",
  );
  if (info.rooms.length > 1)
    btn(
      "fields",
      "trash-2",
      "حذف",
      () =>
        yes("اتاق و همهٔ صحنه‌هایش حذف شوند؟", async () => {
          if (await act("removeRoom")) location.href = "/";
        }),
      "حذف اتاق",
      "danger",
    );
}
function help() {
  const rows = [
    ["V", "tool.select"],
    ["H", "tool.hand"],
    ["P", "tool.pointer"],
    ["M", "tool.ruler"],
    ["D", "tool.pencil"],
    ["T", "tool.type"],
    ["E", "tool.eraser"],
    ["F", "tool.cloud"],
    ["0", "panel.zoomFit"],
    ["F1", "panel.guide"],
    ["Esc", "common.cancel"],
    ["Shift + Drag", "extras.helpTitle"],
    ["Ctrl + Z / Y", "panel.undo"],
    ["Ctrl + D", "token.duplicate"],
  ];
  const tableHtml =
    '<table class="shortcutTable">' +
    rows
      .map(
        ([k, keyName]) =>
          "<tr><td><kbd>" + esc(k) + "</kbd></td><td>" + esc(tr(keyName)) + "</td></tr>",
      )
      .join("") +
    "</table>";
  open(
    tr("extras.helpTitle"),
    tableHtml +
      "<p>" +
      esc(
        lang === "en"
          ? "Right-click a token to edit or open its character sheet. Hold Alt while dragging to bypass grid snapping. Drag assets from the bottom dock; drop onto another token to attach. Press Enter to finish polygons. Each player toggles their own audio playback."
          : "با کلیک راست روی مهره می‌توانید آن را ویرایش یا برگه شخصیت را باز کنید. با نگه داشتن Alt هنگام کشیدن، گرید را موقتاً نادیده بگیرید. فایل‌ها را از نوار پایین بکشید و برای اتصال، روی مهره دیگر رها کنید. برای پایان چندضلعی Enter بزنید.",
      ) +
      "</p>",
  );
}
const panels = {
    party: ["users", "بازیکنان"],
    dice: ["dices", "تاس"],
    turn: ["swords", "نوبت‌ها"],
    chat: ["message-circle", "گفتگو"],
    music: ["music", "موسیقی"],
    layers: ["layers", "لایه‌ها"],
  },
  disabled = (() => {
    try {
      const a = JSON.parse(localStorage.disabled || "[]");
      return Array.isArray(a) ? a : [];
    } catch {
      return [];
    }
  })();
function openPanel(n) {
  $("panelTitle").textContent = tr(panels[n][1]);
  show(n);
}
function buildChrome() {
  $("actions").replaceChildren();
  for (let [n, [i, l]] of Object.entries(panels))
    if (!disabled.includes(n))
      btn("actions", i, l, () => openPanel(n), "", panel === n ? "on" : "").dataset.name = n;
  sep("actions");
  btn(
    "actions",
    "file-up",
    tr("import.btn"),
    () => openSheetImporter(),
    innerWidth > 900 ? tr("import.btnShort") : "",
    "importBtn",
  );
  btn("actions", "puzzle", "افزونه‌ها", extensionList);
  btn("actions", "link", "دعوت", invite);
  btn(
    "actions",
    "",
    tr("meta.langSwitchTitle"),
    switchLang,
    lang === "fa" ? "EN" : "فا",
    "langToggle",
  );

  $("tools").replaceChildren();
  for (let [n, l] of Object.entries(modes))
    btn("tools", n, l, () => choose(n), "", n === tool ? "on" : "").dataset.mode = n;

  $("corner").replaceChildren();
  btn("corner", "menu", "امکانات", extras);
  btn("corner", "book-open", "راهنمای بازی", () => guide());
  if (host) {
    btn("corner", "undo-2", "بازگردانی", () => act("undo"));
    btn("corner", "redo-2", "تکرار", () => act("redo"));
  }

  const prevZoomText = $("zoom")?.textContent || Math.round(z * 100) + "%";
  $("zoomBar").dataset.scene = s?.name || "";
  $("zoomBar").replaceChildren();
  btn("zoomBar", "minus", "کوچک‌نمایی", () => zoom(1 / 1.2));
  btn("zoomBar", "", "بزرگ‌نمایی عادی", () => zoom(1 / z), prevZoomText).id = "zoom";
  btn("zoomBar", "plus", "بزرگ‌نمایی", () => zoom(1.2));
  btn("zoomBar", "scan", "نمای کامل", () => fit());

  const closeLabel = tr("common.close");
  $("close").title = $("close").ariaLabel = closeLabel;
  $("hidePanel").title = $("hidePanel").ariaLabel = closeLabel;
  if (panel && panels[panel]) $("panelTitle").textContent = tr(panels[panel][1]);
}
function switchLang() {
  const next=lang==="fa"?"en":"fa";
  const updated=new URL(location.href);
  updated.searchParams.set("lang",next);
  history.replaceState(history.state,"",updated);
  lang=setLang(next);
  buildChrome();
  if (s) {
    render();
    document.title = tr("meta.titleRoom", { scene: s.name, room: r.name });
  }
  window.dispatchEvent(new CustomEvent("dej:ui-refresh", { detail: { lang } }));
}
window.addEventListener("dej:langchange", (e) => {
  if (e.detail?.lang && e.detail.lang !== lang) {
    lang = e.detail.lang;
    buildChrome();
    if (s) render();
  }
});
buildChrome();
if (cast)
  board.ondblclick = () =>
    document.fullscreenElement
      ? document.exitFullscreen()
      : document.documentElement.requestFullscreen();
document.body.classList.toggle("light", localStorage.light === "true");
$("ui").hidden = cast || !user;

// Local extensions are served only from the host's extensions directory.
const extensions = [];
let watcher;
function extensionList() {
  open(
    "افزونه‌های محلی",
    "<small>افزونه‌های این میز از پوشهٔ extensions میزبان بارگذاری می‌شوند.</small>",
  );
  if (host) {
    if(rulePanel) btn("fields","puzzle","افزونه‌های قوانین",rulePanel.config,"افزونه‌های قوانین D&D","main");
    btn("fields", "blocks", "قالب‌ها", kits, "قالب‌های ذخیره‌شده");
    btn("fields", "cloud-rain", "آب‌وهوا", weatherMenu, "آب‌وهوای صحنه");
  }
  btn(
    "fields",
    "settings-2",
    "نمایش",
    () =>
      open(
        "تنظیمات دستگاه",
        check(
          "غیرفعال کردن تاس سه‌بعدی",
          "flatDice",
          localStorage.flatDice === "yes",
        ) +
          check(
            "مخفی کردن آب‌وهوا",
            "hideWeather",
            localStorage.hideWeather === "yes",
          ) +
          check(
            "دنبال نکردن دوربین میزبان",
            "freeView",
            localStorage.freeView === "yes",
          ),
        (a) => {
          for (let n of ["flatDice", "hideWeather", "freeView"])
            localStorage[n] = a[n] ? "yes" : "no";
          updateWeather();
        },
      ),
    "تنظیمات نمایش من",
  );
  btn("fields", "package", "بسته‌های ابزار", packsMenu, "بسته‌های رایگان میز");
  btn(
    "fields",
    "music",
    "صدای تغییر منابع",
    () => {
      localStorage.effects = localStorage.effects === "on" ? "off" : "on";
      enableEffects();
      chime(false);
      dialog.close();
    },
    localStorage.effects === "on"
      ? "خاموش کردن صدای منابع"
      : "فعال کردن صدای منابع",
  );
  for (let [label, fn] of extensions)
    btn("fields", "puzzle", label, fn, label);
}
async function loadExtensions() {
  for (let file of info.plugins || []) {
    const values = () => r?.extensions?.[file] || {};
    const api = {
      host,
      content: $("fields"),
      button: btn,
      open,
      ask,
      close: () => dialog.close(),
      register: (label, fn) => extensions.push([label, fn]),
      ...(file==="dnd.js"?{install:panel=>{rulePanel=panel},act,toast,esc,check,field,number,select,row,canEdit,connect,online:()=>events?.readyState===1}:{}),
      read: () => structuredClone(values()),
      set: async (name, value) => {
        if (!host || !name) return;
        let sent = await act("extension", { file, name, value });
        if (sent && r) r.extensions[file] = JSON.parse(sent);
      },
      watch: (fn) => (watcher = fn),
      camera: () => ({ x: at()[0], y: at()[1], w: innerWidth / z, uid: s.uid }),
      jump: (v) => {
        if (s.uid !== v.uid) return toast("این موقعیت در صحنهٔ دیگری است");
        z = innerWidth / v.w;
        ox = innerWidth / 2 - v.x * z;
        oy = innerHeight / 2 - v.y * z;
        view();
      },
      roll: (formula) => act("roll", { formula }),
      message: (text) => act("chat", { text }),
      snapshot: () => structuredClone(r),
    };
    try {
      (await import("/extensions/" + file)).default(api);
    } catch (e) {
      console.warn("Extension unavailable", file, e);
    }
  }
}

// Room tools
let follow = false,
  followUntil = 0,
  followId,
  rangeCenter = null,
  rangeStep = +localStorage.rangeStep || 30,
  forecast = null,
  trackerId = null;
function cameraMoved() {
  if (!host || !follow || !s) return;
  clearTimeout(followId);
  const send = () => {
    let [x, y] = at();
    act("follow", { x, y, w: innerWidth / z });
    followUntil = performance.now() + 90;
  };
  if (performance.now() >= followUntil) send();
  else followId = setTimeout(send, 95);
}
function syncMenu() {
  open(
    "دوربین گروه",
    check("دنبال کردن پیوستهٔ نمای من", "follow", follow),
    (a) => {
      follow = !!a.follow;
      cameraMoved();
      options();
    },
  );
  btn(
    "fields",
    "radio",
    "فقط یک بار",
    () => {
      let [x, y] = at();
      act("camera", { x, y, w: innerWidth / z });
      dialog.close();
    },
    "ارسال نمای فعلی",
  );
}
function canEdit(p, action) {
  return (
    host ||
    !!(
      !p.lock && !p.hidden &&
      (action!=="move" || !r.perms.turnOnly || (isChar(p) && s.active===p.id)) &&
      r.perms[action] &&
      !r.perms["deny_" + (p.layer || "character") + "_" + action] &&
      (!p.owner || p.owner === r.pid) &&
      (!r.perms.own || p.owner === r.pid)
    )
  );
}
function permissionGrid(v) {
  const perms = v?.custom || r.perms;
  return (
    '<details><summary>محدودیت به تفکیک لایه</summary><small>تیک هر خانه، آن عملیات را برای لایه می‌بندد.</small><table class="matrix"><tr><th></th><th>ساخت</th><th>حرکت</th><th>برگه</th><th>حذف</th><th>ظاهر</th></tr>' +
    Object.keys(layers)
      .slice(0, -1)
      .map(
        (n) =>
          "<tr><th>" +
          layers[n] +
          "</th>" +
          ["create", "move", "stats", "remove", "change"]
            .map((t) => {
              let k = "deny_" + n + "_" + t;
              return "<td>" + check("", k, perms[k]) + "</td>";
            })
            .join("") +
          "</tr>",
      )
      .join("") +
    "</table></details>"
  );
}
function effects(p) {
  let rings = (p.rings || []).slice();
  open(
    "وضعیت و برد • " + p.name,
    '<small>حلقه‌های وضعیت</small><div id="ringList" class="wrap"></div>' +
      row(
        field("رنگ جدید", "ring", "#ffae69", "color"),
        '<button type="button" id="addRing">افزودن حلقه</button>',
      ) +
      row(
        number(
          "برد (" + (esc(s.unit) || "ft") + ")",
          "range",
          p.range || 0,
          0,
          9999,
        ),
        select("شکل", "rangeShape", p.rangeShape, {
          circle: "دایره",
          square: "مربع",
          cone: "مخروط",
        }),
        field("رنگ برد", "rangeColor", p.rangeColor || p.color, "color"),
      ) +
      row(
        number(
          "ارتفاع (" + esc(s.unit || "ft") + ")",
          "height",
          p.height || 0,
          -9999,
          9999,
        ),
        check("نمایش ارتفاع", "heightLabel", p.heightLabel),
      ) +
      row(
        number("نور (خانه)", "light", p.light || 0, 0, 100),
        number("زاویهٔ نور", "arc", p.arc || 360, 1, 360),
        number("جهت", "facing", p.facing || 0, -360, 360),
      ) +
      check("نور ثانویه، فقط در دید نور اصلی", "secondary", p.secondary) +
      check("نور شخصی برای مالک مهره", "personal", p.personal),
    (a) => act("effects", { id: p.id, ...a, rings }),
  );
  function update() {
    $("ringList").replaceChildren();
    rings.forEach((c, i) => {
      const b = btn("ringList", "x", "حذف حلقه", () => {
        rings.splice(i, 1);
        update();
      });
      b.style.border = "4px solid " + c;
      b.style.borderRadius = "50%";
    });
    $("addRing").disabled = rings.length >= 6;
  }
  $("addRing").onclick = () => {
    rings.push($("form").elements.ring.value);
    update();
  };
  update();
}
function drawRange(x, y, d, c, shape, angle = 0) {
  const radius = (d / (s.step || 5)) * grid();
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = c;
  ctx.lineWidth = 2 / z;
  ctx.setLineDash([7 / z, 4 / z]);
  ctx.beginPath();
  if (shape === "square")
    ctx.rect(x - radius, y - radius, radius * 2, radius * 2);
  else if (shape === "cone") {
    ctx.moveTo(x, y);
    ctx.arc(x, y, radius, angle - 0.5236, angle + 0.5236);
    ctx.closePath();
  } else ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.globalAlpha = 0.13;
  ctx.fill();
  ctx.globalAlpha = 0.9;
  ctx.stroke();
  ctx.restore();
  draw(ctx, {
    type: "note",
    x: x + (shape === "cone" ? radius * Math.cos(angle) : 0),
    y: y + (shape === "cone" ? radius * Math.sin(angle) : -radius) - 8 / z,
    text: d + " " + (s.unit || "ft"),
    color: c,
    width: 14 / z,
  });
}
function rangeMenu() {
  open(
    "برد حرکت",
    number("فاصله بر حسب " + esc(s.unit || "ft"), "step", rangeStep, 0.1, 9999),
    (a) => {
      rangeStep = +a.step;
      localStorage.rangeStep = rangeStep;
      paint();
    },
  );
  for (let n of [3, 6, 12, 24])
    btn(
      "fields",
      "radar",
      "انتخاب برد",
      () => {
        $("form").elements.step.value = n * (s.step || 5);
      },
      n + " خانه",
    );
}
function resourceMenu(id) {
  const p = s.pieces.find((v) => v.id === id);
  if (!p) return;
  trackerId = id;
  open("منابع • " + p.name, '<div id="resources"></div>');
  resourceList(p);
  if (host)
    btn(
      "fields",
      "plus",
      "افزودن منبع",
      () =>
        open(
          "resource.newTitle",
          field("نام", "name", "انرژی", "text", "required") +
            row(
              number("مقدار", "value", 6, 0, 99999),
              number("حداکثر", "max", 10, 1, 99999),
            ) +
            row(
              select("نمایش", "kind", "bar", {
                bar: "نوار",
                dots: "خانه‌ای",
                dial: "ساعت",
              }),
              field("رنگ", "color", p.color, "color"),
            ),
          async (a) => {
            if (await act("resource", { id, ...a }))
              setTimeout(() => resourceMenu(id), 90);
          },
        ),
      "افزودن منبع",
      "main",
    );
}
function resourceList(p) {
  const root = $("resources");
  if (!root) return;
  root.replaceChildren();
  if (!p) return dialog.close();
  if (!p.resources?.length)
    root.textContent = tr("منبعی برای این مهره ثبت نشده است.");
  for (const t of p.resources || []) {
    const d = document.createElement("div");
    d.className = "meter";
    root.append(d);
    d.style.setProperty("--value", (t.value / t.max) * 100 + "%");
    d.style.setProperty("--c", t.color);
    d.innerHTML =
      row(
        "<b>" + esc(t.name) + "</b>",
        '<span dir="ltr">' + t.value + " / " + t.max + "</span>",
      ) +
      '<div class="meter-' +
      (t.kind === "dots" ? "dots" : t.kind === "dial" ? "dial" : "bar") +
      '" style="--steps:' +
      Math.min(40, t.max) +
      '"></div>';
    if (canEdit(p, "stats")) {
      const line = document.createElement("div");
      line.className = "row";
      d.append(line);
      for (let delta of [-1, 1])
        btn(
          line,
          delta > 0 ? "plus" : "minus",
          delta > 0 ? "افزایش منبع" : "کاهش منبع",
          () => act("resource", { id: p.id, resource: t.id, delta }),
        );
      const f = document.createElement("input");
      f.placeholder = "8 / +2 / -3";
      f.dir = "ltr";
      line.append(f);
      const set = () => {
        let value = f.value.trim();
        if (!/^[+-]?\d+$/.test(value)) return;
        act("resource", {
          id: p.id,
          resource: t.id,
          ...(value[0] === "+" || value[0] === "-"
            ? { delta: +value }
            : { value: +value }),
        });
      };
      btn(line, "check", "ثبت مقدار", set);
      f.onkeydown = (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          set();
        }
      };
      if (host)
        btn(line, "trash-2", "حذف منبع", () =>
          act("resource", { id: p.id, resource: t.id, remove: true }),
        );
    }
  }
}
function saveKit(ids) {
  open(
    "ساخت قالب",
    field("نام قالب", "name", "", "text", "required") +
      field("پوشه", "folder") +
      "<small>" +
      ids.length +
      " جزء از این صحنه ذخیره می‌شود.</small>",
    async (a) => {
      if (await act("saveKit", { ids, ...a }))
        toast("قالب در نوار پایین ذخیره شد");
    },
  );
}
function kits() {
  open(
    "قالب‌های این اتاق",
    field("جست‌وجو", "search") + '<div id="kitItems"></div>',
  );
  function list() {
    $("kitItems").replaceChildren();
    for (let k of r.prefabs.filter((a) =>
      (a.folder + " " + a.name)
        .toLowerCase()
        .includes($("form").elements.search.value.toLowerCase()),
    )) {
      const d = document.createElement("div");
      d.className = "row";
      $("kitItems").append(d);
      let b = btn(
        d,
        "blocks",
        "قرار دادن قالب",
        () => {
          let [x, y] = at();
          dialog.close();
          act("placeKit", { id: k.id, x, y });
        },
        k.name + " · " + k.count,
      );
      b.draggable = true;
      b.ondragstart = (e) => {
        e.dataTransfer.setData("text/plain", "kit:" + k.id);
        setTimeout(() => dialog.close(), 10);
      };
      d.insertAdjacentHTML("beforeend", "<small>" + esc(k.folder) + "</small>");
      btn(d, "trash-2", "حذف قالب", () =>
        yes("قالب حذف شود؟", () => act("removeKit", { id: k.id })),
      );
    }
    if (!$("kitItems").children.length)
      $("kitItems").textContent =
        "مهره‌ها را انتخاب کنید و از نوار انتخاب، ساخت قالب را بزنید.";
  }
  $("form").elements.search.oninput = list;
  list();
  if (selected.size)
    btn(
      "fields",
      "plus",
      "ساخت قالب",
      () => saveKit([...selected]),
      "ساخت قالب از انتخاب",
    );
  btn(
    "fields",
    "layers",
    "همهٔ اجزا",
    () => saveKit([...s.pieces, ...s.marks].map((a) => a.id)),
    "ذخیرهٔ همهٔ اجزای صحنه",
  );
}
function outline() {
  let old = $("sceneFind")?.value || "",
    focus = document.activeElement === $("sceneFind");
  $("body").innerHTML =
    '<input id="sceneFind" placeholder="جست‌وجو در صحنه…" type="search"><div id="tree"></div>';
  $("sceneFind").value = old;
  const checked = new Set();
  function refreshList() {
    let term = $("sceneFind").value.toLowerCase().trim();
    $("tree").replaceChildren();
    const types = {
      ...layers,
      measure: "خط‌کش",
      note: "متن و یادداشت",
      draw: "طرح‌ها",
      cloud: "مه",
      "cloud-off": "ناحیهٔ آشکار",
      door: "در",
      wall: "دیوار",
    };
    for (let [k, title] of Object.entries(types)) {
      const group = [...s.pieces, ...s.marks].filter(
        (b) =>
          (b.type || b.layer || "character") === k &&
          (!b.hidden || viewGM()) &&
          (!["cloud", "cloud-off", "wall", "door"].includes(k) || viewGM()) &&
          [title, b.name, b.text, b.status, b.shape]
            .join(" ")
            .toLowerCase()
            .includes(term),
      );
      if (!group.length) continue;
      const part = document.createElement("details");
      part.open = true;
      part.innerHTML =
        "<summary>" + title + " · " + group.length + "</summary>";
      $("tree").append(part);
      for (const b of group) {
        const d = document.createElement("div");
        d.className = "row";
        part.append(d);
        if (host) {
          let c = document.createElement("input");
          c.type = "checkbox";
          c.checked = checked.has(b.id);
          c.onchange = () =>
            c.checked ? checked.add(b.id) : checked.delete(b.id);
          d.append(c);
        }
        const text = b.name || b.text || title;
        btn(
          d,
          b.hidden ? "eye-off" : b.lock ? "lock" : symbols[k] || "crosshair",
          text,
          () => {
            ox = innerWidth / 2 - b.x * z;
            oy = innerHeight / 2 - b.y * z;
            selected = new Set(b.type ? [] : [b.id]);
            view();
            context();
            pulse({ x: b.x, y: b.y, color: "#ffc680", name: title });
          },
          text.slice(0, 23),
          "treeLabel",
        );
        if (host) {
          if (!b.type)
            btn(d, b.hidden ? "eye-off" : "eye", "نمایش یا مخفی کردن", () =>
              batch("hidden", [b.id]),
            );
          else if (b.type.startsWith("cloud"))
            btn(d, "sliders-horizontal", "ویرایش مه", () => fogMenu(b));
          else if (b.type === "door")
            btn(d, "door-open", "تغییر در", () =>
              act("toggleDoor", { id: b.id }),
            );
          else if (b.type === "measure")
            btn(d, "pencil", "ویرایش خط‌کش", () => editRuler(b));
          else if (b.type === "note")
            btn(d, "pencil", "ویرایش متن", () => note(b.x, b.y, b));
          else if (b.type === "draw")
            btn(d, "pencil", "ویرایش طرح", () => editMark(b));
          if (["wall", "door"].includes(b.type))
            btn(d, "arrow-up", "ارتفاع مانع", () => barrierMenu(b));
          if (b.type)
            btn(d, "trash-2", "حذف جزء", () => act("erase", { id: b.id }));
        }
      }
    }
  }
  $("sceneFind").oninput = refreshList;
  refreshList();
  if (focus) $("sceneFind").focus();
  if (host)
    btn(
      "body",
      "blocks",
      "ذخیرهٔ موارد تیک‌خورده",
      () =>
        checked.size ? saveKit([...checked]) : toast("موارد را تیک بزنید"),
      "ساخت قالب از موارد تیک‌خورده",
    );
  btn(
    "body",
    "folder-open",
    "دارایی‌ها",
    () => library(tab),
    "مدیریت دارایی‌ها",
  );
}
function fogMenu(m) {
  open("ویرایش ناحیهٔ مه");
  for (let [op, n, l] of [
    ["invert", "flip-horizontal", "تعویض پوشش و آشکارسازی"],
    ["front", "arrow-up", "انتقال به بالا"],
    ["back", "arrow-down", "انتقال به پایین"],
  ])
    btn(
      "fields",
      n,
      l,
      () => {
        dialog.close();
        act("fogEdit", { id: m.id, op });
      },
      l,
    );
  btn(
    "fields",
    "trash-2",
    "حذف",
    () => {
      dialog.close();
      act("erase", { id: m.id });
    },
    "حذف",
    "danger",
  );
}
function fileBatch(files) {
  if (!files.size) return toast("ابتدا فایل‌ها را تیک بزنید");
  open(
    "مدیریت " + files.size + " فایل",
    check("انتقال به پوشه", "move", true) +
      field("پوشهٔ مقصد", "folder") +
      select("دسترسی", "access", "", {
        "": "بدون تغییر",
        share: "اشتراک با همه",
        hide: "خروج از کتابخانهٔ گروه",
      }),
    (a) =>
      act("manageFiles", {
        files: [...files],
        folder: a.move ? a.folder : undefined,
        access: a.access,
      }),
  );
  btn(
    "fields",
    "trash-2",
    "حذف گروهی",
    () =>
      yes(
        "فایل‌های انتخابی از کتابخانه حذف شوند؟ فایل‌های در حال استفاده قابل حذف نیستند.",
        () => act("manageFiles", { files: [...files], remove: true }),
      ),
    "حذف از کتابخانه",
    "danger",
  );
}

function weatherMenu() {
  const w = s.weather || {};
  open(
    "آب‌وهوای صحنه",
    select("وضعیت", "kind", w.kind, {
      clear: "صاف",
      rain: "باران",
      snow: "برف",
      embers: "خاکستر داغ",
    }) +
      row(
        number("تراکم", "density", w.density ?? 48, 0, 100),
        number("سرعت", "speed", w.speed || 5, 1, 10),
      ) +
      row(
        number("باد", "wind", w.wind || 0, -100, 100),
        number("شدت", "opacity", w.opacity || 65, 1, 100),
      ) +
      check("فقط روی نقشهٔ زمینه", "mapOnly", w.mapOnly)+
      select(ht("صدای محیط","Ambience"),"ambience",w.ambience||"auto",{auto:ht("همراه آب‌وهوا","Follow weather"),off:ht("خاموش","Off"),rain:ht("باران","Rain"),snow:ht("باد و برف","Snow and wind")})+
      volumeSlider("weatherLevel",ht("بلندی صدای محیط برای همه","Ambience volume for everyone"),w.ambienceVolume??35),
    (a) => act("weather", a),
  );
}
function updateWeather() {
  const w = s.weather,
    root = $("climate");
  root.hidden =
    !w ||
    w.kind === "clear" ||
    !w.density ||
    localStorage.hideWeather === "yes";
  if (root.hidden) return;
  if (w.mapOnly) {
    root.style.clipPath =
      "inset(" +
      (oy + (s.mapY || 0) * z) +
      "px " +
      (innerWidth - ox - ((s.mapX || 0) + (s.mapW || 1536)) * z) +
      "px " +
      (innerHeight - oy - ((s.mapY || 0) + (s.mapH || 1024)) * z) +
      "px " +
      (ox + (s.mapX || 0) * z) +
      "px)";
  } else root.style.clipPath = "";
  const config=[w.kind,w.density,w.opacity,w.speed,w.wind,innerWidth<700].join("/");
  if(root.dataset.config===config)return;
  root.dataset.config=config;
  root.replaceChildren();
  let rain = w.kind === "rain",
    fire = w.kind === "embers";
  root.style.opacity = w.opacity / 100;
  for (let i = 0; i < w.density * (innerWidth<700?1.5:3); i++) {
    const particle = document.createElement("b"),
      size = 1.4 + Math.random() * 3.4,
      secs = ((rain ? 6 : 28) * (1 + Math.random())) / w.speed;
    let x = Math.random() * 200 - 50,
      offset = w.wind * 0.65;
    particle.style.cssText =
      "left:" +
      x +
      "%;opacity:" +
      (Math.random() * 0.6 + 0.4) +
      ";width:" +
      (rain ? 1.3 : size) +
      "px;height:" +
      (rain ? size * 6 : size) +
      "px;background:" +
      (rain ? "#c1e1ff" : fire ? "#ff9b4e" : "#fff") +
      ";animation-duration:" +
      secs +
      "s;animation-delay:-" +
      Math.random() * secs +
      "s;--dx:" +
      offset +
      "vh;--tilt:" +
      -Math.atan(offset / 110) +
      "rad;animation-direction:" +
      (fire ? "reverse" : "normal");
    root.append(particle);
  }
}
// Derive face planes from convex vertices. The server's chosen roll faces the viewer.
const polyCache = new Map();
function dieGeometry(n) {
  if (polyCache.has(n)) return polyCache.get(n);
  const v = [],
    g = (1 + Math.sqrt(5)) / 2,
    sub = (a, b) => a.map((x, i) => x - b[i]),
    cross = ([x, y, z], [u, v, w]) => [
      y * w - z * v,
      z * u - x * w,
      x * v - y * u,
    ],
    dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0),
    norm = (a) => a.map((x) => x / Math.hypot(...a));
  if (n === 4 || n === 6 || n === 12)
    for (let i of [-1, 1])
      for (let j of [-1, 1])
        for (let k of [-1, 1]) if (n !== 4 || i * j * k > 0) v.push([i, j, k]);
  if (n === 20 || n === 12 || n === 8)
    for (let i of [-1, 1])
      for (let j of n === 8 ? [0] : [-1, 1]) {
        let a = n === 12 ? i / g : i,
          b = j * g;
        v.push([0, a, b], [b, 0, a], [a, b, 0]);
      }
  if (n === 10) {
    const h = (1 - Math.cos(Math.PI / 5)) / (1 + Math.cos(Math.PI / 5));
    v.push([0, 0, 1], [0, 0, -1]);
    for (let i = 0; i < 10; i++)
      v.push([
        Math.cos((i * Math.PI) / 5),
        Math.sin((i * Math.PI) / 5),
        i % 2 ? h : -h,
      ]);
  }
  const faces = new Map(),
    eps = 1e-5,
    scale = 56 / Math.max(...v.map((a) => Math.hypot(...a)));
  for (let i = 0; i < v.length; i++)
    for (let j = i + 1; j < v.length; j++)
      for (let k = j + 1; k < v.length; k++) {
        let normal = norm(cross(sub(v[j], v[i]), sub(v[k], v[i]))),
          h = dot(normal, v[i]);
        if (h < 0) {
          normal = normal.map((x) => -x);
          h = -h;
        }
        if (!Number.isFinite(h) || v.some((p) => dot(normal, p) > h + eps))
          continue;
        let ids = v
          .map((_, i) => i)
          .filter((i) => Math.abs(dot(v[i], normal) - h) < eps);
        if (faces.has(ids.join())) continue;
        let center = normal.map(
            (_, i) => ids.reduce((s, k) => s + v[k][i], 0) / ids.length,
          ),
          up = norm(sub(center, v[ids[0]])),
          side = cross(up, normal);
        let points = ids
          .map((i) => [
            dot(sub(v[i], center), side) * scale,
            dot(sub(v[i], center), up) * scale,
          ])
          .sort(([x, y], [a, b]) => Math.atan2(y, x) - Math.atan2(b, a));
        let pos = center.map((x) => x * scale),
          matrix = [...side, 0, ...up, 0, ...normal, 0, ...pos, 1];
        let inverse = [0, 1, 2]
          .flatMap((i) => [side[i], up[i], normal[i], 0])
          .concat([0, 0, 0, 1]);
        faces.set(ids.join(), {
          matrix,
          inverse,
          path: points
            .map(([x, y]) => 60 + x * 1.012 + "px " + (60 + y * 1.012) + "px")
            .join(","),
        });
      }
  const arr = [...faces.values()];
  polyCache.set(n, arr);
  return arr;
}
function simulateDice(root) {
  if (matchMedia("(prefers-reduced-motion:reduce)").matches) return;
  const nodes = [...root.querySelectorAll(".die")],
    bodies = nodes.map((node, i) => {
      node.style.animation = "none";
      node.firstChild.style.animation = "none";
      return {
        node,
        x: i * 132 + (Math.random() - 0.5) * 125,
        y: -90 - Math.random() * 90,
        vx: (Math.random() - 0.5) * 350,
        vy: 60,
        spin: (Math.random() + 1) * 460,
        steps: [],
      };
    });
  const dt = 1 / 100;
  for (let frame = 0; frame <= 145; frame++) {
    for (let [i, b] of bodies.entries()) {
      b.vy += 1750 * dt;
      b.vx += (i * 132 - b.x) * 16 * dt;
      b.vx *= 0.963;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.y > 15) {
        b.y = 15;
        b.vy = -Math.abs(b.vy) * 0.54;
      }
      for (const a of bodies.slice(i + 1)) {
        const x = a.x - b.x,
          y = a.y - b.y,
          d = Math.hypot(x, y) || 1;
        if (d >= 105) continue;
        const nx = x / d,
          ny = y / d,
          correction = (105 - d) / 2;
        a.x += nx * correction;
        a.y += ny * correction;
        b.x -= nx * correction;
        b.y -= ny * correction;
        const impulse = Math.max(
          0,
          0.8 * ((b.vx - a.vx) * nx + (b.vy - a.vy) * ny),
        );
        a.vx += impulse * nx;
        a.vy += impulse * ny;
        b.vx -= impulse * nx;
        b.vy -= impulse * ny;
      }
      const t = frame / 145,
        damp = Math.min(1, (1 - t) * 4),
        deg = (1 - t) ** 2 * b.spin;
      b.steps.push({
        transform:
          "translate3d(" +
          (b.x - i * 132) * damp +
          "px," +
          (b.y - 15) * damp +
          "px,0) rotateX(" +
          (deg - 17) +
          "deg) rotateY(" +
          (19 - deg * 0.87) +
          "deg)",
      });
    }
  }
  for (let b of bodies)
    b.node.animate(b.steps, { duration: 1450, fill: "both" });
}
function rollView(dice) {
  if (!dice || localStorage.flatDice === "yes") return;
  const root = $("toss");
  root.replaceChildren();
  for (const { value, sides } of (dice.groups || [dice])
    .flatMap((g) => g.values.map((value) => ({ value, sides: g.sides })))
    .slice(0, innerWidth < 640 ? 2 : 5)) {
    let diceList =
      sides === 100
        ? [
            [10, Math.floor((value % 100) / 10) || 10, true],
            [10, value % 10 || 10, true],
          ]
        : [[sides, value, false]];
    for (const [n, score, zero] of diceList) {
      if (![4, 6, 8, 10, 12, 20].includes(n)) continue;
      const die = document.createElement("div"),
        spin = document.createElement("div"),
        mesh = document.createElement("div"),
        faces = dieGeometry(n);
      if (faces.length !== n || !faces[score - 1]) continue;
      die.className = "die";
      spin.className = "spinner";
      mesh.className = "solid";
      mesh.dataset.sides = n;
      mesh.dataset.score = score;
      mesh.style.transform =
        "matrix3d(" + faces[score - 1].inverse.join(",") + ")";
      for (let [idx, f] of faces.entries()) {
        let side = document.createElement("span");
        side.style.transform = "matrix3d(" + f.matrix.join(",") + ")";
        side.style.clipPath = "polygon(" + f.path + ")";
        side.style.color = dice.color;
        side.style.fontSize = (n >= 12 ? 21 : 26) + "px";
        side.textContent = zero ? (idx + 1) % 10 : idx + 1;
        if (idx + 1 === score) side.className = "winner";
        mesh.append(side);
      }
      spin.append(mesh);
      die.append(spin);
      root.append(die);
    }
  }
  if (root.children.length) {
    const b = document.createElement("b");
    b.textContent = "= " + dice.total;
    root.append(b);
  }
  simulateDice(root);
  clearTimeout(root.timer);
  root.timer = setTimeout(() => root.replaceChildren(), 3000);
}
function visibleLight(p, lights, walls) {
  if (!p.secondary) return true;
  return lights.some((o) => {
    if (o.secondary) return false;
    let dx = p.x - o.x,
      dy = p.y - o.y;
    if (Math.hypot(dx, dy) > o.light * grid()) return false;
    if (
      o.arc &&
      o.arc < 360 &&
      Math.cos(
        Math.atan2(dy, dx) -
          (((o.facing || 0) + (o.angle || 0)) * Math.PI) / 180,
      ) < Math.cos((o.arc * Math.PI) / 360)
    )
      return false;
    return !walls.some((w) => {
      let [x, y] = w.points.at(-1),
        u = x - w.x,
        v = y - w.y,
        k = dx * v - dy * u;
      if (Math.abs(k) < 1e-8) return false;
      let a = w.x - o.x,
        b = w.y - o.y,
        t = (a * v - b * u) / k,
        r = (a * dy - b * dx) / k;
      const h = (o.height || 0) + t * ((p.height || 0) - (o.height || 0));
      return (
        t > 0 &&
        t < 1 &&
        r >= 0 &&
        r <= 1 &&
        (w.top == null || h <= w.top) &&
        (w.bottom == null || h >= w.bottom)
      );
    });
  });
}
function editRuler(m) {
  const [x, y] = m.points[0];
  open(
    "ویرایش خط‌کش",
    row(
      number("X۱", "x", m.x, -1e10, 1e10),
      number("Y۱", "y", m.y, -1e10, 1e10),
    ) +
      row(
        number("X۲", "a", x, -1e10, 1e10),
        number("Y۲", "b", y, -1e10, 1e10),
      ) +
      field("رنگ", "color", m.color, "color"),
    (v) =>
      act("measure", { ...v, replace: m.id, points: [[v.a, v.b]], width: 4 }),
  );
  btn(
    "fields",
    "trash-2",
    "حذف",
    () => {
      dialog.close();
      act("erase", { id: m.id });
    },
    "حذف خط‌کش",
    "danger",
  );
}
function visionWalls() {
  let walls = s.marks.filter(
    (m) => m.type === "wall" || (m.type === "door" && !m.open),
  );
  if (!s.useFogWalls) return walls;
  for (let m of s.marks.filter(
    (m) =>
      m.type === "cloud" &&
      m.text !== "full" &&
      m.points.length &&
      m.shape !== "region",
  )) {
    let [a, b] = m.points.at(-1),
      ps = [[m.x, m.y], ...m.points];
    if (m.shape === "rect")
      ps = [
        [m.x, m.y],
        [a, m.y],
        [a, b],
        [m.x, b],
        [m.x, m.y],
      ];
    else if (m.shape === "circle") {
      let r = Math.hypot(a - m.x, b - m.y);
      ps = Array.from({ length: 25 }, (_, i) => [
        m.x + r * Math.cos((i * Math.PI) / 12),
        m.y + r * Math.sin((i * Math.PI) / 12),
      ]);
    } else if (m.shape === "polygon") ps.push(ps[0]);
    for (let i = 1; i < ps.length && walls.length < 550; i++)
      walls.push({ x: ps[i - 1][0], y: ps[i - 1][1], points: [ps[i]] });
  }
  return walls;
}

function scanWalls() {
  const img = $("terrain").firstChild;
  if (!img?.naturalWidth) return toast("نقشهٔ ثابت انتخاب کنید");
  const w = s.mapW || 1536,
    h = s.mapH || 1024,
    unit = Math.max(w, h) / 480,
    W = Math.ceil(w / unit),
    H = Math.ceil(h / unit);
  let tmp = document.createElement("canvas");
  tmp.width = W;
  tmp.height = H;
  let c = tmp.getContext("2d", { willReadFrequently: true });
  c.drawImage(img, 0, 0, W, H);
  let pixels = c.getImageData(0, 0, W, H).data;
  open(
    "بررسی خطوط مستقیم نقشه",
    "<small>خطوط افقی و عمودی با کنتراست زیاد را پیشنهاد می‌کند. خطوط بنفش را پیش از ثبت بررسی کنید.</small>" +
      row(
        number("آستانهٔ روشنایی", "threshold", 54, 0, 255),
        number("حداقل طول در خانه", "length", 2, 0.25, 100),
      ) +
      check("تشخیص دیوار روشن", "bright", false) +
      check("جایگزینی خطوط خودکار قبلی", "replace", true) +
      '<p id="found"></p>',
    (a) => {
      if (forecast?.length)
        act("walls", { lines: forecast, replace: a.replace });
      forecast = null;
      paint();
    },
    "ثبت دیوارها",
  );
  dialog.classList.add("scanPane");
  dialog.addEventListener(
    "close",
    () => {
      forecast = null;
      dialog.classList.remove("scanPane");
      paint();
    },
    { once: true },
  );
  function detect() {
    let f = $("form").elements,
      level = +f.threshold.value,
      limit = Math.max(4, (+f.namedItem("length").value * grid()) / unit),
      bright = f.bright.checked;
    let mask = new Uint8Array(W * H);
    for (let i = 0; i < mask.length; i++) {
      let k = 4 * i,
        l = (pixels[k] * 3 + pixels[k + 1] * 6 + pixels[k + 2]) / 10;
      mask[i] = pixels[k + 3] > 120 && (bright ? l > level : l < level) ? 1 : 0;
    }
    let list = [];
    for (let vert of [false, true]) {
      let A = vert ? H : W,
        B = vert ? W : H,
        cell = (i, j) => mask[vert ? i * W + j : j * W + i];
      for (let j = 2; j < B - 2; j++)
        for (let i = 1; i < A - 1; i++) {
          if (!cell(i, j) || (cell(i, j - 2) && cell(i, j + 2))) continue;
          let start = i;
          while (i < A - 1 && cell(i, j)) i++;
          let contrast = 0,
            edgeSum = 0;
          for (let k = start; k < i; k++) {
            const sample = (a, b) => {
              let index = 4 * (vert ? a * W + b : b * W + a);
              return (
                (pixels[index] + pixels[index + 1] * 2 + pixels[index + 2]) / 4
              );
            };
            const edge = Math.max(
              Math.abs(sample(k, j - 2) - sample(k, j)),
              Math.abs(sample(k, j + 2) - sample(k, j)),
            );
            if (edge > 40) contrast++;
            edgeSum += edge;
          }
          if (contrast < (i - start) * 0.74 || edgeSum / (i - start) < 56)
            continue;
          if (i - start < limit) continue;
          let last = list.find(
            (b) =>
              b.vert === vert &&
              j - b.end < 5 &&
              Math.abs(b.a - start) < 6 &&
              Math.abs(b.b - i) < 6,
          );
          if (last) last.end = j;
          else list.push({ vert, a: start, b: i, start: j, end: j });
        }
    }
    forecast = list
      .sort((a, b) => b.b - b.a - (a.b - a.a))
      .slice(0, 180)
      .map((v) => {
        let j = (v.start + v.end + 1) / 2;
        return (v.vert ? [j, v.a, j, v.b] : [v.a, j, v.b, j]).map(
          (x, i) => x * unit + (i % 2 ? s.mapY || 0 : s.mapX || 0),
        );
      });
    $("found").textContent = tr(forecast.length + " خط پیشنهادی");
    $("fields").querySelector(".main").disabled = !forecast.length;
    paint();
  }
  for (let f of $("form").elements) f.oninput = detect;
  detect();
}

// Free local reference and table tools
function guide(tab = "table") {
  const guideUrl =
    "/Guide.html?tab=" +
    encodeURIComponent(tab) +
    "&lang=" +
    encodeURIComponent(lang) +
    (host ? "&manager=1" : "") +
    (info.book ? "&source=1" : "");
  open(
    tr("راهنمای بازی"),
    '<iframe title="' +
      esc(tr("راهنمای بازی")) +
      '" id="guideFrame" src="' +
      guideUrl +
      '"></iframe>',
    null,
    "",
    true,
  );
  const ha = $("headingActions");
  if (ha)
    btn(
      ha,
      "expand",
      lang === "en" ? "Open in new tab" : "باز کردن در تب جدید",
      () => window.open(guideUrl, "_blank", "noopener"),
      lang === "en" ? "New Tab" : "تب جدید",
      "secondary",
    );
}
window.addEventListener("message", (e) => {
  if (
    e.origin !== location.origin ||
    !$("guideFrame") ||
    e.source !== $("guideFrame").contentWindow ||
    !e.data?.dejGuide
  )
    return;
  const { type, value: v } = e.data;
  if (type === "page" && info.book && Number.isInteger(v))
    return window.open("/book" + q + "#page=" + v, "_blank", "noopener");
  dialog.close();
  if (type === "open") {
    if (v === "grid")
      return host ? setup() : toast("تنظیم شبکه با گرداننده است");
    if (Object.hasOwn(panels, v)) {
      if (panel === v) show("");
      openPanel(v);
    }
  }
  if (type === "roll") act("roll", { formula: v });
  if (type === "monster" && host) {
    let [x, y] = snap(...at());
    act("piece", {
      x,
      y,
      name: v.title,
      icon: "skull",
      color: "#ff847c",
      layer: "character",
      size: grid() / 64,
      hp: v.hp,
      max: v.hp,
      init: Math.floor((v.attrs[1] - 10) / 2) + 10,
      dnd: { scores: v.attrs, ac: v.ac },
      sheet: v.meta + "\n" + v.stats + "\n" + v.body,
    });
  }
  if (type === "condition") {
    let p = s.pieces.find((b) => selected.has(b.id));
    if (!p || !canEdit(p, "stats"))
      return toast("ابتدا مهره‌ای با مجوز ویرایش انتخاب کنید");
    act("stats", { id: p.id, hp: p.hp, status: v, sheet: p.sheet });
  }
});
const ABILITY_KEYS = ["str", "dex", "con", "int", "wis", "cha"];
const SKILL_KEYS = [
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
const abilities = ["قدرت", "چابکی", "بنیه", "هوش", "خرد", "کاریزما"],
  skillNames = [
    "ورزش",
    "آکروباتیک",
    "تردستی",
    "مخفی‌کاری",
    "جادوشناسی",
    "تاریخ",
    "تحقیق",
    "طبیعت",
    "دین",
    "حیوانات",
    "بینش",
    "پزشکی",
    "ادراک",
    "بقا",
    "فریب",
    "ارعاب",
    "اجرا",
    "متقاعدسازی",
  ],
  skillStat = [0, 1, 1, 1, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 5, 5, 5, 5];
const plus = (n) => {
  const num = Number(n);
  if (!Number.isFinite(num)) return "+0";
  return num >= 0 ? "+" + num : String(num);
};
const abilLabel = (i) => {
  const term = TERMS.abilities[i];
  return term ? (lang === "en" ? term.code + " (" + term.en + ")" : term.fa) : abilities[i];
};
const skillLabel = (i) => {
  const term = TERMS.skills[i];
  return term ? (lang === "en" ? term.en : term.fa) : skillNames[i];
};
const fmtProfText = (val) =>
  Array.isArray(val) ? val.join(", ") : String(val || "");
const parseCsvText = (val) =>
  String(val || "")
    .split(/[,،;\n]+/)
    .map((v) => v.trim())
    .filter(Boolean);
const fmtAppearance = (ap) => {
  if (!ap) return "";
  if (typeof ap === "string") return ap;
  const parts = [];
  if (ap.age) parts.push("Age: " + ap.age);
  if (ap.height) parts.push("Height: " + ap.height);
  if (ap.weight) parts.push("Weight: " + ap.weight);
  if (ap.eyes) parts.push("Eyes: " + ap.eyes);
  if (ap.skin) parts.push("Skin: " + ap.skin);
  if (ap.hair) parts.push("Hair: " + ap.hair);
  if (ap.description) parts.push(ap.description);
  return parts.join(" | ");
};
function charSheet(p,saveDraft=null) {
  if(p.restricted) return piece(p);
  const d = p.dnd || {},
    editable = !!saveDraft || canEdit(p, "stats");
  const scores = Array.isArray(d.scores) && d.scores.length >= 6 ? d.scores : [10, 10, 10, 10, 10, 10];
  const castDefault = Math.max(0, Math.min(5, Number(d.casting ?? 3) || 0));
  const cur = d.currency || {};
  const ds = d.deathSaves || {};
  const profs = d.proficiencies || {};
  const attacks = Array.isArray(d.attacks) ? d.attacks.map((a) => ({ ...a })) : [];
  const cantripsText = Array.isArray(d.cantrips) ? d.cantrips.join("\n") : String(d.cantrips || "");

  const stats = abilities
    .map(
      (_, i) =>
        '<div class="abilityEditCard">' +
        numOpt(abilLabel(i), "a" + i, scores[i] ?? 10, 1, 30) +
        check("sheet.savesProf", "s" + i, d.saves?.[i]) +
        '<div class="row"><button class="on" type="button" data-ability="' +
        i +
        '"></button><button type="button" data-save="' +
        i +
        '"></button></div></div>',
    )
    .join("");
  const skills = skillNames
    .map((_, i) =>
      row(
        select(skillLabel(i), "skill" + i, d.skills?.[i] || 0, {
          0: "عادی",
          1: "ماهر",
          2: "تخصص",
        }),
        '<button type="button" data-skill="' + i + '"></button>',
      ),
    )
    .join("");
  const slots = Array.from({ length: 9 }, (_, i) =>
    numOpt(
      (lang === "en" ? "Level " : "لول ") + (i + 1),
      "slot" + i,
      d.slots?.[i] ?? 0,
      0,
      99,
    ),
  ).join("");

  const identityExtra =
    row(
      field("import.fieldSubclass", "subclass", d.subclass || ""),
      field("sheet.background", "background", d.background || ""),
      field("sheet.alignment", "alignment", d.alignment || ""),
      field("import.fieldPlayer", "playerName", d.playerName || ""),
    ) +
    row(
      numOpt("sheet.tempHp", "tempHp", d.tempHp ?? 0, 0, 9999),
      field("sheet.hitDice", "hitDice", d.hitDice || ""),
      numOpt(lang === "en" ? "Death Saves (OK)" : "تاس مرگ (موفق)", "dsOk", ds.successes ?? 0, 0, 3),
      numOpt(lang === "en" ? "Death Saves (Fail)" : "تاس مرگ (شکست)", "dsFail", ds.failures ?? 0, 0, 3),
    );

  const hasExtra =
    d.features ||
    d.personalityTraits ||
    d.ideals ||
    d.bonds ||
    d.flaws ||
    d.appearance ||
    d.backstory ||
    d.allies ||
    d.treasure ||
    attacks.length ||
    Object.values(cur).some((v) => Number(v) > 0) ||
    Object.values(profs).some((v) => fmtProfText(v));

  let draftFile = p.file || "";
  let draftRatio = p.ratio || 1;
  open(
    tr("sheet.title", { name: p.name }),
    '<div id="sheetPortraitSlot"></div>' +
      row(
        field("sheet.nameLabel", "name", p.name || "", "text", 'maxlength="70"'),
        field("sheet.class", "job", d.job || ""),
        field("sheet.race", "race", d.race || ""),
        numOpt("sheet.level", "level", Math.max(1, d.level || 1), 1, 20),
      ) +
      row(
        numOpt("sheet.hp", "hp", p.hp ?? 0, 0, 99999),
        numOpt("sheet.maxHp", "max", Math.max(1, p.max || 1), 1, 99999),
        numOpt("sheet.ac", "ac", d.ac ?? 10, 0, 99),
        numOpt("sheet.speed", "speed", d.speed ?? 30, 0, 999),
      ) +
      row(
        numOpt("sheet.initLabel", "init", p.init ?? d.initiative ?? 0, -20, 50),
        numOpt("sheet.xp", "xp", d.xp || 0, 0, 1e8),
      ) +
      '<div id="derived" class="accent"></div>' +
      row(
        select("sheet.rollMode", "mode", "", {
          "": "sheet.normal",
          high: "sheet.advantage",
          low: "sheet.disadvantage",
        }),
        select(
          "sheet.spellAbility",
          "casting",
          castDefault,
          Object.fromEntries(abilities.map((_, i) => [String(i), abilLabel(i)])),
        ),
      ) +
      '<div class="abilityGrid">' +
      stats +
      '</div><div id="sheetLog"></div>' +
      '<details class="sheetDetails"><summary>' +
      esc(tr("sheet.skillsTitle")) +
      '</summary><div class="skillGrid">' +
      skills +
      "</div></details>" +
      '<details class="sheetDetails"' +
      (attacks.length || editable ? " open" : "") +
      "><summary>" +
      esc(tr("sheet.attacksTitle")) +
      '</summary><div id="sheetAttacks"></div>' +
      (editable
        ? '<button type="button" id="addSheetAttack" class="secondary" style="margin-top:6px">' +
          icon("plus") +
          esc(tr("import.addAttack")) +
          "</button>"
        : "") +
      "</details>" +
      '<details class="sheetDetails"><summary>' +
      esc(tr("sheet.spellsTitle")) +
      '</summary><div class="abilityGrid">' +
      slots +
      "</div>" +
      area("import.fieldSpells", "spells", d.spells || "") +
      area(lang === "en" ? "Cantrips" : "جادوهای ساده (Cantrips)", "cantrips", cantripsText) +
      "</details>" +
      '<details class="sheetDetails"><summary>' +
      esc(tr("sheet.equipmentTitle")) +
      "</summary>" +
      '<div class="currencyGrid">' +
      numOpt("CP", "cp", cur.cp ?? 0, 0, 1e7) +
      numOpt("SP", "sp", cur.sp ?? 0, 0, 1e7) +
      numOpt("EP", "ep", cur.ep ?? 0, 0, 1e7) +
      numOpt("GP", "gp", cur.gp ?? 0, 0, 1e7) +
      numOpt("PP", "pp", cur.pp ?? 0, 0, 1e7) +
      "</div>" +
      area("sheet.itemsLabel", "items", d.items || "") +
      "</details>" +
      '<details class="sheetDetails"' +
      (hasExtra ? " open" : "") +
      "><summary>" +
      esc(tr("sheet.featuresTitle")) +
      " & " +
      esc(tr("sheet.traitsTitle")) +
      "</summary>" +
      identityExtra +
      row(
        field("import.fieldArmor", "profArmor", fmtProfText(profs.armor)),
        field("import.fieldWeapons", "profWeapons", fmtProfText(profs.weapons)),
      ) +
      row(
        field("import.fieldTools", "profTools", fmtProfText(profs.tools)),
        field("import.fieldLanguages", "profLanguages", fmtProfText(profs.languages)),
      ) +
      area("import.fieldFeatures", "features", d.features || "") +
      row(
        area("import.fieldPersonality", "personalityTraits", d.personalityTraits || ""),
        area("import.fieldIdeals", "ideals", d.ideals || ""),
      ) +
      row(
        area("import.fieldBonds", "bonds", d.bonds || ""),
        area("import.fieldFlaws", "flaws", d.flaws || ""),
      ) +
      area("import.fieldAppearance", "appearance", fmtAppearance(d.appearance)) +
      area("import.fieldBackstory", "backstory", d.backstory || "") +
      row(
        area("import.fieldAllies", "allies", d.allies || ""),
        area("import.fieldTreasure", "treasure", d.treasure || ""),
      ) +
      "</details>",
    editable
      ? (a) =>
          (saveDraft || (data=>act("character",data)))({
            ...a,
            id: p.id,
            name: String(a.name || p.name || "").trim() || p.name,
            file: draftFile,
            ratio: draftRatio,
            init: Number(a.init) || 0,
            level: Math.max(1, +a.level || 1),
            scores: abilities.map((_, i) => +a["a" + i] || 10),
            saves: abilities.map((_, i) => !!a["s" + i]),
            skills: skillNames.map((_, i) => +a["skill" + i] || 0),
            slots: Array.from({ length: 9 }, (_, i) => +a["slot" + i] || 0),
            attacks: attacks.filter((v) => String(v.name || "").trim()),
            cantrips: String(a.cantrips || "")
              .split("\n")
              .map((v) => v.trim())
              .filter(Boolean),
            currency: {
              cp: +a.cp || 0,
              sp: +a.sp || 0,
              ep: +a.ep || 0,
              gp: +a.gp || 0,
              pp: +a.pp || 0,
            },
            deathSaves: {
              successes: Math.max(0, Math.min(3, +a.dsOk || 0)),
              failures: Math.max(0, Math.min(3, +a.dsFail || 0)),
            },
            proficiencies: {
              armor: parseCsvText(a.profArmor),
              weapons: parseCsvText(a.profWeapons),
              tools: parseCsvText(a.profTools),
              languages: parseCsvText(a.profLanguages),
            },
          })
      : null,
    tr("sheet.saveSheet"),
    true,
  );
  if(!saveDraft)mountImagePicker($("sheetPortraitSlot"), {
    file: draftFile,
    ratio: draftRatio,
    fallbackFile:playerPortrait(p),
    icon: p.icon || "shield",
    color: p.color || color,
    layer: p.layer || "character",
    purpose: "portrait",
    editable: editable && canEdit(p,"change"),
    hint: tr("media.tokenPhotoHint"),
    onChange: ({ file, ratio }) => {
      draftFile = file;
      draftRatio = ratio;
    },
  });
  const ha = $("headingActions");
  if(!saveDraft&&!canEdit(p,"change")) $("fields").querySelector('[name="name"]')?.setAttribute("readonly","");
  const canSelfReimport = !!r?.perms?.reimport &&
    !!r?.perms?.importSheet &&
    !r?.perms?.deny_character_stats &&
    p.owner === r.pid &&
    !p.lock &&
    (!p.layer || p.layer === "character");
  if (!saveDraft && ha && (host || editable || r?.perms?.create || canSelfReimport))
    btn(
      ha,
      "file-up",
      tr("import.btn"),
      () => openSheetImporter(p),
      lang === "en" ? "Re-import" : "ایمپورت مجدد",
      "secondary importBtn",
    );
  const f = $("form").elements;
  const drawSheetAttacks = () => {
    const root = $("sheetAttacks");
    if (!root) return;
    root.replaceChildren();
    if (!attacks.length && !editable) {
      root.innerHTML =
        '<small class="dim">' +
        esc(tr("حمله‌ای ثبت نشده.")) +
        "</small>";
      return;
    }
    attacks.forEach((atk, i) => {
      const div = document.createElement("div");
      div.className = "attackRow";
      if (editable) {
        div.innerHTML =
          '<input data-k="name" placeholder="' +
          esc(tr("import.fieldAttackName")) +
          '" value="' +
          esc(atk.name || "") +
          '">' +
          '<input dir="ltr" data-k="atkBonus" placeholder="+5" value="' +
          esc(atk.atkBonus || "") +
          '">' +
          '<input dir="ltr" data-k="damage" placeholder="1d8+3" value="' +
          esc(atk.damage || "") +
          '">' +
          '<input data-k="type" placeholder="' +
          esc(tr("import.fieldAttackType")) +
          '" value="' +
          esc(atk.type || "") +
          '">';
        for (const inp of div.querySelectorAll("input"))
          inp.oninput = () => (attacks[i][inp.dataset.k] = inp.value);
      } else {
        div.innerHTML =
          "<b>" +
          esc(atk.name || "-") +
          '</b><small dir="ltr">' +
          esc(atk.atkBonus || "") +
          '</small><small dir="ltr">' +
          esc([atk.damage, atk.type].filter(Boolean).join(" ")) +
          "</small>";
      }
      const actWrap = document.createElement("div");
      actWrap.className = "wrap";
      const bonusStr = String(atk.atkBonus || "").trim();
      const bonusM = /^[+-]?\d+$/.exec(bonusStr);
      if (bonusM && !saveDraft) {
        const bNum = Number(bonusM[0]);
        btn(
          actWrap,
          "dices",
          tr("sheet.rollAttack"),
          () => act("roll", { formula: "1d20" + plus(bNum), mode: f.mode?.value || "" }),
          tr("sheet.rollAttack") + " " + plus(bNum),
          "on",
        );
      }
      const dmgM = /\b(\d*d\d+(?:\s*[+-]\s*\d+)?)\b/i.exec(String(atk.damage || ""));
      if (dmgM && !saveDraft) {
        btn(
          actWrap,
          "swords",
          tr("sheet.rollDamage"),
          () => act("roll", { formula: dmgM[1].replace(/\s+/g, ""), mode: "" }),
          tr("sheet.rollDamage"),
        );
      }
      if (editable) {
        btn(actWrap, "trash-2", tr("common.delete"), () => {
          attacks.splice(i, 1);
          drawSheetAttacks();
        });
      }
      div.append(actWrap);
      root.append(div);
    });
  };
  drawSheetAttacks();
  if ($("addSheetAttack"))
    $("addSheetAttack").onclick = () => {
      attacks.push({ name: "", atkBonus: "+0", damage: "1d6", type: "", notes: "" });
      drawSheetAttacks();
    };
  if (!editable) {
    $("fields").insertAdjacentHTML(
      "afterbegin",
      '<div class="dialogBanner warn">' +
        esc(
          lang === "en"
            ? "Read-only: this character is locked or owned by another player / the DM."
            : "فقط خواندنی: این کاراکتر قفل است یا متعلق به بازیکن دیگری / DM است.",
        ) +
        "</div>",
    );
    for (let input of $("fields").querySelectorAll("input,select,textarea"))
      if (input.name !== "mode") input.disabled = true;
  }
  function recalc() {
    const lvl = Math.max(1, Math.min(20, Number(f.level.value) || 1));
    const prof = 2 + Math.floor((lvl - 1) / 4);
    const mod = abilities.map((_, i) =>
      Math.floor(((Number(f["a" + i].value) || 10) - 10) / 2),
    );
    const castIdx = Math.max(0, Math.min(5, Number(f.casting.value) || 0));
    const magic = (mod[castIdx] ?? 0) + prof;
    const percLevel = Number(f.skill12?.value) || 0;
    $("derived").textContent = tr("sheet.summaryDerived", {
      prof: plus(prof),
      init: plus(mod[1]),
      pp: 10 + mod[4] + prof * percLevel,
      dc: 8 + magic,
      atk: plus(magic),
    });
    function bind(k, i, n, prefix) {
      let b = $("fields").querySelector("[data-" + k + '="' + i + '"]');
      if (!b) return;
      b.textContent = prefix + " " + plus(n);
      if(saveDraft){b.disabled=true;return}
      b.onclick = () =>
        act("roll", { formula: "1d20" + plus(n), mode: f.mode.value });
    }
    mod.forEach((n, i) => {
      bind("ability", i, n, tr("sheet.rollAbility"));
      bind("save", i, n + (f["s" + i].checked ? prof : 0), tr("sheet.rollSave"));
    });
    skillStat.forEach((j, i) =>
      bind(
        "skill",
        i,
        mod[j] + prof * (Number(f["skill" + i].value) || 0),
        tr("sheet.rollSkill"),
      ),
    );
  }
  $("fields").sheetListener=recalc;
  $("fields").addEventListener("input", recalc);
  dialog.addEventListener(
    "close",
    () => $("fields").removeEventListener("input", recalc),
    { once: true },
  );
  recalc();
}

// Character Sheet Importer Modal (wired to /api/import-sheet/*)
function blankCharacter() {
  return {
    name: "",
    playerName: user || "",
    race: "",
    className: "",
    level: 1,
    subclass: "",
    background: "",
    alignment: "",
    xp: 0,
    inspiration: false,
    proficiencyBonus: 2,
    ac: 10,
    initiative: 0,
    speed: 30,
    hp: { current: 10, max: 10, temp: 0 },
    hitDice: "",
    deathSaves: { successes: 0, failures: 0 },
    passivePerception: 10,
    abilities: { str: 10, dex: 10, con: 10, int: 10, wis: 10, cha: 10 },
    savingThrows: Object.fromEntries(
      ABILITY_KEYS.map((k) => [k, { value: 0, proficient: false, expertise: false }]),
    ),
    skills: Object.fromEntries(
      SKILL_KEYS.map((k, i) => [
        k,
        { value: 0, proficient: false, expertise: false, ability: ABILITY_KEYS[skillStat[i]] },
      ]),
    ),
    attacks: [],
    proficiencies: { armor: [], weapons: [], tools: [], languages: [] },
    equipment: [],
    currency: { cp: 0, sp: 0, ep: 0, gp: 0, pp: 0 },
    features: [],
    personalityTraits: "",
    ideals: "",
    bonds: "",
    flaws: "",
    appearance: { age: "", height: "", weight: "", eyes: "", skin: "", hair: "", description: "" },
    backstory: "",
    allies: "",
    treasure: "",
    spellcasting: {
      className: "",
      ability: "int",
      saveDC: 0,
      attackBonus: 0,
      slots: [0, 0, 0, 0, 0, 0, 0, 0, 0],
      cantrips: [],
      spells: [],
    },
    notes: "",
  };
}
const readFileAsBase64 = (file) =>
  new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => {
      const s = String(fr.result || "");
      const idx = s.indexOf(",");
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    fr.onerror = () => reject(fr.error || Error("File read failed"));
    fr.readAsDataURL(file);
  });

async function openSheetImporter(targetPiece = null) {
  if (!r || !s) {
    profile(true);
    return;
  }
  const state = {
    mode: "auto",
    file: null,
    pasteText: "",
    pasteOpen: false,
    statusMsg: tr("import.statusIdle"),
    statusKind: "",
    caps: null,
    parseResult: null,
    character: null,
    tokenColor: targetPiece?.color || color || "#69dfce",
    tokenIcon: targetPiece?.icon || "shield",
    tokenFile: targetPiece?.file || "",
    tokenRatio: targetPiece?.ratio || 1,
    targetId: targetPiece?.id || "",
    rawPreview: "",
    busy: false,
  };

  const pieceToCharacter = (pc) => {
    const base = blankCharacter();
    if (!pc) return base;
    const d = pc.dnd || {};
    const sc = Array.isArray(d.scores) && d.scores.length >= 6 ? d.scores : [10, 10, 10, 10, 10, 10];
    base.name = pc.name || "";
    base.playerName = d.playerName || user || "";
    base.race = d.race || "";
    base.className = d.job || "";
    base.subclass = d.subclass || "";
    base.level = Math.max(1, d.level || 1);
    base.background = d.background || "";
    base.alignment = d.alignment || "";
    base.xp = d.xp || 0;
    base.proficiencyBonus = d.proficiencyBonus || 2 + Math.floor((base.level - 1) / 4);
    base.ac = d.ac ?? 10;
    base.initiative = pc.init ?? d.initiative ?? Math.floor((sc[1] - 10) / 2);
    base.speed = d.speed ?? 30;
    base.hp = { current: pc.hp ?? 10, max: pc.max ?? 10, temp: d.tempHp ?? 0 };
    base.hitDice = d.hitDice || "";
    base.passivePerception = d.passivePerception ?? 10;
    ABILITY_KEYS.forEach((k, i) => {
      base.abilities[k] = sc[i] ?? 10;
      base.savingThrows[k].proficient = !!d.saves?.[i];
    });
    SKILL_KEYS.forEach((k, i) => {
      const lvl = Number(d.skills?.[i] || 0);
      base.skills[k].proficient = lvl >= 1;
      base.skills[k].expertise = lvl >= 2;
    });
    if (Array.isArray(d.attacks)) base.attacks = d.attacks.map((a) => ({ ...a }));
    if (d.proficiencies) base.proficiencies = structuredClone(d.proficiencies);
    if (d.currency) base.currency = { ...base.currency, ...d.currency };
    if (d.items) base.equipment = String(d.items).split("\n").filter(Boolean);
    if (d.features) base.features = String(d.features).split("\n").filter(Boolean);
    base.personalityTraits = d.personalityTraits || "";
    base.ideals = d.ideals || "";
    base.bonds = d.bonds || "";
    base.flaws = d.flaws || "";
    if (d.appearance) base.appearance = typeof d.appearance === "string" ? { ...base.appearance, description: d.appearance } : { ...base.appearance, ...d.appearance };
    base.backstory = d.backstory || "";
    base.allies = d.allies || "";
    base.treasure = d.treasure || "";
    base.spellcasting.ability = ABILITY_KEYS[d.casting ?? 3] || "int";
    base.spellcasting.slots = Array.isArray(d.slots) ? d.slots.slice(0, 9) : base.spellcasting.slots;
    base.spellcasting.cantrips = Array.isArray(d.cantrips) ? d.cantrips : String(d.cantrips || "").split("\n").filter(Boolean);
    base.spellcasting.spells = String(d.spells || "").split("\n").filter(Boolean);
    return base;
  };

  const openManualEditor = (seedChar = null, warningText = "") => {
    state.character = seedChar ? structuredClone(seedChar) : pieceToCharacter(targetPiece);
    state.parseResult = state.parseResult || {
      ok: true,
      source: "manual",
      confidence: 1,
      warnings: warningText ? [warningText] : [],
      missingFields: [],
    };
    if (warningText && !state.parseResult.warnings?.includes(warningText)) {
      state.parseResult.warnings = [...(state.parseResult.warnings || []), warningText];
    }
    state.statusMsg = warningText || tr("import.manualHint");
    state.statusKind = warningText ? "warn" : "ok";
    drawReviewStep();
  };

  const sourceLabel = (src) => {
    const map = {
      "windows-ocr-spatial": tr("import.sourceOcrSpatial"),
      "windows-ocr-text": tr("import.sourceOcrText"),
      "pdf-ocr-spatial": tr("import.sourcePdfOcrSpatial"),
      "pdf-ocr-text": tr("import.sourcePdfOcrText"),
      "ai-ollama": tr("import.sourceOllama"),
      "ai-gemini": tr("import.sourceAi") + " (Gemini)",
      "ai-openai": tr("import.sourceAi") + " (OpenAI)",
      "ai-anthropic": tr("import.sourceAi") + " (Anthropic)",
      "pdf-acroform": tr("import.sourceAcroForm"),
      "pdf-text": tr("import.sourcePdfText"),
      json: tr("import.sourceJson"),
      "dndbeyond-json": "D&D Beyond JSON",
      text: tr("import.sourceText"),
      manual: tr("import.manualTitle"),
      sample: lang === "en" ? "Sample Template" : "نمونه آزمایشی",
      none: "-",
    };
    return map[src] || src || "-";
  };

  const renderBanner = () =>
    state.statusMsg
      ? '<div class="dialogBanner ' +
        esc(state.statusKind) +
        '">' +
        esc(state.statusMsg) +
        "</div>"
      : "";

  const drawUploadStep = () => {
    const caps = state.caps;
    const ownChars = (s?.pieces || []).filter((pc) => isChar(pc) && pc.owner === r?.pid);
    const canSelfImport = !!r?.perms?.importSheet;
    const canCreateViaImport =
      canSelfImport && !r?.perms?.deny_character_create && ownChars.length < 1;
    const canCreateChar =
      host ||
      (!!r?.perms?.create && !r?.perms?.deny_character_create) ||
      canCreateViaImport;
    const canUpdateViaImport = (pc) =>
      !!pc &&
      !pc.lock &&
      canSelfImport && !!r.perms.reimport &&
      !r?.perms?.deny_character_stats &&
      pc.owner === r?.pid &&
      (!pc.layer || pc.layer === "character");
    const canUpdateAnyChar =
      host ||
      (s?.pieces || []).some(
        (pc) => isChar(pc) && (canEdit(pc, "stats") || canUpdateViaImport(pc)),
      );
    const canImportAny = canCreateChar || canUpdateAnyChar;
    const permWarnHtml = !canImportAny
      ? '<div class="dialogBanner err">' +
        esc(
          lang === "en"
            ? "Character import is disabled. Ask the DM to enable Import Own Character Sheet, Create, or Edit Sheet permission."
            : "ایمپورت شخصیت بسته است. از گرداننده بخواهید مجوز «ایمپورت و ساخت کارکتر شیت خود»، «افزودن مهره» یا «ویرایش جان و برگه» را فعال کند.",
        ) +
        "</div>"
      : "";
    const capsHtml = caps
      ? '<div class="importMetaBar"><small><b>' +
        esc(tr("import.capsTitle")) +
        ":</b> " +
        esc(tr("import.capLocalPdf")) +
        ": " +
        (caps.localPdfText ? "✓" : "✕") +
        " • " +
        esc(tr("import.capAcroForm")) +
        ": " +
        (caps.localPdfAcroForm ? "✓" : "✕") +
        " • " +
        esc(tr("import.capLocalOcr")) +
        ": " +
        (caps.imageOcrLocal
          ? "✓" + (caps.ocrLanguages?.length ? " (" + esc(caps.ocrLanguages.join(", ")) + ")" : "")
          : "✕") +
        " • " +
        esc(tr("import.capPdfRender")) +
        ": " +
        (caps.pdfRenderLocal ? "✓" : "✕") +
        " • " +
        esc(tr("import.capSpatial")) +
        ": " +
        (caps.spatialRecognizer ? "✓" : "✕") +
        (caps.ollamaAvailable
          ? " • " + esc(tr("import.capOllama")) + ": ✓"
          : "") +
        " • " +
        esc(tr("import.capAi")) +
        ": " +
        (caps.activeAiProvider
          ? esc(tr("import.capAvailable")) + " (" + esc(caps.activeAiProvider) + ")"
          : esc(tr("import.capMissing"))) +
        "</small></div>"
      : "";
    const showAiBox =
      state.mode === "ai" ||
      (state.mode === "auto" && state.caps && !state.caps.imageOcrLocal && !state.caps.activeAiProvider);
    const aiBoxHtml = showAiBox
      ? '<div class="aiKeyBox">' +
        "<small>" +
        esc(tr("import.aiKeyNote")) +
        "</small>" +
        row(
          select(
            "AI Provider",
            "aiProvider",
            sessionAiProvider,
            { gemini: "Gemini", openai: "OpenAI", anthropic: "Anthropic" },
          ),
          field(
            "import.aiKeyLabel",
            "aiKey",
            sessionAiKey,
            "password",
            'autocomplete="off" placeholder="' + esc(tr("import.aiKeyPlaceholder")) + '"',
          ),
        ) +
        "</div>"
      : "";

    open(
      tr("import.title"),
      "<small>" +
        esc(tr("import.subtitle")) +
        "</small>" +
        capsHtml +
        permWarnHtml +
        '<div id="impBanner">' +
        renderBanner() +
        "</div>" +
        '<div class="dropZone" id="dropZone" tabindex="0">' +
        icon("file-up") +
        "<p>" +
        esc(state.file ? state.file.name : tr("import.dropTitle")) +
        "</p>" +
        "<small>" +
        esc(
          state.file
            ? (state.file.size / 1024).toFixed(1) + " KB • " + (state.file.type || tr("import.acceptedTypes"))
            : tr("import.dropHint"),
        ) +
        "</small>" +
        '<input type="file" id="sheetFileInput" hidden accept=".pdf,.png,.jpg,.jpeg,.webp,.bmp,.json,.txt">' +
        "</div>" +
        '<div class="modeGrid">' +
        [
          ["auto", tr("import.modeAuto"), tr("import.modeAutoDesc")],
          ["local", tr("import.modeLocal"), tr("import.modeLocalDesc")],
          ["ai", tr("import.modeAi"), tr("import.modeAiDesc")],
        ]
          .map(
            ([k, lk, dk]) =>
              '<button type="button" class="modeCard' +
              (state.mode === k ? " on" : "") +
              '" data-mode="' +
              k +
              '"><b>' +
              esc(lk) +
              "</b><small>" +
              esc(dk) +
              "</small></button>",
          )
          .join("") +
        "</div>" +
        aiBoxHtml +
        '<details class="sheetDetails"' +
        (state.pasteOpen || state.pasteText ? " open" : "") +
        "><summary>" +
        esc(tr("import.pasteJsonToggle")) +
        "</summary>" +
        '<textarea id="pasteSheet" rows="5" placeholder="' +
        esc(tr("import.pasteJsonPlaceholder")) +
        '">' +
        esc(state.pasteText) +
        "</textarea></details>" +
        '<div class="importFooter">' +
        '<div class="wrap">' +
        '<button type="button" id="impManualBtn" class="secondary">' +
        icon("pencil") +
        esc(tr("import.manualBtn")) +
        "</button>" +
        '<button type="button" id="impSampleBtn" class="secondary">' +
        icon("sparkles") +
        esc(tr("import.sampleBtn")) +
        "</button>" +
        "</div>" +
        '<div class="wrap">' +
        '<button type="button" id="impCancelBtn" class="secondary">' +
        esc(tr("import.cancelBtn")) +
        "</button>" +
        '<button type="button" id="impParseBtn" class="main"' +
        (state.busy || !canImportAny ? " disabled" : "") +
        ">" +
        icon("scan-search") +
        esc(tr("import.parseBtn")) +
        "</button>" +
        "</div></div>",
      null,
      "",
      true,
    );
    dialog.classList.add("importModal");

    const dz = $("dropZone");
    const fi = $("sheetFileInput");
    dz.onclick = () => fi.click();
    dz.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        fi.click();
      }
    };
    const pickFile = (file) => {
      if (!file) return;
      if (!/\.(pdf|png|jpe?g|webp|bmp|json|txt)$/i.test(file.name)) {
        state.statusMsg = tr("import.invalidFileError");
        state.statusKind = "err";
        drawUploadStep();
        return;
      }
      state.file = file;
      state.statusMsg = tr("import.statusReady", { name: file.name });
      state.statusKind = "ok";
      drawUploadStep();
    };
    fi.onchange = () => pickFile(fi.files[0]);
    dz.ondragover = (e) => {
      e.preventDefault();
      dz.classList.add("over");
    };
    dz.ondragleave = () => dz.classList.remove("over");
    dz.ondrop = (e) => {
      e.preventDefault();
      dz.classList.remove("over");
      pickFile(e.dataTransfer.files[0]);
    };

    for (const b of $("fields").querySelectorAll(".modeCard"))
      b.onclick = () => {
        syncAiInputs();
        state.mode = b.dataset.mode;
        drawUploadStep();
      };
    const syncAiInputs = () => {
      const f = $("form").elements;
      if (f.aiKey) sessionAiKey = f.aiKey.value.trim();
      if (f.aiProvider) sessionAiProvider = f.aiProvider.value;
      if ($("pasteSheet")) state.pasteText = $("pasteSheet").value;
    };
    if ($("pasteSheet"))
      $("pasteSheet").oninput = (e) => {
        state.pasteText = e.target.value;
        state.pasteOpen = true;
      };
    $("impCancelBtn").onclick = () => dialog.close();
    $("impManualBtn").onclick = () => {
      syncAiInputs();
      state.parseResult = { ok: true, source: "manual", confidence: 1, warnings: [], missingFields: [] };
      openManualEditor(state.character || pieceToCharacter(targetPiece));
    };
    $("impSampleBtn").onclick = async () => {
      syncAiInputs();
      state.busy = true;
      state.statusMsg = tr("import.statusParsing");
      state.statusKind = "";
      drawUploadStep();
      try {
        const res = await fetch(
          "/api/import-sheet" + qs({ client, name: user, color, mode: "local" }),
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ sample: true, lang }),
          },
        );
        const data = await res.json();
        if (data?.character) {
          state.parseResult = data;
          state.character = structuredClone(data.character);
          state.rawPreview = data.rawTextPreview || "";
          state.statusMsg = tr("import.statusSuccess");
          state.statusKind = "ok";
          state.busy = false;
          drawReviewStep();
          return;
        }
        throw Error(data?.error || "sample failed");
      } catch {
        // Offline client fallback so sample preview always works
        state.parseResult = {
          ok: true,
          source: "sample",
          confidence: 1,
          warnings: [
            lang === "en"
              ? "Loaded offline Master Oogway sample sheet (preview)."
              : "نمونه آفلاین Master Oogway بارگذاری شد.",
          ],
          missingFields: [],
        };
        state.character = {
          ...blankCharacter(),
          name: "Master Oogway",
          race: "Tortle",
          className: "Monk",
          level: 1,
          background: "Hermit",
          alignment: "Lawful Good",
          xp: 0,
          proficiencyBonus: 2,
          ac: 17,
          initiative: 2,
          speed: 30,
          hp: { current: 10, max: 10, temp: 0 },
          hitDice: "1d8",
          passivePerception: 11,
          abilities: { str: 17, dex: 14, con: 14, int: 8, wis: 13, cha: 8 },
          savingThrows: {
            str: { value: 5, proficient: true, expertise: false },
            dex: { value: 4, proficient: true, expertise: false },
            con: { value: 2, proficient: false, expertise: false },
            int: { value: -1, proficient: false, expertise: false },
            wis: { value: 1, proficient: false, expertise: false },
            cha: { value: -1, proficient: false, expertise: false },
          },
          skills: Object.fromEntries(
            SKILL_KEYS.map((k, i) => [
              k,
              {
                value: 0,
                proficient: ["athletics", "insight", "medicine", "religion", "survival"].includes(k),
                expertise: false,
                ability: ABILITY_KEYS[skillStat[i]],
              },
            ]),
          ),
          attacks: [
            { name: "Quarterstaff (2H)", atkBonus: "+5", damage: "1d8+3", type: "bludgeoning", notes: "" },
            { name: "Unarmed Strike", atkBonus: "+5", damage: "1d4+3", type: "bludgeoning", notes: "" },
            { name: "Claws", atkBonus: "+5", damage: "1d6+3", type: "slashing", notes: "" },
            { name: "Dart", atkBonus: "+4", damage: "1d4+2", type: "piercing", notes: "20/60" },
          ],
          currency: { cp: 0, sp: 0, ep: 0, gp: 5, pp: 0 },
          proficiencies: {
            armor: [],
            weapons: ["simple weapons", "shortswords"],
            tools: ["herbalism kit", "calligrapher's supplies"],
            languages: ["Common", "Aquan", "Celestial"],
          },
          features: [
            "Monk: Unarmored Defense, Martial Arts",
            "Tortle: Natural Armor (AC 17), Claws, Hold Breath, Nature's Intuition, Shell Defense",
            "Hermit: Discovery",
          ],
          appearance: { age: "48", height: "6 ft", weight: "450 lb", eyes: "Amber", skin: "Moss-green scales", hair: "", description: "" },
          backstory: "Still Pond Monastery",
        };
        state.busy = false;
        state.statusMsg = tr("import.statusSuccess");
        state.statusKind = "ok";
        drawReviewStep();
      }
    };
    $("impParseBtn").onclick = async () => {
      syncAiInputs();
      if (!state.file && !state.pasteText.trim()) {
        state.statusMsg = tr("import.noFileError");
        state.statusKind = "err";
        drawUploadStep();
        return;
      }
      state.busy = true;
      state.statusMsg = tr("import.statusParsing");
      state.statusKind = "";
      drawUploadStep();
      try {
        const payload = {
          mode: state.mode,
          lang,
          provider: sessionAiProvider,
        };
        if (sessionAiKey) payload.apiKey = sessionAiKey;
        if (state.file) {
          payload.filename = state.file.name;
          payload.mimeType = state.file.type || undefined;
          payload.base64 = await readFileAsBase64(state.file);
        } else {
          const trimmed = state.pasteText.trim();
          payload.filename = trimmed.startsWith("{") ? "sheet.json" : "sheet.txt";
          if (trimmed.startsWith("{")) {
            try {
              payload.json = JSON.parse(trimmed);
            } catch {
              payload.text = trimmed;
            }
          } else {
            payload.text = trimmed;
          }
        }
        let res, data;
        try {
          res = await fetch(
            "/api/import-sheet" + qs({ client, name: user, color, mode: state.mode }),
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload),
            },
          );
          data = await res.json();
        } catch (err) {
          state.busy = false;
          const msg = tr("import.networkError") + " (" + String(err?.message || err) + ")";
          state.parseResult = { ok: false, source: "manual", confidence: 0, warnings: [msg], missingFields: [] };
          openManualEditor(pieceToCharacter(targetPiece), msg);
          return;
        }
        state.busy = false;
        if (!res.ok && !data?.character) {
          state.parseResult = { ok: false, source: "manual", confidence: 0, warnings: [data?.error || tr("import.serverError", { msg: res.status })], missingFields: [] };
          openManualEditor(pieceToCharacter(targetPiece), tr("import.serverError", { msg: data?.error || res.status }));
          return;
        }
        state.parseResult = data;
        state.character = structuredClone(data.character || data.parsed || pieceToCharacter(targetPiece));
        state.rawPreview = data.rawTextPreview || "";
        if (data.ok) {
          state.statusMsg = tr("import.statusSuccess");
          state.statusKind = "ok";
        } else {
          state.statusMsg =
            ((data.warnings || []).join(" — ") || tr("import.statusError")) +
            " — " +
            tr("import.manualHint");
          state.statusKind = "warn";
        }
        // ALWAYS open the editable review form so the player can fix or type any field manually!
        drawReviewStep();
      } catch (err) {
        state.busy = false;
        const msg = String(err?.message || err);
        state.parseResult = state.parseResult || { ok: false, source: "manual", confidence: 0, warnings: [msg], missingFields: [] };
        openManualEditor(state.character || pieceToCharacter(targetPiece), msg);
      }
    };
  };

  const drawReviewStep = () => {
    const c = state.character || blankCharacter();
    const res = state.parseResult || {};
    const confPct = Math.round(Math.max(0, Math.min(1, Number(res.confidence ?? 0))) * 100);
    const confText =
      confPct >= 75
        ? tr("import.confidenceHigh", { pct: confPct })
        : confPct >= 45
          ? tr("import.confidenceMedium", { pct: confPct })
          : tr("import.confidenceLow", { pct: confPct });
    const warnings = Array.isArray(res.warnings) ? res.warnings : [];
    const missing = Array.isArray(res.missingFields) ? res.missingFields : [];
    const attacks = Array.isArray(c.attacks) ? c.attacks.map((a) => ({ ...a })) : [];
    const profs = c.proficiencies || {};
    const cur = c.currency || {};
    const sp = c.spellcasting || {};
    const ap = typeof c.appearance === "string" ? { description: c.appearance } : c.appearance || {};
    const slotsArr = Array.isArray(sp.slots) ? sp.slots : [0, 0, 0, 0, 0, 0, 0, 0, 0];

    const warningsHtml =
      warnings.length || missing.length
        ? '<div class="dialogBanner warn">' +
          (warnings.length
            ? "<b>" +
              esc(tr("import.warningsTitle")) +
              ":</b> " +
              warnings.map((w) => esc(w)).join("<br>")
            : "") +
          (missing.length
            ? (warnings.length ? "<br>" : "") +
              "<b>" +
              esc(tr("import.missingTitle")) +
              ":</b> " +
              missing.map((m) => esc(m)).join(", ")
            : "") +
          "</div>"
        : "";

    const abilityCards = ABILITY_KEYS.map((k, i) => {
      const score = Number(c.abilities?.[k] ?? 10);
      const saveProf = !!c.savingThrows?.[k]?.proficient;
      return (
        '<div class="abilityEditCard">' +
        '<div class="row" style="margin:0 0 2px"><b>' +
        esc(abilLabel(i)) +
        '</b><span class="modBadge" data-imod="' +
        k +
        '" title="' +
        esc(
          lang === "en"
            ? "Auto-calculated modifier: floor((Score - 10) / 2)"
            : "محاسبه‌شده خودکار از Score (عدد پایین را تغییر بده)",
        ) +
        '">' +
        plus(Math.floor((score - 10) / 2)) +
        "</span></div>" +
        '<input type="number" name="ab_' +
        k +
        '" min="1" max="30" value="' +
        score +
        '" title="' +
        esc(lang === "en" ? "Ability Score (1–30)" : "امتیاز اصلی (Score، بین ۱ تا ۳۰)") +
        '">' +
        '<label class="inlineCheck"><input type="checkbox" name="sv_' +
        k +
        '"' +
        (saveProf ? " checked" : "") +
        "> " +
        esc(lang === "en" ? "Save Prof" : "Save") +
        ' <span data-isave="' +
        k +
        '" dir="ltr"></span></label>' +
        "</div>"
      );
    }).join("");

    const skillRows = SKILL_KEYS.map((k, i) => {
      const sk = c.skills?.[k] || {};
      const val = sk.expertise ? 2 : sk.proficient ? 1 : 0;
      return row(
        select(skillLabel(i), "sk_" + k, val, {
          0: "عادی",
          1: "ماهر",
          2: "تخصص",
        }),
        '<span class="modBadge" style="min-width:34px;text-align:center" data-iskill="' +
          k +
          '">+0</span>',
      );
    }).join("");

    const ownChars = (s?.pieces || []).filter((pc) => isChar(pc) && pc.owner === r?.pid);
    const canSelfImport = !!r?.perms?.importSheet;
    const canFullCreate = !!r?.perms?.create && !r?.perms?.deny_character_create;
    const canCreateChar =
      host ||
      canFullCreate ||
      (canSelfImport && !r?.perms?.deny_character_create && ownChars.length < 1);
    const canUpdateViaImport = (pc) =>
      !!pc &&
      !pc.lock &&
      canSelfImport && !!r.perms.reimport &&
      !r?.perms?.deny_character_stats &&
      pc.owner === r?.pid &&
      (!pc.layer || pc.layer === "character");
    const canUpdateCharById = (id) => {
      const pc = s?.pieces?.find((v) => v.id === id);
      return !!pc && !pc.lock && (canEdit(pc, "stats") || canUpdateViaImport(pc));
    };
    const effectiveTargetId =
      state.targetId ||
      (!host && !canFullCreate && canSelfImport && ownChars.length >= 1
        ? ownChars[0].id
        : "");
    const targetOptions = { "": tr("import.targetNew") };
    for (const pc of s.pieces || [])
      if (isChar(pc) && (host || canEdit(pc, "stats") || canUpdateViaImport(pc)))
        targetOptions[pc.id] = tr("import.targetUpdate") + ": " + pc.name;

    open(
      tr("import.reviewTitle"),
      '<div id="impPermBanner"></div><div id="impBanner">' +
        renderBanner() +
        "</div>" +
        '<div class="importMetaBar">' +
        '<span class="sourceBadge">' +
        esc(tr("import.sourceLabel")) +
        ": " +
        esc(sourceLabel(res.source)) +
        "</span>" +
        '<div class="confWrap"><span>' +
        esc(tr("import.confidenceLabel")) +
        ':</span><div class="confBar"><span style="width:' +
        confPct +
        '%"></span></div><small>' +
        esc(confText) +
        "</small></div>" +
        "</div>" +
        warningsHtml +
        (state.rawPreview
          ? '<details class="sheetDetails"><summary>' +
            esc(tr("import.rawPreviewToggle")) +
            '</summary><pre style="max-height:130px;overflow:auto;font-size:11.5px;white-space:pre-wrap;direction:ltr;text-align:left;user-select:text">' +
            esc(state.rawPreview.slice(0, 3000)) +
            "</pre></details>"
          : "") +
        "<small>" +
        esc(tr("import.reviewHint")) +
        "</small>" +
        '<div class="importJumpBar">' +
        [
          ["impSecBasic", tr("import.tabBasic")],
          ["impSecCombat", tr("import.tabCombat")],
          ["impSecStats", tr("import.tabStats")],
          ["impSecSkills", tr("import.tabSkills")],
          ["impSecGear", tr("import.tabGear")],
          ["impSecBio", tr("import.tabBio")],
          ["impSecMagic", tr("import.tabMagic")],
        ]
          .map(
            ([id, lbl]) =>
              '<button type="button" data-jump="' + id + '">' + esc(lbl) + "</button>",
          )
          .join("") +
        "</div>" +
        '<details id="impSecBasic" class="sheetDetails" open><summary>' +
        esc(tr("import.tabBasic")) +
        "</summary>" +
        '<div id="impPortraitSlot"></div>' +
        '<div class="importCols3">' +
        field("import.fieldName", "name", c.name || "", "text", 'required maxlength="70"') +
        field("import.fieldPlayer", "playerName", c.playerName || "") +
        select("import.targetMode", "targetId", effectiveTargetId, targetOptions) +
        "</div>" +
        '<div class="importCols3">' +
        field("import.fieldRace", "race", c.race || "") +
        field("import.fieldClass", "className", c.className || "") +
        field("import.fieldSubclass", "subclass", c.subclass || "") +
        "</div>" +
        '<div class="importCols3">' +
        numOpt("import.fieldLevel", "level", Math.max(1, c.level || 1), 1, 20) +
        field("import.fieldBackground", "background", c.background || "") +
        field("import.fieldAlignment", "alignment", c.alignment || "") +
        "</div>" +
        '<div class="importCols3">' +
        numOpt("import.fieldXp", "xp", c.xp ?? 0, 0, 1e8) +
        field("import.fieldTokenColor", "tokenColor", state.tokenColor, "color") +
        select("import.fieldTokenIcon", "tokenIcon", state.tokenIcon, classes) +
        "</div></details>" +
        '<details id="impSecCombat" class="sheetDetails" open><summary>' +
        esc(tr("import.tabCombat")) +
        "</summary>" +
        '<div class="importCols3">' +
        numOpt("import.fieldAc", "ac", c.ac ?? 10, 0, 99) +
        numOpt("import.fieldHpCurrent", "hpCur", c.hp?.current ?? 10, 0, 99999) +
        numOpt("import.fieldHpMax", "hpMax", Math.max(1, c.hp?.max ?? 10), 1, 99999) +
        "</div>" +
        '<div class="importCols3">' +
        numOpt("import.fieldTempHp", "tempHp", c.hp?.temp ?? 0, 0, 9999) +
        numOpt("import.fieldSpeed", "speed", c.speed ?? 30, 0, 999) +
        numOpt("import.fieldInit", "initiative", c.initiative ?? 0, -20, 50) +
        "</div>" +
        '<div class="importCols3">' +
        numOpt("import.fieldProf", "profBonus", c.proficiencyBonus ?? 2, 1, 12) +
        field("import.fieldHitDice", "hitDice", c.hitDice || "") +
        numOpt("import.fieldPassivePerc", "passivePerception", c.passivePerception ?? 10, 0, 50) +
        "</div></details>" +
        '<details id="impSecStats" class="sheetDetails" open><summary>' +
        esc(tr("import.tabStats")) +
        "</summary><small>" +
        esc(
          lang === "en"
            ? "Edit the Score (1–30) inside each box. The modifier (+0/+2/-1) and Save bonus update automatically from the Score."
            : "عدد داخل کادر (Score) را عوض کن؛ عدد بالای آن (Modifier مثل +2 یا -1) و Save خودکار محاسبه می‌شوند.",
        ) +
        '</small><div class="abilityGrid">' +
        abilityCards +
        "</div></details>" +
        '<details id="impSecSkills" class="sheetDetails" open><summary>' +
        esc(tr("import.tabSkills")) +
        '</summary><div class="skillGrid">' +
        skillRows +
        "</div></details>" +
        '<details id="impSecGear" class="sheetDetails" open><summary>' +
        esc(tr("import.tabGear")) +
        "</summary>" +
        "<small><b>" +
        esc(tr("import.fieldAttacks")) +
        '</b></small><div id="impAttacks"></div>' +
        '<button type="button" id="addImpAttack" class="secondary" style="margin-bottom:8px">' +
        icon("plus") +
        esc(tr("import.addAttack")) +
        "</button>" +
        "<small><b>" +
        esc(tr("import.fieldCurrency")) +
        '</b></small><div class="currencyGrid">' +
        numOpt("CP", "cp", cur.cp ?? 0, 0, 1e7) +
        numOpt("SP", "sp", cur.sp ?? 0, 0, 1e7) +
        numOpt("EP", "ep", cur.ep ?? 0, 0, 1e7) +
        numOpt("GP", "gp", cur.gp ?? 0, 0, 1e7) +
        numOpt("PP", "pp", cur.pp ?? 0, 0, 1e7) +
        "</div>" +
        area("import.fieldEquipment", "equipment", Array.isArray(c.equipment) ? c.equipment.join("\n") : String(c.equipment || "")) +
        '<div class="importCols">' +
        field("import.fieldArmor", "profArmor", fmtProfText(profs.armor)) +
        field("import.fieldWeapons", "profWeapons", fmtProfText(profs.weapons)) +
        field("import.fieldTools", "profTools", fmtProfText(profs.tools)) +
        field("import.fieldLanguages", "profLanguages", fmtProfText(profs.languages)) +
        "</div></details>" +
        '<details id="impSecBio" class="sheetDetails" open><summary>' +
        esc(tr("import.tabBio")) +
        "</summary>" +
        area("import.fieldFeatures", "features", Array.isArray(c.features) ? c.features.join("\n") : String(c.features || "")) +
        '<div class="importCols">' +
        area("import.fieldPersonality", "personalityTraits", c.personalityTraits || "") +
        area("import.fieldIdeals", "ideals", c.ideals || "") +
        area("import.fieldBonds", "bonds", c.bonds || "") +
        area("import.fieldFlaws", "flaws", c.flaws || "") +
        "</div>" +
        '<div class="importCols3">' +
        field(lang === "en" ? "Age" : "سن", "apAge", ap.age || "") +
        field(lang === "en" ? "Height" : "قد", "apHeight", ap.height || "") +
        field(lang === "en" ? "Weight" : "وزن", "apWeight", ap.weight || "") +
        field(lang === "en" ? "Eyes" : "چشم", "apEyes", ap.eyes || "") +
        field(lang === "en" ? "Skin" : "پوست/پولک", "apSkin", ap.skin || "") +
        field(lang === "en" ? "Hair" : "مو", "apHair", ap.hair || "") +
        "</div>" +
        area("import.fieldAppearance", "apDesc", ap.description || "") +
        area("import.fieldBackstory", "backstory", c.backstory || "") +
        '<div class="importCols">' +
        area("import.fieldAllies", "allies", c.allies || "") +
        area("import.fieldTreasure", "treasure", c.treasure || "") +
        "</div></details>" +
        '<details id="impSecMagic" class="sheetDetails"' +
        (sp.className || sp.cantrips?.length || sp.spells?.length ? " open" : "") +
        "><summary>" +
        esc(tr("import.tabMagic")) +
        "</summary>" +
        '<div class="importCols">' +
        field("import.fieldSpellClass", "spClass", sp.className || "") +
        select("import.fieldSpellAbility", "spAbility", sp.ability || "int", {
          str: abilLabel(0),
          dex: abilLabel(1),
          con: abilLabel(2),
          int: abilLabel(3),
          wis: abilLabel(4),
          cha: abilLabel(5),
        }) +
        numOpt("import.fieldSpellDc", "spDc", sp.saveDC ?? 0, 0, 40) +
        numOpt("import.fieldSpellAtk", "spAtk", sp.attackBonus ?? 0, -10, 30) +
        "</div>" +
        '<div class="abilityGrid">' +
        Array.from({ length: 9 }, (_, i) =>
          numOpt((lang === "en" ? "Slot L" : "اسلات لول ") + (i + 1), "spSlot" + i, slotsArr[i] ?? 0, 0, 99),
        ).join("") +
        "</div>" +
        area(lang === "en" ? "Cantrips" : "جادوهای ساده (Cantrips)", "spCantrips", Array.isArray(sp.cantrips) ? sp.cantrips.join("\n") : String(sp.cantrips || "")) +
        area("import.fieldSpells", "spSpells", Array.isArray(sp.spells) ? sp.spells.join("\n") : String(sp.spells || "")) +
        "</details>" +
        '<div class="importFooter">' +
        '<button type="button" id="impBackBtn" class="secondary">' +
        icon("upload") +
        esc(lang === "en" ? "Another File" : "فایل دیگر") +
        "</button>" +
        '<div class="wrap">' +
        '<button type="button" id="impCancelBtn" class="secondary">' +
        esc(tr("import.cancelBtn")) +
        "</button>" +
        '<button type="button" id="impApplyBtn" class="main">' +
        icon("check") +
        esc(state.targetId ? tr("import.applyUpdateBtn") : tr("import.applyBtn")) +
        "</button>" +
        "</div></div>",
      null,
      "",
      true,
    );
    dialog.classList.add("importModal");

    mountImagePicker($("impPortraitSlot"), {
      file: state.tokenFile,
      ratio: state.tokenRatio,
      icon: state.tokenIcon,
      color: state.tokenColor,
      layer: "character",
      purpose: "portrait",
      editable: host || !!r?.perms?.upload,
      hint: tr("media.tokenPhotoHint"),
      onChange: ({ file, ratio }) => {
        state.tokenFile = file;
        state.tokenRatio = ratio;
      },
    });

    for (const jb of $("fields").querySelectorAll("[data-jump]")) {
      jb.onclick = () => {
        const sec = $(jb.dataset.jump);
        if (!sec) return;
        sec.open = true;
        sec.scrollIntoView({ behavior: "smooth", block: "start" });
      };
    }

    const drawAttacks = () => {
      const root = $("impAttacks");
      if (!root) return;
      root.replaceChildren();
      attacks.forEach((atk, i) => {
        const div = document.createElement("div");
        div.className = "attackRow";
        const bonusFormatted =
          typeof atk.atkBonus === "number"
            ? (atk.atkBonus >= 0 ? "+" : "") + atk.atkBonus
            : atk.atkBonus ?? "";
        div.innerHTML =
          '<input data-k="name" placeholder="' +
          esc(tr("import.fieldAttackName")) +
          '" value="' +
          esc(atk.name || "") +
          '">' +
          '<input dir="ltr" data-k="atkBonus" placeholder="+5" value="' +
          esc(bonusFormatted) +
          '">' +
          '<input dir="ltr" data-k="damage" placeholder="1d8+3" value="' +
          esc(atk.damage || "") +
          '">' +
          '<input data-k="type" placeholder="' +
          esc(tr("import.fieldAttackType")) +
          '" value="' +
          esc(atk.type || "") +
          '">' +
          '<input data-k="notes" placeholder="' +
          esc(lang === "en" ? "Notes" : "توضیح") +
          '" value="' +
          esc(atk.notes || "") +
          '">';
        for (const inp of div.querySelectorAll("input"))
          inp.oninput = () => (attacks[i][inp.dataset.k] = inp.value);
        btn(div, "trash-2", tr("common.delete"), () => {
          attacks.splice(i, 1);
          drawAttacks();
        });
        root.append(div);
      });
    };
    drawAttacks();
    $("addImpAttack").onclick = () => {
      attacks.push({ name: "", atkBonus: "", damage: "", type: "", notes: "" });
      drawAttacks();
    };

    const form = $("form");
    const recompute = () => {
      const el = form.elements;
      const lvl = Math.max(1, Math.min(20, Number(el.level.value) || 1));
      const prof = Number(el.profBonus.value) || 2 + Math.floor((lvl - 1) / 4);
      const mods = {};
      for (const k of ABILITY_KEYS) {
        const sc = Number(el["ab_" + k]?.value) || 10;
        const m = Math.floor((sc - 10) / 2);
        mods[k] = m;
        const mEl = form.querySelector('[data-imod="' + k + '"]');
        if (mEl) mEl.textContent = plus(m);
        const sEl = form.querySelector('[data-isave="' + k + '"]');
        if (sEl) sEl.textContent = plus(m + (el["sv_" + k]?.checked ? prof : 0));
      }
      SKILL_KEYS.forEach((k, i) => {
        const elSk = form.querySelector('[data-iskill="' + k + '"]');
        if (elSk) {
          const mult = Number(el["sk_" + k]?.value) || 0;
          elSk.textContent = plus((mods[ABILITY_KEYS[skillStat[i]]] ?? 0) + prof * mult);
        }
      });
      if ($("impApplyBtn"))
        $("impApplyBtn").lastChild.textContent = el.targetId.value
          ? tr("import.applyUpdateBtn")
          : tr("import.applyBtn");
      const targetVal = el.targetId.value || "";
      const hitSelfLimit =
        !targetVal &&
        !host &&
        !canFullCreate &&
        canSelfImport &&
        !r?.perms?.deny_character_create &&
        ownChars.length >= 1;
      const allowApply = targetVal
        ? canUpdateCharById(targetVal)
        : canCreateChar;
      if ($("impApplyBtn")) $("impApplyBtn").disabled = !allowApply;
      if ($("impPermBanner")) {
        $("impPermBanner").innerHTML = allowApply
          ? ""
          : '<div class="dialogBanner err">' +
            esc(
              hitSelfLimit
                ? lang === "en"
                  ? "You already have a character in this scene. Select it in Import Action to update it, or ask the DM for Create permission."
                  : "شما همین حالا یک شخصیت در این صحنه دارید. برای آپدیت کردنش آن را از «حالت ایمپورت» انتخاب کنید یا از گرداننده مجوز «افزودن مهره» بخواهید."
                : lang === "en"
                  ? "DM permission required to create or update this character."
                  : "برای ساخت یا ویرایش این شخصیت، گرداننده باید مجوز لازم را فعال کند.",
            ) +
            "</div>";
      }
    };
    form.addEventListener("input", recompute);
    dialog.addEventListener(
      "close",
      () => form.removeEventListener("input", recompute),
      { once: true },
    );
    recompute();

    $("impBackBtn").onclick = () => drawUploadStep();
    $("impCancelBtn").onclick = () => dialog.close();
    $("impApplyBtn").onclick = async () => {
      const el = form.elements;
      const targetChk = el.targetId.value || "";
      if (!(targetChk ? canUpdateCharById(targetChk) : canCreateChar)) {
        $("impBanner").innerHTML =
          '<div class="dialogBanner err">' +
          esc(
            lang === "en"
              ? "DM permission required to create or update this character."
              : "برای ساخت یا ویرایش این شخصیت، گرداننده باید مجوز لازم را فعال کند.",
          ) +
          "</div>";
        return;
      }
      const name = String(el.name.value || "").trim();
      if (!name) {
        const basicSec = $("impSecBasic");
        if (basicSec) basicSec.open = true;
        $("impBanner").innerHTML =
          '<div class="dialogBanner err">' + esc(tr("import.emptyNameError")) + "</div>";
        el.name.scrollIntoView({ behavior: "smooth", block: "center" });
        el.name.focus();
        return;
      }
      const lvl = Math.max(1, Math.min(20, Number(el.level.value) || 1));
      const prof = Number(el.profBonus.value) || 2 + Math.floor((lvl - 1) / 4);
      const ab = {};
      const abMods = {};
      const saves = {};
      for (const k of ABILITY_KEYS) {
        ab[k] = Math.max(1, Math.min(30, Number(el["ab_" + k].value) || 10));
        abMods[k] = Math.floor((ab[k] - 10) / 2);
        const isProf = !!el["sv_" + k].checked;
        saves[k] = {
          value: abMods[k] + (isProf ? prof : 0),
          proficient: isProf,
          expertise: false,
        };
      }
      const skills = {};
      SKILL_KEYS.forEach((k, i) => {
        const mult = Number(el["sk_" + k].value) || 0;
        const abil = ABILITY_KEYS[skillStat[i]];
        skills[k] = {
          value: abMods[abil] + prof * mult,
          proficient: mult >= 1,
          expertise: mult >= 2,
          ability: abil,
        };
      });
      const finalChar = {
        name,
        playerName: el.playerName.value.trim(),
        race: el.race.value.trim(),
        className: el.className.value.trim(),
        subclass: el.subclass.value.trim(),
        level: lvl,
        background: el.background.value.trim(),
        alignment: el.alignment.value.trim(),
        xp: Math.max(0, Number(el.xp.value) || 0),
        proficiencyBonus: prof,
        ac: Math.max(0, Number(el.ac.value) || 10),
        initiative: Number(el.initiative.value) || 0,
        speed: Math.max(0, Number(el.speed.value) || 30),
        hp: {
          current: Math.max(0, Number(el.hpCur.value) || 0),
          max: Math.max(1, Number(el.hpMax.value) || 1),
          temp: Math.max(0, Number(el.tempHp.value) || 0),
        },
        hitDice: el.hitDice.value.trim(),
        passivePerception: Math.max(0, Number(el.passivePerception.value) || 10),
        abilities: ab,
        abilityModifiers: abMods,
        savingThrows: saves,
        skills,
        attacks: attacks.filter((a) => String(a.name || "").trim()),
        currency: {
          cp: Math.max(0, Number(el.cp.value) || 0),
          sp: Math.max(0, Number(el.sp.value) || 0),
          ep: Math.max(0, Number(el.ep.value) || 0),
          gp: Math.max(0, Number(el.gp.value) || 0),
          pp: Math.max(0, Number(el.pp.value) || 0),
        },
        equipment: el.equipment.value.split("\n").map((v) => v.trim()).filter(Boolean),
        proficiencies: {
          armor: parseCsvText(el.profArmor.value),
          weapons: parseCsvText(el.profWeapons.value),
          tools: parseCsvText(el.profTools.value),
          languages: parseCsvText(el.profLanguages.value),
        },
        features: el.features.value.split("\n").map((v) => v.trim()).filter(Boolean),
        personalityTraits: el.personalityTraits.value.trim(),
        ideals: el.ideals.value.trim(),
        bonds: el.bonds.value.trim(),
        flaws: el.flaws.value.trim(),
        appearance: {
          age: el.apAge.value.trim(),
          height: el.apHeight.value.trim(),
          weight: el.apWeight.value.trim(),
          eyes: el.apEyes.value.trim(),
          skin: el.apSkin.value.trim(),
          hair: el.apHair.value.trim(),
          description: el.apDesc.value.trim(),
        },
        backstory: el.backstory.value.trim(),
        allies: el.allies.value.trim(),
        treasure: el.treasure.value.trim(),
        spellcasting: {
          className: el.spClass.value.trim(),
          ability: el.spAbility.value,
          saveDC: Number(el.spDc.value) || 0,
          attackBonus: Number(el.spAtk.value) || 0,
          slots: Array.from({ length: 9 }, (_, i) => Math.max(0, Number(el["spSlot" + i].value) || 0)),
          cantrips: el.spCantrips.value.split("\n").map((v) => v.trim()).filter(Boolean),
          spells: el.spSpells.value.split("\n").map((v) => v.trim()).filter(Boolean),
        },
      };

      const targetId = el.targetId.value || "";
      const viewCenterX = Math.round((innerWidth / 2 - ox) / (z || 1));
      const viewCenterY = Math.round((innerHeight / 2 - oy) / (z || 1));
      $("impApplyBtn").disabled = true;
      $("impBanner").innerHTML =
        '<div class="dialogBanner">' + esc(tr("import.statusApplying")) + "</div>";
      try {
        const res = await fetch("/api/import-sheet/apply" + query(), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            uid: s?.uid, rev:formRevision,
            id: targetId || undefined,
            name,
            color: el.tokenColor.value || "#69dfce",
            icon: el.tokenIcon.value || "shield",
            file: state.tokenFile || "",
            ratio: state.tokenRatio || 1,
            ...(targetId ? {} : { x: viewCenterX, y: viewCenterY }),
            character: finalChar,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) {
          $("impApplyBtn").disabled = false;
          $("impBanner").innerHTML =
            '<div class="dialogBanner err">' +
            esc(data?.error || tr("import.serverError", { msg: res.status })) +
            "</div>";
          return;
        }
        dialog.close();
        if (data.id) selected = new Set([data.id]);
        toast(
          targetId
            ? tr("import.updateToast", { name })
            : tr("import.successToast", { name }),
        );
        if (data.piece) {
          // Ensure piece shows immediately even before next SSE tick
          const idx = s.pieces.findIndex((pc) => pc.id === data.id);
          if (idx >= 0) s.pieces[idx] = data.piece;
          else s.pieces.push(data.piece);
          render();
          setTimeout(() => charSheet(data.piece), 120);
        }
      } catch (err) {
        $("impApplyBtn").disabled = false;
        $("impBanner").innerHTML =
          '<div class="dialogBanner err">' +
          esc(tr("import.networkError") + " (" + String(err?.message || err) + ")") +
          "</div>";
      }
    };
  };

  drawUploadStep();
  fetch("/api/import-sheet/status" + query())
    .then((res) => (res.ok ? res.json() : null))
    .then((caps) => {
      if (caps && caps.ok) {
        state.caps = caps;
        if (caps.activeAiProvider) sessionAiProvider = caps.activeAiProvider;
        if (dialog.open && !state.character && $("dropZone")) drawUploadStep();
      }
    })
    .catch(() => {
      state.statusMsg = tr("import.serverStatusOffline");
      state.statusKind = "warn";
      if ($("impBanner")) $("impBanner").innerHTML = renderBanner();
    });
}
function adjustPiece(p) {
  open(
    "تغییر ظاهر مهره",
    field("نام", "name", p.name) +
      field("توضیح", "description", p.description) +
      row(
        number("اندازه", "size", p.size, 0.1, 200),
        number("چرخش", "angle", p.angle || 0, -360, 360),
        number("شفافیت", "opacity", p.opacity ?? 100, 5, 100),
      ) +
      field("رنگ", "color", p.color, "color") +
      check("قرینه", "flip", p.flip),
    (a) => act("adjust", { ...a, id: p.id }),
  );
}
function roomLayout() {
  open(
    "چیدمان سیاه‌چال",
    field("نام صحنه", "name", "راهروهای زیرزمینی") +
      field("کلید چیدمان تکرارپذیر", "seed", String(Date.now()).slice(-6)) +
      row(number("ستون", "cols", 4, 2, 7), number("ردیف", "rows", 3, 2, 6)) +
      "<small>با ثبت، صحنهٔ تازه‌ای از دیوار، در و مهرهٔ قابل ویرایش ایجاد می‌شود. می‌توانید طرح را با کلید مشابه تکرار کنید.</small>",
    (a) => act("generate", a),
    "ایجاد صحنه",
  );
}
function starterSets() {
  open("صحنه‌های آماده");
  ["گروه ماجراجویان", "کمین دشمنان", "اردوگاه"].forEach((name, variant) =>
    btn(
      "fields",
      "blocks",
      name,
      () => {
        dialog.close();
        act("preset", { name, variant });
      },
      name,
    ),
  );
}
async function globalFiles() {
  const list = await fetch("/sharedFiles" + q).then((a) => a.json());
  open(
    "asset.allRoomsTitle",
    field("جست‌وجو", "search") + '<div id="shared"></div>',
  );
  function draw() {
    $("shared").replaceChildren();
    for (const v of list.filter((v) =>
      (v.room + " " + v.name)
        .toLowerCase()
        .includes($("form").elements.search.value.toLowerCase()),
    )) {
      btn(
        "shared",
        symbols[v.layer],
        "افزودن به اتاق",
        async (e) => {
          let b = e.currentTarget;
          if (await act("useAsset", v)) {
            b.textContent = tr("اضافه شد");
            b.disabled = true;
          }
        },
        v.room + " • " + v.name,
        "wide",
      );
    }
    if (!$("shared").children.length)
      $("shared").textContent = tr("فایل دیگری برای افزودن پیدا نشد.");
  }
  $("form").elements.search.oninput = draw;
  draw();
  btn(
    "fields",
    "trash-2",
    "پاک‌سازی فضای میزبان",
    purgeFiles,
    "پاک‌سازی فایل‌های بلااستفاده",
    "danger",
  );
}
async function purgeFiles() {
  const list = await fetch("/unused" + q).then((a) => a.json());
  open(
    "فایل‌های بلااستفاده",
    "<p>فقط فایل‌های حذف‌شده از همهٔ کتابخانه‌ها در این فهرست‌اند. پاک کردن دائمی تاریخچهٔ بازگردانی صحنه‌ها را نیز خالی می‌کند. پشتیبان‌های قبلی باقی می‌مانند.</p>" +
      list
        .map((a, i) =>
          check(
            a.file.slice(0, 9) +
              "… " +
              a.file.split(".").pop() +
              " • " +
              (a.bytes / 1048576).toFixed(2) +
              " MB",
            "f" + i,
            false,
          ),
        )
        .join("") +
      (list.length ? "" : "<small>چیزی برای پاک کردن نیست.</small>"),
    list.length
      ? (a) => {
          let files = list.filter((_, i) => a["f" + i]).map((v) => v.file);
          if (files.length)
            yes("حذف دائمی " + files.length + " فایل از دیسک میزبان؟", () =>
              act("purge", { files }),
            );
        }
      : null,
    "ادامه",
  );
}
function backdropMenu() {
  const opts = {
    "": "فقط رنگ",
    "map.png": "ویرانه‌های زمرد",
    ...Object.fromEntries(
      r.assets
        .filter((v) => /\.(jpe?g|png|webp|gif)$/.test(v.file))
        .map((v) => [v.file, v.name]),
    ),
  };
  open(
    "room.colorTitle",
    field("رنگ", "color", r.background || "#181926", "color") +
      select("تصویر صفحهٔ ورود و پشت میز", "file", r.backdrop, opts) +
      "<small>فایل انتخابی برای دارندهٔ لینک پیش از پذیرش نیز قابل مشاهده است.</small>",
    (a) => act("background", a),
  );
}
async function connectDevice() {
  const token = await act("linkStart");
  if (!token) return;
  open(
    "افزودن دستگاه شخصی",
    '<p>این کد یک بار و تا سه دقیقه برای ورود به پروفایل شما معتبر است. آن را فقط در دستگاه خودتان، در همین اتاق وارد کنید.</p><input readonly dir="ltr" value="' +
      esc(token) +
      '">',
  );
  $("fields").querySelector("input").onclick = (e) => e.target.select();
}
function showRecoveryCode(code){
 const panel=document.createElement("dialog");
 panel.id="recoveryNotice";
 panel.setAttribute("aria-labelledby","recoveryTitle");
 panel.style.cssText="padding:22px;width:min(94vw,480px);line-height:1.8";
 panel.innerHTML='<h2 id="recoveryTitle" style="margin:0;color:#edca89"></h2><p></p><input id="permanentCode" readonly dir="ltr" spellcheck="false" style="width:100%;font:clamp(11px,3vw,16px) monospace;text-align:center"><div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px"><button type="button" class="main" id="copyRecovery"></button><button type="button" id="savedRecovery"></button></div><div role="status" aria-live="polite"></div>';
 document.body.append(panel);
 const input=$("permanentCode"),copy=$("copyRecovery"),done=$("savedRecovery");
 $("recoveryTitle").textContent=ht("کد بازیابی دائمی","Permanent recovery code");
 panel.querySelector("p").textContent=ht("این کد فقط همین بار نمایش داده می‌شود. آن را در جای امنی خارج از این دستگاه ذخیره کن. هرکس این کد را داشته باشد به پروفایل و همهٔ شخصیت‌هایت دسترسی دارد.","This code is shown only once. Save it securely off this device. Anyone with it can access your profile and all characters.");
 input.value=code;input.onclick=()=>input.select();
 copy.textContent=ht("کپی کد","Copy code");
 copy.onclick=async()=>{
   let ok=false;
   try{await navigator.clipboard.writeText(code);ok=true}catch{
     input.focus();input.select();
     try{ok=document.execCommand("copy")}catch{}
   }
   panel.querySelector('[role=status]').textContent=ok?ht("کد کپی شد","Code copied"):ht("کد را انتخاب و دستی کپی کن.","Select the code and copy it manually.");
 };
 done.textContent=ht("ذخیره کردم","I saved it");
 done.onclick=()=>panel.close();
 panel.onclose=()=>panel.remove();
 panel.oncancel=e=>e.preventDefault();
 panel.showModal();
}
function issueRecovery(){
 const title=ht("کد بازیابی دائمی","Permanent recovery code");
 open(title,'<p>'+ht("با ساخت کد جدید، کد بازیابی قبلی باطل می‌شود. هرکس این کد را داشته باشد به پروفایل و همهٔ شخصیت‌هایت دسترسی دارد.","Generating a new code replaces the old one. Anyone with this code can access your profile and all characters.")+'</p>',async()=>{
   const code=await act("issueRecovery");
   if(!code)return;
   showRecoveryCode(code);
 },ht("ساخت کد جدید","Generate new code"))
}
function recoverPlayer(){
 open(ht("بازیابی پروفایل","Recover profile"),field(ht("کد دائمی","Permanent code"),"token","","password",'required autocomplete="off" dir="ltr"')+'<p>'+ht("با بازیابی، پروفایل فعال این مرورگر تغییر می‌کند.","Recovery switches the active profile in this browser.")+'</p>',async a=>{
   const result=await act("recoverPlayer",{token:a.token});
   if(!result)return recoverPlayer();
   const reply=JSON.parse(result);
   localStorage.client=reply.client;localStorage.guest=reply.name;localStorage.guestcolor=reply.color;
   location.reload();
 },ht("بازیابی","Recover"))
}
function redeem() {
  open(
    "اتصال به پروفایل",
    field(
      "کد یک‌بارمصرف دستگاه قبلی",
      "code",
      "",
      "text",
      'required dir="ltr"',
    ),
    async (a) => {
      const out = await act("linkFinish", { token: a.code.trim() });
      if (!out) return location.reload();
      const reply = JSON.parse(out);
      localStorage.client = reply.client;
      localStorage.guest = reply.name;
      localStorage.guestcolor = reply.color;
      location.reload();
    },
    "اتصال",
  );
  btn("fields", "x", "بازگشت", () => location.reload(), "بازگشت");
}
function barrierMenu(m) {
  open(
    "ارتفاع مانع",
    row(
      field("پایین", "bottom", m.bottom ?? "", "number", 'step="any"'),
      field("بالا", "top", m.top ?? "", "number", 'step="any"'),
    ) +
      "<small>واحد همان واحد نقشه است. مقدار خالی یعنی نامحدود. نور بالاتر از لبه از روی مانع عبور می‌کند.</small>",
    (a) => act("barrier", { ...a, id: m.id }),
  );
}
function packsMenu() {
  open(
    "کتابخانهٔ ابزارهای گروه",
    "<small>بسته‌های داده شامل نام، متن و فرمول تاس‌اند. کد اینترنتی اجرا نمی‌شود.</small>",
  );
  for (const pack of r.packs || [])
    btn(
      "fields",
      "package",
      pack.title,
      () => {
        open(pack.title);
        for (let e of pack.entries)
          btn(
            "fields",
            e.formula ? "dices" : "book-open",
            e.name,
            () => {
              if (e.formula) {
                dialog.close();
                act("roll", { formula: e.formula });
              } else open(e.name, "<p>" + esc(e.text) + "</p>");
            },
            e.name,
          );
        if (host)
          btn(
            "fields",
            "trash-2",
            "حذف",
            () => {
              dialog.close();
              act("enablePack", { id: pack.id, remove: true });
            },
            "حذف بسته",
            "danger",
          );
      },
      pack.title,
    );
  if (host) {
    for (let [title, entries] of [
      [
        "ساخت توانایی‌ها",
        [
          { name: "چهار تاس و حذف کمترین", formula: "4d6dl1" },
          { name: "برتری با ۳+", formula: "2d20kh1+3" },
        ],
      ],
      [
        "آسیب و درمان",
        [
          { name: "درمان", formula: "1d8+3" },
          { name: "آسیب ترکیبی", formula: "1d8+2d6+3" },
        ],
      ],
    ]) {
      if (!r.packs.some((p) => p.title === title))
        btn(
          "fields",
          "plus",
          "فعال کردن " + title,
          () => {
            dialog.close();
            act("enablePack", { title, entries });
          },
          "فعال کردن " + title,
        );
    }
    btn(
      "fields",
      "upload",
      "ورود بستهٔ JSON",
      () => {
        let f = document.createElement("input");
        f.type = "file";
        f.accept = ".json";
        f.onchange = async () => {
          try {
            let a = JSON.parse(await f.files[0].text());
            if (!a.title || !Array.isArray(a.entries)) throw Error();
            dialog.close();
            act("enablePack", { title: a.title, entries: a.entries });
          } catch {
            toast("فرمت بسته معتبر نیست");
          }
        };
        f.click();
      },
      "ورود بستهٔ JSON",
    );
  }
}

function videoMenu(file) {
  const v = r.videos[file] || {},
    node = Array.from(board.querySelectorAll("video")).find(
      (n) => n.getAttribute("src") === media(file),
    );
  open(
    "music.videoTitle",
    row(
      number(
        "زمان شروع (ثانیه)",
        "offset",
        Math.round(node?.currentTime || 0),
        0,
        1e6,
      ),
      number("سرعت", "rate", v.rate || 1, 0.25, 3),
    ) +
      check("توقف", "paused", v.paused) +
      check("تکرار", "loop", v.loop ?? true) +
      check("بی‌صدا", "muted", v.muted ?? true),
    (a) => act("video", { file, ...a }),
  );
}
const channels = new Map();
let effectsContext;
function enableEffects() {
  if (localStorage.effects !== "on" || !window.AudioContext) return;
  effectsContext ??= new AudioContext();
  effectsContext.resume().catch(() => {});
}
function chime(down) {
  if (!effectsContext || localStorage.effects !== "on") return;
  const c = effectsContext,
    o = c.createOscillator(),
    gain = c.createGain(),
    t = c.currentTime;
  o.connect(gain);
  gain.connect(c.destination);
  gain.gain.setValueAtTime(0.045, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
  o.frequency.setValueAtTime(down ? 390 : 520, t);
  o.frequency.exponentialRampToValueAtTime(down ? 196 : 780, t + 0.18);
  o.start(t);
  o.stop(t + 0.22);
}
window.addEventListener("pointerdown", enableEffects);
function updateResources(prev) {
  if (!prev || prev.uid !== s.uid) return;
  for (const p of s.pieces) {
    let b = prev.pieces.find((x) => x.id === p.id);
    if (!b || p.restricted || b.restricted) continue;
    let delta = (p.hp||0) - (b.hp||0) + (p.dnd?.tempHp||0)-(b.dnd?.tempHp||0);
    for (let t of p.resources || [])
      delta +=
        t.value - (b.resources?.find((a) => a.id === t.id)?.value ?? t.value);
    if (!delta) continue;
    chime(delta < 0);
    const n = $(p.id);
    if (n) {
      let label = document.createElement("strong");
      label.className = "changeValue";
      label.textContent = plus(delta);
      label.style.color = delta < 0 ? "#ff9c8b" : "#72efbf";
      n.append(label);
      setTimeout(() => label.remove(), 1400);
    }
  }
}
function mixer() {
  let files = r.assets.filter((a) => a.layer === "audio");
  const options = {
    "": "خاموش",
    ...Object.fromEntries(files.map((a) => [a.file, a.name])),
  };
  const slots = Array.from({ length: 6 }, (_, i) => {
    let t = r.mix[i] || {};
    return (
      '<div class="channel">' +
      row(
        select("کانال " + (i + 1), "clip" + i, t.file || "", options),
        number("شدت ٪", "gain" + i, t.gain ?? 55, 0, 100),
      ) +
      row(
        check("تکرار", "loop" + i, t.loop ?? true),
        check("توقف", "paused" + i, t.paused),
        check("از آغاز", "start" + i, false),
      ) +
      "</div>"
    );
  });
  open(
    "میکس موسیقی و صدای محیط",
    '<small>این کانال‌ها می‌توانند همراه قطعهٔ اصلی پخش شوند. پخش صدا را هر بازیکن جداگانه فعال می‌کند.</small><div class="skillGrid">' +
      slots.join("") +
      "</div>",
    (a) => {
      let tracks = [];
      for (let i = 0; i < 6; i++) {
        const file = a["clip" + i],
          prev = r.mix[i];
        if (!file) continue;
        const offset =
          a["start" + i] || file !== prev?.file
            ? 0
            : prev.offset +
              (prev.paused ? 0 : (Date.now() + clock - prev.time) / 1000);
        tracks.push({
          file,
          offset,
          gain: +a["gain" + i],
          loop: !!a["loop" + i],
          paused: !!a["paused" + i],
        });
      }
      act("mix", { tracks });
    },
    "اعمال پخش گروهی",
    true,
  );
  btn(
    "fields",
    "upload",
    "بارگذاری صدا",
    () => upload("audio"),
    "افزودن فایل صوتی",
  );
}
function mediaSync() {
  audio.volume=musicLevel();syncStorm();
  for (let [i, node] of channels)
    if (!sound || !r?.mix?.[i] || node.dataset.file !== r.mix[i].file) {
      node.pause();
      node.removeAttribute("src");
      node.onloadedmetadata=null;node.load();
      channels.delete(i);
    }
  if (!r || !s) return;
  if (sound)
    r.mix.forEach((track, i) => {
      let node = channels.get(i);
      if (!node) {
        node = new Audio(media(track.file));
        node.dataset.file = track.file;
        channels.set(i, node);
      }
      node.loop = track.loop;
      node.volume = (musicLevel() * track.gain) / 100;
      const align = () => {
        if (!node.duration) return;
        let secs = Math.max(
          0,
          track.offset +
            (track.paused ? 0 : (Date.now() + clock - track.time) / 1000),
        );
        if (!node.loop && secs >= node.duration) {
          node.pause();
          return;
        }
        let pos = secs % node.duration;
        if (Math.abs(node.currentTime - pos) > 0.65) node.currentTime = pos;
        if (track.paused) node.pause();
        else if (node.paused) playTable(node);
      };
      node.onloadedmetadata = align;
      if (node.duration) align();
      else if (!track.paused) playTable(node);
    });
  for (const node of board.querySelectorAll("video")) {
    let file;
    try {
      file = new URL(node.src, location.href).searchParams.get("file");
    } catch {
      continue;
    }
    const config = r.videos?.[file];
    if (!config) continue;
    node.loop = config.loop;
    node.muted = config.muted || !sound;
    node.volume = localLevel;
    node.playbackRate = config.rate;
    const align = () => {
      if (!node.duration) return;
      const pos = Math.max(
        0,
        config.offset +
          (config.paused
            ? 0
            : ((Date.now() + clock - config.at) * config.rate) / 1000),
      );
      if (!node.loop && pos >= node.duration) {
        node.currentTime = node.duration;
        node.pause();
        return;
      }
      if (Math.abs(node.currentTime - (pos % node.duration)) > 0.65)
        node.currentTime = pos % node.duration;
      if (config.paused) node.pause();
      else if (node.paused) playTable(node);
    };
    node.onloadedmetadata = align;
    align();
  }
}
setInterval(()=>{if(r&&s){syncAudio();mediaSync()}},5000);
function mediaStop() {
  stopStorm();$("listenTable")?.remove();audio.pause();audio.removeAttribute("src");delete audio.dataset.file;audio.load();
  for (let node of channels.values()){node.pause();node.removeAttribute("src");node.onloadedmetadata=null;node.load()}
  channels.clear();
  for (let v of board.querySelectorAll("video")) v.pause();
}
async function castScreen() {
  dialog.close();
  const baseLink = guestLink(location.hostname);
  const link = baseLink + (baseLink.includes("?") ? "&cast=1" : "?cast=1");
  const win = window.open(link, "_blank", "popup,width=1024,height=768");
  if (!win) return toast("مرورگر اجازهٔ پنجرهٔ دوم را نداد");
  win.opener = null;
  try {
    if (window.getScreenDetails) {
      const screens = await window.getScreenDetails(),
        next = screens.screens.find((s) => s !== screens.currentScreen);
      if (next) {
        win.moveTo(next.availLeft, next.availTop);
        win.resizeTo(next.availWidth, next.availHeight);
        return;
      }
    }
  } catch {}
  toast("پنجره را به نمایشگر دوم ببرید و دوبار کلیک کنید.");
}
function detectRooms() {
  let img = $("terrain").firstChild;
  if (!img?.naturalWidth) return toast("یک نقشهٔ ثابت باز کنید");
  const W = 260,
    H = Math.max(
      40,
      Math.min(400, Math.round((260 * (s.mapH || 1024)) / (s.mapW || 1536))),
    ),
    unit = (s.mapW || 1536) / W;
  if (Math.abs(H * unit - (s.mapH || 1024)) > unit)
    return toast("نسبت تصویر برای این ابزار مناسب نیست");
  const buffer = document.createElement("canvas");
  buffer.width = W;
  buffer.height = H;
  let c = buffer.getContext("2d", { willReadFrequently: true });
  c.drawImage(img, 0, 0, W, H);
  const pixels = c.getImageData(0, 0, W, H).data;
  let regions = [];
  open(
    "ناحیه‌های بسته روی نقشه",
    row(
      number("مرز روشنایی", "level", 60, 0, 255),
      number("بستن شکاف", "gap", 1, 0, 4),
    ) +
      check("دیوارهای روشن", "bright", false) +
      '<p id="regionCount"></p><small>ناحیه‌های محصور با خطوط پرکنتراست به پوشش‌های مستقل و قابل حذف تبدیل می‌شوند. برای نقشه‌های بدون مرز واضح از قلم مه استفاده کنید.</small>',
    () => {
      if (regions.length)
        act("regions", { regions, unit, x: s.mapX || 0, y: s.mapY || 0 });
    },
    "افزودن مه هر اتاق",
  );
  function find() {
    const form = $("form").elements,
      bright = form.bright.checked,
      level = +form.level.value,
      gap = Math.max(0, Math.min(4, +form.gap.value | 0)),
      mask = new Uint8Array(W * H);
    for (let i = 0; i < W * H; i++) {
      let j = i * 4,
        l = (pixels[j] + pixels[j + 1] * 2 + pixels[j + 2]) / 4;
      if (bright ? l >= level : l <= level) mask[i] = 1;
    }
    for (let g = 0; g < gap; g++) {
      let prev = mask.slice();
      for (let i = 0; i < prev.length; i++) {
        let col = i % W;
        if (
          (col > 0 && prev[i - 1]) ||
          (col < W - 1 && prev[i + 1]) ||
          prev[i - W] ||
          prev[i + W]
        )
          mask[i] = 1;
      }
    }
    regions = [];
    for (let i = 0; i < mask.length; i++) {
      if (mask[i]) continue;
      let queue = [i],
        border = false;
      mask[i] = 1;
      for (let k = 0; k < queue.length; k++) {
        let j = queue[k];
        if (j < W || j >= (H - 1) * W || j % W === 0 || j % W === W - 1) {
          border = true;
          continue;
        }
        for (let n of [j - 1, j + 1, j - W, j + W])
          if (!mask[n]) {
            mask[n] = 1;
            queue.push(n);
          }
      }
      if (border || queue.length < 80) continue;
      let spans = [];
      for (let n of queue.sort((a, b) => a - b)) {
        let last = spans.at(-1),
          u = Math.floor(n / W),
          v = n % W;
        if (last && last[0] === u && last[2] === v) last[2]++;
        else spans.push([u, v, v + 1]);
      }
      regions.push(spans);
      if (regions.length >= 80) break;
    }
    $("regionCount").textContent = tr(regions.length + " ناحیهٔ بسته پیدا شد");
    $("fields").querySelector(".main").disabled = !regions.length;
  }
  for (let v of $("form").elements) v.oninput = find;
  find();
}
function gridAssist() {
  open(
    "تراز با دو نقطه",
    "<p>روی دو تقاطع شبکه که در یک ردیف قرار دارند کلیک کنید. تعداد خانه‌های میان آن‌ها را تعیین کنید.</p>" +
      number("خانه‌های میان دو نقطه", "cells", 5, 1, 1000),
    (a) => {
      choose("mouse-pointer-2");
      calibration = { n: +a.cells, uid: s.uid };
      toast("تقاطع اول را انتخاب کنید");
    },
    "انتخاب نقاط",
  );
}
let calibration = null;
function calibrate(x, y) {
  if (!calibration.first) {
    calibration.first = [x, y];
    return toast("تقاطع دوم را انتخاب کنید");
  }
  const [a, b] = calibration.first,
    w = Math.abs(x - a) / calibration.n;
  calibration = null;
  if (w < 5.12) return toast("فاصلهٔ تقاطع‌ها کافی نیست");
  setup();
  const f = $("form").elements;
  f.grid.value = +(1536 / w).toFixed(4);
  f.dx.value = Math.round(a);
  f.dy.value = Math.round(b);
}

loadExtensions();
if(host||cast)connect();
else{
  profile(true);
  dialog.oncancel=e=>{
    if(!r&&!events){e.preventDefault();profile(true)}
  };
  $("close").onclick=()=>{if(!r&&!events)profile(true);else dialog.close()};
}
function flood(x, y) {
  let img = $("terrain").firstChild;
  if (!img || !img.naturalWidth)
    return toast("برای این ابزار یک نقشهٔ ثابت انتخاب کنید");
  const w = s.mapW || 1536,
    h = s.mapH || 1024,
    tx = s.mapX || 0,
    ty = s.mapY || 0;
  const unit = Math.max(w, h) / 320,
    W = Math.ceil(w / unit),
    H = Math.ceil(h / unit);
  const a = Math.floor((x - tx) / unit),
    b = Math.floor((y - ty) / unit);
  if (a < 0 || a >= W || b < 0 || b >= H) return;
  const tmp = document.createElement("canvas");
  tmp.width = W;
  tmp.height = H;
  let c = tmp.getContext("2d", { willReadFrequently: true });
  c.drawImage(img, 0, 0, W, H);
  let data = c.getImageData(0, 0, W, H).data,
    seed = b * W + a,
    mask = new Uint8Array(W * H),
    queue = [seed];
  mask[seed] = 1;
  for (let k = 0; k < queue.length; k++) {
    const i = queue[k];
    for (let j of [i - 1, i + 1, i - W, i + W]) {
      if (j < 0 || j >= W * H || mask[j] || Math.abs((j % W) - (i % W)) > 1)
        continue;
      let diff = 0;
      for (let channel = 0; channel < 3; channel++)
        diff += Math.abs(data[4 * j + channel] - data[4 * seed + channel]);
      if (diff > 3 * width) continue;
      mask[j] = 1;
      queue.push(j);
    }
  }
  const spans = [];
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      if (!mask[j * W + i]) continue;
      const start = i;
      while (i + 1 < W && mask[j * W + i + 1]) i++;
      spans.push([j, start, i + 1]);
    }
  if (spans.length > 12000)
    return toast("ناحیه بیش از حد پیچیده است. دامنه را کمتر کنید.");
  act(tool, { x: tx, y: ty, shape: "region", spans, unit });
}
function autoGrid() {
  let img = $("terrain").firstChild;
  if (!img?.naturalWidth) return toast("ابتدا یک نقشهٔ ثابت انتخاب کنید");
  let w = Math.min(1800, img.naturalWidth),
    h = Math.min(1600, img.naturalHeight);
  const tmp = document.createElement("canvas");
  tmp.width = w;
  tmp.height = h;
  const c = tmp.getContext("2d", { willReadFrequently: true });
  c.drawImage(img, 0, 0, w, h);
  let data = c.getImageData(0, 0, w, h).data,
    X = new Float64Array(w),
    Y = new Float64Array(h);
  for (let j = 1; j < h - 1; j++)
    for (let i = 1; i < w - 1; i++) {
      const k = (j * w + i) * 4;
      X[i] += Math.abs(data[k + 1] * 2 - data[k - 3] - data[k + 5]);
      Y[j] += Math.abs(
        data[k + 1] * 2 - data[k - 4 * w + 1] - data[k + 4 * w + 1],
      );
    }
  function best(v) {
    let avg = v.reduce((a, b) => a + b, 0) / v.length,
      score = 0,
      period = 0,
      offset = 0;
    for (let p = 10; p <= Math.min(240, v.length / 4); p++)
      for (let o = 0; o < p; o++) {
        let sum = 0,
          n = 0;
        for (let j = o; j < v.length; j += p) {
          sum += v[j];
          n++;
        }
        let r = ((sum / n - avg) * Math.sqrt(n)) / (avg || 1);
        if (r > score) {
          score = r;
          period = p;
          offset = o;
        }
      }
    return { score, period, offset };
  }
  let a = best(X),
    b = best(Y);
  if (Math.min(a.score, b.score) < 1.5) {
    $("heading").textContent = tr("شبکهٔ تکراری مشخصی پیدا نشد");
    return;
  }
  let f = $("form").elements;
  f.grid.value = +((1536 * w) / ((s.mapW || 1536) * a.period)).toFixed(4);
  f.dx.value = Math.round((s.mapX || 0) + (a.offset * (s.mapW || 1536)) / w);
  f.dy.value = Math.round((s.mapY || 0) + (b.offset * (s.mapH || 1024)) / h);
  f.kind.value = "square";
  $("heading").textContent = tr("پیشنهاد تراز شبکه را بررسی کنید");
}

function archiveMenu() {
  open(
    "انتقال دارایی‌ها",
    '<p>یک آرشیو ZIP یا OB2 مبتنی بر ZIP را انتخاب کنید. دارایی‌های تصویری و ویدئویی را می‌توانید به کتابخانه وارد کنید یا در نسخهٔ جدید همان آرشیو جایگزین کنید.</p><small>موقعیت مهره، نور و مه به دژ تبدیل نمی‌شوند. فقط از فایل مورد اعتماد استفاده کنید. سقف فایل بازشده ۱۲۰ مگابایت است.</small><input type="file" id="archiveFile" accept=".ob2,.zip"><p id="archiveError" class="danger"></p>',
  );
  $("archiveFile").onchange = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (typeof fflate === "undefined") {
      $("archiveError").textContent =
        "کتابخانه fflate در دسترس نیست. صفحه را بازنشانی کنید.";
      return;
    }
    try {
      if (file.size > 120000000) throw Error();
      let total = 0,
        entries = 0;
      const archive = fflate.unzipSync(
        new Uint8Array(await file.arrayBuffer()),
        {
          filter: (f) => {
            if (
              ++entries > 1500 ||
              (total += f.originalSize) > 120000000 ||
              f.name.includes("\\") ||
              f.name.startsWith("/") ||
              f.name
                .split("/")
                .some((s) =>
                  ["..", "__proto__", "constructor", "prototype"].includes(s),
                )
            )
              throw Error();
            return true;
          },
        },
      );
      const names = Object.keys(archive).filter(
        (n) =>
          /\.(png|jpe?g|webp|gif|mp4|webm)$/i.test(n) &&
          archive[n].length &&
          archive[n].length <= 80000000,
      );
      if (!names.length) throw Error();
      open(
        "دارایی‌های آرشیو",
        "<small>موردهای لازم را انتخاب کنید. تغییرات روی اصل فایل نوشته نمی‌شود.</small>" +
          select(
            "ورود در لایه",
            "dest",
            "character",
            Object.fromEntries(Object.entries(layers).slice(0, -1)),
          ) +
          '<div id="archiveList"></div>',
        async (a) => {
          const uploads = names
            .filter((n, i) => a["use" + i])
            .map((n) => {
              let ext = n.split(".").pop().toLowerCase(),
                mime =
                  { jpg: "image/jpeg", mp4: "video/mp4", webm: "video/webm" }[
                    ext
                  ] || "image/" + ext;
              return new File([archive[n]], n.split("/").at(-1), {
                type: mime,
              });
            });
          if (uploads.length) await sendFiles(uploads, a.dest, "واردشده");
        },
        "ورود انتخاب‌ها",
        true,
      );
      names.forEach((n, i) => {
        let d = document.createElement("div");
        d.className = "row";
        d.innerHTML = check(
          esc(n) + " • " + Math.ceil(archive[n].length / 1024) + " KB",
          "use" + i,
          names.length === 1,
        );
        btn(
          d,
          "upload",
          "تعویض در نسخهٔ خروجی",
          () => {
            const input = document.createElement("input");
            input.type = "file";
            const ext = n.split(".").pop().toLowerCase();
            input.accept = "." + ext;
            input.onchange = async () => {
              let f = input.files[0];
              if (
                !f ||
                !f.name.toLowerCase().endsWith("." + ext) ||
                total - archive[n].length + f.size > 120000000
              )
                return;
              total += f.size - archive[n].length;
              archive[n] = new Uint8Array(await f.arrayBuffer());
              d.querySelector("button").textContent = tr("جایگزین شد");
            };
            input.click();
          },
          "جایگزین",
        );
        $("archiveList").append(d);
      });
      btn(
        "fields",
        "download",
        "خروجی آرشیو",
        () => {
          const blob = new Blob([fflate.zipSync(archive, { level: 0 })], {
              type: "application/zip",
            }),
            a = document.createElement("a");
          a.href = URL.createObjectURL(blob);
          a.download = "Dej-" + file.name;
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        },
        "ذخیرهٔ کپی با ساختار آرشیو اصلی",
      );
    } catch {
      $("archiveError").textContent =
        "آرشیو پشتیبانی نمی‌شود، بیش از حد بزرگ است یا فایل رسانه‌ای قابل ورود ندارد.";
    }
  };
}


