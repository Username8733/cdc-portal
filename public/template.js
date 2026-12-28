const template = document.getElementById("template");
template.addEventListener("change", () => {
  if (!template.value) return;
  const body = template.form.elements.body;
  body.value += (body.value ? "\n" : "") + template.value;
  template.value = "";
  body.focus();
});
