# Download a standings report with a fresh Discord command

A tournament organizer wants to know who can still finish first. Six teams have
15 matches left, each with three possible outcomes. The worker counts all
14,348,907 scenarios and returns one row per team. The report counts outcomes
without estimating their probability.

Discord requires an [initial reply within three seconds](https://docs.discord.com/developers/interactions/receiving-and-responding)
and its interaction tokens last 15 minutes. Both commands defer an ephemeral
reply first. `/standings queue` saves the table and returns a report code.
`/standings download` checks the saved request using a new interaction, even
after a restart. The worker never needs the original interaction token.
For a quick lookup, reply directly.

## Try it without a bot

In this folder on macOS or Linux, use Node 24.20.0 or later on the 24.x line.

```sh
npm ci --ignore-scripts
npm run setup
npm test
```

Setup generates `first-job/` once. After installation, the test needs no
login, network or bot token. It uses a disposable queue and real discord.js
interactions with simulated HTTP responses. Each command has a timestamp
one hour later than the previous one. The test drops a reply, recovers the
request, runs one pickup and checks the 214-byte `standings.csv`. Another
account, server or application cannot retrieve the file.

## Connect an existing discord.js bot

Keep `report.mjs`, `standings.ts` and the generated `first-job/` together.
Attach the handler to your existing `client` in an ESM module beside `report.mjs`.
Route this command only once if you already have a dispatcher.

```js
import { Events } from "discord.js";
import { onStandings } from "./report.mjs";

client.on(Events.InteractionCreate, interaction => {
  void onStandings(interaction).catch(() => {
    console.error("Could not confirm the standings reply.");
  });
});
```

Registration changes your Discord server. In your one-time command setup,
wait for the client to be ready, select a test guild where this bot has no
`standings` command, and [register the command](https://discord.js.org/docs/packages/discord.js/14.28.1/ApplicationCommandManager:Class)
using that guild's ID.

```js
import { command } from "./report.mjs";

await client.application.commands.create(command.toJSON(), guild.id);
```

## Run the bot and worker together

1. Start the bot as usual. In a second terminal, run `npm run work` from this folder and leave it running. It checks for new reports and picks up one at a time.
2. Run `/standings queue` and keep the code. If the reply is lost, repeat the command with the unchanged table.
3. Use `/standings download` with the code from the same account and server. If still queued, check again later. The command checks the saved result against its receipt before attaching the CSV. It never submits work.

On a single VPS, supervise the bot and `node first-job/worker.mjs serve` as
two separate services. Only the bot needs Discord credentials. Ctrl-C or
SIGTERM stops new pickups and lets the current one finish within its original
30-second limit. If the worker exits with an error, check
`node first-job/worker.mjs pending` and investigate before restarting.

The sample table in `report.mjs` is synthetic. Use small, trusted snapshots
and check permissions on both commands before adapting it to real data. The
request ID binds the application, server, user and table. Changing the table
makes a new request. Old codes still identify their original reports.

Use one machine with persistent storage for `first-job/requests.sqlite`.
Both processes must see the same file. Saved requests and results survive
restarts. Setup pins the calculation. Keep its source with the queue and
finish pending work before changing it. A crash or concurrent pickup can
cause another attempt, so use a repeatable calculation.
