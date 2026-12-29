(() => {
  const form = document.getElementById("nodeWatch");
  if (!form) return;
  const audience = form.elements.audience;
  function refresh() {
    const saved = JSON.parse(form.dataset.saved);
    const pref = saved.find((w) => w.audience === audience.value);
    const selected = new Set(pref?.kinds.split(",") || []);
    for (const box of form.querySelectorAll('input[name="kinds"]'))
      box.checked = selected.has(box.value);
    form.elements.digest.checked = !!pref?.digest;
    form.elements.channel.disabled = audience.value !== "personal";
    form.elements.channel.value = pref?.channel || "Portal";
    const active = [...audience.options]
      .filter((o) => saved.some((w) => w.audience === o.value))
      .map((o) => o.text);
    document.getElementById("activeWatches").textContent = active.length
      ? (document.documentElement.lang === "sv"
          ? "Aktiva bevakningar · "
          : "Active watches · ") + active.join(", ")
      : "";
  }
  audience.addEventListener("change", refresh);
  form.addEventListener("selection", refresh);
  refresh();
})();
