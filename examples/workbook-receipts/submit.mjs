import { requestJobChecked } from "./first-job/client.mjs";

function stop(message) {
  console.error(message);
  process.exitCode = 1;
}

async function submit() {
  if (process.stdin.isTTY || process.argv.length !== 3) {
    return stop("Use node submit.mjs BATCH-ID < week.xlsx");
  }

  // Save the actual workbook. Tomorrow's export may reuse the same filename.
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 180 * 1024) return stop("Split the workbook. Use at most 180 KiB per batch.");
    chunks.push(chunk);
  }
  if (!size) return stop("The workbook is empty.");

  const xlsx = Buffer.concat(chunks).toString("base64");
  const reply = await requestJobChecked(process.argv[2], Buffer.from(JSON.stringify({ xlsx })));
  if (reply.ok) return console.log(JSON.stringify(reply.receipt));

  const messages = {
    conflict: "Different workbook or job definition. Check the original batch before using a new ID.",
    not_started: "No request sent. Check the batch ID and input size.",
    unknown: "Save unconfirmed. Retry with the same ID and original file bytes.",
  };
  stop(messages[reply.outcome]);
}

await submit();
