import { t, getLang } from "../i18n.js";

export default function campaign(api) {
  const tr = (key, vars) => t(key, vars, getLang());
  const el = (tag, text = "") => {
    const n = document.createElement(tag);
    n.textContent = text;
    return n;
  };
  const line = (parent) => {
    const row = el("div", "");
    row.className = "row";
    parent.append(row);
    return row;
  };
  const add = (form, label, name, value, type = "text") => {
    const field = el("label", label);
    const input = el(type === "textarea" ? "textarea" : "input", "");
    if (type !== "textarea") input.type = type;
    input.name = name;
    input.value = value ?? "";
    input.maxLength = type === "textarea" ? 6000 : 50;
    field.append(input);
    form.append(field);
    return input;
  };

  api.register("ساعت و تقویم کمپین", () => {
    const draw = () => {
      const raw = api.read().clock || {};
      const days = Math.max(1, Number(raw.days) || 30);
      const months = Math.max(1, Number(raw.months) || 12);
      const minutesTotal = Math.max(0, Number(raw.minutes) || 480);
      const date = {
        minutes: minutesTotal,
        days,
        months,
        name: raw.name || tr("campaign.calendarDefault"),
      };
      const day = Math.floor(date.minutes / 1440);
      const month = Math.floor(day / date.days);
      const year = Math.floor(month / date.months);
      api.open(tr("campaign.calendarTitle"));
      const p = api.content;
      p.append(
        el("b", date.name),
        el(
          "p",
          tr("campaign.dateFormat", {
            year: year + 1,
            month: 1 + (month % date.months),
            day: 1 + (day % date.days),
          }),
        ),
      );
      const h = el(
        "h2",
        String(Math.floor(date.minutes / 60) % 24).padStart(2, "0") +
          ":" +
          String(date.minutes % 60).padStart(2, "0"),
      );
      h.dir = "ltr";
      h.style.textAlign = "center";
      p.append(h);
      if (api.host) {
        const row = line(p);
        for (const [delta, key] of [
          [-60, "campaign.minus1h"],
          [10, "campaign.plus10m"],
          [60, "campaign.plus1h"],
          [480, "campaign.plus8h"],
        ]) {
          const label = tr(key);
          api.button(
            row,
            "",
            label,
            async () => {
              await api.set("clock", {
                ...date,
                minutes: Math.max(0, date.minutes + delta),
              });
              draw();
            },
            label,
          );
        }
        api.button(
          p,
          "settings",
          tr("campaign.customTime"),
          () => {
            api.open(tr("campaign.configCalendar"));
            const name = add(p, tr("campaign.name"), "title", date.name);
            const fields = [
              [tr("campaign.daysInMonth"), date.days, 1, 365],
              [tr("campaign.monthsInYear"), date.months, 1, 100],
              [tr("campaign.year"), year + 1, 1, 99999],
              [tr("campaign.month"), (month % date.months) + 1, 1, 100],
              [tr("campaign.day"), (day % date.days) + 1, 1, 365],
              [tr("campaign.hour"), Math.floor(date.minutes / 60) % 24, 0, 23],
              [tr("campaign.minute"), date.minutes % 60, 0, 59],
            ];
            const inputs = fields.map(([label, value, min, max], i) => {
              const f = add(p, label, "calendar" + i, value, "number");
              f.min = min;
              f.max = max;
              f.required = true;
              return f;
            });
            api.button(
              p,
              "check",
              tr("campaign.saveTime"),
              async () => {
                if (inputs.some((n) => !n.reportValidity())) return;
                const [dInM, mInY, yr, mo, dy, hr, mn] = inputs.map(
                  (f) => Number(f.value) || 0,
                );
                if (mo > mInY || dy > dInM) {
                  inputs[mo > mInY ? 3 : 4].focus();
                  return;
                }
                const minutes =
                  ((((yr - 1) * mInY + mo - 1) * dInM + dy - 1) * 24 + hr) *
                    60 +
                  mn;
                await api.set("clock", {
                  days: dInM,
                  months: mInY,
                  name: name.value.trim() || tr("campaign.calendarDefault"),
                  minutes: Math.max(0, minutes),
                });
                draw();
              },
              tr("campaign.saveTime"),
              "main",
            );
          },
          tr("campaign.configCalendar"),
        );
      }
      api.watch(draw);
    };
    draw();
  });

  api.register("دفترچه و مرجع کمپین", () => {
    function edit(id, entry = { title: "", tag: "", body: "" }) {
      api.open(tr("campaign.pageTitle"));
      const title = add(api.content, tr("campaign.title"), "title", entry.title);
      const tag = add(api.content, tr("campaign.tag"), "tag", entry.tag);
      const body = add(
        api.content,
        tr("campaign.body"),
        "content",
        entry.body,
        "textarea",
      );
      body.rows = 8;
      api.button(
        api.content,
        "check",
        tr("campaign.savePage"),
        async () => {
          if (!title.value.trim()) return title.focus();
          await api.set(id, {
            title: title.value.trim(),
            tag: tag.value.trim(),
            body: body.value,
          });
          list();
        },
        tr("campaign.savePage"),
        "main",
      );
      if (entry.title && api.host) {
        api.button(
          api.content,
          "trash-2",
          tr("campaign.deletePage"),
          () => {
            api.open(tr("common.confirm"));
            api.content.append(el("p", tr("campaign.deletePageConfirm")));
            api.button(
              api.content,
              "trash-2",
              tr("campaign.deletePage"),
              async () => {
                await api.set(id, null);
                list();
              },
              tr("common.delete"),
              "danger",
            );
            api.button(
              api.content,
              "x",
              tr("common.cancel"),
              () => edit(id, entry),
              tr("common.cancel"),
            );
          },
          tr("campaign.deletePage"),
          "danger",
        );
      }
    }

    function list() {
      api.open(tr("campaign.journalTitle"));
      const q = add(
        api.content,
        tr("campaign.searchPlaceholder"),
        "search",
        "",
      );
      const out = el("div", "");
      api.content.append(out);
      const draw = () => {
        out.replaceChildren();
        const term = q.value.toLowerCase().trim();
        for (const [id, e] of Object.entries(api.read())) {
          if (!id.startsWith("page") || !e || typeof e !== "object") continue;
          const title = String(e.title || "");
          const tag = String(e.tag || "");
          const body = String(e.body || "");
          if (
            term &&
            ![title, tag, body].join(" ").toLowerCase().includes(term)
          )
            continue;
          const d = el("details", "");
          d.append(el("summary", title + (tag ? "  •  " + tag : "")));
          const p = el("p", body);
          p.style.cssText =
            "white-space:pre-wrap;overflow-wrap:anywhere;user-select:text";
          d.append(p);
          if (api.host)
            api.button(
              d,
              "pencil",
              tr("campaign.editPage"),
              () => edit(id, { title, tag, body }),
              tr("common.edit"),
            );
          out.append(d);
        }
        if (!out.children.length) out.textContent = tr("campaign.notFound");
      };
      q.oninput = draw;
      draw();
      if (api.host)
        api.button(
          api.content,
          "plus",
          tr("campaign.newPage"),
          () => edit("page" + Date.now()),
          tr("campaign.newPage"),
          "main",
        );
      api.watch(draw);
    }
    list();
  });
}
