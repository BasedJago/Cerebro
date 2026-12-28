function savedState(msg) {
  if (!draft) return;
  $("#saved").textContent =
    msg ||
    (draft.busy
      ? "Salvando…"
      : draft.external
        ? "Alteração externa"
        : dirty(draft)
          ? "Alterações pendentes"
          : "Salvo");
  $("#words").textContent =
    (draft.content.match(/\S+/g) || []).length + " palavras";
}
let lastDirty, bridgeQueue = Promise.resolve();
function updateClosingGuard() {
  const pending = window.hasChanges();
  if (!window.pywebview?.api?.editing || pending === lastDirty) return;
  lastDirty = pending;
  bridgeQueue = bridgeQueue.catch(() => {}).then(() => window.pywebview.api.editing(pending));
}
window.addEventListener("pywebviewready", updateClosingGuard);
function renderTabs() {
  updateClosingGuard();
  $("#tabs").hidden = !tabs.size && !state.undo;
  $("#tabs").innerHTML =
    [...tabs]
      .map(
        ([p, t]) =>
          `<div class="tab ${p === active && view === "note" ? "chosen" : ""}"><button data-note="${esc(p)}" title="${esc(p)}">${dirty(t) ? "● " : ""}${esc(displayTitle(p))}</button><button data-close="${esc(p)}" title="Fechar">${icon("x")}</button></div>`,
      )
      .join("") +
    (state.undo ? '<button onclick="undo()">Desfazer ação</button>' : "");
  $("#tabs .chosen")?.scrollIntoView({ block: "nearest", inline: "nearest" });
}
function dirty(t) {
  return t && (t.busy || t.content !== t.original);
}
window.hasChanges = () => [...tabs.values()].some(dirty);
window.onbeforeunload = (e) => {
  if (window.hasChanges() && !window.pywebview?.api?.editing) {
    e.preventDefault();
    e.returnValue = true;
  }
};
function closeTab(p, force = false) {
  if (tabs.get(p)?.busy) return;
  if (!force && dirty(tabs.get(p)))
    return confirmAction(
      "Descartar alterações?",
      `<p>${esc(p)}</p>`,
      "Descartar",
      () => {
        dialog.close();
        closeTab(p, true);
      },
    );
  tabs.delete(p);
  if (p === active) {
    active = "";
    draft = null;
    go("home");
    if (tabs.size) openNote([...tabs.keys()].at(-1));
  }
  renderTabs();
  persist();
}
const read = (p) => api("/api/note?path=" + encodeURIComponent(p));
async function openNote(p, line = 0) {
  if (!p) return;
  const id = ++requestId;
  let t = tabs.get(p);
  if (!t) {
    const d = await read(p);
    t = {
      ...d,
      original: d.content,
      stamp: files.get(p)?.mtime,
      pos: 0,
      scroll: 0,
    };
  }
  if (id !== requestId) return;
  if (draft) {
    draft.pos = area.selectionStart;
    draft.scroll = area.scrollTop;
  }
  tabs.set(p, t);
  draft = t;
  active = p;
  view = "note";
  stopGraph();
  page.hidden = true;
  editor.hidden = false;
  selectFolder(dir(p), false);
  renderTabs();
  area.value = t.content;
  area.setSelectionRange(t.pos, t.pos);
  area.scrollTop = t.scroll;
  $("#crumbs").innerHTML =
    p
      .split("/")
      .map(
        (s, i, a) =>
          `<button data-crumb="${esc(i === 0 ? "" : a.slice(0, i).join("/"))}">${esc(i === 0 ? "Raiz" : a[i - 1])}</button> / `,
      )
      .join("") + `<b>${esc(base(p))}</b>`;
  ws.recent = [p, ...ws.recent.filter((x) => x !== p)].slice(0, 40);
  persist();
  star();
  savedState();
  setMode(line ? "edit" : mode);
  if (line) jump(line);
}
function star() {
  $("#favorite").innerHTML = icon("star");
  $("#favorite").classList.toggle("gold", ws.favorites.includes(active));
}
$("#favorite").onclick = () => {
  ws.favorites = ws.favorites.includes(active)
    ? ws.favorites.filter((p) => p !== active)
    : [active, ...ws.favorites];
  star();
  persist();
};
$("#filemenu").onclick = () => menu(active);
function jump(line) {
  if (mode === "read") setMode("edit");
  const lines = area.value.split("\n"),
    pos = lines.slice(0, line - 1).reduce((n, s) => n + s.length + 1, 0);
  area.focus();
  area.setSelectionRange(pos, pos + (lines[line - 1]?.length || 0));
  area.scrollTop = Math.max(
    0,
    (line - 4) * parseFloat(getComputedStyle(area).lineHeight),
  );
}
function setMode(id) {
  mode = id;
  $("#sheets").className = id;
  $$("[data-mode]").forEach((b) =>
    b.classList.toggle("chosen", b.dataset.mode === id),
  );
  $("#formats").hidden = id === "read";
  updatePreview();
}
async function updatePreview() {
  if (!draft) return;
  const n = ++previewSeq,
    path = active,
    content = draft.content;
  const d = await post("/api/preview", { path, content });
  if (n !== previewSeq || path !== active || draft?.content !== content) return;
  $("#preview").innerHTML = d.html;
  const refs = d.info.refs.map((l) => {
    let target = files.has(l.ref) ? l.ref : null;
    if (!target) {
      const matches = state.docs.filter(
        (f) =>
          f.path.toLowerCase() === l.ref.toLowerCase() ||
          (l.wiki &&
            [f.title, ...f.aliases].some(
              (a) => a.toLowerCase() === stem(l.ref).toLowerCase(),
            )),
      );
      if (matches.length === 1) target = matches[0].path;
      l.ambiguous = matches.length > 1;
    }
    return { ...l, target };
  });
  $$("#preview a[data-ref]").forEach((a) => {
    const l = refs[+a.dataset.ref];
    if (l) {
      a.href = "#";
      a.title = l.target || "Verificar destino";
      a.classList.toggle("missing", !l.target);
      a.onclick = (e) => {
        e.preventDefault();
        linkTarget(l);
      };
    }
  });
  const backs = incoming.get(path) || [];
  const group = (label, rows) =>
    `<details open><summary>${label}<small>${rows.length}</small></summary>${rows.join("") || "<p>Nenhum item</p>"}</details>`;
  $("#context").innerHTML =
    `<div class="caption">Nesta nota</div>${d.info.tags.map((t) => tagButton(t)).join("")}
 ${group(
   "Sumário",
   d.info.headings.map(
     (h) =>
       `<button class="item" style="padding-left:${h.depth * 8}px" data-jump="${h.line}">${esc(h.title)}</button>`,
   ),
 )}
 ${group(
   "Links",
   refs.map(
     (l, i) =>
       `<div class="row"><button class="item ${l.target ? "" : "missing"}" data-link="${i}">${icon(l.target ? "link" : "unlink")}<span>${esc(l.target || l.ref)}</span></button>${l.target ? `<button data-peek="${esc(l.target)}" title="Prévia">${icon("eye")}</button>` : ""}</div>`,
   ),
 )}
 ${group(
   "Links para cá",
   backs.map(
     (l) =>
       `<button class="back" data-note="${esc(l.path)}" data-line="${l.line}"><b>${esc(l.path)}</b><small>${esc(l.snippet)}</small></button>`,
   ),
 )}
 <button id="yaml" class="item">${icon("sliders-horizontal")}Propriedades YAML</button>${d.info.error ? '<p class="missing">YAML inválido</p>' : ""}`;
  $$("[data-link]").forEach(
    (b) => (b.onclick = () => linkTarget(refs[b.dataset.link])),
  );
  $("#yaml").onclick = yamlDialog;
}
function linkTarget(l) {
  if (l.target) return openNote(l.target);
  if (l.ambiguous) return quick(l.ref.slice(0, -3));
  create(false, "", l.ref);
}
function yamlDialog() {
  const m = /^---[ \t]*\n([\s\S]*?)^---[ \t]*(?:\n|$)/m.exec(area.value),
    fm = m?.index === 0 ? m : null;
  confirmAction(
    "Propriedades YAML",
    '<p>Edite o cabeçalho completo. Campos e comentários permanecem como você os escrever.</p><textarea id="props" rows="10"></textarea>',
    "Aplicar",
    async () => {
      const props = $("#props").value;
      const text =
        (props.trim() ? "---\n" + props.trimEnd() + "\n---\n" : "") +
        area.value.slice(fm?.[0].length || 0);
      const d = await post("/api/preview", { path: active, content: text });
      if (d.info.error) throw Error("Corrija o YAML para continuar.");
      area.value = text;
      edit();
      dialog.close();
    },
  );
  $("#props").value = fm?.[1] || "tags: []\naliases: []";
}
function edit() {
  draft.content = area.value;
  previewSeq++;
  clearTimeout(previewTimer);
  previewTimer = setTimeout(updatePreview, 320);
  renderTabs();
  savedState();
}
area.oninput = () => {
  edit();
  if (area.value.slice(0, area.selectionStart).endsWith("[[")) linkDialog(true);
};
function insert(pre, suf = "") {
  if (!draft) return;
  setMode("edit");
  const a = area.selectionStart,
    b = area.selectionEnd;
  area.setRangeText(pre + area.value.slice(a, b) + suf, a, b, "end");
  area.focus();
  if (suf) area.setSelectionRange(a + pre.length, b + pre.length);
  edit();
}
$("#formats").innerHTML = [
  ["bold", "**", "**", "Negrito"],
  ["italic", "*", "*", "Itálico"],
  ["heading", "## ", "", "Título"],
  ["list-checks", "- [ ] ", "", "Tarefa"],
  ["link", "", "", "Inserir link"],
]
  .map(
    ([i, a, b, t]) =>
      `<button title="${t}" onclick="${i === "link" ? "linkDialog()" : `insert('${a}','${b}')`}">${icon(i)}</button>`,
  )
  .join("");
async function save() {
  if (!draft || draft.busy || view !== "note") return;
  const t = draft,
    path = active,
    content = t.content;
  t.busy = true;
  savedState();
  try {
    const res = await post("/api/note", { path, content, rev: t.rev });
    if (res.conflict) {
      t.external = true;
      t.busy = false;
      if (t === draft) {
        savedState();
        conflict(t, path, res);
      }
      return;
    }
    t.rev = res.rev;
    t.original = content;
    t.external = false;
    t.busy = false;
    await refresh();
    t.stamp = files.get(path)?.mtime;
    if (t === draft) {
      savedState();
      updatePreview();
    }
  } catch (e) {
    t.busy = false;
    if (t === draft) savedState("Falha ao salvar");
    toast(e.message);
  } finally {
    t.busy = false;
    renderTabs();
  }
}
function conflict(t, path, res) {
  modal(
    "O arquivo foi alterado",
    `<p>Compare as versões de ${esc(path)}. Sua edição permanece na aba.</p><div class="compare"><label>Sua edição<textarea readonly>${esc(t.content)}</textarea></label><label>Disco<textarea readonly>${esc(res.content)}</textarea></label></div><div class="actions"><button id="copy-note">Salvar cópia</button>${res.rev ? '<button id="load-note">Usar disco</button><button id="overwrite">Substituir disco</button>' : ""}</div>`,
  );
  $("#copy-note").onclick = async () => {
    const p = path.slice(0, -3) + " (cópia " + Date.now() + ").md";
    await post("/api/note", { path: p, content: t.content });
    tabs.delete(path);
    dialog.close();
    await refresh();
    openNote(p);
  };
  if (res.rev) {
    $("#load-note").onclick = () => {
      tabs.delete(path);
      dialog.close();
      openNote(path);
    };
    $("#overwrite").onclick = () => {
      t.rev = res.rev;
      dialog.close();
      save();
    };
  }
}
