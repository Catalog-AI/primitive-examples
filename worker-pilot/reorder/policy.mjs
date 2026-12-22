const items = 256;
const days = 192;
const opening = 20;

// Each untouched item must cover demand above its opening stock with
// deliveries or missed sales. Items cannot share surplus stock.
function suffixDemand(demand) {
  const deficit = Array(items + 1).fill(0);
  for (let item = items - 1; item >= 0; --item) {
    let units = -opening;
    for (let i = item * days; i < (item + 1) * days; i++) units += demand[i];
    deficit[item] = deficit[item + 1] + Math.max(0, units);
  }
  return deficit;
}

// Both runs use the same simulation and tie order. Only the bound changes.
export function choosePolicy({ demand }, bounded) {
  if (!Array.isArray(demand) || demand.length !== items * days) {
    throw new Error("Expected 256 items with 192 days each");
  }
  for (const units of demand) {
    if (!Number.isInteger(units) || units < 0 || units > 15) {
      throw new Error("Demand must be whole units from 0 to 15");
    }
  }

  const deficit = bounded ? suffixDemand(demand) : null;
  let simulated = 0;
  let best;
  for (let trigger = 0; trigger < 24; trigger++) {
    const base = trigger + 1;
    policies: for (let lot = 10; lot <= 41; lot++) {
      let missed = 0, orders = 0, carry = 0, ending = 0;
      for (let item = 0; item < items; item++) {
        if (deficit && best) {
          // Every day costs at least base. Each order pays at least
          // 25 - base more. A missed unit costs more than its share.
          const minimum = (items - item) * days * base
            + Math.floor(deficit[item] * (25 - base) / lot);
          if (missed * 30 + orders * 25 + carry + minimum >= best.cost) {
            continue policies;
          }
        }
        simulated++;
        let stock = opening;
        const end = (item + 1) * days;
        for (let i = end - days; i < end; i++) {
          stock -= demand[i];
          if (stock < 0) {
            missed -= stock;
            stock = 0;
          }
          carry += stock;
          if (stock <= trigger) {
            stock += lot;
            orders++;
          }
        }
        ending += stock;
      }
      const cost = missed * 30 + orders * 25 + carry;
      if (!best || cost < best.cost) {
        best = { trigger, lot, missed, orders, carry, ending, cost };
      }
    }
  }
  return { best, simulated };
}
