const lang=(new URLSearchParams(location.search).get("lang")||localStorage.getItem("dej.lang"))==="en"?"en":"fa";
const en=lang==="en",t=(fa,eng)=>en?eng:fa;
localStorage.setItem("dej.lang",lang);
document.documentElement.lang=lang;
document.documentElement.dir=en?"ltr":"rtl";
if(en){
 document.title="Dej | Virtual tabletop";
 for(const el of document.querySelectorAll("[data-en]"))el.textContent=el.dataset.en;
 document.querySelector("h1").innerHTML="Welcome to <em>Dej</em>";
}
function localized(path){
 const u=new URL(path,location.href);u.searchParams.set("lang",lang);return u.href
}
for(const a of document.querySelectorAll('a[href^="/"]'))a.href=localized(a.href);

const $=id=>document.getElementById(id);
function icon(el,name){el.style.setProperty("--icon","url(/icons/"+name+".svg)");el.setAttribute("aria-hidden","true")}
document.querySelectorAll("i[data-icon]").forEach(el=>icon(el,el.dataset.icon));
const html=document.documentElement;
const reduce=matchMedia("(prefers-reduced-motion: reduce)");
let still=false;
function motion(value){
 still=value;html.classList.toggle("still",value);html.classList.toggle("animate",!value);
 const label=value?t("فعال کردن حرکت","Enable motion"):t("توقف حرکت","Pause motion");
 $("motion").title=label;$("motion").setAttribute("aria-label",label);icon($("motion").firstElementChild,value?"play":"pause");
 if(value){html.style.removeProperty("--px");html.style.removeProperty("--py")}
}
motion(localStorage.getItem("dej.motion")===null?reduce.matches:localStorage.getItem("dej.motion")==="off");
$("motion").onclick=()=>{motion(!still);localStorage.setItem("dej.motion",still?"off":"on")};
reduce.addEventListener("change",()=>motion(reduce.matches));
for(let j=0;j<52;j++){
 const spark=document.createElement("span"),size=1+Math.random()*2.2;
 spark.style.cssText="left:"+Math.random()*100+"%;width:"+size+"px;height:"+size+"px;--wind:"+(Math.random()*180-90)+"px;--duration:"+(7+Math.random()*12)+"s;--delay:-"+Math.random()*18+"s";
 $("sparks").append(spark)
}
addEventListener("pointermove",e=>{
 if(still||e.pointerType!=="mouse")return;
 html.style.setProperty("--px",(e.clientX/innerWidth-.5)*16+"px");
 html.style.setProperty("--py",(e.clientY/innerHeight-.5)*11+"px")
},{passive:true});

$("language").textContent=t("EN","فا");
$("language").onclick=()=>location.assign("/welcome?lang="+(en?"fa":"en")+location.hash);
for(const d of document.querySelectorAll("dialog")){
 const c=document.createElement("button");c.type="button";c.className="close round";c.ariaLabel=t("بستن","Close");c.append(document.createElement("i"));icon(c.firstChild,"x");d.prepend(c);c.onclick=()=>d.close();
 d.onclick=e=>{if(e.target===d){const b=d.getBoundingClientRect();if(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom)d.close()}}
}
$("about").onclick=()=>$("credits").showModal();
const samples=[
 ["board","map",t("میز بازی","Tabletop"),t("مهره‌ها را جابه‌جا کنید و با خط‌کش فاصلهٔ روی نقشه را بسنجید.","Move tokens and measure distances on the map.")],
 ["turn","swords",t("ترتیب نوبت","Initiative"),t("ترتیب مبارزه، جان و نوبت فعلی را در کنار نقشه ببینید.","Track health and turn order alongside the map.")],
 ["dice","dices",t("تاس و فرمول‌ها","Dice roller"),t("یک تاس انتخاب کنید یا فرمولی مثل 2d6+3 وارد کنید.","Pick a die or enter a roll such as 2d6+3.")],
 ["sheet","file-text",t("برگهٔ شخصیت","Character sheet"),t("توانایی‌ها، مهارت‌ها و منابع شخصیت را در یک جا ببینید.","Review abilities, skills and resources in one place.")],
 ["guide","book-open",t("راهنمای بازی","Game guide"),t("بین آموزش‌های میز و قوانین بازی جست‌وجو کنید.","Search the guide for tabletop tools and game rules.")]
];
let slide=0;
const explore=[
 ["map",t("صحنه را آماده کنید","Set the scene"),t("نقشه و مهره‌ها را روی میز بچینید. فاصله را اندازه بگیرید و مسیرهای پنهان را با مه جنگ بپوشانید.","Place tokens on the map, measure distances and cover secret passages with fog of war.")],
 ["swords",t("نوبت‌ها را دنبال کنید","Follow the turn order"),t("جان و ابتکار شخصیت‌ها را کنار نقشه ببینید. گرداننده بعد از هر حرکت می‌تواند نوبت را به شخصیت بعدی بسپارد.","Keep hit points and initiative beside the map. The DM advances the turn when each character finishes.")],
 ["dices",t("تاس بریزید","Roll the dice"),t("تاس دلخواه را انتخاب کنید یا یک فرمول مثل 2d6+3 بنویسید. نتیجه را با گروه به اشتراک بگذارید یا خصوصی نگه دارید.","Choose a die or type a formula like 2d6+3. Share the result with your party or keep it private.")],
 ["file-text",t("شخصیت خودتان را بسازید","Make your character"),t("برگه‌تان را وارد کنید، آیکون انتخاب کنید و در طول بازی مهارت‌ها و منابع را روی همان میز تغییر دهید.","Import a sheet, choose a portrait and update skills and resources without leaving the table.")],
 ["book-open",t("قانون مورد نیازتان را پیدا کنید","Look up a rule"),t("راهنما و فهرست کتاب یدالله را جست‌وجو کنید یا در دانشنامه سراغ جادوها، تجهیزات و موجودات بروید.","Search the guide and Yadollah’s index, or open the compendium to look up spells, equipment and creatures.")]
];
function show(i){
 slide=(i+samples.length)%samples.length;
 const [slug,,name,desc]=samples[slide];
 const pic=$("viewer").querySelector("img");pic.src="/welcome/"+slug+"-"+lang+".jpg";pic.alt=name;
 $("viewer").querySelector("p").textContent=name+" · "+desc;
}
samples.forEach(([slug,,name],i)=>{
 const [symbol,title,description]=explore[i];
 const section=document.createElement("article");section.className="chapter";section.id="sample-"+slug;
 section.innerHTML='<div class="copy"><div class="kicker"><i></i><span></span></div><h3></h3><p></p></div><button class="shot"><img width="1280" height="800" loading="lazy"><i></i></button>';
 const find=q=>section.querySelector(q);
 icon(find(".kicker i"),symbol);find(".kicker span").textContent=(i+1).toLocaleString(en?"en":"fa",{minimumIntegerDigits:2})+"  /  "+name;
 find("h3").textContent=title;find("p").textContent=description;
 find("img").src="/welcome/"+slug+"-"+lang+".jpg";find("img").alt=name;
 icon(find(".shot i"),"expand");find(".shot").ariaLabel=t("بزرگ‌نمایی ","Enlarge ")+name;
 find(".shot").onclick=()=>{show(i);$("viewer").showModal()};
 $("chapters").append(section);
});
$("prev").onclick=()=>show(slide-1);$("next").onclick=()=>show(slide+1);
$("viewer").onkeydown=e=>{if(e.key==="ArrowLeft"||e.key==="ArrowRight")show(slide+((e.key==="ArrowRight")===en?1:-1))};
if("IntersectionObserver" in window){
 const observer=new IntersectionObserver(entries=>{
   for(const e of entries)if(e.isIntersecting){e.target.classList.add("seen");observer.unobserve(e.target)}
 },{threshold:.08});
 document.querySelectorAll(".chapter,.highlights article").forEach(el=>{
 if(el.getBoundingClientRect().top>innerHeight*.9)el.classList.add("reveal");
 observer.observe(el);
 });
}
const post=(path,data)=>fetch(path,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
let statusInfo={},afterLogin;
const offline=t("ارتباط با میزبان قطع است.","Could not reach the host.");
async function ping(){
 try{
 const res=await fetch("/welcome/status",{cache:"no-store",signal:AbortSignal.timeout(4500)});
 if(!res.ok)throw Error();
 statusInfo=await res.json();$("status").textContent=statusInfo.local?t("میزبان محلی","Local host"):t("متصل به میزبان","Connected");
 $("status").classList.add("live");$("create").hidden=!statusInfo.canCreate;
 return true
 }catch{$("status").textContent=offline;$("status").classList.remove("live");return false}
}
ping();setInterval(()=>{if(!document.hidden)ping()},25000);
$("join").onclick=()=>{$("error").textContent="";$("entry").showModal();$("invite").focus()};
$("play").onclick=e=>{if(statusInfo.local===false){e.preventDefault();$("join").click()}};
$("enter").onsubmit=async e=>{
 e.preventDefault();const input=$("invite").value.trim();
 const code=input.replace(/[۰-۹]/g,x=>"۰۱۲۳۴۵۶۷۸۹".indexOf(x)).replace(/[\s-]/g,"").toUpperCase();
 const invalid=t("کد یا لینک دعوت معتبر نیست.","Enter a valid code or invitation link.");
 const b=$("enter").querySelector(".primary");b.disabled=true;
 try{
 let key,origin=location.origin;
 if(/^[A-HJ-NP-Z2-9]{8}$/.test(code)){
 const resp=await post("/welcome/join",{code});
 if(!resp.ok){$("error").textContent=resp.status===429?t("یک دقیقه صبر کنید.","Wait a minute and try again."):t("کد پیدا نشد. آدرس میزبان را بررسی کنید.","Code not found. Check the host address.");return}
 key=(await resp.json()).key
 }else if(/^[a-f0-9]{32}$/.test(input))key=input;
 else{
 let url;try{url=new URL(input)}catch{}
 if(!url||!["http:","https:"].includes(url.protocol)||url.username||url.password||!/^[a-f0-9]{32}$/.test(url.searchParams.get("room"))){$("error").textContent=invalid;return}
 key=url.searchParams.get("room");origin=url.origin;
 if(origin!==location.origin&&!confirm(t("ورود به میز بازی روی ","Join a game on ")+url.host+"?"))return
 }
 location.assign(localized(origin+"/?room="+key))
 }catch{$("error").textContent=offline}finally{b.disabled=false}
};
function unlock(book){
 afterLogin=book?"book":"create";
 $("loginTitle").textContent=book?t("کتاب یدالله","Yadollah’s Guide"):t("ایجاد اتاق","Create room");
 $("reason").textContent=book?t("برای مطالعهٔ فایل میزبان با رمز گرداننده وارد شوید.","Sign in to read the host’s PDF."):t("برای ساخت اتاق با رمز گرداننده وارد شوید.","Sign in as the DM to create a room.");
 document.querySelector(".indexLink").hidden=!book;
 $("authError").textContent="";$("library").showModal();$("password").focus()
}
function newRoom(){
 $("createForm").hidden=false;$("result").hidden=true;$("createError").textContent="";
 $("roomName").value="";$("newRoom").showModal();$("roomName").focus()
}
$("create").onclick=async()=>{if(await ping())statusInfo.manager?newRoom():unlock(false)};
$("book").onclick=e=>{if(statusInfo.loginForBook){e.preventDefault();unlock(true)}};
$("library").onclose=()=>{$("password").value=""};
$("unlock").onsubmit=async e=>{
 e.preventDefault();const b=$("unlock").querySelector(".primary");b.disabled=true;
 try{
 const res=await post("/api/dm/login",{password:$("password").value});
 if(res.ok){$("library").close();if(afterLogin==="book")location.assign($("book").href);else newRoom();return}
 $("authError").textContent=res.status===429?t("کمی صبر کنید.","Try again later."):t("رمز درست نیست.","Incorrect password.")
 }catch{$("authError").textContent=offline}finally{b.disabled=false;$("password").value=""}
};
$("createForm").onsubmit=async e=>{
 e.preventDefault();const name=$("roomName").value.trim();if(!name){$("createError").textContent=t("نام اتاق را وارد کنید.","Enter a room name.");return}
 const b=$("createForm").querySelector(".primary");b.disabled=true;
 try{
 const res=await post("/welcome/create",{name});
 if(res.status===403){$("newRoom").close();unlock(false);return}
 if(!res.ok)throw Error();
 const room=await res.json();
 $("createdName").textContent=room.name;
 const code=room.code.slice(0,4)+"-"+room.code.slice(4);
 $("code").querySelector("span").textContent=code;
 $("copied").textContent=t("برای کپی روی کد بزنید.","Click the code to copy.");
 $("code").onclick=async()=>{try{await navigator.clipboard.writeText(code);$("copied").textContent=t("کپی شد","Copied")}catch{const sel=getSelection();sel.selectAllChildren($("code").querySelector("span"));$("copied").textContent=t("کد را کپی کنید.","Copy the selected code.")}};
 $("go").href=localized(room.play);$("createForm").hidden=true;$("result").hidden=false
 }catch{$("createError").textContent=offline}finally{b.disabled=false}
};

