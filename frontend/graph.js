let disposeGraph;
function stopGraph() {
  disposeGraph?.();
  disposeGraph = null;
}
function mountGraph(host, docs, mini = false, focus = "", layout = "graph") {
  stopGraph();
  const allowed = new Set(docs.map((d) => d.path)),
    adj = new Map();
  function neighbors(p) {
    if (!adj.has(p)) adj.set(p, new Set());
    return adj.get(p);
  }
  const links = [];
  for (const { source: a, target: b } of state.graph.edges) {
    if (!allowed.has(a) || !allowed.has(b) || a === b) continue;
    if (!neighbors(a).has(b)) links.push([a, b]);
    neighbors(a).add(b);
    neighbors(b).add(a);
  }
  if (!links.length) {
    host.innerHTML = "<p>Não há ligações entre as notas exibidas.</p>";
    return;
  }
  const ranked = [...adj.keys()].sort(
    (a, b) => adj.get(b).size - adj.get(a).size,
  );
  const center = adj.has(focus) ? focus : ranked[0],
    seen = new Set(),
    order = [];
  for (const seed of [center, ...ranked]) {
    if (seen.has(seed)) continue;
    const q = [seed];
    seen.add(seed);
    for (let i = 0; i < q.length; i++) {
      const p = q[i];
      order.push(p);
      for (const t of adj.get(p))
        if (!seen.has(t)) {
          seen.add(t);
          q.push(t);
        }
    }
  }
  const saved = ws.layouts?.[layout] || {};
  const nodes = order.map((p, i) => {
    const angle = i * 2.399963,
      r = 87 * Math.sqrt(i),
      pos = saved[p];
    return {
      p,
      x: pos?.[0] ?? r * Math.cos(angle) * 1.28,
      y: pos?.[1] ?? r * Math.sin(angle) * 0.8,
      r: 5 + Math.min(9, Math.sqrt(adj.get(p).size) * 2),
      title: displayTitle(p),
    };
  });
  const byPath = new Map(nodes.map((n) => [n.p, n])),
    edges = links.map(([a, b]) => [byPath.get(a), byPath.get(b)]);
  // Relaxar as ligações com uma grade local evita comparar todos os pares.
  if (!mini || nodes.length < 1500)
    for (let k = 0; k < Math.min(85, Math.ceil(40000 / nodes.length)); k++) {
      const grid = new Map();
      function move(n, x, y) {
        if (n.p !== center && !saved[n.p]) {
          n.x += x;
          n.y += y;
        }
      }
      for (const [a, b] of edges) {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          len = Math.hypot(dx, dy) || 1;
        const w = ((len - 155) / len) * 0.055;
        move(
          a,
          (dx * w) / Math.sqrt(adj.get(a.p).size),
          (dy * w) / Math.sqrt(adj.get(a.p).size),
        );
        move(
          b,
          (-dx * w) / Math.sqrt(adj.get(b.p).size),
          (-dy * w) / Math.sqrt(adj.get(b.p).size),
        );
      }
      for (const a of nodes) {
        const x = Math.floor(a.x / 150),
          y = Math.floor(a.y / 80);
        for (let i = x - 1; i <= x + 1; i++)
          for (let j = y - 1; j <= y + 1; j++)
            for (const b of grid.get(i + "," + j) || []) {
              const dx = a.x - b.x,
                dy = a.y - b.y,
                d = Math.hypot(dx, dy * 1.8) || 1;
              if (d < 145) {
                const w = ((145 - d) * 0.15) / d;
                move(a, dx * w, dy * w);
                move(b, -dx * w, -dy * w);
              }
            }
        const key = x + "," + y;
        if (!grid.has(key)) grid.set(key, []);
        grid.get(key).push(a);
      }
    }
  host.innerHTML = `<canvas tabindex="0" aria-label="Rede de notas. Use as setas para mover e mais ou menos para ampliar."></canvas><span class="tooltip" hidden></span>${mini ? "" : `<div class="gtools"><button title="Afastar">${icon("zoom-out")}</button><button title="Enquadrar">${icon("maximize")}</button><button title="Aproximar">${icon("zoom-in")}</button><button title="Restaurar posições">${icon("refresh-cw")}</button></div>`}`;
  const canvas = host.querySelector("canvas"),
    ctx = canvas.getContext("2d"),
    tip = host.querySelector(".tooltip");
  let w,
    h,
    z = 1,
    ox = 0,
    oy = 0,
    drag,
    hover,
    frame;
  function fit() {
    let ax = Infinity,
      ay = Infinity,
      bx = -Infinity,
      by = -Infinity;
    for (const n of nodes) {
      ax = Math.min(ax, n.x);
      ay = Math.min(ay, n.y);
      bx = Math.max(bx, n.x);
      by = Math.max(by, n.y);
    }
    if (focus) {
      const c = byPath.get(center),
        rx = Math.max(c.x - ax, bx - c.x),
        ry = Math.max(c.y - ay, by - c.y);
      ax = c.x - rx;
      bx = c.x + rx;
      ay = c.y - ry;
      by = c.y + ry;
    }
    z = Math.min((w - 50) / (bx - ax + 95), (h - 50) / (by - ay + 85), 2);
    z = Math.max(0.001, z);
    ox = w / 2 - ((ax + bx) * z) / 2;
    oy = h / 2 - ((ay + by) * z) / 2;
    draw();
  }
  function draw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  }
  function paint() {
    const dark = document.body.dataset.theme === "dark",
      accent =
        getComputedStyle(document.documentElement)
          .getPropertyValue("--accent")
          .trim() || "#6456df";
    ctx.clearRect(0, 0, w, h);
    const palette = [accent, "#24a999", "#e99748", "#9982ed", "#4896d8"];
    for (const [i, n] of nodes.entries()) {
      n.sx = ox + n.x * z;
      n.sy = oy + n.y * z;
      n.size = Math.max(
        mini ? 2 : 2.8,
        Math.min(mini ? 7 : 20, n.r * Math.sqrt(z)),
      );
      n.color = n.p === center ? accent : palette[(i % 4) + 1];
    }
    for (const highlight of hover ? [false, true] : [false]) {
      ctx.strokeStyle = highlight ? accent : dark ? "#65718c" : "#a6a9cf";
      ctx.lineWidth = highlight ? 1.8 : mini ? 1.3 : 1.1;
      ctx.globalAlpha = highlight ? 0.95 : hover ? 0.2 : 0.68;
      ctx.beginPath();
      for (const [a, b] of edges) {
        if ((a === hover || b === hover) !== highlight) continue;
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
      }
      ctx.stroke();
    }
    ctx.font = '500 12px "Segoe UI", sans-serif';
    ctx.textAlign = "center";
    const labels = [];
    for (const n of nodes) {
      const { sx: x, sy: y, size: r } = n;
      if (x < -25 || x > w + 25 || y < -25 || y > h + 25) continue;
      const near = hover && (hover === n || adj.get(hover.p).has(n.p));
      ctx.globalAlpha = hover && !near ? 0.32 : 1;
      ctx.fillStyle =
        n.p === center
          ? accent
          : adj.get(n.p).size > 2
            ? "#219d96"
            : mini
              ? n.color
              : "#9489ec";
      if (n === hover || n.p === center) {
        ctx.beginPath();
        ctx.arc(x, y, r + 6, 0, 7);
        ctx.globalAlpha = 0.18;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.beginPath();
      ctx.arc(x, y, r, 0, 7);
      ctx.fill();
      ctx.strokeStyle = dark ? "#1b2030" : "white";
      ctx.lineWidth = 1.4;
      ctx.stroke();
      if (!mini && (near || z > 0.43 || n.p === center) && (!hover || near)) {
        const t = n.title.length > 27 ? n.title.slice(0, 26) + "…" : n.title,
          half = ctx.measureText(t).width / 2 + 4,
          ty = y + r + 16;
        if (
          !labels.some(
            ([a, b, c]) => Math.abs(ty - b) < 16 && Math.abs(x - a) < half + c,
          )
        ) {
          labels.push([x, ty, half]);
          ctx.lineWidth = 4;
          ctx.strokeText(t, x, ty);
          ctx.fillStyle = dark ? "#e4e5f6" : "#343452";
          ctx.fillText(t, x, ty);
        }
      }
    }
    ctx.globalAlpha = 1;
  }
  function resize() {
    const ratio = Math.min(2, devicePixelRatio || 1);
    w = host.clientWidth;
    h = host.clientHeight;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    fit();
  }
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  resize();
  function point(e) {
    const box = canvas.getBoundingClientRect();
    return [e.clientX - box.left, e.clientY - box.top];
  }
  function pick(x, y) {
    let best,
      dist = Infinity;
    for (const n of nodes) {
      const d = Math.hypot(n.sx - x, n.sy - y);
      if (d < Math.max(11, n.size + 3) && d < dist) {
        best = n;
        dist = d;
      }
    }
    return best;
  }
  function zoom(f, x = w / 2, y = h / 2) {
    const next = Math.max(0.001, Math.min(12, z * f));
    ox = x - ((x - ox) * next) / z;
    oy = y - ((y - oy) * next) / z;
    z = next;
    tip.hidden = true;
    draw();
  }
  canvas.oncontextmenu = (e) => e.preventDefault();
  canvas.onwheel = (e) => {
    if (!mini) {
      e.preventDefault();
      zoom(Math.exp(-Math.sign(e.deltaY) * 0.18), ...point(e));
    }
  };
  canvas.onpointerdown = (e) => {
    const [x, y] = point(e);
    drag = {
      x,
      y,
      ox,
      oy,
      b: e.button,
      node: e.button === 0 ? pick(x, y) : null,
    };
    canvas.setPointerCapture(e.pointerId);
    tip.hidden = true;
  };
  canvas.onpointermove = (e) => {
    const [x, y] = point(e);
    if (drag) {
      const dx = x - drag.x,
        dy = y - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true;
      if (drag.node && !mini) {
        drag.node.x = (x - ox) / z;
        drag.node.y = (y - oy) / z;
      } else {
        ox = drag.ox + dx;
        oy = drag.oy + dy;
      }
      draw();
      return;
    }
    const n = pick(x, y);
    if (n !== hover) {
      hover = n;
      draw();
    }
    canvas.style.cursor = n ? "pointer" : "grab";
    tip.hidden = !n;
    if (n) {
      tip.textContent = n.p + " · " + adj.get(n.p).size + " conexões";
      tip.style.left = Math.max(5, Math.min(w - 235, x + 13)) + "px";
      tip.style.top = Math.max(4, y - 45) + "px";
    }
  };
  canvas.onpointerup = () => {
    const d = drag;
    drag = null;
    if (!d) return;
    if (d.node && d.moved && !mini) {
      ws.layouts ??= {};
      ws.layouts[layout] = {
        ...saved,
        ...ws.layouts[layout],
        [d.node.p]: [d.node.x, d.node.y],
      };
      persist();
    } else if (d.node && !d.moved) openNote(d.node.p);
  };
  canvas.onpointercancel = () => (drag = null);
  canvas.onpointerleave = () => {
    tip.hidden = true;
    hover = null;
    draw();
  };
  canvas.onkeydown = (e) => {
    if (e.key === "+" || e.key === "=") zoom(1.3);
    else if (e.key === "-") zoom(1 / 1.3);
    else if (e.key.startsWith("Arrow")) {
      e.preventDefault();
      ox += { ArrowRight: -45, ArrowLeft: 45 }[e.key] || 0;
      oy += { ArrowUp: 45, ArrowDown: -45 }[e.key] || 0;
      draw();
    }
  };
  if (!mini) {
    const [out, reset, plus, restore] = host.querySelectorAll("button");
    out.onclick = () => zoom(0.8);
    plus.onclick = () => zoom(1.25);
    reset.onclick = fit;
    restore.onclick = () => {
      if (ws.layouts) delete ws.layouts[layout];
      persist();
      mountGraph(host, docs, mini, focus, layout);
    };
  }
  disposeGraph = () => {
    observer.disconnect();
    cancelAnimationFrame(frame);
  };
}
