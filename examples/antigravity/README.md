# Did my invoice finish in the other terminal?

Save a job, close the terminal and come back to the same folder. Check the status before you run anything else. You can try this with or without Antigravity.

The [trial ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/antigravity-v1.0.0) contains one manual plugin and a ready-to-run local invoice example. It has no queue, credentials or hooks. You need Node 24.24+ on 24.x or 26.15.1+ on 26.x and Bash or Zsh on macOS or Linux. No package install or Primitive account is needed. Use one private machine with persistent disk and the synthetic sample only.

## Start from the ZIP

1. Check the ZIP against the SHA-256 from the release you trust. Extract it outside your app into an empty private folder. Review the [plugin](primitive-first-worker/README.md), its [folder check](primitive-first-worker/skills/try-first-worker/scripts/check-folder.mjs), `invoice-worker/report.mts`, `sample.json` and the files inside `invoice-worker/first-job/`.
2. Start in `first-worker-trial/`, the folder that contains both `invoice-worker/` and `primitive-first-worker/`. Keep it in place. The sample is already generated. Skip `--init`. Keep this folder outside Git. Extracting again creates a different trial.
3. To use the [Antigravity workspace plugin](https://antigravity.google/docs/plugins/#manual-plugin-installation), copy it into this folder only after review. The commands below stop if `.agents` already exists. Skip the copy to try the terminal on its own.

```sh
mkdir .agents &&
mkdir .agents/plugins &&
cp -R primitive-first-worker .agents/plugins/
```

Open the same folder in Antigravity. Pick `/try-first-worker` and ask to save just the sample from the ZIP. Keep the folder code from before the save. Ask for a status check in a new conversation. If it’s pending and no worker is running, ask to finish it once. Expect three items totaling 250 cents. Remove the project copy of the plugin when you’re done.

## Use the terminal on its own

Start in the same `first-worker-trial/` folder for each step. Use the [commands in the guide](primitive-first-worker/skills/try-first-worker/SKILL.md#save-one-invoice) starting at `remember` for a fresh ZIP. Set the path in each new shell.

```sh
guard="$PWD/primitive-first-worker/skills/try-first-worker/scripts/check-folder.mjs"
```

If you’ve already tried to save, [check the original request](primitive-first-worker/skills/try-first-worker/SKILL.md#check-the-save) with the code you kept. Stop on any mismatch. The code checks the folder and reviewed files. It can't detect a database replaced at the same path.

The invoice is deliberately small. Add three numbers in the request in a real app. This exercise shows where the work lives while no process is running. The local queue can’t survive loss of that disk.
