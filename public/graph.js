(() => {
  const $ = (id) => document.getElementById(id);
  const form = $("filters"),
    lang = document.documentElement.lang === "sv";
  const typeNames = new Map(
    [...form.elements.type.options].map((o) => [o.value, o.text]),
  );
  const typeName = (key) => typeNames.get(key) || key;
  const relations = new Map(
    [...form.elements.kind.options].map((o) => [o.value, o.text]),
  );
  function showLabel(n) {
    if (n.isEdge()) return relations.get(n.data("label")) || n.data("label");
    const value = n.data("label");
    return n.id().startsWith("o:") &&
      ["URL", "Email", "Domän"].includes(n.data("type"))
      ? value
          .replace(/^http/i, "hxxp")
          .replaceAll(".", "[.]")
          .replace("@", "[@]")
      : value;
  }
  const styles = {
    t: ["△", "#b71c38", "#ff8793"],
    i: ["◎", "#285e9a", "#9dc7f3"],
    r: ["◇", "#7139a5", "#d49aff"],
    o: ["⊕", "#007470", "#46dbca"],
    Malware: ["⚠", "#9c2c3a", "#ff9c9b"],
    Path: ["↪", "#176148", "#74d6ae"],
    Client: ["▣", "#254b93", "#84c8ff"],
    Account: ["♙", "#8d4a0f", "#efbb77"],
    Server: ["▥", "#185996", "#8ac7ff"],
    Hunt: ["⌕", "#057064", "#5ee3d6"],
    "ATT&CK": ["✧", "#1e4a91", "#96bbff"],
    File: ["▤", "#167043", "#6ee6ac"],
    SHA256: ["#", "#754716", "#f4b474"],
    Campaign: ["⚑", "#703c97", "#d9a7ff"],
    Detection: ["◈", "#92410d", "#f0b066"],
  };
  const family = (n) => styles[n.data("type")] || styles[n.id()[0]] || styles.o;
  const clipped = (text, max = 20) =>
    text.length > max ? text.slice(0, max - 1) + "…" : text;
  const cy = cytoscape({
    container: $("canvas"),
    minZoom: 0.15,
    maxZoom: 3,
    wheelSensitivity: 0.25,
    style: [
      {
        selector: "node",
        style: {
          label: (n) =>
            family(n)[0] +
            "  " +
            typeName(n.data("type")) +
            "\n" +
            clipped(showLabel(n)),
          "text-wrap": "wrap",
          "text-valign": "center",
          "text-halign": "center",
          "font-weight": 600,
          "font-size": 15,
          "line-height": 1.35,
          shape: "round-rectangle",
          width: 187,
          height: 62,
        },
      },
      {
        selector: "edge",
        style: {
          "curve-style": "bezier",
          width: 2,
          "line-color": "#92afc1",
          "target-arrow-shape": (e) =>
            e.data("direction") === "in" ? "none" : "triangle",
          "source-arrow-shape": (e) =>
            e.data("direction") === "out" ? "none" : "triangle",
          label: (e) =>
            e.data("label") === "co-observed"
              ? lang
                ? "Samobservation"
                : "Co-observed"
              : showLabel(e),
          "font-size": 13,
          "text-background-padding": 3,
          "text-background-shape": "roundrectangle",
          "text-background-color": "white",
          "text-background-opacity": 1,
        },
      },
      {
        selector: ":selected",
        style: {
          "border-width": 4,
          "border-color": "#9acf2b",
          "line-color": "#004182",
        },
      },
    ],
  });
  function graphTheme() {
    const dark = document.documentElement.dataset.mode === "dark";
    for (const entry of $("legend").children) {
      const sample = cy
        .nodes()
        .find((n) => n.data("type") === entry.dataset.kind);
      if (sample) entry.style.color = family(sample)[dark ? 2 : 1];
    }
    cy.style()
      .selector("node")
      .style({
        color: dark ? "#e1efff" : "#132f4d",
        "border-width": (n) => (n.selected() ? 4 : 2),

        "background-opacity": 1,
        "background-color": (n) => {
          const h = family(n)[dark ? 2 : 1];
          const mix = n.selected() ? 0.21 : 0.09;
          return (
            "rgb(" +
            [1, 3, 5]
              .map((i, j) =>
                Math.round(
                  parseInt(h.slice(i, i + 2), 16) * mix +
                    (dark ? [15, 28, 44][j] : 255) * (1 - mix),
                ),
              )
              .join(",") +
            ")"
          );
        },
        "border-color": (n) => family(n)[dark ? 2 : 1],
      })
      .selector("edge")
      .style({
        color: dark ? "#ebf3fc" : "#22364d",
        "text-background-color": dark ? "#122334" : "#ffffff",
        "line-color": dark ? "#668aa4" : "#87a2ba",
      })
      .update();
  }
  graphTheme();
  document.addEventListener("themechange", graphTheme);
  $("fit").onclick = () => cy.fit(undefined, 32);
  let key = form.elements.node.value,
    generation = 0;
  const pages = new Map();
  const preferences = new Map();
  function present(el) {
    const panel = $("metadata");
    panel.replaceChildren();
    const d = el.data();
    const title = document.createElement(el.isNode() ? "a" : "strong");
    title.textContent = el.isNode()
      ? typeName(d.type) + " · " + showLabel(el)
      : showLabel(el.source()) +
        " " +
        ({ out: "→", in: "←", both: "↔" }[d.direction] || "·") +
        " " +
        showLabel(el.target());
    if (el.isNode()) title.href = d.url;
    panel.append(title);
    if (el.isNode()) {
      cy.nodes().unselect();
      el.select();
      const links = el.connectedEdges(),
        heading = document.createElement("h3");
      heading.textContent =
        (lang ? "Synliga samband" : "Visible links") + " · " + links.length;
      panel.append(heading);
      for (const edge of links) {
        const other =
          edge.source().id() === el.id() ? edge.target() : edge.source();
        const b = document.createElement("button"),
          note = document.createElement("small");
        b.type = "button";
        b.className = "edgeFact";
        note.textContent =
          showLabel(edge) + " · " + edge.data("confidence") + " %";
        b.append(
          note,
          document.createTextNode(family(other)[0] + " " + showLabel(other)),
        );
        b.onclick = () => present(edge);
        panel.append(b);
      }
    }
    if (el.isEdge()) {
      const facts = document.createElement("dl");
      const stamp = (ms) =>
        new Date(ms).toLocaleString(lang ? "sv-SE" : "en-GB", {
          dateStyle: "medium",
          timeStyle: "short",
          timeZone: "UTC",
        }) + " UTC";
      for (const [sv, en, value] of [
        ["Samband", "Relationship", showLabel(el)],
        ["Källa", "Source", d.provenance],
        ["Tillförlitlighet", "Confidence", d.confidence + " %"],
        ["Först observerad", "First observed", stamp(d.first)],
        ["Senast observerad", "Last observed", stamp(d.last)],
        ["Kund", "Customer", d.cid],
        ["TLP", "TLP", d.tlp],
        [
          "Ursprung",
          "Origin",
          d.automatic
            ? lang
              ? "Automatisk"
              : "Automatic"
            : lang
              ? "Manuell"
              : "Manual",
        ],
        [
          "Delning",
          "Sharing",
          d.shared == null
            ? null
            : d.shared
              ? lang
                ? "Kundsynlig"
                : "Customer visible"
              : lang
                ? "Intern"
                : "Internal",
        ],
        ["Skapad av", "Created by", d.author],
        ["Skapad", "Created", d.created ? stamp(d.created) : null],
        ["Version", "Version", d.version],
      ]) {
        if (value == null) continue;
        const box = document.createElement("div"),
          key = document.createElement("dt"),
          val = document.createElement("dd");
        key.textContent = lang ? sv : en;
        val.textContent = value;
        box.append(key, val);
        facts.append(box);
      }
      panel.append(facts);
      const ref = document.createElement("a");
      ref.href = "/poc/cases/" + d.ticket;
      ref.textContent = lang
        ? "Öppna tillhörande ärende"
        : "Open associated case";
      panel.append(ref);
      if (d.history?.length) {
        const history = document.createElement("details"),
          summary = document.createElement("summary");
        summary.textContent = lang ? "Ändringshistorik" : "Change history";
        history.append(summary);
        for (const entry of d.history) {
          const line = document.createElement("p");
          line.textContent = entry;
          history.append(line);
        }
        panel.append(history);
      }
    }
    const edit = $("relation")?.elements;
    if (edit && el.isEdge() && d.automatic) {
      $("relation").reset();
      edit.id.value = "";
      edit.src.value = key;
      edit.dst.value = "";
    }
    if (el.isNode()) {
      key = el.id();
      $("nodes").value = key;
      $("nodes").dispatchEvent(new Event("picker-sync"));
      $("open").href = el.data("url");
      $("more").disabled = !pages.get(key);
      if (edit) {
        $("relation").reset();
        edit.id.value = "";
        edit.src.value = key;
        edit.dst.value = "";
        edit.ticket.value = key.startsWith("t:") ? key.slice(2) : "";
        $("objects").replaceChildren(
          ...cy
            .nodes()
            .filter((n) => n.id() !== key)
            .map((n) => new Option(showLabel(n), n.id())),
        );
      }
      const watch = $("nodeWatch");
      if (watch && watch.elements.node.value !== key) {
        watch.elements.node.value = key;
        watch.dataset.saved = JSON.stringify(preferences.get(key) || []);
        watch.querySelector("h2").textContent =
          (lang ? "Bevaka " : "Watch ") + showLabel(el);
        watch.dispatchEvent(new Event("selection"));
      }
    } else if (edit && !el.data("automatic")) {
      for (const k of [
        "id",
        "version",
        "confidence",
        "ticket",
        "direction",
        "tlp",
      ])
        edit[k].value = d[k];
      edit.publish.checked = !!d.shared;
      for (const k of ["first", "last"])
        edit[k].value = new Date(d[k]).toISOString().slice(0, 16);
      edit.source.value = d.provenance;
      edit.kind.value = d.label;
      edit.src.value = d.source;
      edit.dst.value = d.target;
    }
    edit?.ticket.dispatchEvent(new Event("picker-sync"));
  }
  function graphStatus() {
    $("graphState").textContent = cy.edges().length
      ? (lang ? "Visade relationer · " : "Displayed relationships · ") +
        cy.edges().length
      : lang
        ? "Inga synliga relationer i urvalet."
        : "No visible relationships in this selection.";
  }
  function unavailable() {
    ++generation;
    pages.clear();
    preferences.clear();
    cy.destroy();
    document.removeEventListener("themechange", graphTheme);
    const message = document.createElement("p");
    message.id = "graphError";
    message.setAttribute("role", "alert");
    message.tabIndex = -1;
    message.textContent = lang
      ? "Grafen är inte tillgänglig. Kontrollera din behörighet eller försök igen."
      : "Graph unavailable. Check your access or try again.";
    const retry = document.createElement("a");
    retry.className = "secondary";
    retry.href = location.pathname + location.search;
    retry.textContent = lang ? "Försök igen" : "Try again";
    for (const menu of document.querySelectorAll(".pickMenu")) menu.remove();
    document.querySelector("main").replaceChildren(message, retry);
    message.focus();
  }
  function layout() {
    graphStatus();
    const focus = cy.getElementById(key);
    // Keep the dominant hub in the middle when expanding a leaf.
    const centre = cy
      .nodes()
      .reduce((best, n) => (n.degree() > best.degree() ? n : best), focus);
    const others = cy.nodes().filter((n) => n.id() !== centre.id());
    // Perimeter positions keep wide labels apart on both the top and side rows.
    const count = others.length;
    const cols = Math.max(2, Math.ceil(count / 4)),
      side = Math.max(0, Math.ceil((count - 2 * cols) / 2));
    const dx = Math.max(225, Math.min(312, (cy.width() - 210) / (cols - 1)));
    const dy = Math.max(116, Math.min(197, (cy.height() - 94) / (side + 1)));
    const rx = Math.max(255, ((cols - 1) * dx) / 2),
      ry = Math.max(178, ((side + 1) * dy) / 2);
    const points = [];
    for (const dir of [-1, 1]) {
      for (let i = 0; i < cols; i++)
        points.push([dir * rx * (1 - (2 * i) / (cols - 1)), dir * ry]);
      for (let i = 1; i <= side; i++)
        points.push([-dir * rx, dir * ry * (1 - (2 * i) / (side + 1))]);
    }
    centre.position({ x: 0, y: 0 });
    others.forEach((n, i) => {
      const [x, y] = points[Math.floor((i * points.length) / count)];
      n.position({ x, y });
    });
    cy.resize();
    cy.fit(cy.nodes(), 22);
    if (cy.zoom() > 1.1) {
      cy.zoom(1.1);
      cy.center();
    }
    if (cy.zoom() < 0.67) {
      cy.zoom(0.67);
      cy.center(focus);
    }
    const legend = $("legend");
    legend.replaceChildren();
    for (const type of new Set(cy.nodes().map((n) => n.data("type")))) {
      const sample = cy.nodes().find((n) => n.data("type") === type);
      const entry = document.createElement("span");
      entry.style.color =
        family(sample)[
          document.documentElement.dataset.mode === "dark" ? 2 : 1
        ];
      entry.dataset.kind = type;
      entry.textContent = family(sample)[0] + " " + typeName(type);
      legend.append(entry);
    }
    const list = $("visibleEdges");
    list.replaceChildren();
    for (const edge of cy.edges()) {
      const row = document.createElement("div");
      row.className = "row line";
      for (const n of [edge.source(), edge, edge.target()]) {
        const a = document.createElement(n === edge ? "button" : "a");
        a.textContent = showLabel(n);
        if (n === edge) {
          a.type = "button";
          a.className = "secondary";
          a.onclick = () => {
            present(n);
            $("metadata").scrollIntoView({ block: "center" });
          };
        } else a.href = n.data("url");
        row.append(a);
      }
      list.append(row);
    }
    $("nodes").replaceChildren(
      ...cy.nodes().map((n) => new Option(showLabel(n), n.id())),
    );
    if (cy.getElementById(key).length) present(cy.getElementById(key));
  }
  async function load(id, more = false) {
    const seq = ++generation;
    $("graphState").textContent = lang
      ? "Laddar relationer …"
      : "Loading relations …";
    $("canvas").setAttribute("aria-busy", "true");
    $("tools").inert = true;
    $("nodes").disabled = true;
    $("nodes").parentElement.inert = true;
    $("more").disabled = true;
    const q = new URLSearchParams(new FormData(form));
    q.set("node", id);
    if (more) q.set("after", pages.get(id));
    try {
      const res = await fetch("/poc/api/graph?" + q);
      if (seq !== generation) return;
      if (res.status === 400) {
        $("graphState").textContent = lang
          ? "Kontrollera sökvillkor och datum."
          : "Check search criteria and dates.";
        return;
      }
      if (!res.ok) throw Error();
      const data = await res.json();
      if (seq !== generation) return;
      pages.set(id, data.next);
      for (const n of data.nodes)
        preferences.set(
          n.id,
          data.preferences.filter((p) => p.node === n.id),
        );
      cy.batch(() => {
        for (const n of [...data.nodes, ...data.edges])
          if (!cy.getElementById(n.id).length) cy.add({ data: n });
      });
      key = id;
      layout();
    } catch {
      if (seq !== generation) return;
      unavailable();
    } finally {
      if (seq === generation) {
        $("canvas").removeAttribute("aria-busy");
        $("tools").inert = false;
        $("nodes").disabled = false;
        $("nodes").parentElement.inert = false;
        $("more").disabled = !pages.get(key);
      }
    }
  }
  cy.on("tap", "node,edge", (e) => present(e.target));
  cy.on("dbltap", "node", (e) => location.assign(e.target.data("url")));
  $("nodes").onchange = (e) => present(cy.getElementById(e.target.value));
  $("expand").onclick = () => load(key);
  $("more").onclick = () => load(key, true);
  $("fold").onclick = () => {
    cy.getElementById(key)
      .neighborhood()
      .nodes()
      .filter((n) => n.degree() === 1)
      .remove();
    layout();
  };
  $("center").onclick = () =>
    location.assign(
      "/poc/graph?" +
        new URLSearchParams({ node: key, cid: form.elements.cid.value }),
    );
  for (const [id, n] of [
    ["zoomIn", 1.3],
    ["zoomOut", 0.77],
  ])
    $(id).onclick = () =>
      cy.zoom({
        level: cy.zoom() * n,
        renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 },
      });
  form.elements.cid.onchange = () =>
    location.assign(
      "/poc/graph?" +
        new URLSearchParams({ node: key, cid: form.elements.cid.value }),
    );
  form.onsubmit = (e) => {
    e.preventDefault();
    const { start, end } = form.elements;
    if (start.value && end.value && start.value > end.value) {
      $("graphState").textContent = lang
        ? "Kontrollera sökvillkor och datum."
        : "Check search criteria and dates.";
      end.focus();
      return;
    }
    cy.elements().remove();
    pages.clear();
    preferences.clear();
    $("nodes").replaceChildren();
    $("visibleEdges").replaceChildren();
    $("metadata").replaceChildren();
    $("legend").replaceChildren();
    $("relation")?.reset();
    $("objects")?.replaceChildren();
    load(key);
  };
  if ($("download"))
    $("download").onclick = async (e) => {
      e.preventDefault();
      const seq = generation;
      const ids = cy.edges().map((e) => e.id());
      const res = await fetch("/poc/graph/export", {
        method: "POST",
        body: new URLSearchParams({
          cid: form.elements.cid.value,
          ids: JSON.stringify(ids),
        }),
      }).catch(() => null);
      if (seq !== generation) return;
      if (!res || [401, 403, 404].includes(res.status)) return unavailable();
      if (!res.ok) {
        $("metadata").textContent = lang
          ? "Export nekad eller för stor."
          : "Export denied or too large.";
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(await res.blob());
      a.download = "graph.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  load(key);
})();
