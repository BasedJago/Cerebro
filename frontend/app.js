function tasks(done = false) {
  const all = state.docs.flatMap((d) =>
    d.tasks.map((t) => ({ ...t, path: d.path })),
  );
  page.innerHTML =
    `<div class="heading"><h1>Tarefas</h1><button onclick="tasks(${!done})">${done ? "Ver pendentes" : "Ver concluídas"}</button></div><p>${all.filter((t) => !t.done).length} pendentes · ${all.filter((t) => t.done).length} concluídas</p>` +
    (all
      .filter((t) => t.done === done)
      .map(
        (t) =>
          `<button class="item result" data-note="${esc(t.path)}" data-line="${t.line}">${icon(done ? "circle-check" : "circle-dot")}<span>${esc(t.title)}<small>${esc(t.path)} · linha ${t.line}</small></span></button>`,
      )
      .join("") ||
      "<p>Use <code>- [ ]</code> no começo de uma linha para registrar tarefas em qualquer nota.</p>");
}
function health() {
  const linked = new Set(state.graph.nodes);
  const groups = {
    "Links sem destino": state.docs.flatMap((d) =>
      d.refs
        .filter((l) => !l.target)
        .map((l) =>
          listButton(d.path, `<small>→ ${esc(l.ref)}</small>`, l.line),
        ),
    ),
    "Notas isoladas": state.docs
      .filter((d) => !linked.has(d.path))
      .map((d) => listButton(d.path)),
    "Nomes ou aliases repetidos": state.ambiguous.map(esc),
    "Propriedades inválidas": state.docs
      .filter((d) => d.error)
      .map((d) => listButton(d.path)),
    "Itens ignorados": state.issues.map(esc),
  };
  page.innerHTML =
    `<h1>Diagnóstico</h1><p>${esc(state.warning || state.engine + " · índice atualizado")}</p><div class="row"><button onclick="reload(true)">${icon("refresh-cw")}Reconstruir índice</button><button id="report">Exportar contagens</button></div>` +
    Object.entries(groups)
      .map(
        ([k, v]) =>
          `<details><summary>${k}<small>${v.length}</small></summary>${v.map((x) => "<div>" + x + "</div>").join("")}</details>`,
      )
      .join("");
  $("#report").onclick = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob(
        [
          JSON.stringify(
            Object.fromEntries(
              Object.entries(groups).map(([k, v]) => [k, v.length]),
            ),
            null,
            2,
          ),
        ],
        { type: "application/json" },
      ),
    );
    a.download = "diagnostico.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
}
function highlighted(s, q) {
  const words = (q.match(/"[^"]+"|\S+/g) || [])
    .filter((t) => !t.includes(":"))
    .map((t) => normalize(t.replaceAll('"', "")))
    .filter(Boolean)
    .map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  if (!words.length) return esc(s);
  let html = "",
    pos = 0;
  for (const m of normalize(s).matchAll(new RegExp(words.join("|"), "g"))) {
    html +=
      esc(s.slice(pos, m.index)) +
      "<mark>" +
      esc(s.slice(m.index, m.index + m[0].length)) +
      "</mark>";
    pos = m.index + m[0].length;
  }
  return html + esc(s.slice(pos));
}
function picker(title, initial, body, fill) {
  modal(
    title,
    `<input id="query" autocomplete="off" placeholder="Digite para filtrar…" value="${esc(initial)}">${body}<div id="matches" class="scroll"></div>`,
  );
  const q = $("#query"),
    box = $("#matches");
  q.oninput = () => fill(q.value, box);
  q.onkeydown = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      box.querySelector("button")?.click();
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      box.querySelector("button")?.focus();
    }
  };
  box.onkeydown = (e) => {
    if (!["ArrowUp", "ArrowDown"].includes(e.key)) return;
    e.preventDefault();
    const b = [...box.querySelectorAll("button")];
    (b[b.indexOf(e.target) + (e.key === "ArrowUp" ? -1 : 1)] || q).focus();
  };
  q.oninput();
}
function quick(str = "", insertLink = null) {
  picker(insertLink ? "Inserir vínculo" : "Abrir nota", str, "", (q, box) => {
    const rows = state.docs
      .filter((d) =>
        normalize(d.path + " " + d.aliases.join(" ")).includes(normalize(q)),
      )
      .sort(
        (a, b) =>
          Number(ws.recent.includes(b.path)) -
          Number(ws.recent.includes(a.path)),
      );
    box.innerHTML =
      rows.map((d) => listButton(d.path)).join("") ||
      "<p>Nenhuma nota correspondente.</p>";
    if (insertLink)
      box.onclick = (e) => {
        const b = e.target.closest("[data-note]");
        if (b) {
          e.stopPropagation();
          dialog.close();
          insertLink(b.dataset.note);
        }
      };
  });
}
function linkDialog(wiki = false) {
  if (!draft || view !== "note") return;
  const start = area.selectionStart,
    end = area.selectionEnd;
  quick("", (p) => {
    const a = dir(active).split("/").filter(Boolean),
      b = p.split("/");
    while (a.length && a[0] === b[0]) {
      a.shift();
      b.shift();
    }
    const rel = [...a.map(() => ".."), ...b]
      .join("/")
      .replaceAll("%", "%25")
      .replaceAll("#", "%23");
    const text = wiki
      ? p.slice(0, -3) + "]]"
      : "[" +
        (area.value.slice(start, end) || displayTitle(p)) +
        "](<" +
        rel +
        ">)";
    area.setRangeText(text, start, end, "end");
    area.focus();
    edit();
  });
}
function palette() {
  picker("Comandos", "", "", (q, box) => {
    box.innerHTML = Object.entries(commands)
      .filter(([k, [t]]) => normalize(t).includes(normalize(q)))
      .map(
        ([k, [t]]) =>
          `<button class="item" data-cmd="${k}">${t}<kbd>${esc(keys[k])}</kbd></button>`,
      )
      .join("");
    $$("[data-cmd]").forEach(
      (b) =>
        (b.onclick = () => {
          dialog.close();
          commands[b.dataset.cmd][2]();
        }),
    );
  });
}
let searchId = 0;
function search(initial = "") {
  let timer;
  picker(
    "Pesquisar",
    initial,
    `<div class="row"><select id="rank"><option value="rank">Relevância</option><option value="nome">Nome</option><option value="data">Última alteração</option></select><button id="pin">${icon("pin")}Fixar / soltar</button></div><small>Combine texto, "frase exata", tag:tema, pasta:"Meus projetos", nome:ata ou prop:status=ativo.</small>`,
    (q, box) => {
      clearTimeout(timer);
      const id = ++searchId;
      if (!q.trim()) {
        box.innerHTML =
          [...new Set([...ws.pinned, ...ws.history])]
            .map(
              (t) =>
                `<button class="item" data-history="${esc(t)}">${icon(ws.pinned.includes(t) ? "pin" : "clock-3")}${esc(t)}</button>`,
            )
            .join("") || "<p>Pesquise no texto e nos caminhos das notas.</p>";
        $$("[data-history]").forEach(
          (b) =>
            (b.onclick = () => {
              $("#query").value = b.dataset.history;
              $("#query").oninput();
            }),
        );
        return;
      }
      box.innerHTML = "<p>Pesquisando…</p>";
      timer = setTimeout(async () => {
        if (!box.isConnected) return;
        const rows = await api(
          "/api/search?" + new URLSearchParams({ q, sort: $("#rank").value }),
        );
        if (id !== searchId) return;
        box.innerHTML =
          `<small>${rows.length} resultado(s)</small>` +
          rows
            .map(
              (r) =>
                `<button class="back" data-note="${esc(r.path)}" data-line="${r.line}"><b>${highlighted(r.path, q)} · ${r.line}</b><small>${highlighted(r.snippet, q)}</small></button>`,
            )
            .join("");
        box.onclick = () => {
          ws.history = [q, ...ws.history.filter((t) => t !== q)].slice(0, 14);
          persist();
        };
      }, 140);
    },
  );
  $("#rank").onchange = $("#query").oninput;
  $("#pin").onclick = () => {
    const q = $("#query").value.trim();
    if (!q) return;
    ws.pinned = ws.pinned.includes(q)
      ? ws.pinned.filter((t) => t !== q)
      : [q, ...ws.pinned];
    persist();
    toast(ws.pinned.includes(q) ? "Pesquisa fixada" : "Pesquisa solta");
  };
}
function models() {
  closeSettings();
  modal(
    "Preparar cérebro",
    "<p>Confira os arquivos antes de criar. Notas existentes serão mantidas.</p>" +
      Object.entries(modelTitles)
        .map(
          ([k, t]) =>
            `<button class="item" data-model="${k}">${icon("layers")}${t}</button>`,
        )
        .join(""),
  );
  $$("[data-model]").forEach(
    (b) =>
      (b.onclick = () => {
        const k = b.dataset.model;
        if (k === "blank") return confirmAction("Usar em branco", "<p>Nenhum arquivo será criado. Os arquivos existentes serão preservados.</p>", "Concluir", () => dialog.close());
        return k === "complex" ? createComplexTemplate() : createTemplate(k);
      }),
  );
}
function installModel(all) {
  const items = all.filter(([p]) => !files.has(p));
  confirmAction(
    "Criar " + items.length + " arquivos",
    `<div class="scroll">${all.map(([p]) => `<div>${files.has(p) ? "Manter" : "Criar"} · ${esc(p)}</div>`).join("")}</div>`,
    "Criar estrutura",
    async () => {
      try {
        for (const [path, text] of items)
          await post("/api/note", {
            path,
            content: wikiToMarkdown(text, path),
          });
      } finally {
        dialog.close();
        await refresh();
        go("home");
      }
      if (files.has("README.md")) openNote("README.md");
    },
  );
}

function openSettings(required = false, tab = "general") {
  $("#settings-title").textContent = required
    ? "Abra seu cérebro"
    : "Configurações";
  $("#settings-modal").classList.remove("hidden");
  document.querySelector(`[data-setting-tab="${tab}"]`).click();
  $("#settings-description").textContent = required
    ? state.warning || "Selecione ou crie uma pasta para começar."
    : "Selecione uma pasta existente ou informe um novo caminho.";
  renderVaults();
  $("#vault-input").value = state.vault || "";
  $$("main,#top").forEach((el) => (el.inert = true));
  $("#close-settings").hidden = $("#cancel-settings").hidden = required;
  $$("#import,#export,#models").forEach((b) => (b.disabled = !state.valid));
  $("#settings-modal").classList.toggle("first", required);
  $("#save-settings").textContent = required
    ? "Abrir cérebro"
    : "Usar esta pasta";
}
function closeSettings() {
  if (!state.valid || $(".settings-layout").inert) return;
  $("#settings-modal").classList.add("hidden");
  $$("main,#top").forEach((el) => (el.inert = false));
}
function renderVaults() {
  const paths = settings.vaults || [];
  $("#vault-list").previousElementSibling.hidden = paths.length === 0;
  for (const target of [$("#vault-list"), $("#vault-menu")]) {
    target.replaceChildren();
    for (const path of paths) {
      const row = document.createElement("div");
      row.className = "vault-row";
      const open = document.createElement("button");
      open.className = "item result";
      const active = state.valid && path === state.vault;
      open.innerHTML = icon(active ? "check" : "layers") +
        "<span><strong>" + esc(base(path.replaceAll("\\\\", "/"))) +
        "</strong><small>" + esc(path) + "</small></span>";
      open.title = path;
      open.onclick = () => {
        $("#vault-menu").hidePopover();
        if (active) return;
        openSettings(!state.valid);
        $("#vault-input").value = path;
        saveSettings(true);
      };
      row.append(open);
      if (!active && target.id === "vault-list") {
        const remove = document.createElement("button");
        remove.textContent = "Descadastrar";
        remove.onclick = () => changeRegistry(path, true);
        row.append(remove);
      }
      target.append(row);
    }
  }
  const manage = document.createElement("button");
  manage.className = "item";
  manage.textContent = "Gerenciar vaults…";
  manage.onclick = () => {
    $("#vault-menu").hidePopover();
    openSettings(!state.valid);
  };
  $("#vault-menu").append(manage);
}
async function changeRegistry(path, remove = false) {
  try {
    const result = await post("/api/registry", {path, remove});
    settings.vaults = result.vaults;
    renderVaults();
    toast(remove ? "Cadastro removido" : "Pasta cadastrada");
  } catch (e) { toast(e.message); }
}
$("#register-vault").onclick = () => changeRegistry($("#vault-input").value.trim());
$("#vault-menu").addEventListener("beforetoggle", event => {
  if (event.newState !== "open") return;
  renderVaults();
  const bounds = $("#vault").getBoundingClientRect();
  Object.assign($("#vault-menu").style, {left: bounds.left + "px", top: bounds.bottom + "px"});
});
async function chooseFolder() {
  if (window.pywebview?.api?.select_vault)
    return window.pywebview.api.select_vault();
  return prompt("Digite o caminho completo da pasta") || "";
}
async function saveSettings(registered = false) {
  const button = $("#save-settings");
  if (button.disabled) return;
  if (window.hasChanges())
    return toast("Salve ou descarte as edições antes de trocar de cérebro.");
  const path = $("#vault-input").value.trim();
  const label = button.textContent;
  button.disabled = true;
  button.textContent = "Abrindo e indexando…";
  $(".settings-layout").inert = true;
  try {
    await queue;
    await post("/api/vault", { path, registered: registered === true });
    settings.vaults = (await api("/api/settings")).vaults;
    state.valid = false;
    await refresh();
    if (!state.valid) return openSettings(true);
    $(".settings-layout").inert = false;
    closeSettings();
    workspace();
  } catch (e) {
    $("#settings-description").textContent = e.message;
    toast(e.message);
  } finally {
    $(".settings-layout").inert = false;
    button.textContent = state.valid ? label : "Abrir cérebro";
    button.disabled = false;
  }
}
async function transfer(action) {
  const path = await chooseFolder();
  if (!path) return;
  const importing = action === "import";
  closeSettings();
  confirmAction(
    importing ? "Importar notas Markdown" : "Exportar cérebro",
    `<p>${esc(path)}</p>${importing ? '<p>Serão copiados apenas arquivos novos, preservando as subpastas.</p><label><input id="backup" type="checkbox" checked> Fazer uma cópia de segurança antes de importar</label>' : "<p>Uma nova pasta com a data e a hora será criada nesse local.</p>"}`,
    importing ? "Importar" : "Exportar",
    async () => {
      const res = await post("/api/" + action, {
        path,
        backup: $("#backup")?.checked,
      });
      dialog.close();
      await reload();
      toast(
        importing
          ? res.count + " importados · " + res.skipped + " ignorados"
          : res.path,
      );
    },
  );
}
function shortcuts() {
  keys = Object.fromEntries(
    Object.entries(commands).map(([k, c]) => [k, settings.keys?.[k] || c[1]]),
  );
  $("#key-list").innerHTML = Object.entries(commands)
    .map(
      ([k, [label]]) =>
        `<button class="item" data-key="${k}">${esc(label)}<kbd>${esc(keys[k])}</kbd></button>`,
    )
    .join("");
  $$("[data-key]").forEach(
    (b) =>
      (b.onkeydown = (e) => {
        if (
          (!e.altKey && !e.ctrlKey) ||
          ["Control", "Shift", "Alt"].includes(e.key)
        )
          return;
        e.preventDefault();
        e.stopPropagation();
        const value = keyName(e);
        if (Object.values(keys).includes(value))
          return toast("Atalho já utilizado.");
        keys[b.dataset.key] = value;
        config({ keys });
        shortcuts();
      }),
  );
  $("#search kbd").textContent = keys.search;
}
const keyName = (e) =>
  (e.ctrlKey || e.metaKey ? "Ctrl+" : "") +
  (e.altKey ? "Alt+" : "") +
  (e.shiftKey ? "Shift+" : "") +
  e.key.toUpperCase();
document.addEventListener("keydown", (e) => {
  if (dialog.open) return;
  if (!$("#settings-modal").classList.contains("hidden")) {
    if (e.key === "Escape") closeSettings();
    return;
  }
  const id = Object.keys(keys).find((k) => keys[k] === keyName(e));
  if (id) {
    e.preventDefault();
    if (!state.valid) return openSettings(true);
    commands[id][2]();
  }
});
document.addEventListener("click", async (e) => {
  const more = e.target.closest("[data-more]");
  if (more) return menu(more.dataset.more);
  const b = e.target.closest("button");
  if (!b) return;
  const d = b.dataset;
  if (d.note) {
    dialog.close();
    openNote(d.note, +d.line || 0);
  }
  if (d.close) closeTab(d.close);
  if (d.folder) selectFolder(d.folder);
  if (d.crumb !== undefined) {
    document.body.classList.remove("noside");
    selectFolder(d.crumb, false);
  }
  if (d.tag) search("tag:" + d.tag);
  if (d.mode) setMode(d.mode);
  if (d.jump) jump(+d.jump);
  if (d.peek) {
    const note = await read(d.peek);
    modal(
      d.peek,
      `<pre>${esc(note.content.slice(0, 2500))}</pre>${listButton(d.peek)}`,
    );
  }
});
$("#side").onclick = () => document.body.classList.toggle("noside");
$("#context-btn").onclick = () => editor.classList.toggle("toggle-context");
$("#reset-keys").onclick = () => {
  config({ keys: {} });
  shortcuts();
};
$("#settings").onclick = () => openSettings(!state.valid);
$("#cancel-settings").onclick = $("#close-settings").onclick = closeSettings;
$("#save-settings").onclick = saveSettings;
$("#vault-input").onkeydown = (e) => {
  if (e.key === "Enter") saveSettings();
};
$("#browse-vault").onclick = async () => {
  const p = await chooseFolder();
  if (p) $("#vault-input").value = p;
};
$("#import").onclick = () => transfer("import");
$("#export").onclick = () => transfer("export");
$("#models").onclick = models;
$("#commands").onclick = palette;
$("#search").onclick = () => search();
$("#newnote").onclick = () => create();
$("#newfolder").onclick = () => create(true);
$("#save").onclick = () => save();
$("#status").onclick = () => (state.warning ? go("health") : reload());
async function init() {
  $$(".settings-tab").forEach((b, i) =>
    b.insertAdjacentHTML(
      "afterbegin",
      icon(["folder", "palette", "network", "pencil", "keyboard"][i]),
    ),
  );
  if (innerWidth <= 670) document.body.classList.add("noside");
  $$("[data-icon]").forEach((i) => (i.outerHTML = icon(i.dataset.icon)));
  settings = await api("/api/settings");
  initAppearance(settings.preferences);
  shortcuts();
  initViews();
  await refresh();
  if (!state.valid) return openSettings(true);
  workspace();
}
init().catch((e) => {
  state.warning = e.message;
  openSettings(true);
});
window.addEventListener("focus", () => {
  if (
    !dialog.open &&
    state.valid &&
    $("#settings-modal").classList.contains("hidden") &&
    !window.hasChanges()
  )
    reload();
});
