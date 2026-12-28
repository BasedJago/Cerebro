const modes = {
  graph: ["Grafo global", "network"],
  local: ["Grafo local", "orbit"],
  clusters: ["Constelações", "waypoints"],
  layers: ["Mapa em camadas", "layers"],
  timeline: ["Linha do tempo", "calendar-days"],
  rivers: ["Rios de ideias", "waves"],
  mind: ["Mapa mental", "git-fork"],
  matrix: ["Matriz de relações", "table-2"],
  searchmap: ["Busca com contexto", "search"],
  trails: ["Trilhas de leitura", "route"],
  landscape: ["Densidade", "mountain"],
  hybrid: ["Painel híbrido", "layout-dashboard"],
};
let selected = [],
  lens = "graph",
  asList = false;
function resetVisuals() {
  lens = ws.lens || selected[0];
  asList = false;
}
function initViews() {
  selected =
    Array.isArray(settings.views) && settings.views.length
      ? settings.views.filter((k) => modes[k])
      : Object.keys(modes);
  function options() {
    const keys = [
      ...selected,
      ...Object.keys(modes).filter((k) => !selected.includes(k)),
    ];
    $("#viz-options").innerHTML = keys
      .map(
        (k) =>
          `<div class="row"><label><input type="checkbox" value="${k}" ${selected.includes(k) ? "checked" : ""}>${icon(modes[k][1])}${modes[k][0]}</label>${selected.indexOf(k) > 0 ? `<button title="Subir" data-up="${k}">${icon("arrow-up")}</button>` : ""}</div>`,
      )
      .join("");
  }
  options();
  $("#viz-options").onchange = (e) => {
    if (!e.target.checked && selected.length === 1) {
      e.target.checked = true;
      return toast("Mantenha ao menos uma visualização.");
    }
    selected = e.target.checked
      ? [...selected, e.target.value]
      : selected.filter((k) => k !== e.target.value);
    saveViews();
  };
  $("#viz-options").onclick = (e) => {
    const b = e.target.closest("[data-up]");
    if (!b) return;
    const i = selected.indexOf(b.dataset.up);
    [selected[i], selected[i - 1]] = [selected[i - 1], selected[i]];
    saveViews();
  };
  function saveViews() {
    config({ views: selected });
    options();
    if (view === "graph") showVisuals();
  }
}
function showVisuals() {
  if (!selected.includes(lens)) lens = selected[0];
  const f = ws.filters || {},
    tags = [...new Set(state.docs.flatMap((d) => d.tags))].sort();
  const options = (values, v) =>
    values
      .map((k) => `<option ${v === k ? "selected" : ""}>${esc(k)}</option>`)
      .join("");
  page.innerHTML = `<div class="heading"><h1>Memória conectada</h1><button onclick="openSettings(false,'memory')">${icon("sliders-horizontal")}Modos</button></div>
 <div class="row filters">
 <select id="lens" aria-label="Visualização">${selected.map((k) => `<option value="${k}" ${k === lens ? "selected" : ""}>${modes[k][0]}</option>`).join("")}</select>
 <select id="byfolder" aria-label="Pasta"><option value="">Todas as pastas</option>${options(Object.keys(state.dirs), f.folder)}</select>
 <select id="bytag" aria-label="Tag"><option value="">Todas as tags</option>${options(tags, f.tag)}</select>
 <input id="since" title="Alteradas desde" type="date" value="${esc(f.since)}"><button id="clear">Limpar</button>
 <button id="aslist">${icon(asList ? "network" : "list")}${asList ? "Visual" : "Lista"}</button></div>
 <div id="visual"></div>`;
  $("#lens").onchange = (e) => {
    ws.lens = lens = e.target.value;
    asList = false;
    persist();
    showVisuals();
  };
  $("#aslist").onclick = () => {
    asList = !asList;
    showVisuals();
  };
  $("#clear").onclick = () => {
    ws.filters = {};
    persist();
    showVisuals();
  };
  for (const id of ["bytag", "byfolder", "since"])
    $("#" + id).onchange = () => {
      ws.filters = {
        folder: $("#byfolder").value,
        tag: $("#bytag").value,
        since: $("#since").value,
      };
      persist();
      paint();
    };
  function paint() {
    stopGraph();
    let rows = state.docs.filter(
      (d) =>
        (!$("#bytag").value || d.tags.includes($("#bytag").value)) &&
        (!$("#byfolder").value ||
          d.path.startsWith($("#byfolder").value + "/")) &&
        (!$("#since").value ||
          d.mtime * 1000 >=
            new Date($("#since").value + "T00:00:00").getTime()),
    );
    const root = $("#visual"),
      focus = active || state.graph.nodes[0],
      neighbors = new Set([
        focus,
        ...(files.get(focus)?.refs || []).map((l) => l.target),
        ...(incoming.get(focus) || []).map((l) => l.path),
      ]);
    if (["local", "mind"].includes(lens))
      rows = rows.filter((d) => neighbors.has(d.path));
    if (lens === "trails")
      rows = ws.recent
        .map((p) => rows.find((d) => d.path === p))
        .filter(Boolean);
    if (["local", "graph", "mind", "hybrid"].includes(lens)) {
      const visible = new Set(rows.map((d) => d.path)),
        connected = new Set();
      for (const { source, target } of state.graph.edges)
        if (visible.has(source) && visible.has(target)) {
          connected.add(source);
          connected.add(target);
        }
      rows = rows.filter((d) => connected.has(d.path));
    }
    if (!rows.length) {
      root.innerHTML =
        "<p>Nenhuma nota para exibir neste modo. Confira os filtros e os links da nota atual.</p>";
      return;
    }
    const list = (docs) => docs.map((d) => listButton(d.path)).join("");
    if (asList) {
      root.innerHTML = rows
        .map((d) =>
          listButton(
            d.path,
            `<small>${esc(
              d.refs
                .filter((l) => l.target)
                .map((l) => l.target)
                .join(" · "),
            )}</small>`,
          ),
        )
        .join("");
      return;
    }
    if (["graph", "local", "hybrid", "mind"].includes(lens)) {
      const local = ["local", "mind"].includes(lens);
      root.innerHTML = `<div class="legend">${rows.length} notas · ${local ? esc(focus) + " · " : ""}<b>●</b> Centro <b>●</b> 3+ conexões <b>●</b> Vizinhos</div><div id="network"></div><p>Roda para zoom · Arraste com o botão direito para mover a rede · Arraste um ponto para reposicionar · Clique para abrir</p>${lens === "hybrid" ? "<h2>Recentes</h2>" + list(rows.filter((d) => ws.recent.includes(d.path))) : ""}${lens === "mind" ? " <h2>Ramos da nota</h2>" + list(rows.filter((d) => d.path !== focus)) : ""}`;
      mountGraph($("#network"), rows, false, local ? focus : "", lens);
      return;
    }
    if (lens === "matrix") {
      let start = 0;
      function matrix() {
        const columns = rows.slice(start, start + 20);
        root.innerHTML = `<p>Linhas são origens. Pontos indicam links para as notas das colunas.</p>
 <div class="row"><button id="prev-col" ${start ? "" : "disabled"}>←</button>Destinos ${start + 1}–${start + columns.length} de ${rows.length}<button id="next-col" ${start + 20 >= rows.length ? "disabled" : ""}>→</button></div>
 <div class="matrix-scroll"><table><thead><tr><th>Nota</th>${columns.map((d) => `<th><button title="${esc(d.path)}" data-note="${esc(d.path)}">${esc(displayTitle(d.path))}</button></th>`).join("")}</tr></thead>
 <tbody>${rows
   .map((d) => {
     const targets = new Set(d.refs.map((l) => l.target));
     return `<tr><th><button data-note="${esc(d.path)}">${esc(d.path)}</button></th>${columns.map((c) => (targets.has(c.path) ? `<td><button class="chosen" data-note="${esc(c.path)}" title="${esc(d.path)} → ${esc(c.path)}">●</button></td>` : "<td></td>")).join("")}</tr>`;
   })
   .join("")}</tbody></table></div>`;
        $("#prev-col").onclick = () => {
          start -= 20;
          matrix();
        };
        $("#next-col").onclick = () => {
          start += 20;
          matrix();
        };
      }
      matrix();
      return;
    }
    if (lens === "timeline") {
      const fields = [...new Set(rows.flatMap((d) => Object.keys(d.props)))];
      root.innerHTML = `<p>Ordenar pela data de <select id="date-field"><option value="">alteração</option>${options(fields, ws.dateField)}</select></p><section></section>`;
      const order = () => {
        const k = $("#date-field").value;
        const time = (d) => (k ? Date.parse(d.props[k]) / 1000 : d.mtime);
        root.querySelector("section").innerHTML = rows
          .sort((a, b) => (time(b) || 0) - (time(a) || 0))
          .map((d) =>
            listButton(
              d.path,
              `<small>${Number.isFinite(time(d)) ? date(time(d)) : "Sem data"}</small>`,
            ),
          )
          .join("");
      };
      $("#date-field").onchange = (e) => {
        ws.dateField = e.target.value;
        persist();
        order();
      };
      order();
      return;
    }
    if (lens === "searchmap") {
      root.innerHTML =
        '<input id="context-search" placeholder="Pesquisar texto ou usar filtros"><section></section>';
      $("#context-search").oninput = async (e) => {
        const q = e.target.value,
          results = await api("/api/search?q=" + encodeURIComponent(q));
        if (e.target.value !== q) return;
        const found = new Map(rows.map((d) => [d.path, d]));
        root.querySelector("section").innerHTML =
          results
            .filter((r) => found.has(r.path))
            .map((r) =>
              listButton(
                r.path,
                `<small>${highlighted(r.snippet, q)} · ${incoming.get(r.path)?.length || 0} links para cá</small>`,
                r.line,
              ),
            )
            .join("") || "<p>Nenhuma correspondência</p>";
      };
      return;
    }
    if (lens === "trails") {
      root.innerHTML =
        "<p>Última abertura de cada nota, da mais recente à mais antiga.</p>" +
        list(rows);
      return;
    }
    const byTag = ["clusters", "rivers"].includes(lens),
      groups = new Map();
    for (const d of rows)
      for (const g of byTag
        ? d.tags.length
          ? d.tags
          : ["Sem tag"]
        : [dir(d.path) || "Raiz"]) {
        if (!groups.has(g)) groups.set(g, []);
        groups.get(g).push(d);
      }
    root.innerHTML = `<p>${byTag ? "Agrupamento por tags das notas" : "Agrupamento por pasta"}${lens === "rivers" ? " · ordem de alteração" : ""}</p><div class="groups ${lens}">${[
      ...groups,
    ]
      .sort((a, b) => b[1].length - a[1].length)
      .map(
        ([g, items]) =>
          `<section><h3>${esc(g)} · ${items.length}</h3>${lens === "landscape" ? `<meter value="${items.length}" max="${rows.length}"></meter>` : ""}${list(lens === "rivers" ? items.sort((a, b) => b.mtime - a.mtime) : items)}</section>`,
      )
      .join("")}</div>`;
  }
  paint();
}
