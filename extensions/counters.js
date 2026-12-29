import { t, getLang } from "../i18n.js";

export default function counters(api) {
  const tr = (key) => t(key, undefined, getLang());
  api.register("شمارنده‌های گروه", () => {
    const draw = () => {
      api.open(tr("counters.title"));
      const data = api.read();
      const entries = Object.entries(data);
      for (const [name, rawVal] of entries) {
        const value = Number.isFinite(Number(rawVal)) ? Number(rawVal) : 0;
        const row = document.createElement("div");
        row.className = "row";
        const label = document.createElement("span");
        label.textContent = name + "   " + value;
        row.append(label);
        if (api.host) {
          api.button(row, "plus", tr("counters.inc"), async () => {
            await api.set(name, value + 1);
            draw();
          });
          api.button(row, "minus", tr("counters.dec"), async () => {
            await api.set(name, value - 1);
            draw();
          });
          api.button(row, "trash-2", tr("common.delete"), async () => {
            await api.set(name, null);
            draw();
          });
        }
        api.content.append(row);
      }
      if (!entries.length) {
        const empty = document.createElement("small");
        empty.textContent = tr("counters.empty");
        api.content.append(empty);
      }
      if (api.host) {
        api.button(
          api.content,
          "plus",
          tr("counters.newCounter"),
          () =>
            api.ask(tr("counters.askName"), async (n) => {
              const clean = String(n || "").trim();
              if (!clean) return draw();
              await api.set(clean, 0);
              draw();
            }),
          tr("counters.newCounter"),
          "main",
        );
      }
    };
    draw();
    api.watch(draw);
  });
}
