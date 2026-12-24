// Pass a trusted, already authorized reply from your generated aggregate.
export function loadInput(wave, status, body) {
  const { sources, data } = body ?? {}
  if (status !== 200 || sources?.vehicle !== 'ok' || sources?.orders !== 'ok') {
    throw new Error('Wait for both vehicle and orders before planning.')
  }
  const { vehicle, orders } = data ?? {}
  if (typeof wave !== 'string' || !wave || vehicle?.wave !== wave || orders?.wave !== wave) {
    throw new Error('Both sources must describe the approved dispatch wave.')
  }
  if (!Array.isArray(orders.parcels) || orders.parcels.length > 512) {
    throw new Error('Expected up to 512 parcels.')
  }
  const seen = new Set()
  const grams = orders.parcels.map(parcel => {
    if (typeof parcel?.id !== 'string' || !parcel.id || seen.has(parcel.id)) {
      throw new Error('Use one row per parcel with a distinct ID.')
    }
    seen.add(parcel.id)
    return parcel.grams
  })
  const input = { limit: vehicle.capacityGrams, grams }
  validate(input)
  return input
}

function validate({ limit, grams }) {
  const weight = n => Number.isInteger(n) && n > 0 && n <= 1_000_000
  if (!weight(limit) || !Array.isArray(grams) || grams.length > 512 || !grams.every(weight)) {
    throw new Error('Use 1 to 1,000,000 whole grams per weight and at most 512 parcels.')
  }
}

// Fill one vehicle by weight. Each reachable sum remembers its last parcel.
export function bestLoad({ limit, grams }) {
  validate({ limit, grams })
  const total = grams.reduce((sum, weight) => sum + weight, 0)
  if (total <= limit) {
    return { loadedGrams: total, unusedGrams: limit - total, indexes: grams.map((_, i) => i) }
  }
  const via = new Int16Array(limit + 1).fill(-1)
  via[0] = 0
  for (let i = 0; i < grams.length && via[limit] < 0; i++) {
    // Descending sums prevent using a parcel twice.
    for (let sum = limit; sum >= grams[i]; sum--) {
      if (via[sum] < 0 && via[sum - grams[i]] >= 0) via[sum] = i
    }
  }
  let loaded = limit
  while (via[loaded] < 0) loaded--
  const indexes = []
  for (let sum = loaded; sum > 0; sum -= grams[via[sum]]) indexes.push(via[sum])
  return { loadedGrams: loaded, unusedGrams: limit - loaded, indexes: indexes.reverse() }
}
