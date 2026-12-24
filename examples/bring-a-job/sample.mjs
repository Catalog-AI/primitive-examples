import { parseJobInput, workerRuntimeError } from "../check-job-input.mjs";

export async function readSample() {
  const error = workerRuntimeError();
  if (error) {
    console.error(error);
    throw new Error();
  }
  if (process.stdin.isTTY) throw new Error();
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 262144) throw new Error();
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  return { bytes, value: parseJobInput(bytes) };
}
