import PDF from "pdfkit";
import { hash } from "./security.js";
export function send(s, title, rows, format, info = "") {
  const csv = [...rows]
    .map((row) =>
      row
        .map((cell) => {
          let value = String(cell ?? "").replace(/[\n\r\t]/g, " ");
          if (/^\s*[=+\-@]/.test(value)) value = "'" + value;
          return '"' + value.replaceAll('"', '""') + '"';
        })
        .join(";"),
    )
    .join("\r\n");
  const digest = hash(csv);
  s.set("X-Content-Hash", digest);
  if (format === "csv")
    return s
      .attachment("cdc.csv")
      .type("text/csv")
      .send("\ufeff" + csv);
  const doc = new PDF({
    size: "A4",
    margin: 46,
    compress: false,
    info: { Title: title },
  });
  const chunks = [];
  doc.on("data", (b) => chunks.push(b));
  doc.on("end", () =>
    s.attachment("cdc.pdf").type("application/pdf").send(Buffer.concat(chunks)),
  );
  doc.fontSize(22).fillColor("#004182").text(title);
  doc
    .moveDown()
    .fontSize(10)
    .text(info + " · UTC " + new Date().toISOString())
    .moveDown();
  for (const row of rows) {
    if (doc.y > 740) doc.addPage();
    doc
      .fillColor("#163657")
      .fontSize(11)
      .text(row.join("   |   "))
      .moveDown(0.65);
  }
  doc
    .fontSize(8)
    .fillColor("#53667a")
    .text("SHA-256 · CSV (UTF-8) " + digest);
  doc.end();
}
