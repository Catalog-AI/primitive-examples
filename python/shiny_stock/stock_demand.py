from itertools import islice

MONTHS = 100_000


def daily_demand():
    # Start each scenario with the same sequence of daily sales from 0 to 20.
    state = 41
    while True:
        state = 48_271 * state % 2_147_483_647
        yield 21 * state // 2_147_483_647


def simulate(units):
    demand = daily_demand()
    stockouts = missed_sales = 0
    for _ in range(MONTHS):
        total = sum(islice(demand, 30))
        if total > units:
            stockouts += 1
            missed_sales += total - units
    return units, stockouts, missed_sales
