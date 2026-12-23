# Compare staffing limits in a ProjectForecaster export

Would a fifth contributor change the schedule enough to matter? Keep the same backlog, throughput history and risks. Run the exported plan and a second scenario with a higher staffing limit. Each line gives the median and 85th-percentile duration in calendar weeks.

## Start locally

Use Node 24.20+ on the 24.x line. From the examples repository root, review [the setup script](prepare.mjs) and the [pinned ProjectForecaster source](https://github.com/rodrigozr/ProjectForecaster/tree/fceeddb6c15e53de990fce3a7b160f672c4f025e). The setup step downloads two TypeScript files and their license from GitHub and checks their SHA-256 digests before writing to `jobs/engine/`. With an existing checkout of that revision, substitute `node prepare.mjs /path/to/ProjectForecaster` for an entirely offline setup.

```sh
cd examples/project-forecast
node prepare.mjs --fetch
node --test verify.mjs
node compare.mjs demo.fcast.json 5
```

The synthetic plan has 360 tasks, 26 weekly throughput samples and a cap of four people. Each scenario runs 100,000 trials. The first command that runs the comparison should give these results, plus timing and reuse fields.

| Maximum contributors | Median weeks | 85th-percentile weeks |
| ---: | ---: | ---: |
| 4 | 89 | 94 |
| 5 | 74 | 78 |

Try a wider comparison. Interrupt it after a line prints and repeat the command in the same directory.

```sh
node compare.mjs demo.fcast.json 5 6 7 8 9 10 11
```

Each line follows a committed row in `project-forecast.sqlite`. Completed cases show `"reused":true` on the next run. An interrupted case starts again. Adding or reordering alternatives preserves matching results. Changing the backlog, trial count or simulation code invalidates them. Keep the file private. It stores a digest and the estimates. Use one process at a time to avoid redundant work.

## Use an exported plan

Replace the demo path with a current `.fcast.json` export. Use a file outside the checkout for private projects. Supply up to seven distinct additional caps. This example accepts a subset of exports, including at most 256 KiB per file, 2–100,000 trials per cap and throughput samples of at least one task per week. [The parser](jobs/forecast.ts) limits work using minimum staffing, peak split rate and maximum risk impact. It rejects unsupported cases instead of dropping slow weeks.

The [project codec](https://github.com/rodrigozr/ProjectForecaster/blob/fceeddb6c15e53de990fce3a7b160f672c4f025e/src/lib/projectData.ts) adjusts in-progress plans before simulation. We reset the random seed to 42 per case and read the 50 and 85 rows from the engine’s duration table. A fixed team uses a flat staffing curve to avoid interpolating a single value. A fresh interactive forecast can differ. Treat each percentile as an estimate.

## Optional TypeScript job

For an occasional comparison, keep the local command. If a web request cannot wait for all scenarios and the calculation must outlive your app, [the job](jobs/project-forecast.ts) runs the same cases together. It returns one JSON result. Its 180-second limit covers all cases, with one attempt and cancellation checks between cases. SQLite stays with the local command. Interrupted remote work loses partial results.

Use npm 11. In a **separate** tool directory, follow the [signed CLI 0.2.0 install guide](https://primitivesystems.dev/docs/install) and verify its pins. Keep that installation intact. From this example directory, install the public SDK and builder locally, including esbuild’s platform package. Replace the last command’s tool path with your own.

```sh
npm install --ignore-scripts --no-save --no-package-lock @primitivesystemsdev/sdk@0.2.1 esbuild@0.28.2
node check-job.mjs
node compare.mjs --input demo.fcast.json 5
/path/to/tool/node_modules/.bin/primitivectl validate jobs/project-forecast.ts --json
```

The first check runs the job locally and verifies the two rows above. `--input` prints the numeric job input without creating a database. Project names, dates and risk descriptions stay local. The numbers can still be sensitive. Use only approved, non-sensitive inputs. Expect an offline `preview`. Ignore its suggested deployment command. These checks use no credentials, upload no plan and start no hosted job. A [separately approved deployment and run](../../docs/validate-typescript.md) would use workspace credit.

ProjectForecaster retains its [MIT license](https://github.com/rodrigozr/ProjectForecaster/blob/fceeddb6c15e53de990fce3a7b160f672c4f025e/LICENSE). Setup preserves that file and includes its text in the bundled job. To update the engine, review the upstream changes, update the commit and all digests together, prepare in a fresh directory and rerun both checks.
