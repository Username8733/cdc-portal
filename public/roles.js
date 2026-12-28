for (const form of document.querySelectorAll("form:has(.role-picker)")) {
  const boxes = [...form.querySelectorAll('input[name="role"]')];
  if (!boxes.length) continue;
  const validate = () =>
    boxes[0].setCustomValidity(
      boxes.some((box) => box.checked) ? "" : "Välj minst en roll.",
    );
  form.addEventListener("change", validate);
  validate();
}
