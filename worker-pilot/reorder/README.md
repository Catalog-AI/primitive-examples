# Can a local change beat moving the calculation?

Try skipping work that cannot change the answer. This **synthetic inventory calculation** tests 768 ways to replenish stock. Both searches return the same seven fields. One simulates every item. The other stops evaluating each losing policy as soon as its best possible score cannot win.

From this directory, use Node 24.20 or later on the 24.x line. No packages, account or network needed.

```sh
node compare.mjs
node compare.mjs --controls
```

The first command takes about 20 seconds on the machine measured below. The second runs two other inputs. Each output line contains a verified winner and eight measurements. Within each runtime the order is full, bounded, bounded, full. Each row starts a fresh process. `firstMs` times one call. `repeatMs` lists the next three in order. All four include input checks and any setup for the bound. They exclude process launch, JSON decoding, result checks and queueing.

## What changed on one machine?

Node 24.20.0 on macOS arm64, mixed demand, seed 817. Each number below is a first call in milliseconds.

| Search | Items simulated across all policies | Ordinary Node | Node with JIT off |
| --- | ---: | ---: | ---: |
| Full | 196,608 | 138.8 and 134.5 | 1,232.9 and 1,197.5 |
| Bounded | 121,489 | 87.2 and 86.5 | 757.1 and 758.3 |

The bounded search skipped 38% of the item simulations. On this input it crossed a one-second **calculation** budget with the JIT off. Ordinary Node still finished much sooner. Measure your own worker before using the [capacity worksheet](../README.md#before-you-enter-timings). Add the actual wait, launch and delivery time for each job. These two pairs cannot predict hosted latency.

Both searches selected trigger 10 and lot 22. They missed 2,895 units, placed 16,687 orders, accumulated 690,075 units of daily carry and ended with 5,432 units. The score was 1,194,100. Each call checks every field against [the fixed expectations](compare.mjs) and confirms that the input stayed unchanged.

## What do the controls test?

* **Sparse demand** puts all the work on the last 16 of 256 items. The bounded search still simulates 144,678 item and policy combinations. A separate prototype with different indexing took 44.3 ms for the full search and 44.5 ms for the bounded one in a single ordinary Node pair. The shared loop here was faster with the bound on both pairs. Fewer simulations alone cannot guarantee time savings.
* **A tie** puts ten units of demand on each of the last two days. An order after the final sale still counts. There are 320 equally cheap policies with different ending balances. Trigger 0 and lot 10 must win by search order, leaving 2,560 units.

## Why is it safe to stop early?

Each item starts with 20 units. On each of 192 days, satisfy demand, lose any excess demand, then count stock left as carry. If that stock is at or below the trigger, place one order for the lot size. It arrives before the next sale. Charge 30 per missed unit, 25 per order and one per unit of carry. Even the last order adds to ending stock. These are arbitrary scoring rules for generated demand. Observed sales during a stockout can understate demand.

[The search](policy.mjs) visits triggers 0 through 23 and, for each, lots 10 through 41. Let **b** be the trigger plus one.

1. A day without an order costs at least b in carry because stock is integral. An order day costs at least 25, covering b plus a premium of 25 − b.
2. For each untouched item, take the positive part of its total demand minus 20. Add these shortfalls to get **S**. The remaining orders and missed units must cover at least S units. Each missed unit costs more than its share of the order premium.
3. A safe lower bound is **remaining item-days × b + floor(S × (25 − b) / lot)**. Add the cost already incurred. If this matches or exceeds the current best, stop. The earlier candidate wins ties.

This argument is specific to these rules, integer inputs and a winner-only result. Revisit the proof if orders can be shared, fees change or ties are ranked differently. For a running queue, [replay the allocation demo](../../queue-bridge/RESULTS.md#reproduce-it) to see the effect of switching runtimes on a different calculation.
