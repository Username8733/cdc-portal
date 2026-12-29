const bar = document.querySelector("#bulk"),
  all = document.querySelector("#pickAll");
if (all) {
  const boxes = [...document.querySelectorAll("input[form=bulk]:enabled")];
  function sync() {
    const chosen = boxes.filter((b) => b.checked);
    all.checked = !!chosen.length && chosen.length === boxes.length;
    all.indeterminate = chosen.length > 0 && !all.checked;
    bar.hidden = !chosen.length;
    bar.querySelector("output").value = chosen.length;
    for (const button of bar.querySelectorAll("[name=state]"))
      button.disabled = chosen.some((b) => b.dataset.active === button.value);
  }
  for (const b of boxes) b.onchange = sync;
  all.onchange = () => {
    boxes.forEach((b) => (b.checked = all.checked));
    sync();
  };
  bar.onreset = () => setTimeout(sync);
  sync();
}
for (const button of document.querySelectorAll(".dots")) {
  button.addEventListener("click", () => {
    const rect = button.getBoundingClientRect(),
      menu = button.popoverTargetElement;
    menu.style.left = Math.max(8, rect.right - 215) + "px";
    menu.style.top =
      Math.max(8, Math.min(innerHeight - 220, rect.bottom)) + "px";
  });
}
const size = document.querySelector("#pageSize");
if (size)
  size.onchange = () => location.assign(size.selectedOptions[0].dataset.url);
for (const tr of document.querySelectorAll(".directoryTable tbody tr")) {
  tr.onclick = (e) => {
    if (!e.target.closest("a,button,input,[popover]"))
      tr.querySelector(".rowOpen")?.click();
  };
}
function show(id) {
  for (const tab of document.querySelectorAll("[data-tab]")) {
    const on = tab.dataset.tab === id;
    tab.setAttribute("aria-pressed", String(on));
    document.getElementById(tab.dataset.tab).hidden = !on;
  }
}
for (const tab of document.querySelectorAll("[data-tab]"))
  tab.onclick = () => show(tab.dataset.tab);
document
  .querySelector("#groupTitle")
  ?.addEventListener("invalid", () => show("overview"));
if (location.hash === "#effective")
  document.querySelector("#effective")?.setAttribute("open", "");
if (innerWidth < 1050 && !location.hash)
  document.querySelector(".inspector")?.scrollIntoView();
