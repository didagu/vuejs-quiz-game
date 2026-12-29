import type { Card } from './protocol.ts'

function shuffle<T>(values: readonly T[]): T[] {
  const shuffled = [...values]
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1))
    const value = shuffled[index]
    shuffled[index] = shuffled[swap]
    shuffled[swap] = value
  }
  return shuffled
}

export function sample(questions: readonly Card[], count: number): Card[] {
  return shuffle(questions).slice(0, Math.max(0, count)).map(card => {
    const options = shuffle(card.options)
    return { ...card, options, correct: options.indexOf(card.options[card.correct]) }
  })
}
