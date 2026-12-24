import "reflect-metadata";
import { Injectable, Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { readFile } from "node:fs/promises";
import { InvoiceError, InvoiceWorker } from "./invoice.mjs";

@Injectable()
class InvoiceCommand {
  constructor(private readonly worker: InvoiceWorker) {}

  async run(args: string[]) {
    const [flag, id, ...extra] = args;
    if (flag !== "--approve" || id !== "november" || extra.length) {
      throw new InvoiceError("Review the saved invoice, then use --approve november.");
    }
    const bytes = await readFile(new URL("./invoice-worker/sample.json", import.meta.url));
    return this.worker.finish(id, bytes);
  }
}

@Module({ providers: [InvoiceWorker, InvoiceCommand] })
class InvoiceModule {}

async function main() {
  const app = await NestFactory.createApplicationContext(InvoiceModule, {
    logger: false, abortOnError: false,
  });
  try {
    return await app.get(InvoiceCommand).run(process.argv.slice(2));
  } finally {
    await app.close();
  }
}

try {
  console.log(JSON.stringify(await main()));
} catch (error) {
  console.error(error instanceof InvoiceError ? error.message : "Check the Nest app and local invoice files.");
  process.exitCode = 1;
}
