// Only turn values already authorised and rendered by the case into links.
const anchors = new Map(
  Array.from(document.querySelectorAll("#ioc a[data-observable]"), (a) => [
    a.dataset.observable.toLowerCase(),
    { url: a.getAttribute("href"), label: a.textContent.replace(/ ↗$/, "") },
  ]),
);
if (anchors.size) {
  const pattern = new RegExp(
    "(?<![\\w@.-])(?:" +
      Array.from(anchors.keys())
        .sort((a, b) => b.length - a.length)
        .map((x) => x.replace(/[.*+?^$${}()|[\]\\]/g, "\\$&"))
        .join("|") +
      ")(?![\\w@-]|\\.\\w)",
    "giu",
  );
  for (const el of document.querySelectorAll(
    ".case-header h1,.description > div,.comment-body",
  )) {
    const text = el.textContent,
      fragment = document.createDocumentFragment();
    let first = 0;
    for (const m of text.matchAll(pattern)) {
      const a = document.createElement("a");
      const target = anchors.get(m[0].toLowerCase());
      if (!target) continue;
      a.textContent = target.label;
      a.href = target.url;
      a.className = "text-button";
      fragment.append(text.slice(first, m.index), a);
      first = m.index + m[0].length;
    }
    if (first) el.replaceChildren(fragment, text.slice(first));
  }
}
