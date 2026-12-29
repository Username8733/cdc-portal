const form = document.querySelector("#intake");
const list = document.querySelector("#suggestions");
const error = document.querySelector("#intake-error");
const send = form.querySelector('[type="submit"]');
const removed = new Set();
let items = [],
  timer,
  version = 0,
  pending = false,
  previewError = false;
function status() {
  error.hidden = !previewError;
  send.disabled = pending || !error.hidden;
}
function draw() {
  list.replaceChildren();
  if (!items.length) list.textContent = list.dataset.empty;
  for (const { value, type } of items) {
    const row = document.createElement("div"),
      label = document.createElement("span"),
      button = document.createElement("button");
    const omitted = removed.has(value);
    row.className = "line" + (omitted ? " omitted" : "");
    label.textContent = type + " · " + value;
    button.type = "button";
    button.className = "secondary";
    button.textContent = omitted ? list.dataset.undo : list.dataset.remove;
    button.addEventListener("click", () => {
      if (omitted) removed.delete(value);
      else removed.add(value);
      draw();
    });
    if (omitted) {
      const exclude = document.createElement("input");
      exclude.type = "hidden";
      exclude.name = "exclude";
      exclude.value = value;
      row.append(exclude);
    }
    row.append(label, button);
    list.append(row);
  }
}
function refresh() {
  const req = ++version;
  clearTimeout(timer);
  const text =
    form.elements.title.value.trim() +
    " " +
    form.elements.description.value.trim();
  pending = true;
  previewError = false;
  status();
  timer = setTimeout(async () => {
    try {
      const res = await fetch("/poc/new/indicators", {
        method: "POST",
        body: new URLSearchParams({ text, manual: form.elements.manual.value }),
      });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (req !== version) return;
      items = data.list;
      draw();
      form.elements.manual.setCustomValidity(
        data.invalid
          ? form.elements.manual.dataset.invalid + ": " + data.invalid
          : "",
      );
      document.querySelector("#invalid-ioc").textContent =
        form.elements.manual.validationMessage;
    } catch {
      if (req === version) previewError = true;
    } finally {
      if (req === version) {
        pending = false;
        status();
      }
    }
  }, 180);
}
for (const key of ["title", "description", "manual"])
  form.elements[key].addEventListener("input", refresh);
error.querySelector("button").addEventListener("click", () => {
  refresh();
});
form.addEventListener("submit", (e) => {
  if (send.disabled) e.preventDefault();
});
draw();
if (
  form.elements.description.value ||
  form.elements.title.value ||
  form.elements.manual.value
)
  refresh();
