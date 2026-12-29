{
  const tabs = document.querySelector("#indicatorTabs"),
    controls = document.querySelector("#copyActions");
  const sv = document.documentElement.lang === "sv";
  for (const btn of controls.querySelectorAll("button[data-copy]")) {
    btn.addEventListener("click", async () => {
      const node = document.getElementById(
        btn.dataset.copy === "safe" ? "indicatorText" : "originalText",
      );
      const output = controls.querySelector("output");
      try {
        await navigator.clipboard.writeText(node.textContent);
        output.textContent = sv ? "Kopierat" : "Copied";
      } catch {
        const range = document.createRange();
        range.selectNodeContents(node);
        const selection = window.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        output.textContent = sv
          ? "Värdet är markerat. Använd Kopiera."
          : "Value selected. Use Copy.";
      }
    });
  }
  function show() {
    const anchor = location.hash.slice(1);
    const links = [...tabs.querySelectorAll('a[href^="#"]')];
    const active = links.some((a) => a.hash === "#" + anchor)
      ? anchor
      : /^obs\d+$/.test(anchor)
        ? "observations"
        : "summary";
    for (const a of links)
      if (a.hash === "#" + active) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    for (const n of document.querySelectorAll("[data-tabpanel]")) {
      n.hidden =
        n.id !== active &&
        !(
          n.id === "observations" &&
          ["summary", "followIndicator"].includes(active)
        );
    }
    const dest = document.getElementById(anchor);
    if (dest && anchor !== "summary") dest.scrollIntoView({ block: "start" });
  }
  window.addEventListener("hashchange", show);
  show();
}
