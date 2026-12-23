// Each pair still has one match to play. Count every win, draw and loss once.
export function forecast(table: { team: string; points: number }[]) {
  if (!Array.isArray(table) || table.length < 2 || table.length > 6 ||
      new Set(table.map(row => row.team)).size !== table.length ||
      !table.every(({ team, points }) => typeof team === "string" && /^[A-Za-z][A-Za-z0-9 -]{0,31}$/.test(team) &&
        Number.isSafeInteger(points) && points >= 0 && points <= 10_000)) {
    throw new Error("Expected two to six distinct teams with whole points.");
  }

  const scores = table.map(row => row.points);
  const sole = table.map(() => 0);
  const shared = table.map(() => 0);
  const games: [number, number][] = [];
  for (let i = 0; i < table.length; i++) {
    for (let j = i + 1; j < table.length; j++) games.push([i, j]);
  }

  const outcomes = [[3, 0], [1, 1], [0, 3]];
  function play(game: number) {
    if (game === games.length) {
      const high = Math.max(...scores);
      const counts = scores.indexOf(high) === scores.lastIndexOf(high) ? sole : shared;
      for (let i = 0; i < scores.length; i++) if (scores[i] === high) counts[i]++;
      return;
    }
    const [a, b] = games[game];
    for (const [home, away] of outcomes) {
      scores[a] += home;
      scores[b] += away;
      play(game + 1);
      scores[a] -= home;
      scores[b] -= away;
    }
  }

  play(0);
  const rows = table.map(({ team }, i) => [team, sole[i], shared[i], 3 ** games.length].join(","));
  return ["team,sole_first,shared_first,total_scenarios", ...rows, ""].join("\n");
}
