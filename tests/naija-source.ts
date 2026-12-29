import { readFileSync, readdirSync } from 'node:fs'

type Question = {
  prompt: string
  answer: string
  wrong: string[]
  explanation: string
  source: string
  fact: string
  difficulty: string
  category: string
  pack: string
}

// Read the authors' original records independently of the Worker catalogue.
const directory = new URL('../content/ng/', import.meta.url)
export const questions = readdirSync(directory)
  .filter(file => file.endsWith('.jsonl'))
  .flatMap(file => readFileSync(new URL(file, directory), 'utf8').trimEnd().split(/\r?\n/)
    .map((line): Question => JSON.parse(line)))
