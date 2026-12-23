import { createWriteStream } from "node:fs";
import { pipeline } from "node:stream/promises";

function* rows() {
  yield "invoice_id,amount_cents,note\r\n";
  for (let i = 1; i <= 1001; i++) {
    yield `"WEB-${i}","${i}","café, ${"Z".repeat(132)}\r\nnew ""row"""\r\n`;
  }
}

const file = new URL("./demo.csv", import.meta.url);
await pipeline(rows, createWriteStream(file, { flags: "wx", mode: 0o600 }));
