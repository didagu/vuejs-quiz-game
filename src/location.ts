import { toCell, type Cell } from '../shared/nearby.ts'

// Raw coordinates stay inside the browser callback.
export function locate(): Promise<Cell> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('Location is unavailable. Use a room code instead.'))
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      if (coords.accuracy > 250) return reject(new Error('Location is too approximate. Try again or use a room code.'))
      resolve(toCell(coords.latitude, coords.longitude))
    }, error => reject(new Error(error.code === 1
      ? 'Location access is blocked. Allow it in browser settings or use a code.'
      : 'Couldn’t get your location. Try again or use a code.')),
    { enableHighAccuracy: true, maximumAge: 15_000, timeout: 10_000 })
  })
}
