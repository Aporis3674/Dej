// Local plug-in suite. Each switch is scoped to the current room.
export default function (api) {
  const {
    host,
    open,
    button,
    content,
    act,
    snapshot,
    esc,
    toast,
    field,
    number,
    select,
    row,
    check,
  } = api;
  const catalog = {
    movement: [
      "سرعت و حرکت",
      "هزینهٔ مسیر از سرعت شخصیت کم می‌شود. در شروع نوبت تازه می‌شود.",
    ],
    actions: ["اقتصاد نوبت", "کنش، کنش اضافه و واکنش، دویدن و عقب‌نشینی امن"],
    attack: ["حمله و زره", "تاس حمله، برتری و ضعف، AC و ضربهٔ بحرانی"],
    death: ["نجات از مرگ", "نجات در صفر جان، پایداری، آسیب مرگبار و بازگشت"],
    defense: [
      "دفاع در برابر آسیب",
      "نصف، دو برابر یا صفر شدن آسیب بر اساس نوع آن",
    ],
    conditions: [
      "وضعیت‌های شخصیت",
      "اثر مسمومیت، فلج، بیهوشی و سایر وضعیت‌ها روی بازی",
    ],
    magic: ["جادو و تمرکز", "مصرف جایگاه و آزمون خودکار تمرکز پس از آسیب"],
    rest: [
      "استراحت",
      "تاس جان در استراحت کوتاه و بازیابی منابع در استراحت بلند",
    ],
    gear: ["کوله و تجهیزات", "وزن، ظرفیت حمل و پاداش زره تجهیزات پوشیده"],
    range: ["برد و حملهٔ فرصت", "بررسی دیوار و فاصله، خروج از دسترس و واکنش"],
    vision: [
      "دید اختصاصی",
      "هر بازیکن از چشم شخصیت‌های خود می‌بیند. ابتدا مالک تعیین کنید.",
    ],
    xp: ["تجربه و ارتقای سطح", "اعطای XP توسط مدیر و ارتقای سطح طبق جدول 5e"],
    sync: [
      "کنترل همگام‌سازی",
      "نسخهٔ میز، وضعیت اتصال و جلوگیری از ثبت ویرایش کهنه",
    ],
    override: [
      "استثناهای گرداننده",
      "استثنای هر شخصیت، اصلاح منابع و لغو محدودیت‌های انتخابی",
    ],
  };
  const types = {
    acid: "اسید",
    bludgeoning: "کوبشی",
    cold: "سرما",
    fire: "آتش",
    force: "نیرو",
    lightning: "برق",
    necrotic: "نکروتیک",
    piercing: "سوراخ‌کننده",
    poison: "سم",
    psychic: "روانی",
    radiant: "تابشی",
    slashing: "برشی",
    thunder: "رعد",
  };
  const conditions = {
    poisoned: "مسموم",
    stunned: "مبهوت",
    prone: "افتاده",
    restrained: "مهارشده",
    blinded: "نابینا",
    paralyzed: "فلج",
    unconscious: "بیهوش",
    incapacitated: "ناتوان",
    grappled: "گرفتار",
    invisible: "نامرئی",
    frightened: "هراسان",
    charmed: "افسون‌شده",
    deafened: "ناشنوا",
    petrified: "سنگ‌شده",
  };
  const style = document.createElement("style");
  style.textContent = `
 .dejRules{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,245px),1fr));gap:9px}
 .dejRules label,.dejRules button{display:flex;align-items:center;gap:12px;padding:12px;text-align:start;border:1px solid #8784ac55;background:#28293b;border-radius:12px;min-height:58px;white-space:normal;width:100%;height:auto;color:#f1edff}
 .dejRules label:hover,.dejRules button:hover{border-color:#bca2ff}
 .dejRules label:has(input:checked){background:#363154;border-color:#a88aef}
 .dejRules input[type=checkbox]{flex:0 0 20px;width:20px;height:20px;accent-color:#c4a4ff}
 .dejRules b,.dejRules small{display:block;line-height:1.75}
 .dejRules small,.dejHint{font-size:12px;color:#c4c2db}
 .dejHint{padding:10px 12px;border-inline-start:3px solid #aa8be2;background:#a890db12;line-height:2;white-space:pre-line}
 .dejRules .used{color:#ffbfa2}
 `;
  document.head.append(style);
  const hint = (v) => '<div class="dejHint">' + esc(String(v)) + "</div>";
  const btn = (title, fn, root = content) =>
    button(root, "", title, fn, title, "secondary");
  const active = () => {
    const r = snapshot();
    return [r, r.scenes[r.current]];
  };
  const card = (k, msg) =>
    "<span><b>" +
    esc(catalog[k][0]) +
    "</b><small>" +
    esc(msg || catalog[k][1]) +
    "</small></span>";
  function config() {
    if (!host) return;
    const [r] = active(),
      mods = r.modules;
    open(
      "افزونه‌های قوانین D&D",
      hint(
        "نسخهٔ ۲۰۱۴ · " +
          r.name +
          "\nفقط موارد علامت‌خورده بعد از ذخیره فعال می‌شوند. خاموش کردن افزونه داده‌های آن را پاک نمی‌کند.",
      ) +
        '<div class="dejRules">' +
        Object.keys(catalog)
          .map(
            (k) =>
              '<label><input type="checkbox" name="' +
              k +
              '" ' +
              (mods[k] ? "checked" : "") +
              ">" +
              card(k) +
              "</label>",
          )
          .join("") +
        "</div>",
      async (a) => {
        if (
          await act("rulesConfig", {
            rev: r.revision,
            settings: Object.fromEntries(
              Object.keys(catalog).map((k) => [k, !!a[k]]),
            ),
          })
        )
          toast("تنظیمات اتاق ذخیره شد");
      },
      "ذخیرهٔ افزونه‌ها",
      true,
    );
    btn("برداشتن همهٔ تیک‌ها", () =>
      content
        .querySelectorAll(".dejRules input")
        .forEach((i) => (i.checked = false)),
    );
    btn("ابزار شخصیت‌ها", menu);
  }
  function sync() {
    const [r] = active();
    open(
      catalog.sync[0],
      hint(
        (api.online() ? "متصل" : "اتصال قطع است") +
          " · نسخهٔ " +
          r.revision +
          "\n" +
          (r.syncPeers || [])
            .map(
              (b) =>
                b.name +
                " · " +
                (b.rev < 0 ? "در انتظار تأیید" : "آخرین تأیید " + b.rev),
            )
            .join("\n"),
      ),
    );
    btn("برقراری دوباره و دریافت آخرین وضعیت", () => {
      api.close();
      api.connect();
    });
    btn("به‌روزرسانی فهرست", async () => {
      await act("rulesRefresh");
      setTimeout(sync, 180);
    });
  }
  function menu() {
    const [r, s] = active();
    open(
      "قواعد D&D",
      hint(
        Object.values(r.modules).filter(Boolean).length +
          " افزونه فعال است. برای دسترسی سریع روی مهره و سپس پازل بزنید.",
      ),
    );
    if (host) btn("تنظیم افزونه‌ها", config);
    if (r.modules.sync) btn("وضعیت همگام‌سازی", sync);
    for (const p of s.pieces)
      if (!p.restricted && (!p.layer || p.layer === "character"))
        btn(p.name || "شخصیت", () => piece(p.id));
  }
  const damageTypes = () => select("نوع آسیب", "element", "slashing", types);
  function piece(id) {
    const [r, s] = active(),
      p = s.pieces.find((v) => v.id === id);
    if (!p || p.restricted) return toast("این شخصیت در دسترس نیست");
    const z = p.rules || {},
      d = p.dnd || {},
      t = z.turn || {},
      bag = z.bag || [],
      mods = r.modules;
    const enabled = (k) => mods[k] && !(mods.override && z.skip?.includes(k));
    const load = bag.reduce((x, v) => x + v.qty * v.weight, 0) / 100;
    const capacity = (d.scores?.[0] ?? 10) * 15;
    const speed =
      p.derived?.speed ??
      (enabled("gear") && load > capacity ? 0 : (d.speed ?? 30));
    const speedTotal = speed * (1 + (enabled("actions") ? t.dash || 0 : 0));
    const ac =
      p.derived?.ac ??
      (d.ac ?? 10) +
        (enabled("gear")
          ? bag.reduce((a, b) => a + (b.equipped ? b.ac : 0), 0)
          : 0);
    const ds = d.deathSaves || {},
      slots = Array.from({ length: 9 }, (_, i) =>
        Math.max(0, (d.slots?.[i] || 0) - (z.used?.[i] || 0)),
      );
    const summary = {
      movement:
        Math.max(0, speedTotal - (t.spent || 0)).toFixed(1) +
        " / " +
        speedTotal +
        " ft",
      actions: ["کنش", "اضافه", "واکنش"]
        .map(
          (n, i) => n + (t[["action", "bonus", "reaction"][i]] ? " ×" : " ✓"),
        )
        .join(" · "),
      attack: "AC " + ac + " · " + (p.hp || 0) + " / " + p.max + " HP",
      death: z.dead
        ? "مرده"
        : z.stable
          ? "پایدار"
          : p.hp > 0
            ? "زنده"
            : (ds.successes || 0) + " موفق · " + (ds.failures || 0) + " ناموفق",
      defense: Object.keys(types)
        .filter((k) => z.defenses?.[k] && z.defenses[k] !== "normal")
        .map((k) => types[k])
        .join("، "),
      conditions:
        (z.conditions || []).map((k) => conditions[k]).join("، ") ||
        "بدون وضعیت",
      magic:
        "تمرکز " +
        (z.concentration || "—") +
        " · " +
        slots.reduce((a, b) => a + b, 0) +
        " جایگاه",
      rest: Math.max(0, (d.level || 1) - (z.hd || 0)) + " تاس جان باقی مانده",
      gear: load.toFixed(2) + " / " + capacity + " lb",
      range:
        (z.opportunities?.length || 0) +
        " فرصت · دسترس " +
        (z.reach ?? 5) +
        " ft",
      vision:
        "شعاع " + (z.sight ?? (p.light ? p.light * (s.step || 5) : 60)) + " ft",
      xp: "سطح " + (d.level || 1) + " · " + (d.xp || 0) + " XP",
      sync: "نسخهٔ " + r.revision,
      override:
        "استثناها " + (z.skip || []).map((x) => catalog[x]?.[0]).join("، "),
    };
    open(
      p.name || "شخصیت",
      hint(
        "دور " +
          s.round +
          " · " +
          (s.active === id ? "نوبت این شخصیت" : "خارج نوبت") +
          " · " +
          (p.hp || 0) +
          " / " +
          p.max +
          " HP",
      ) + '<div class="dejRules"></div>',
      null,
      "",
      true,
    );
    const root = content.querySelector(".dejRules");
    for (const k of Object.keys(catalog))
      if (enabled(k) && (host || k !== "override")) {
        const b = btn(catalog[k][0], () => tool(k), root);
        b.innerHTML = card(k, summary[k]);
      }
    btn("فهرست شخصیت‌ها", menu);
    function tool(k) {
      if (k === "sync") return sync();
      const title = catalog[k][0] + " · " + p.name;
      const editable =
        host ||
        (api.canEdit(p, "stats") &&
          !["defense", "conditions", "xp", "override"].includes(k));
      const run = async (data) => {
        const ok = await act("rule", {
          ...data,
          id,
          module: k,
          rev: r.revision,
        });
        if (ok) {
          api.close();
          if (k !== "attack" && k !== "range") setTimeout(() => piece(id), 150);
        }
      };
      const form = (html, fn = run, label = "ثبت") => {
        open(
          title,
          hint(summary[k] || catalog[k][1]) + html,
          editable && fn ? fn : null,
          label,
          true,
        );
        if (!editable)
          content
            .querySelectorAll("input,select")
            .forEach((i) => (i.disabled = true));
        btn("بازگشت به شخصیت", () => piece(id));
      };
      const op = (label, data) => {
        if (editable) btn(label, () => run(data));
      };
      const num = (l, key, val = 0, max = 99999, min = 0) =>
        number(l, key, val, min, max);
      if (k === "movement") {
        form(
          hint(
            "مهره را روی نقشه بکشید. مجموع جابه‌جایی‌ها تا نوبت بعد محاسبه می‌شود.",
          ) + (host ? num("حرکت مصرف‌شده", "amount", t.spent || 0) : ""),
          host ? run : null,
        );
        return;
      }
      if (k === "actions") {
        form(hint("حرکت سریع و عقب‌نشینی هر کدام یک کنش مصرف می‌کنند."), null);
        for (const [opName, l] of Object.entries({
          action: "مصرف کنش",
          bonus: "مصرف کنش اضافه",
          reaction: "مصرف واکنش",
          dash: "دویدن",
          disengage: "عقب‌نشینی امن",
          ...(host ? { reset: "بازنشانی نوبت" } : {}),
        }))
          op(l, { op: opName });
        return;
      }
      if (k === "death") {
        form(
          hint(
            "در صفر جان تاس نجات بیندازید. پس از سه موفقیت شخصیت پایدار می‌شود.",
          ),
          null,
        );
        if (!p.hp && !z.stable && !z.dead) op("انداختن d20", { op: "roll" });
        return;
      }
      if (k === "defense") {
        form(
          Object.keys(types)
            .map((type) =>
              select(types[type], type, z.defenses?.[type] || "normal", {
                normal: "عادی",
                resist: "مقاومت × ½",
                weak: "آسیب‌پذیری × ۲",
                immune: "مصونیت",
              }),
            )
            .join(""),
        );
        return;
      }
      if (k === "conditions") {
        form(
          '<div class="dejRules">' +
            Object.keys(conditions)
              .map((key) =>
                check(conditions[key], key, z.conditions?.includes(key)),
              )
              .join("") +
            "</div>" +
            hint(
              "افسون و ناشنوایی برای داوری مدیر ثبت می‌شوند. وضعیت‌های حرکتی و رزمی روی افزونه‌های مرتبط اثر می‌گذارند.",
            ),
        );
        return;
      }
      if (k === "magic") {
        form(
          field("نام جادو", "name") +
            select(
              "سطح و جایگاه باقی‌مانده",
              "level",
              0,
              Object.fromEntries(
                [
                  "کانتریپ",
                  ...slots.map(
                    (x, i) => i + 1 + " · " + x + " / " + (d.slots?.[i] || 0),
                  ),
                ].map((v, i) => [i, v]),
              ),
            ) +
            select("زمان اجرا", "cost", "action", {
              action: "کنش",
              bonus: "اضافه",
              reaction: "واکنش",
            }) +
            check("تمرکز لازم است", "focus", false),
          run,
          "اجرای جادو",
        );
        if (z.concentration) op("پایان تمرکز", { op: "stop" });
        return;
      }
      if (k === "rest") {
        form(
          hint(
            "استراحت کوتاه حداقل یک ساعت و بلند هشت ساعت است. زمان و پیش‌شرط‌ها را گرداننده بررسی می‌کند.",
          ) +
            row(
              num("تعداد تاس جان", "amount", 0, 20),
              select(
                "تاس",
                "die",
                Number(/d(6|8|10|12)/i.exec(d.hitDice || "")?.[1] || 8),
                { 6: "d6", 8: "d8", 10: "d10", 12: "d12" },
              ),
            ),
          (a) => run({ ...a, op: "short" }),
          "استراحت کوتاه",
        );
        op("استراحت بلند", { op: "long" });
        return;
      }
      if (k === "gear") {
        form(
          hint(
            "هر ۱ پوند حدود ۴۵۴ گرم است. بیش از ظرفیت، حرکت را مسدود می‌کند.",
          ) +
            field("نام وسیله", "name") +
            row(
              num("تعداد", "qty", 1, 999, 1),
              num("وزن هر عدد، پوند", "weight"),
            ) +
            (host ? num("پاداش AC هنگام پوشیدن", "ac", 0, 10, -10) : ""),
          (a) => run({ ...a, op: "add" }),
          "افزودن به کوله",
        );
        bag.forEach((v, index) => {
          const el = document.createElement("div");
          el.className = "dejHint";
          el.textContent =
            v.name +
            " × " +
            v.qty +
            " · " +
            (v.qty * v.weight) / 100 +
            " lb · AC " +
            v.ac +
            (v.equipped ? " ✓" : "");
          content.append(el);
          if (editable) {
            btn(
              v.equipped ? "درآوردن" : "تجهیز",
              () => run({ op: "equip", index }),
              el,
            );
            btn("+", () => run({ op: "qty", index, qty: v.qty + 1 }), el);
            btn("−", () => run({ op: "qty", index, qty: v.qty - 1 }), el);
            btn("حذف", () => run({ op: "delete", index }), el);
          }
        });
        return;
      }
      if (k === "vision") {
        form(
          hint(
            "دید از مهره‌های بازیکن و بر اساس شعاع، زاویه، مه، دیوار و در بسته محاسبه می‌شود.",
          ) +
            (host
              ? num(
                  "شعاع دید به فوت",
                  "sight",
                  z.sight ?? (p.light ? p.light * (s.step || 5) : 60),
                  5000,
                )
              : ""),
          host ? run : null,
        );
        return;
      }
      if (k === "xp") {
        form(
          hint(
            "ارتقا سطح و پاداش مهارت را تغییر می‌دهد. انتخاب قابلیت کلاس و افزایش جان را در برگه ثبت کنید.",
          ) + num("تغییر تجربه", "amount", 0, 10000000, -10000000),
        );
        return;
      }
      if (k === "override") {
        form(
          hint(
            "با علامت زدن هر گزینه، همان قانون برای این شخصیت کنار گذاشته می‌شود.",
          ) +
            '<div class="dejRules">' +
            Object.keys(catalog)
              .filter((x) => !["sync", "override"].includes(x))
              .map((x) =>
                check(catalog[x][0], "skip_" + x, z.skip?.includes(x)),
              )
              .join("") +
            "</div>" +
            row(
              num("سطح", "level", d.level || 1, 20, 1),
              num("XP", "xp", d.xp || 0, 1e8),
              num("جان", "hp", p.hp, p.max),
            ) +
            row(
              num("AC", "ac", d.ac ?? 10),
              num("سرعت", "speed", d.speed ?? 30),
              num(
                "دید",
                "sight",
                z.sight ?? (p.light ? p.light * (s.step || 5) : 60),
              ),
            ) +
            row(
              num("حرکت مصرفی", "spent", t.spent),
              num("دویدن", "dash", t.dash),
              num("تاس مصرفی", "hd", z.hd),
            ) +
            ["action", "bonus", "reaction", "disengage"]
              .map((x, i) =>
                check(
                  [
                    "کنش مصرف شد",
                    "اضافه مصرف شد",
                    "واکنش مصرف شد",
                    "عقب‌نشینی",
                  ][i],
                  x,
                  t[x],
                ),
              )
              .join("") +
            row(
              num("موفق", "successes", ds.successes, 2),
              num("ناموفق", "failures", Math.min(ds.failures || 0, 2), 2),
            ) +
            check("مرده", "dead", z.dead) +
            check("پایدار", "stable", z.stable) +
            field("تمرکز", "focus", z.concentration || "") +
            slots
              .map((_, i) =>
                num(
                  "مصرف سطح " + (i + 1),
                  "used" + i,
                  z.used?.[i] || 0,
                  d.slots?.[i] || 0,
                ),
              )
              .join(""),
        );
        return;
      }
      const targets = s.pieces.filter(
        (q) => q.id !== id && (!q.layer || q.layer === "character"),
      );
      const choices = (list) =>
        select(
          "هدف",
          "target",
          "",
          Object.fromEntries(list.map((q) => [q.id, q.name])),
        );
      const attackFields = () =>
        row(
          num("پاداش حمله", "bonus", 0, 50, -50),
          field("آسیب", "formula", "1d8+3"),
        ) +
        damageTypes() +
        select("وضعیت تاس", "mode", "normal", {
          normal: "عادی",
          adv: "برتری",
          dis: "ضعف",
        });
      if (k === "attack") {
        form(
          targets.length
            ? choices(targets) +
                attackFields() +
                (enabled("range")
                  ? num("برد به فوت", "range", z.reach ?? 5)
                  : "")
            : hint("هدف دیگری در دید نیست."),
          targets.length ? run : null,
          "حمله",
        );
        for (const v of d.attacks || [])
          if (targets.length && editable)
            btn(v.name || "سلاح", () => {
              content.querySelector("[name=bonus]").value =
                parseInt(v.atkBonus) || 0;
              content.querySelector("[name=formula]").value = v.damage || "1d6";
              if (types[v.type])
                content.querySelector("[name=element]").value = v.type;
            });
        return;
      }
      if (k === "range") {
        const opp = targets.filter((q) => z.opportunities?.includes(q.id));
        form(
          hint(
            "پیش‌فرض هر مالک یک گروه است. برای متحدان نام گروه یکسان ثبت کنید.",
          ) +
            (targets.length
              ? choices(targets) + num("برد به فوت", "amount", z.reach ?? 5)
              : ""),
          targets.length ? (a) => run({ ...a, op: "measure" }) : null,
          "بررسی برد",
        );
        if (opp.length && editable)
          btn("حملهٔ فرصت", () =>
            form(
              choices(opp) + attackFields(),
              (a) => run({ ...a, op: "opportunity" }),
              "مصرف واکنش",
            ),
          );
        if (host)
          btn("تعیین گروه و دسترس", () =>
            form(
              field("گروه", "team", z.team || "") +
                num("دسترس به فوت", "reach", z.reach ?? 5),
              (a) => run({ ...a, op: "setup" }),
            ),
          );
      }
    }
  }
  function tags(p, mods) {
    const z = p.rules || {},
      list = [];
    if (mods.conditions && !(mods.override && z.skip?.includes("conditions")))
      for (const x of z.conditions || []) list.push(conditions[x]);
    if (
      mods.death &&
      !(mods.override && z.skip?.includes("death")) &&
      !p.hp &&
      !p.restricted
    )
      list.push(z.dead ? "مرده" : z.stable ? "پایدار" : "نجات مرگ");
    if (
      mods.magic &&
      z.concentration &&
      !(mods.override && z.skip?.includes("magic"))
    )
      list.push("تمرکز");
    if (mods.range && z.opportunities?.length) list.push("حملهٔ فرصت");
    return list.join(" · ");
  }
  api.install({ config, piece, damageTypes, tags });
  api.register("قواعد D&D", menu);
}
