"use strict";
const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)];
const esc = (x) =>
  String(x ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const icon = (name) =>
  `<svg class="icon" aria-hidden="true"><use href="icons.svg#i-${name}"/></svg>`;
const base = (p) => p.split("/").at(-1),
  dir = (p) => p.split("/").slice(0, -1).join("/"),
  stem = (p) => base(p).replace(/\.md$/i, "");
const normalize = (s) =>
  s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
const date = (t) =>
  new Date(t * 1000).toLocaleDateString("pt-BR", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
const token = $("meta[name=session]").content;
const page = $("#page"),
  editor = $("#editor"),
  area = $("#content"),
  dialog = $("#dialog");
let state = { valid: false, docs: [], dirs: {} },
  settings = {},
  ws = {},
  files = new Map(),
  incoming = new Map();
let active = "",
  folder = "",
  view = "home",
  mode = "edit",
  collapsed = new Set(),
  tabs = new Map(),
  draft = null;
let toastTimer,
  previewTimer,
  previewSeq = 0,
  requestId = 0,
  refreshId = 0,
  queue = Promise.resolve(),
  loading = false;
const pages = {
  home: ["house", "Início"],
  graph: ["network", "Explorar memória"],
  favorites: ["star", "Favoritos"],
  tasks: ["list-checks", "Tarefas"],
  health: ["activity", "Diagnóstico"],
};
const commands = {
  search: ["Pesquisar", "Ctrl+K", () => search()],
  open: ["Abrir nota", "Ctrl+O", () => quick()],
  palette: ["Comandos", "Ctrl+P", () => palette()],
  new: ["Nova nota", "Ctrl+N", () => create()],
  folder: ["Nova pasta", "Ctrl+Shift+N", () => create(true)],
  save: ["Salvar nota", "Ctrl+S", () => save()],
  link: ["Inserir link", "Ctrl+L", () => linkDialog()],
  graph: ["Explorar memória", "Ctrl+G", () => go("graph")],
  home: ["Início", "Alt+H", () => go("home")],
  read: [
    "Alternar leitura",
    "Ctrl+E",
    () => {
      if (view === "note") setMode(mode === "read" ? "edit" : "read");
    },
  ],
  settings: ["Configurações", "Ctrl+,", () => openSettings()],
  reload: ["Atualizar arquivos", "Alt+R", () => reload()],
  undo: ["Desfazer movimentação ou exclusão", "Alt+Z", () => undo()],
};
let keys = {};
function toast(msg) {
  clearTimeout(toastTimer);
  $("#toast").textContent = msg;
  $("#toast").classList.add("show");
  toastTimer = setTimeout(() => $("#toast").classList.remove("show"), 4200);
}
window.addEventListener("unhandledrejection", (e) => {
  if (dialog.open) {
    dialog.querySelector(".warning")?.remove();
    dialog.insertAdjacentHTML(
      "beforeend",
      '<p class="warning">' + esc(e.reason?.message) + "</p>",
    );
  } else toast(e.reason?.message || "Falha na operação");
});
async function api(url, data) {
  const response = await fetch(url, {
    headers: { "X-Session": token, "Content-Type": "application/json" },
    ...(data
      ? {
          method: "POST",
          body: JSON.stringify({ vault: state.vault, ...data }),
        }
      : {}),
  });
  if (response.status === 403)
    throw Error("Sessão encerrada. Reabra o programa.");
  const result = await response.json();
  if (!response.ok) throw Error(result.error);
  return result;
}
const post = api;
function config(update) {
  Object.assign(settings, update);
  const snapshot = structuredClone(update);
  queue = queue
    .then(() => api("/api/preferences", snapshot))
    .catch((e) => toast("Erro ao gravar configurações. " + e.message));
  return queue;
}
function persist() {
  if (!state.valid) return;
  ws.tabs = [...tabs.keys()];
  ws.active = active;
  config({ workspace: { ...settings.workspace, [state.vault]: ws } });
}
function modal(title, body, focus = "input") {
  dialog.innerHTML = `<header class="row"><h2>${esc(title)}</h2><button class="close" aria-label="Fechar">${icon("x")}</button></header>${body}`;
  $(".close").onclick = () => dialog.close();
  if (!dialog.open) dialog.showModal();
  dialog.querySelector(focus)?.focus();
}
function actions(label) {
  return `<div class="actions"><button type="button" onclick="dialog.close()">Cancelar</button><button class="primary" id="accept">${esc(label)}</button></div>`;
}
function confirmAction(title, body, label, fn) {
  modal(title, body + actions(label), "#accept");
  $("#accept").onclick = async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await fn();
    } finally {
      btn.disabled = false;
    }
  };
}
function listButton(p, info = "", line = 0) {
  return `<button class="item result" data-note="${esc(p)}" data-line="${line}" title="${esc(p)}">${icon("file-text")}<span><strong>${esc(stem(p))}</strong><small>${esc(dir(p) || "Raiz")}</small></span>${info}</button>`;
}
function displayTitle(p) {
  return /^readme\.md$/i.test(base(p)) ? base(dir(p)) || "Início" : stem(p);
}
async function refresh(rebuild = false) {
  const id = ++refreshId,
    s = await api("/api/state" + (rebuild ? "?rebuild=1" : ""));
  if (id !== refreshId) return;
  if (!s.valid && state.valid) {
    toast(s.warning);
    return;
  }
  state = s;
  files = new Map(s.docs.map((d) => [d.path, d]));
  incoming = new Map();
  for (const d of s.docs)
    for (const l of d.refs)
      if (l.target && l.target !== d.path) {
        if (!incoming.has(l.target)) incoming.set(l.target, []);
        incoming.get(l.target).push({ ...l, path: d.path });
      }
  $("#vault-name").textContent = s.valid
    ? s.vault.split(/[\\/]/).at(-1)
    : "Abrir cérebro";
  $("#vault").title = s.vault || "Escolher pasta";
  $("#status").innerHTML =
    icon(s.warning ? "circle-alert" : "refresh-cw") +
    (s.warning ? "Ver aviso" : s.docs.length + " notas · " + s.engine);
  $("#status").title = s.warning || "Atualizar arquivos";
  if (s.warning && s.valid) toast(s.warning);
  if (ws.order) tree();
}
async function reload(rebuild = false) {
  if (!state.valid || loading) return;
  loading = true;
  $("#status").textContent = "Atualizando…";
  try {
    await refresh(rebuild);
    for (const [p, t] of tabs) {
      if (!t || t.busy) continue;
      if (!files.has(p)) {
        t.external = true;
        continue;
      }
      if (t.stamp !== files.get(p)?.mtime || rebuild) {
        const fresh = await read(p);
        if (fresh.rev !== t.rev) {
          if (dirty(t)) t.external = true;
          else
            Object.assign(t, fresh, {
              original: fresh.content,
              external: false,
            });
        }
        t.stamp = files.get(p)?.mtime;
      }
    }
    if (view === "note" && draft) {
      if (area.value !== draft.content) area.value = draft.content;
      updatePreview();
      savedState();
      renderTabs();
    } else go(view);
  } finally {
    loading = false;
  }
}
function workspace() {
  ws = {
    favorites: [],
    recent: [],
    pinned: [],
    history: [],
    order: [],
    sort: "nome",
    ...settings.workspace?.[state.vault],
  };
  tabs.clear();
  active = "";
  draft = null;
  folder = "";
  collapsed.clear();
  resetVisuals();
  for (const p of ws.tabs || []) if (files.has(p)) tabs.set(p, null);
  go("home");
  if (ws.active && files.has(ws.active)) openNote(ws.active);
}
function go(id) {
  if (!state.valid) return openSettings(true);
  requestId++;
  view = id;
  editor.hidden = true;
  page.hidden = false;
  page.scrollTop = 0;
  page.className = id;
  renderTabs();
  stopGraph();
  tree();
  if (id === "graph") return showVisuals();
  if (id === "home") return home();
  if (id === "health") return health();
  if (id === "tasks") return tasks();
  if (id === "favorites")
    page.innerHTML = `<h1>Favoritos</h1>${
      ws.favorites
        .filter((p) => files.has(p))
        .map((p) => listButton(p))
        .join("") ||
      "<p>Marque a estrela na barra da nota para encontrá-la aqui.</p>"
    }`;
}
function home() {
  const modified = [...state.docs].sort((a, b) => b.mtime - a.mtime),
    topTags = new Map();
  for (const d of modified)
    for (const tag of d.tags) topTags.set(tag, (topTags.get(tag) || 0) + 1);
  const tags = [...topTags].sort((a, b) => b[1] - a[1]).slice(0, 14);
  const recents = [...new Set([...ws.recent, ...modified.map((d) => d.path)])]
    .filter((p) => files.has(p))
    .slice(0, 10);
  const linked = state.graph.nodes.length;
  page.innerHTML = `<div class="heading"><div><small>${esc(new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }))}</small><h1>${esc($("#vault-name").textContent)}</h1></div>
 <button onclick="daily()">${icon("calendar-days")}Nota de hoje</button></div>
 <div class="hero"><div><b>${icon("network")} Memória conectada</b>
 <div class="numbers">${[
   [files.size, "Notas"],
   [state.graph.edges.length, "Ligações"],
   [topTags.size, "Tags"],
 ]
   .map(([n, t]) => `<span><strong>${n}</strong>${t}</span>`)
   .join("")}</div>
 <button onclick="go('graph')">Explorar memória ${icon("arrow-up-right")}</button></div>
 ${linked ? '<div id="mini"></div>' : '<div class="art"></div>'}</div>
 ${state.warning ? `<p class="warning">${esc(state.warning)}</p>` : ""}
 ${!files.size || !files.has("AGENTS.md") ? `<div class="hint row"><span>${files.size ? "Adicionar guias e um AGENTS.md" : "Comece com uma estrutura de notas conectadas"}</span><button onclick="models()">Ver protótipos</button></div>` : ""}
 <div class="columns"><section><h2>${ws.recent.length ? "Continue de onde parou" : "Alteradas recentemente"}</h2>
 ${recents.map((p) => listButton(p, `<small>${date(files.get(p).mtime)}</small>`)).join("") || "<p>Crie sua primeira nota ou importe uma pasta Markdown nas configurações.</p>"}</section>
 <section><h2>Atalhos</h2>
 ${[
   ["new", "file-plus-2"],
   ["open", "search"],
   ["palette", "command"],
 ]
   .map(
     ([k, i]) =>
       `<button class="item" onclick="commands['${k}'][2]()">${icon(i)}${commands[k][0]}<kbd>${esc(keys[k])}</kbd></button>`,
   )
   .join("")}
 <h2>Tags</h2>${tags.map(([t, n]) => tagButton(t, n)).join("") || "<p>Use #tema em uma nota para agrupá-la aqui.</p>"}</section></div>`;
  if (linked) mountGraph($("#mini"), state.docs, true);
}
function tagButton(t, n = "") {
  return `<button class="tag" data-tag="${esc(t)}">#${esc(t)} ${n}</button>`;
}
function tree() {
  $("#pages").innerHTML = Object.entries(pages)
    .map(
      ([id, [i, t]]) =>
        `<button class="item ${view === id ? "chosen" : ""}" onclick="go('${id}')">${icon(i)}${t}</button>`,
    )
    .join("");
  const groups = new Map([["", []]]);
  for (const name of Object.keys(state.dirs)) groups.set(name, []);
  for (const p of [...Object.keys(state.dirs), ...files.keys()])
    groups.get(dir(p))?.push(p);
  const time = (p) =>
    ws.sort === "criacao"
      ? state.created?.[p] || 0
      : files.get(p)?.mtime || state.dirs[p];
  const byName = new Intl.Collator("pt-BR", { numeric: true });
  const order = new Map(ws.order.map((p, i) => [p, i]));
  function branch(name, depth) {
    const cmp = (a, b) =>
      ws.sort === "data" || ws.sort === "criacao"
        ? time(b) - time(a)
        : ws.sort === "manual"
          ? (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity)
          : Number(files.has(a)) - Number(files.has(b));
    return (groups.get(name) || [])
      .sort(
        (a, b) =>
          cmp(a, b) ||
          byName.compare(base(a), base(b)),
      )
      .map((p) => {
        const file = files.has(p),
          shut = collapsed.has(p);
        return (
          `<button class="item ${(file ? p === active && view === "note" : folder === p) ? "chosen" : ""}" style="padding-left:${9 + depth * 15}px" title="${esc(p)}" data-entry="${esc(p)}" ${file ? `data-note="${esc(p)}"` : `data-folder="${esc(p)}" aria-expanded="${!shut}"`}>${file ? icon("file-text") : icon(shut ? "chevron-right" : "chevron-down") + icon(shut ? "folder" : "folder-open")}<span>${esc(base(p))}</span><i data-more="${esc(p)}">${icon("ellipsis")}</i></button>` +
          (file || shut ? "" : branch(p, depth + 1))
        );
      })
      .join("");
  }
  $("#tree").innerHTML = branch("", 0) || "<p>Pasta vazia</p>";
}
function selectFolder(p, toggle = true) {
  folder = p;
  if (p && toggle) {
    if (collapsed.has(p)) collapsed.delete(p);
    else collapsed.add(p);
  }
  if (!toggle) {
    for (let a = p; a; a = dir(a)) collapsed.delete(a);
  }
  tree();
}
$("#tree").oncontextmenu = (e) => {
  const b = e.target.closest("[data-entry]");
  if (b) {
    e.preventDefault();
    menu(b.dataset.entry);
  }
};
$("#sort").onclick = () => {
  modal(
    "Ordenar arquivos",
    ["nome", "data", "criacao", "manual"]
      .map(
        (k) =>
          `<button class="item" data-sort="${k}">${icon(ws.sort === k ? "check" : "list")}${{ nome: "Nome", data: "Alteração recente", criacao: "Criação recente", manual: "Manual · use o menu de cada item" }[k]}</button>`,
      )
      .join(""),
  );
  $$("[data-sort]").forEach(
    (b) =>
      (b.onclick = () => {
        ws.sort = b.dataset.sort;
        tree();
        persist();
        dialog.close();
      }),
  );
};
function arrange(path, step) {
  const all = $$("[data-entry]").map((b) => b.dataset.entry);
  const siblings = all.filter((p) => dir(p) === dir(path)),
    other = siblings[siblings.indexOf(path) + step];
  if (other) {
    const i = all.indexOf(path),
      j = all.indexOf(other);
    [all[i], all[j]] = [other, path];
    ws.order = [...new Set([...all, ...ws.order])];
    ws.sort = "manual";
    persist();
    tree();
  }
  dialog.close();
}
function menu(path) {
  const isNote = files.has(path);
  const options = [
    ...(!isNote
      ? [
          ["file-plus-2", "Nova nota aqui", () => create(false, path)],
          ["folder-plus", "Nova subpasta", () => create(true, path)],
        ]
      : []),
    ["pencil", "Renomear ou mover", () => moveDialog(path)],
    ["arrow-up", "Mover acima na lista", () => arrange(path, -1)],
    ["arrow-down", "Mover abaixo na lista", () => arrange(path, 1)],
    ["trash-2", "Excluir", () => moveDialog(path, true)],
  ];
  modal(
    path,
    options
      .map(
        ([i, t], j) =>
          `<button class="item" data-menu="${j}">${icon(i)}${t}</button>`,
      )
      .join(""),
  );
  $$("[data-menu]").forEach((b, j) => (b.onclick = options[j][2]));
}
function create(isFolder = false, parent = folder, suggest = "") {
  if (!state.valid) return openSettings(true);
  modal(
    isFolder ? "Criar pasta" : "Criar nota",
    `<form><label>Caminho a partir da raiz<input id="name" required value="${esc(suggest || (parent ? parent + "/" : ""))}" placeholder="${isFolder ? "Projetos" : "Projetos/Minha nota.md"}"></label>${actions("Criar")}</form>`,
  );
  $("#name").selectionStart = $("#name").value.length;
  $("dialog form").onsubmit = async (e) => {
    e.preventDefault();
    let path = $("#name").value.trim().replaceAll("\\", "/");
    if (!isFolder && !/\.md$/i.test(path)) path += ".md";
    await post(isFolder ? "/api/folder" : "/api/note", {
      path,
      content: "# " + stem(path) + "\n\n",
    });
    dialog.close();
    await refresh();
    if (isFolder) {
      selectFolder(path, false);
      go("home");
    } else await openNote(path);
  };
}
async function daily() {
  const dt = new Date(),
    ymd = [
      dt.getFullYear(),
      String(dt.getMonth() + 1).padStart(2, "0"),
      String(dt.getDate()).padStart(2, "0"),
    ].join("-");
  const p =
    (state.dirs["02 Journal/Daily"] ? "02 Journal/Daily" : "Diário") +
    "/" +
    ymd +
    ".md";
  if (!files.has(p)) {
    await post("/api/note", { path: p, content: "# " + ymd + "\n\n" });
    await refresh();
  }
  openNote(p);
}
function moveDialog(p, remove = false) {
  if (window.hasChanges())
    return toast("Salve as alterações antes de reorganizar os arquivos.");
  const inside = (s) => s === p || s.startsWith(p + "/");
  const affected = state.graph.edges.filter(
    (e) => inside(e.target) || inside(e.source),
  );
  confirmAction(
    remove ? "Excluir com recuperação" : "Renomear ou mover",
    `<p>${esc(p)} · ${state.docs.filter((d) => inside(d.path)).length} nota(s)</p>
 ${remove ? "<p>O conteúdo irá para a pasta de recuperação local.</p>" : `<label>Novo caminho completo dentro do cérebro<input id="dest" value="${esc(p)}"></label>`}
 <p>Os links existentes serão preservados no texto. ${affected.length} ligação(ões) podem precisar de ajuste.</p>
 <div class="scroll">${affected.map((e) => `<small>${esc(e.source)} → ${esc(e.target)}</small>`).join("<br>")}</div>`,
    remove ? "Excluir" : "Mover",
    async () => {
      const dest = remove
        ? null
        : $("#dest").value.trim().replaceAll("\\", "/");
      if (!remove && !dest) throw Error("Informe o novo caminho.");
      await post("/api/move", { path: p, dest });
      dialog.close();
      await remap(p, dest);
    },
  );
}
async function remap(from, to) {
  const change = (p) =>
    from && (p === from || p.startsWith(from + "/"))
      ? to
        ? to + p.slice(from.length)
        : ""
      : p;
  const reopen = change(active);
  ws.favorites = ws.favorites.map(change).filter(Boolean);
  ws.recent = ws.recent.map(change).filter(Boolean);
  tabs = new Map(
    [...tabs.keys()]
      .map(change)
      .filter(Boolean)
      .map((p) => [p, null]),
  );
  draft = null;
  active = "";
  folder = "";
  await refresh();
  persist();
  go("home");
  if (reopen && files.has(reopen)) await openNote(reopen);
  toast("Arquivos atualizados");
}
async function undo() {
  if (window.hasChanges()) return toast("Salve as alterações primeiro.");
  const d = await post("/api/undo", {});
  await remap(d.from, d.path);
}
