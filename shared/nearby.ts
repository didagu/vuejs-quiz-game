export type Cell = { lat: number; lon: number }
export type Listing = { code: string; host: string }

export function toCell(latitude: number, longitude: number): Cell {
  return { lat: Math.round(latitude * 1000) + 0, lon: Math.round(longitude * 1000) + 0 }
}

function coordinate(value: unknown, bound: number) {
  return typeof value === 'number' && Number.isInteger(value) && Math.abs(value) <= bound
}

export function isCell(value: unknown): value is Cell {
  return !!value && typeof value === 'object' && Object.keys(value).length === 2 &&
    'lat' in value && 'lon' in value && coordinate(value.lat, 90000) && coordinate(value.lon, 180000)
}

// Haversine on cell centres. The squared sine wraps across the date line.
const radians = Math.PI / 180000
const threshold = Math.sin(200 / (2 * 6371000)) ** 2

export function nearby(a: Cell, b: Cell) {
  const latitude = Math.sin((a.lat - b.lat) * radians / 2) ** 2
  const longitude = Math.sin((a.lon - b.lon) * radians / 2) ** 2
  return latitude + Math.cos(a.lat * radians) * Math.cos(b.lat * radians) * longitude <= threshold
}
