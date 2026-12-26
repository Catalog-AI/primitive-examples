"""Stockroom's weekly resampling model. Use only the validated, saved input."""


def calculate(request):
    history, horizon = request["history"], request["horizon"]
    seed, trials = request["seed"], request["trials"]
    totals = []
    mask = (1 << 32) - 1
    for _ in range(trials):
        total = 0
        for _ in range(horizon):
            # Mulberry32, as in jobs/demand.ts. Keep the low 32 bits after math.
            seed = (seed + 0x6D2B79F5) & mask
            t = ((seed ^ (seed >> 15)) * (seed | 1)) & mask
            t ^= (t + (t ^ (t >> 7)) * (t | 61)) & mask
            draw = t ^ (t >> 14)
            total += history[(draw * len(history)) >> 32]
        totals.append(total)

    # Match Math.round for nonnegative means. The batch stores only integers.
    scaled = (sum(totals) / trials) * 100
    totals.sort()
    return {
        "horizon": horizon,
        "trials": trials,
        "meanHundredths": int(scaled) + (scaled % 1 >= 0.5),
        **{f"p{p}": totals[(trials * p + 99) // 100 - 1] for p in (10, 50, 90)},
    }
