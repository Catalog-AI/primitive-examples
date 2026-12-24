# Replay a queue in your browser

A report takes 15 seconds to run. The customer waits 62 seconds for the result.
[Try three slots in the live example](https://primitivesystemsdev.github.io/examples/) to see where the other 47 seconds went.

## Build a copy you can take offline

From the root of this checkout with Node 24.24+ on 24.x or 26.15.1+ on 26.x,
run these commands in Bash or Zsh.

```sh
preview=$(mktemp -d "$HOME/queue-guide.XXXXXXXX") &&
node worker-pilot/guide/build.mjs > "$preview/index.html" &&
printf '%s\n' "$preview/index.html"
```

Open the printed file in your browser with JavaScript enabled. It includes
the [FIFO calculation](../replay.mjs), the [six demo jobs](../scenarios.mjs),
the controls and the styles. The charts run on your machine. The source
and guide links open GitHub if you follow them.

## Find the delay

At two slots and a 60 second deadline, job 6 starts 47 seconds after its
request. The striped part of each bar shows time spent waiting. The solid
part shows time spent running. The dashed line marks the deadline for each
request. The jobs arrive at different times, so the bars have different
starting clocks.

Choose **Try 3 slots**. Job 6 now waits 20 seconds and runs for 15.
Every report finishes within 45 seconds of its request. Change the
deadline to 40 seconds. Job 1 takes 45 seconds to run, so even six slots
cannot get all the results back on time.

## Replay your own arrivals

Open **Use your own timings** and enter one arrival and run duration per
line in milliseconds. Follow [the CLI input format](../../docs/how-many-background-workers.md#use-your-own-timings).
Omit any identifying information. Use **Replay timings** to apply a change.
The table shows up to ten rows, including a slowest result. The calculation
uses every row.

You can compare up to 64 slots. Each slot runs one job at a time. The
replay assumes that run times stay the same when you add slots. In a real
app, test that assumption before changing your worker count.
