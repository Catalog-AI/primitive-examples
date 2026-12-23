import { readFileSync } from "node:fs";
import { Bot, InputFile } from "grammy";
import { report } from "./report.mjs";

const instructions = "Send /staff 3 to simulate three counters. Choose 2, 3, 4 or 5.";

export function createBot(token) {
  const bot = new Bot(token);
  const chat = bot.chatType("private");
  chat.command("start", ctx => ctx.reply(instructions));
  chat.command("staff", async ctx => {
    if (ctx.from?.id !== ctx.chat.id) return;
    const count = ctx.match.trim();
    if (!/^[2-5]$/.test(count)) return ctx.reply(instructions);

    const job = await report(ctx.me.id, ctx.from.id, Number(count));
    if (job.status === "pending") {
      return ctx.reply(`Queued. Send /staff ${count} again in a few seconds to get the CSV.`);
    }
    if (job.status !== "ready") {
      return ctx.reply("Could not confirm the result. Repeat the same command later.");
    }
    const file = new InputFile(Buffer.from(job.csv), `staff-${count}.csv`);
    await ctx.replyWithDocument(file, { caption: job.caption });
  });
  bot.catch(() => console.error("An update failed. The user can repeat the command."));
  return bot;
}

// Transport errors can include a token. Keep the original error out of logs.
function failed() {
  console.error("Polling failed. Check the bot secret, connection and other pollers.");
  process.exitCode = 1;
}

if (import.meta.main) {
  try {
    const bot = createBot(readFileSync("/run/secrets/telegram_token", "utf8").trim());
    await bot.start({ onStart() {
      const stop = () => bot.stop().catch(failed);
      process.once("SIGINT", stop);
      process.once("SIGTERM", stop);
      console.log("Ready. Send /staff 3 in a private chat.");
    } });
  } catch {
    failed();
  }
}
