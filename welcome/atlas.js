const groups = [
  ["سفر و کمین", "Travel & ambush"],
  ["شهر و بندر", "City & harbor"],
  ["سیاه‌چال و خرابه", "Dungeons & ruins"],
  ["نبردهای ویژه", "Special encounters"],
];

export async function renderAtlas(root, pick) {
  const language = () => document.documentElement.lang === "en" ? "en" : "fa";
  const t = (fa, en) => language() === "en" ? en : fa;
  const add = (parent, tag, text = "") => {
    const el = document.createElement(tag);
    el.textContent = text;
    if (tag === "button") el.type = "button";
    parent.append(el);
    return el;
  };
  let maps;
  try {
    const response = await fetch("/welcome/maps.json");
    if (!response.ok) throw Error(response.status);
    maps = await response.json();
  } catch {
    root.textContent = t("نقشه‌ها بارگیری نشدن. صفحه رو دوباره باز کن.", "Could not load maps. Reload the page.");
    return;
  }
  let group = 0;
  function render() {
    root.replaceChildren();
    if (!pick) add(root, "h2", t("۲۴ نقشهٔ آماده", "24 battle maps"));
    add(root, "p", pick
      ? t("صحنهٔ جدید با شبکهٔ ۲۴ در ۱۶ ساخته می‌شه. تغییر پس‌زمینه، مهره‌ها و شبکهٔ فعلی رو نگه می‌داره.",
          "New scenes use a 24 × 16 grid. Changing the background keeps your tokens and grid.")
      : t("روی اسم صحنه بزن و «۲۴ نقشهٔ آماده» رو باز کن. به‌عنوان گرداننده می‌تونی بدون آپلود، صحنه بسازی یا پس‌زمینه رو عوض کنی. برای دیدن نقشه در اندازهٔ اصلی روی عکس بزن.",
          "As DM, click the scene name and choose “24 battle maps” to start a scene or change the background without uploading. Select an image here for the full map."));
    const filters = add(root, "div");
    filters.className = "atlasFilters";
    const grid = add(root, "div");
    grid.className = "atlasGrid";
    function show() {
      [...filters.children].forEach((el, i) => el.setAttribute("aria-pressed", String(group === i)));
      grid.replaceChildren();
      for (const map of maps.slice(group * 6, group * 6 + 6)) {
        const name = map[language()];
        const file = "docs/maps/" + map.id + ".png";
        const card = add(grid, "div");
        const link = add(card, "a");
        link.href = "/" + file;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        const image = add(link, "img");
        image.loading = "lazy";
        image.alt = "";
        image.src = "/docs/maps/preview/" + map.id + ".jpg";
        add(link, "strong", name);
        if (pick) {
          const actions = add(card, "div");
          const asset = {file, name, layer:"map", ratio:1.5};
          add(actions, "button", t("صحنهٔ جدید", "New scene")).onclick = () => pick(asset, true);
          add(actions, "button", t("تغییر پس‌زمینه", "Change background")).onclick = () => pick(asset, false);
        }
      }
    }
    groups.forEach((names, i) => {
      add(filters, "button", t(...names)).onclick = () => { group = i; show(); };
    });
    show();
  }
  render();
  if (!pick) new MutationObserver(render).observe(document.documentElement, {attributes:true, attributeFilter:["lang"]});
}

document.querySelectorAll("[data-map-gallery]").forEach(root => renderAtlas(root));
