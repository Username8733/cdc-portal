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
  const palette = [
    "#004182",
    "#326b85",
    "#79409d",
    "#11735b",
    "#bc540f",
    "#63457a",
  ];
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
            typeName(n.data("type")) + "\n" + showLabel(n).slice(0, 23),
          "text-wrap": "wrap",
          "text-margin-y": 5,
          "font-size": 12,
          color: "#003259",
          "background-color": (n) =>
            palette[n.data("type").charCodeAt(0) % palette.length],
          shape: (n) =>
            ({
              t: "round-rectangle",
              i: "diamond",
              r: "hexagon",
              o: "ellipse",
            })[n.id()[0]],
          width: 42,
          height: 42,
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
          label: showLabel,
          "font-size": 10,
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
    cy.style()
      .selector("node")
      .style({
        color: dark ? "#e1efff" : "#132f4d",
        "border-width": 1,
        "border-color": dark ? "#91b5d7" : "#ffffff",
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
    document.querySelector("main").replaceChildren(message, retry);
    message.focus();
  }
  function layout() {
    graphStatus();
    const centre = cy.getElementById(key);
    const adjacent = centre.neighborhood().nodes();
    cy.layout({
      name: "concentric",
      concentric: (n) => (n.id() === key ? 3 : adjacent.has(n) ? 2 : 1),
      levelWidth: () => 1,
      minNodeSpacing: 92,
      avoidOverlap: true,
      padding: 48,
    }).run();
    if (cy.zoom() < 0.64) {
      cy.zoom(0.64);
      cy.center(centre);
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
