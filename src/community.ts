import { promptKey } from '../shared/sample.ts'

export interface Submission {
  kind: 'submission'
  consent: true
  prompt: string
  answer: string
  wrong: string[]
  explanation: string
  reference: string
  category: string
  difficulty: string
}

export interface Report {
  kind: 'report'
  prompt: string
  answer: string
  questionId: string
  revision: number
  reason: 'incorrect' | 'unclear' | 'outdated' | 'other'
  note?: string
}

export function validateSubmission(item: Submission) {
  const options = [item.answer, ...item.wrong].map(promptKey)
  if (item.prompt.length < 12 || !promptKey(item.prompt)) return 'Write a question with at least 12 characters.'
  if (options.some(value => !value)) return 'Fill in all four answers.'
  if (new Set(options).size !== 4) return 'Use four different answers.'
  if (item.explanation.length < 10) return 'Add an explanation with at least 10 characters.'
  const help = 'Use a public source link beginning with https://'
  try {
    const url = new URL(item.reference)
    if (!/^https:\/\//i.test(item.reference) || url.username || url.password || !url.hostname.includes('.')) return help
  } catch { return help }
}

export async function sendFeedback(payload: Submission | Report) {
  const description = payload.kind === 'report' ? 'report' : 'question'
  try {
    const response = await fetch('/api/community', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload), credentials: 'omit', signal: AbortSignal.timeout(12000),
    })
    if (response.status === 201) return { sent: true, message: 'Thanks! A person will review your ' + description + ' before anything changes in the game.' }
    if (response.status === 409) return { sent: true, message: 'We already have this ' + description + '. No need to send it again.' }
    if (response.status === 429) return { sent: false, message: 'Too many requests. Wait a little before trying again.' }
    if (response.status === 400) return { sent: false, message: 'Check the details and remove any personal information before trying again.' }
  } catch { /* A timeout might still reach the review queue. */ }
  return { sent: false, message: 'Couldn’t confirm delivery. Check your connection and try again later.' }
}
