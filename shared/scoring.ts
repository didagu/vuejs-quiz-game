export function speedBonus(remaining: number, duration: number) {
  return duration > 0 ? Math.round(100 * Math.min(duration, Math.max(0, remaining)) / duration) : 0
}
