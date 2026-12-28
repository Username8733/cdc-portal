const form = document.querySelector("#intake");
const list = document.querySelector("#suggestions");
const error = document.querySelector("#intake-error");
const send = form.querySelector('[type="submit"]');
const removed = new Set();
let items = [],
  timer,
  version = 0,
  contacts = 0,
  pending = false,
  loading = false,
  previewError = false,
  directoryError = false;
function status() {
  error.hidden = !(previewError || directoryError);
  send.disabled = pending || loading || !error.hidden;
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
async function loadPeople() {
  const id = ++contacts;
  if (!form.elements.cid) return;
  loading = true;
  directoryError = false;
  status();
  try {
    const res = await fetch(
      "/poc/new/people?cid=" + encodeURIComponent(form.elements.cid.value),
    );
    if (!res.ok) throw Error();
    const people = await res.json();
    if (id !== contacts) return;
    for (const box of form.querySelectorAll("[data-people]")) {
      const selected = new Set(
        [...box.querySelectorAll("input:checked")].map((x) => x.value),
      );
      box.replaceChildren();
      for (const u of people) {
        const label = document.createElement("label"),
          input = document.createElement("input");
        input.type = "checkbox";
        input.name = box.dataset.people;
        input.value = u.name;
        input.checked = selected.has(u.name);
        label.append(input, u.display ? u.display + " · " + u.name : u.name);
        box.append(label);
      }
    }
  } catch {
    if (id === contacts) directoryError = true;
  } finally {
    if (id === contacts) {
      loading = false;
      status();
    }
  }
}
form.elements.cid?.addEventListener("change", loadPeople);
for (const key of ["title", "description", "manual"])
  form.elements[key].addEventListener("input", refresh);
error.querySelector("button").addEventListener("click", () => {
  refresh();
  loadPeople();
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
