// Bundle the illustrated walkthrough as one local HTML file, with no external requests.
import fs from "node:fs";
import assert from "node:assert/strict";
const escape = (text) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const guide = fs.readFileSync("docs/VIEWS_2.md", "utf8");
const chapters = [];
for (const line of guide.split("\n")) {
  if (!line.includes("](portal2/")) continue;
  const title = line.split("|")[1].trim();
  const items = [
    ...line.matchAll(
      /\[([^\]]+)\]\((portal2\/(light|dark)\/[a-zA-Z0-9-]+\.png)\)/g,
    ),
  ].map(([, label, file, theme]) => {
    const mode = theme === "light" ? "Ljust tema" : "Mörkt tema";
    const caption =
      label === "EN"
        ? "Engelska · 768 px"
        : label === "Mobil"
          ? "Svenska · 390 px"
          : "Svenska · 1440 px";
    return "### " + mode + " · " + label + "\n\n" + caption + "\n\n" + file;
  });
  assert.ok(items.length >= 4);
  chapters.push([title, ...items].join("\n"));
}
let count = 0;
const nav = [],
  body = [];
for (const [index, chapter] of chapters.entries()) {
  const [title, ...parts] = chapter.trim().split(/^### /m);
  const id = "part-" + index,
    label = escape(title.trim());
  nav.push('<a href="#' + id + '">' + label + "</a>");
  body.push(
    '<section id="' +
      id +
      '"><h2><span>' +
      String(index + 1).padStart(2, "0") +
      "</span>" +
      label +
      "</h2>",
  );
  for (const entry of parts) {
    const [name, caption, link] = entry.trim().split("\n\n");
    const file = link;
    const buffer = fs.readFileSync("docs/" + file);
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    assert.ok(width > 0 && height > 0);
    const image =
      '<img loading="lazy" width="' +
      width +
      '" height="' +
      height +
      '" alt="' +
      escape(name) +
      '" src="data:image/png;base64,' +
      buffer.toString("base64") +
      '">';
    body.push(
      '<article class="' +
        (width < 700 ? "detail" : "wide") +
        '"><div><small>VY ' +
        String(++count).padStart(2, "0") +
        "</small><h3>" +
        escape(name) +
        "</h3><p>" +
        escape(caption) +
        '</p></div><button title="Förstora bilden">' +
        image +
        "</button></article>",
    );
  }
  body.push("</section>");
}
assert.equal(
  count,
  fs
    .readdirSync("docs/portal2", { recursive: true })
    .filter((x) => /^(light|dark)\//.test(x) && x.endsWith(".png")).length,
);
const version = JSON.parse(fs.readFileSync("package.json")).version;
const html = `<!doctype html><html lang="sv"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>CDC Portal · Bildguide ${version}</title>
<style>
*{box-sizing:border-box}html{scroll-padding-top:72px}body{margin:0;background:#f1f5f8;color:#18314d;font:16px/1.6 system-ui,sans-serif}
header{background:#023c74;color:white;border-bottom:5px solid #82b22a}header div,main,nav div{max-width:1180px;margin:auto;padding:0 24px}header div{padding-block:46px}
header p{max-width:680px;color:#dfedfc;font-size:18px}h1,h2,h3{letter-spacing:-.035em;line-height:1.15;margin:0}h1{font-size:clamp(42px,8vw,82px);margin-top:16px}
small{font-size:12px;letter-spacing:.11em;font-weight:750}header small{color:#c7e698}
a{color:#004182;text-decoration:none}a:hover{text-decoration:underline}nav{background:white;position:sticky;top:0;box-shadow:0 1px 5px #00204018;z-index:1}
nav div{display:flex;gap:24px;overflow:auto;white-space:nowrap}nav a{font-size:14px;font-weight:650;padding:16px 0}
h2{display:flex;align-items:center;gap:16px;font-size:clamp(24px,4vw,36px);color:#023c74;margin:48px 0 24px}h2 span{border-bottom:4px solid #82b22a;font-size:20px;padding:8px 0}
article{background:white;border:1px solid #d5e0eb;border-radius:12px;margin-bottom:24px;overflow:hidden}
article div{padding:24px 28px}article small{color:#4b6c8c}h3{margin:6px 0;font-size:25px}p{margin:10px 0 0;max-width:780px}
button{color:inherit;cursor:zoom-in;background:#eef2f6;border:0;border-top:1px solid #dbe5ed;padding:0;display:block;width:100%}img{display:block;width:100%;height:auto;margin:auto}
.detail{display:grid;grid-template-columns:1fr 1.15fr;align-items:center}.detail button{padding:18px;border:0}.detail img{max-width:100%;width:auto;max-height:520px}
dialog{max-width:97vw;max-height:97vh;border:0;padding:0}dialog::backdrop{background:#001830d9}dialog button{position:sticky;top:0;padding:12px;color:white;background:#004182;cursor:pointer;font-size:16px}
dialog img{width:auto;max-width:100%;cursor:zoom-out}footer{text-align:center;padding:24px}
@media(max-width:720px){.detail{display:block}main{padding:0 12px}article div{padding:16px}nav div{gap:15px}header div{padding-block:30px}}
@media print{nav,dialog,footer{display:none}article{break-inside:avoid}}
</style></head><body>
<header id="start"><div><small>VERSION ${version} · ${count} VYER · SYNTETISKA DATA</small><h1>CDC Portal</h1>
<p>Följ ett ärende från kundens första rapport till teknisk analys och uppföljning. Se vad kunden, incidentteamet och den kundansvariga ser i varje steg.</p>
<p>Välj ett avsnitt eller klicka på en bild för att förstora den.</p></div></header>
<nav><div>${nav.join("")}</div></nav><main>${body.join("")}</main>
<footer><a href="#start">Till början ↑</a></footer>
<dialog><button>Stäng bilden ×</button><img alt=""></dialog>
<script>
const modal=document.querySelector("dialog"), img=modal.querySelector("img");
document.querySelectorAll("article button").forEach(button=>button.onclick=()=>{
 img.src=button.firstElementChild.src;img.alt=button.firstElementChild.alt;
 modal.showModal();modal.scrollTop=0;
});
modal.onclick=()=>modal.close();
</script></body></html>`;
fs.writeFileSync("CDC-Portal-" + version + ".html", html);
console.log(count, "vyer i fristående bildguide");
