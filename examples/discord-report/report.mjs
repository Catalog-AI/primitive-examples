import { hash } from "node:crypto";
import { AttachmentBuilder, MessageFlags, SlashCommandBuilder } from "discord.js";
import { readJobResult, readJobStatus, requestJob } from "./first-job/client.mjs";

export const command = new SlashCommandBuilder()
  .setName("standings")
  .setDescription("See which teams can still finish first")
  .addSubcommand(cmd => cmd.setName("queue").setDescription("Save the current table for a report"))
  .addSubcommand(cmd => cmd.setName("download").setDescription("Check a report and get its CSV")
    .addStringOption(option => option.setName("code").setDescription("Report code from /standings queue")
      .setRequired(true).setMinLength(64).setMaxLength(64)));

const table = [
  { team: "Alder", points: 17 }, { team: "Birch", points: 14 },
  { team: "Cedar", points: 12 }, { team: "Elm", points: 10 },
  { team: "Fir", points: 9 }, { team: "Oak", points: 6 },
];

const unavailable = "Report unavailable. Check the code, account and server, then try again.";
const sha = bytes => hash("sha256", bytes);

async function respond(interaction) {
  if (!interaction.inGuild()) return unavailable;
  const action = interaction.options.getSubcommand();
  if (action !== "queue" && action !== "download") return unavailable;
  const queue = action === "queue";
  const input = queue ? Buffer.from(JSON.stringify(table)) : null;
  const scope = ["standings-v1", interaction.applicationId, interaction.guildId, interaction.user.id];
  const key = value => sha(JSON.stringify([...scope, value]));
  const code = queue ? key(sha(input)) : interaction.options.getString("code", true);
  if (!/^[0-9a-f]{64}$/.test(code)) return unavailable;
  // Derive ownership from this interaction every time. The code alone cannot open a file.
  const id = key(code);
  if (queue) {
    const reply = await requestJob(id, input);
    const status = reply.ok
      ? (reply.receipt.status === "pending" ? "Report queued." : "Report ready.")
      : "No receipt confirmed. Check this code before retrying the same table.";
    return `${status} Use \`/standings download\` with this code\n\`${code}\``;
  }

  const reply = await readJobStatus(id);
  if (!reply.ok) return unavailable;
  if (reply.receipt.status === "pending") return "Still queued. Check again later with the same code.";
  const result = await readJobResult(reply.receipt);
  if (!result.ok || typeof result.value !== "string") return unavailable;
  const bytes = Buffer.from(result.value);
  if (bytes.length > interaction.attachmentSizeLimit) return "Report exceeds this interaction's upload limit.";
  return { files: [new AttachmentBuilder(bytes, { name: "standings.csv" })] };
}

export async function onStandings(interaction) {
  if (!interaction.isChatInputCommand() || interaction.commandName !== command.name) return;
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const response = await respond(interaction).catch(() => unavailable);
  await interaction.editReply(response);
}
