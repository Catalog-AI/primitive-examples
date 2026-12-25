# Can the report finish after I close the terminal?

Save one invoice. Close the terminal before calculating the total. In a new conversation, check the saved request and finish the calculation. Expect 250 cents.

This [Antigravity](https://antigravity.google/docs/plugins/#manual-plugin-installation) plugin from Primitive Systems adds one manual skill, `/try-first-worker`. Its folder check reads the generated sample and file metadata. It never opens the database or runs the worker. The guide shows the worker commands separately. There are no hooks, servers, credentials or installs in the skill.

## Try it in one folder

Use a new private local folder outside your app. Keep the folder, disk and database in place throughout the trial. Use macOS or Linux, Bash or Zsh and Node 24.24+ on 24.x or 26.15.1+ on 26.x. The trial needs one disk that survives a restart. The [trial ZIP](https://github.com/primitivesystemsdev/examples/releases/tag/antigravity-v1.0.0) comes with the generated invoice. Start in the extracted `first-worker-trial/` directory and skip generation. For a source install, use a reviewed checkout of [Primitive Systems examples](https://github.com/primitivesystemsdev/examples), including `examples/first-worker.mjs`. For that path, use the same checkout as the plugin and review the generator before running it. The worker runs locally without npm or a Primitive account.

1. Read [the guide](skills/try-first-worker/SKILL.md), [folder check](skills/try-first-worker/scripts/check-folder.mjs) and [manifest](plugin.json). If you want this in just the trial folder, copy this entire `primitive-first-worker` folder under `.agents/plugins/` there. Skip copying if already installed. Never merge it into an existing copy or follow a link.
2. Open the trial folder as a local Antigravity project. Select `/try-first-worker` from the slash menu. Tell it whether you started with the ZIP or a source checkout. Ask it to save the sample and stop. Review the files before running them. Keep the folder code from before the save.
3. Close the terminal and open a fresh conversation in the same folder. Select the skill again and give it the original folder code. Ask for a check only. Expect `pending`. Now ask to finish just that invoice. Expect three items, 250 cents and one completed job. A later check should say `succeeded`.

## What changes when I fork?

[Even a fork from an earlier turn](https://antigravity.google/docs/fork/#choose-a-folder-or-worktree-destination) can see current files. A new worktree can have the same TypeScript and invoice ID as the original. It has a different folder. The check stops before calling the worker there. Use the **Forked from** banner to return to the parent conversation and verify the original location. Never copy a database to resolve a mismatch.

The code checks the physical directory and reviewed files. It cannot identify the database. If anyone may have replaced it in place, stop even if the code matches. The code grants no access and cannot coordinate concurrent workers. Use one trusted folder, one operator and synthetic data. Keep the trial out of source control. The sample proves recovery across processes on this machine. For a deployment, check the storage and worker lifetime separately.
