(() => {
  const en = document.documentElement.lang === "en",
    L = (sv, english) => (en ? english : sv);
  const el = (tag, cls = "", text = "") =>
    Object.assign(document.createElement(tag), {
      className: cls,
      textContent: text,
    });
  function button(label, fn) {
    const b = el("button", "secondary", label);
    b.type = "button";
    b.onclick = fn;
    return b;
  }
  function token(text, tone) {
    const n = el("span", "token", text);
    n.dataset.tone = tone;
    return n;
  }
  const split = (s) => (s || "").split(/,\s*/).filter(Boolean);
  let serial = 0;
  function enhance(source) {
    const data = source.dataset,
      form =
        source.form ||
        (source.id === "nodes" && document.querySelector("#filters")),
      name = source.name || source.id,
      kind = data.pick || "local";
    const local = kind === "local",
      multi = source.multiple || data.multi,
      repeat = data.multi === "repeat";
    if (source.disabled || source.readOnly || !form) return;
    const skip = new Set(split(data.skip)),
      inactive = new Set(split(data.inactive));
    const required =
      source.required ||
      (local && !multi && ![...source.options].some((o) => !o.value));
    const id = "combo" + ++serial,
      wrap = el("span", "picker"),
      field = el("span", "pickField"),
      chips = el("span", "pickChips"),
      input = el("input"),
      menu = el("div", "pickMenu"),
      list = el("div", "pickList"),
      status = el("span", "pickStatus"),
      pager = el("div", "pickPager");
    const title =
      source.getAttribute("aria-label") ||
      source.labels?.[0]?.firstChild?.textContent.trim() ||
      source.placeholder ||
      name;
    const placeholder =
      source.placeholder ||
      (local &&
        [...source.options].find((o) => !o.value)?.label.replace(/^–$/, "")) ||
      L("Sök…", "Search…");
    wrap.dataset.field = name;
    input.id = id;
    input.autocomplete = "off";
    input.maxLength = 200;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-label", title);
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-expanded", "false");
    list.id = id + "-results";
    list.role = "listbox";
    list.setAttribute("aria-label", title);
    input.setAttribute("aria-controls", list.id);
    status.id = id + "-status";
    status.role = "status";
    input.setAttribute("aria-describedby", status.id);
    menu.hidden = true;
    menu.append(list, pager);
    document.body.append(menu);
    field.append(chips, input);
    wrap.append(field, status);
    source.after(wrap);
    source.hidden = true;
    source.required = false;
    source.tabIndex = -1;
    if (repeat) source.removeAttribute("name");
    if (!local) source.type = "hidden";
    const localRow = (o) => ({ value: o.value, label: o.label });
    const chosen = new Map(
      (local
        ? [...source.selectedOptions].filter((o) => o.value).map(localRow)
        : split(source.value).map((value) => ({
            value,
            label: data.label || value,
            inactive: inactive.has(value),
          }))
      ).map((x) => [x.value, x]),
    );
    let results = [],
      index = -1,
      timer,
      seq = 0,
      controller,
      checking = 0,
      invalid = new Set(),
      offset = 0;
    function validity() {
      input.required = required && !chosen.size;
      input.setCustomValidity(
        checking
          ? L("Kontrollerar val…", "Checking selection…")
          : invalid.size
            ? L("Granska markerade val.", "Review marked selections.")
            : input.value.trim()
              ? L(
                  "Välj en träff eller rensa sökningen.",
                  "Choose a result or clear the search.",
                )
              : "",
      );
      input.setAttribute("aria-invalid", String(!!invalid.size));
    }
    function close() {
      clearTimeout(timer);
      controller?.abort();
      seq++;
      menu.hidden = true;
      results = [];
      index = -1;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
      status.textContent = invalid.size
        ? L(
            "Valet måste verifieras. Ta bort eller välj på nytt.",
            "Unverified selection. Remove or reselect.",
          )
        : "";
    }
    function render(change = false) {
      chips.replaceChildren();
      const global = kind === "audience" && form.elements.global?.checked;
      input.disabled = !!global;
      field.hidden = !!global;
      if (local) {
        for (const o of source.options)
          o.selected = chosen.has(o.value) || (!chosen.size && !o.value);
      } else source.value = [...chosen.keys()].join(", ");
      for (const item of chosen.values()) {
        const v = item.value;
        if (repeat && !global) {
          const h = el("input");
          h.type = "hidden";
          h.name = name;
          h.value = v;
          chips.append(h);
        }
        const chip = token(
          item.label +
            (item.inactive ? L(" · Inaktiv", " · Inactive") : "") +
            (invalid.has(v) ? " ⚠" : ""),
          ["role", "team", "group"].includes(name)
            ? v
            : item.roles?.[0] || "SOC",
        );
        chip.title = v;
        chip.classList.add("pickChip");
        const remove = button("×", (e) => {
          e.preventDefault();
          chosen.delete(v);
          invalid.delete(v);
          close();
          render(true);
          input.focus();
        });
        remove.setAttribute(
          "aria-label",
          L("Ta bort ", "Remove ") + item.label,
        );
        chip.append(remove);
        chips.append(chip);
      }
      if (kind === "audience")
        form.querySelector("#audience output").value =
          (global ? data.total : chosen.size) + " / " + data.total;
      input.placeholder = chosen.size ? "" : placeholder;
      field.onclick = (e) => {
        if (e.target === field) input.focus();
      };
      validity();
      if (
        change &&
        ((source.id !== "nodes" && form.id !== "filters") ||
          !required ||
          chosen.size)
      )
        source.dispatchEvent(new Event("change", { bubbles: true }));
    }
    function choose(row) {
      if (!row) return;
      if (!multi) {
        chosen.clear();
        invalid.clear();
      }
      if (name === "addScope") {
        const area = form.elements.scopeList,
          line = row.value + ":*";
        if (!area.value.split("\n").includes(line))
          area.value = [area.value.trim(), line].filter(Boolean).join("\n");
        form.elements.mode.value = "limited";
      } else {
        chosen.set(row.value, row);
        invalid.delete(row.value);
      }
      input.value = "";
      close();
      render(true);
      input.focus();
    }
    function position() {
      if (menu.hidden) return;
      const r = field.getBoundingClientRect(),
        width = Math.min(innerWidth - 20, Math.max(r.width, 345)),
        above = innerHeight - r.bottom < 240 && r.top > innerHeight - r.bottom;
      Object.assign(menu.style, {
        width: width + "px",
        left: Math.max(10, Math.min(innerWidth - width - 10, r.left)) + "px",
        top: above ? "auto" : r.bottom + 4 + "px",
        bottom: above ? innerHeight - r.top + 4 + "px" : "auto",
        maxHeight:
          Math.max(
            110,
            Math.min(385, (above ? r.top : innerHeight - r.bottom) - 16),
          ) + "px",
      });
    }
    function highlight(i) {
      index = i;
      [...list.children].forEach((n, j) =>
        n.setAttribute("aria-selected", String(i === j)),
      );
      const active = list.children[i];
      if (active) {
        input.setAttribute("aria-activedescendant", active.id);
        active.scrollIntoView({ block: "nearest" });
      }
    }
    function display({ rows, more }) {
      if (!wrap.isConnected) return;
      results = rows.filter((o) => !skip.has(o.value) && !chosen.has(o.value));
      index = -1;
      list.replaceChildren();
      pager.replaceChildren();
      for (const [i, row] of results.entries()) {
        const option = el("div", "pickItem");
        option.id = id + "-" + i;
        option.role = "option";
        option.setAttribute("aria-selected", "false");
        option.dataset.value = row.value;
        if (row.account)
          option.append(
            el(
              "span",
              "portrait",
              row.label
                .split(/\s+/)
                .slice(0, 2)
                .map((s) => s[0])
                .join("")
                .toUpperCase()
                .slice(0, 2),
            ),
          );
        const body = el("span", "pickBody");
        body.append(el("strong", "", row.label));
        const info = [
          row.label !== row.value && row.account ? row.value : "",
          row.detail,
          row.account
            ? row.account === "staff"
              ? L("Intern", "Staff")
              : L("Kund", "Customer")
            : "",
          row.inactive ? L("Inaktiv", "Inactive") : "",
        ]
          .filter(Boolean)
          .join(" · ");
        if (info) body.append(el("small", "", info));
        const badges = el("span", "tokens");
        for (const role of row.roles || [])
          badges.append(
            token(
              en
                ? { Kund: "Customer", Kundläsare: "Customer reader" }[role] ||
                    role
                : role,
              role,
            ),
          );
        if (badges.children.length) body.append(badges);
        option.append(body);
        option.onclick = () => choose(row);
        list.append(option);
      }
      if (offset)
        pager.append(
          button(L("Föregående", "Previous"), () => search(offset - 10)),
        );
      if (more)
        pager.append(button(L("Nästa", "Next"), () => search(offset + 10)));
      status.textContent = results.length
        ? L("Träffar ", "Results ") + results.length
        : rows.length
          ? L("Redan valda", "Already selected")
          : L("Inga träffar", "No matches");
      menu.hidden = !results.length && !pager.children.length;
      input.setAttribute("aria-expanded", String(!menu.hidden));
      position();
    }
    async function remote(term, start, signal) {
      const value = (k) => form.elements.namedItem(k)?.value || "";
      const params = new URLSearchParams({
        kind,
        field: name,
        term,
        offset: start,
        model: data.model || "",
        cid: data.cid ?? (name === "cid" ? "" : value("cid")),
        ticket: data.ticket ?? (name === "ticket" ? "" : value("ticket")),
        mission: value("mission"),
        team: value("team"),
        service: value("service"),
        exclude: value("id"),
      });
      const response = await fetch("/poc/api/options?" + params, {
        signal,
        cache: "no-store",
      });
      if (!response.ok) throw Error();
      return response.json();
    }
    function search(start = 0) {
      close();
      validity();
      input.focus();
      offset = start;
      const term = input.value.trim(),
        key = seq;
      if (local) {
        const q = term.toLowerCase(),
          rows = [...source.options]
            .filter((o) => !o.disabled && o.value && !chosen.has(o.value))
            .map(localRow)
            .map((o) => {
              const values = [o.label.toLowerCase(), o.value.toLowerCase()];
              return {
                ...o,
                score: values.includes(q)
                  ? 0
                  : values.some((v) => v.startsWith(q))
                    ? 1
                    : values.some((v) => v.includes(q))
                      ? 2
                      : 3,
              };
            })
            .filter((x) => x.score < 3)
            .sort((a, b) => a.score - b.score);
        display({
          rows: rows.slice(offset, offset + 10),
          more: rows.length > offset + 10,
        });
        return;
      }
      if (!term) return;
      if (
        (kind === "case" &&
          !data.cid &&
          form.elements.cid &&
          !form.elements.cid.value) ||
        (kind === "ioc" && !form.elements.ticket.value)
      ) {
        status.textContent =
          kind === "ioc"
            ? L("Välj ärende först", "Choose a case first")
            : L("Välj kund först", "Choose a customer first");
        return;
      }
      status.textContent = L("Söker…", "Searching…");
      timer = setTimeout(async () => {
        controller = new AbortController();
        try {
          const response = await remote(term, start, controller.signal);
          if (key === seq) display(response);
        } catch {
          if (key === seq)
            status.textContent = L(
              "Sökningen misslyckades. Kontrollera urvalet och försök igen.",
              "Search failed. Check scope and try again.",
            );
        }
      }, 140);
    }
    input.oninput = () => search();
    input.onclick = () => {
      if (menu.hidden) search();
    };
    input.onkeydown = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        input.value = "";
        close();
        validity();
      } else if (["ArrowDown", "ArrowUp"].includes(e.key)) {
        e.preventDefault();
        if (menu.hidden) search();
        if (results.length)
          highlight(
            e.key === "ArrowDown"
              ? (index + 1) % results.length
              : index <= 0
                ? results.length - 1
                : index - 1,
          );
      } else if (e.key === "Enter" && !menu.hidden) {
        e.preventDefault();
        choose(results[Math.max(0, index)]);
      } else if (
        e.key === "Tab" &&
        !e.shiftKey &&
        pager.children.length &&
        !menu.hidden
      ) {
        e.preventDefault();
        pager.firstChild.focus();
      }
    };
    menu.onmousedown = (e) => e.preventDefault();
    menu.onkeydown = (e) => {
      if (e.key === "Escape") {
        close();
        input.focus();
      }
    };
    function outside(e) {
      if (!wrap.contains(e.target) && !menu.contains(e.target)) close();
    }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("resize", position);
    document.addEventListener("scroll", position, true);
    if (kind === "audience")
      form.elements.global?.addEventListener("change", () => {
        close();
        render();
      });
    let revision = 0;
    if (
      !local &&
      [
        "work",
        "registry",
        "activity",
        "recipient",
        "acl",
        "ioc",
        "case",
        "record",
      ].includes(kind)
    ) {
      const refresh = async (e) => {
        if (
          e.target === source ||
          !["cid", "ticket", "mission", "team", "service"].includes(
            e.target.name,
          )
        )
          return;
        if (kind === "case" && e.target.name !== "cid") return;
        close();
        input.value = "";
        const current = ++revision;
        if (!chosen.size) {
          checking = 0;
          validity();
          return;
        }
        checking = 1;
        validity();
        status.textContent = L("Kontrollerar val…", "Checking selection…");
        const bad = new Set();
        for (const v of chosen.keys()) {
          try {
            const page = await remote(v, 0);
            if (!page.rows.some((x) => x.value === v)) bad.add(v);
          } catch {
            bad.add(v);
          }
          if (current !== revision) return;
        }
        checking = 0;
        invalid = new Set([...bad].filter((v) => chosen.has(v)));
        close();
        render();
      };
      form.addEventListener("change", refresh);
    }
    source.addEventListener("picker-sync", () => {
      close();
      input.value = "";
      chosen.clear();
      invalid.clear();
      if (local)
        for (const o of source.selectedOptions) {
          if (o.value) chosen.set(o.value, localRow(o));
        }
      else if (source.value)
        chosen.set(source.value, { value: source.value, label: source.value });
      render();
    });
    input.oninvalid = () => {
      status.textContent = input.validationMessage;
    };
    render();
  }
  for (const source of document.querySelectorAll(
    "main [data-pick], main select[name]",
  )) {
    if (
      source.dataset.pick ||
      ["cid", "team", "service", "gid", "role", "shift", "group"].includes(
        source.name,
      ) ||
      source.options?.length > 12
    )
      enhance(source);
  }
})();
