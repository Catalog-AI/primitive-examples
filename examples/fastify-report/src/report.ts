// Each pair gives the size in bytes before and after a build.
export function compareBuilds (sizes: Record<string, [number, number]>) {
  const changes = Object.entries(sizes).map(([file, [before, after]]) => ({
    file, deltaBytes: after - before
  }))
  return {
    deltaBytes: changes.reduce((sum, change) => sum + change.deltaBytes, 0),
    largestIncreases: changes.filter(change => change.deltaBytes > 0)
      .sort((a, b) => b.deltaBytes - a.deltaBytes).slice(0, 5)
  }
}
