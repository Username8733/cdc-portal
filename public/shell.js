const root = document.documentElement;
const navButton = document.querySelector("#navButton");
const menu = document.querySelector(".who");
const system = matchMedia("(prefers-color-scheme: dark)");
const mode = () =>
  root.dataset.theme === "system"
    ? system.matches
      ? "dark"
      : "light"
    : root.dataset.theme;
function paint() {
  root.dataset.mode = mode();
  document.dispatchEvent(new Event("themechange"));
}
system.addEventListener("change", paint);
paint();
function toggleNav(on) {
  document.body.classList.toggle("menuOpen", on);
  navButton?.setAttribute("aria-expanded", String(on));
}
navButton?.addEventListener("click", () =>
  toggleNav(!document.body.classList.contains("menuOpen")),
);
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    if (menu.open) menu.open = false;
    if (document.body.classList.contains("menuOpen")) {
      toggleNav(false);
      navButton.focus();
    }
  }
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
    event.preventDefault();
    document.querySelector(".quickSearch input")?.focus();
  }
});
document.addEventListener("click", (e) => {
  if (!menu.contains(e.target)) menu.open = false;
  if (!e.target.closest("#rail,#navButton")) toggleNav(false);
});
const theme = document.querySelector("#appearance select[name=theme]");
const density = document.querySelector("#appearance select[name=density]");
theme?.addEventListener("change", () => {
  root.dataset.theme = theme.value;
  paint();
});
density?.addEventListener(
  "change",
  () => (root.dataset.density = density.value),
);
document.querySelector(".themeSwitch").onclick = async function () {
  const prev = root.dataset.theme;
  this.disabled = true;
  root.dataset.theme = mode() === "dark" ? "light" : "dark";
  paint();
  try {
    const res = await fetch("/poc/account/ui", {
      method: "POST",
      body: new URLSearchParams({ theme: root.dataset.theme }),
    });
    if (!res.ok) throw Error();
    if (theme) theme.value = root.dataset.theme;
  } catch {
    root.dataset.theme = prev;
    paint();
    alert(
      root.lang === "sv" ? "Kunde inte spara temat." : "Unable to save theme.",
    );
  } finally {
    this.disabled = false;
  }
};
{
  const section = document.querySelector("#audience");
  if (section) {
    const choices = [...section.querySelectorAll("input[name=cid]")];
    function update() {
      const term = section
          .querySelector("input[type=search]")
          .value.toLowerCase(),
        all = section.querySelector("input[name=global]")?.checked;
      for (const c of choices) {
        c.parentElement.hidden = !c.parentElement.textContent
          .toLowerCase()
          .includes(term);
        c.disabled = !!all;
      }
      section.querySelector("output").value =
        choices.filter((c) => all || c.checked).length + " / " + choices.length;
    }
    section.addEventListener("input", update);
    update();
  }
}
