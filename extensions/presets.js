import { t, getLang } from "../i18n.js";

export default function presets(api) {
  const tr = (key) => t(key, undefined, getLang());
  api.register("موقعیت‌های دوربین", () => {
    const draw = () => {
      api.open(tr("presets.title"));
      const data = api.read();
      const entries = Object.entries(data);
      for (const [name, value] of entries) {
        if (!value || typeof value !== "object") continue;
        const row = document.createElement("div");
        row.className = "row";
        api.button(
          row,
          "map-pin",
          name,
          () => {
            api.jump(value);
            api.close();
          },
          name,
        );
        if (api.host) {
          api.button(row, "trash-2", tr("common.delete"), async () => {
            await api.set(name, null);
            draw();
          });
        }
        api.content.append(row);
      }
      if (!entries.length) {
        const empty = document.createElement("small");
        empty.textContent = tr("presets.empty");
        api.content.append(empty);
      }
      if (api.host) {
        api.button(
          api.content,
          "plus",
          tr("presets.saveView"),
          () =>
            api.ask(tr("presets.askName"), async (n) => {
              const clean = String(n || "").trim();
              if (!clean) return draw();
              await api.set(clean, api.camera());
              draw();
            }),
          tr("presets.saveView"),
          "main",
        );
      }
    };
    draw();
    api.watch(draw);
  });
}
