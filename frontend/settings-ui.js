function initAppearance(initial) {
  const $ = (s) => document.querySelector(s);
  const defaults = {
    theme: "light",
    accent: "#6558d9",
    uiFont: "system",
    uiSize: 14,
    density: "comfortable",
    surface: "soft",
    radius: 12,
    sidebar: 254,
    right: 265,
    motion: true,
    gradient: true,
    editorFont: "mono",
    editorSize: 14,
    line: 19,
    editorWidth: 850,
  };
  let prefs = { ...defaults },
    timer;
  const map = {
    "pref-theme": "theme",
    "pref-accent": "accent",
    "pref-ui-font": "uiFont",
    "pref-ui-size": "uiSize",
    "pref-density": "density",
    "pref-surface": "surface",
    "pref-radius": "radius",
    "pref-sidebar": "sidebar",
    "pref-right": "right",
    "pref-motion": "motion",
    "pref-gradient": "gradient",
    "pref-editor-font": "editorFont",
    "pref-editor-size": "editorSize",
    "pref-line": "line",
    "pref-editor-width": "editorWidth",
  };
  function valueOf(el, key) {
    return el.type === "checkbox"
      ? el.checked
      : el.type === "range"
        ? Number(el.value)
        : el.value;
  }
  function contrast() {
    const rgb = prefs.accent
      .match(/[0-9a-f]{2}/gi)
      ?.map((hex) => parseInt(hex, 16) / 255);
    if (!rgb) return;
    const light = rgb.reduce(
      (sum, c, i) =>
        sum +
        [0.2126, 0.7152, 0.0722][i] *
          (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4),
      0,
    );
    document.documentElement.style.setProperty(
      "--on-accent",
      light > 0.2 ? "#121322" : "#fff",
    );
  }
  function fill() {
    for (const [id, key] of Object.entries(map)) {
      const el = $("#" + id);
      if (el) el[el.type === "checkbox" ? "checked" : "value"] = prefs[key];
    }
    syncLabels();
    apply();
  }
  function syncLabels() {
    [
      ["pref-ui-size", "ui-size-value", (v) => v + " px"],
      ["pref-radius", "radius-value", (v) => v + " px"],
      ["pref-sidebar", "sidebar-value", (v) => v + " px"],
      ["pref-right", "right-value", (v) => v + " px"],
      ["pref-editor-size", "editor-size-value", (v) => v + " px"],
      ["pref-line", "line-value", (v) => (v / 10).toFixed(1)],
      ["pref-editor-width", "editor-width-value", (v) => v + " px"],
    ].forEach(([a, b, f]) => {
      const el = $("#" + a),
        out = $("#" + b);
      if (el && out) out.value = f(el.value);
    });
    const accent = $("#accent-value");
    if (accent) accent.textContent = prefs.accent.toUpperCase();
  }
  function apply() {
    const root = document.documentElement;
    root.style.setProperty("--accent", prefs.accent);
    root.style.setProperty("--accent2", prefs.accent);
    root.style.setProperty("--radius", prefs.radius + "px");
    root.style.setProperty(
      "--ui-font",
      prefs.uiFont === "system"
        ? 'Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
        : prefs.uiFont,
    );
    root.style.setProperty("--ui-size", prefs.uiSize + "px");
    root.style.setProperty("--sidebar-width", prefs.sidebar + "px");
    root.style.setProperty("--right-width", prefs.right + "px");
    root.style.setProperty(
      "--density-y",
      prefs.density === "compact"
        ? "5px"
        : prefs.density === "spacious"
          ? "10px"
          : "7px",
    );
    root.style.setProperty("--editor-width", prefs.editorWidth + "px");
    root.style.setProperty("--editor-size", prefs.editorSize + "px");
    root.style.setProperty("--editor-line", prefs.line / 10);
    root.style.setProperty(
      "--editor-font",
      prefs.editorFont === "mono"
        ? "ui-monospace,SFMono-Regular,Consolas,monospace"
        : prefs.editorFont === "system"
          ? 'Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif'
          : prefs.editorFont,
    );
    root.style.setProperty("--corner", prefs.radius + "px");
    const effective =
      prefs.theme === "system"
        ? matchMedia("(prefers-color-scheme: dark)").matches
          ? "dark"
          : "light"
        : prefs.theme;
    document.body.dataset.theme = effective;
    document.body.dataset.surface = prefs.surface;
    document.body.classList.toggle("no-motion", !prefs.motion);
    document.body.classList.toggle("no-gradient", !prefs.gradient);
    $("#settings-modal")?.classList.toggle(
      "settings-dark",
      effective === "dark",
    );
  }
  async function persist() {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        await config({ preferences: prefs });
      } catch (e) {
        toast("Não foi possível salvar config.ini: " + e.message);
      }
    }, 250);
  }
  for (const [id, key] of Object.entries(map)) {
    const el = $("#" + id);
    if (!el) continue;
    el.addEventListener("input", () => {
      prefs[key] = valueOf(el, key);
      syncLabels();
      apply();
    });
    el.addEventListener("change", () => {
      prefs[key] = valueOf(el, key);
      syncLabels();
      apply();
      persist();
    });
  }
  document.querySelectorAll(".settings-tab").forEach(
    (b) =>
      (b.onclick = () => {
        document.querySelector("#save-settings").hidden =
          b.dataset.settingTab !== "general";
        document
          .querySelectorAll(".settings-tab")
          .forEach((x) => x.classList.toggle("active", x === b));
        document
          .querySelectorAll(".settings-page")
          .forEach((p) =>
            p.classList.toggle(
              "active",
              p.dataset.settingPage === b.dataset.settingTab,
            ),
          );
      }),
  );
  $("#pref-accent").addEventListener("input", contrast);
  $("#reset-appearance").onclick = () => {
    prefs = { ...defaults };
    fill();
    contrast();
    persist();
  };
  prefs = { ...defaults, ...initial };
  fill();
  contrast();
  matchMedia("(prefers-color-scheme: dark)").onchange = apply;
}
