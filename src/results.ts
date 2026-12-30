import type { State } from '../shared/protocol.ts'

export function resultTitle(room: State) {
  if (room.coop) {
    const { correct, attempts, goal } = room.coop
    return attempts && correct * 100 >= goal * attempts ? 'Goal reached together!' : 'Keep practising together!'
  }
  const scores = room.teams ?? room.standings ?? room.players
  const best = Math.max(...scores.map(player => player.score))
  const winners = scores.filter(player => player.score === best)
  if (!winners.length) return 'Quiz complete!'
  if (winners.length > 1) return 'Shared victory!'
  return (room.teams ? 'Team ' : '') + winners[0].name + ' wins!'
}
