import type { Card } from '../shared/protocol.ts'
import { cardKey, freshness, shuffle } from '../shared/sample.ts'
import { geoPacks, type QuizSettings } from '../shared/settings.ts'
import { modeFor, type Mode } from './mode.ts'
import { extraFlags } from './extra-flags.ts'
import { world } from './world.ts'

// Abuja is in the Federal Capital Territory, outside the 36 states.
export const states: [state: string, capital: string][] = [
  ['Abia', 'Umuahia'], ['Adamawa', 'Yola'], ['Akwa Ibom', 'Uyo'], ['Anambra', 'Awka'],
  ['Bauchi', 'Bauchi'], ['Bayelsa', 'Yenagoa'], ['Benue', 'Makurdi'], ['Borno', 'Maiduguri'],
  ['Cross River', 'Calabar'], ['Delta', 'Asaba'], ['Ebonyi', 'Abakaliki'], ['Edo', 'Benin City'],
  ['Ekiti', 'Ado Ekiti'], ['Enugu', 'Enugu'], ['Gombe', 'Gombe'], ['Imo', 'Owerri'],
  ['Jigawa', 'Dutse'], ['Kaduna', 'Kaduna'], ['Kano', 'Kano'], ['Katsina', 'Katsina'],
  ['Kebbi', 'Birnin Kebbi'], ['Kogi', 'Lokoja'], ['Kwara', 'Ilorin'], ['Lagos', 'Ikeja'],
  ['Nasarawa', 'Lafia'], ['Niger', 'Minna'], ['Ogun', 'Abeokuta'], ['Ondo', 'Akure'],
  ['Osun', 'Osogbo'], ['Oyo', 'Ibadan'], ['Plateau', 'Jos'], ['Rivers', 'Port Harcourt'],
  ['Sokoto', 'Sokoto'], ['Taraba', 'Jalingo'], ['Yobe', 'Damaturu'], ['Zamfara', 'Gusau'],
]

function choices(answer: string, pool: string[]) {
  return [answer, ...shuffle(pool.filter(name => name !== answer)).slice(0, 3)]
}

// Assign opposite directions to solo and live so each mode can cover every
// state without repeating the same prompt or giving away a later round.
export function stateCard([state, capital]: typeof states[number], mode: Mode): Card {
  const askCapital = modeFor(state) === mode
  return {
    source: 'geography', category: geoPacks.nigeria,
    prompt: askCapital ? `What is the capital of ${state} State?` : `${capital} is the capital of which Nigerian state?`,
    options: askCapital ? choices(capital, states.map(row => row[1])) : choices(state, states.map(row => row[0])),
    correct: 0, explanation: `${capital} is the capital of ${state} State, Nigeria.`,
    reference: 'https://en.wikipedia.org/wiki/States_of_Nigeria',
  }
}

const formats = ['flags', 'countries', 'capitals'] as const
const countryName = (name: string) => name.replace(/^the /, '')

// The flag pack can include places without a single unambiguous capital.
// World mix stays on the common set so every country supports all three clues.
export const flags = [
  ...world.map(([code, name, , level]) => [code, name, level] as const),
  ...extraFlags,
]
const similarFlags = [
  ['id', 'mc'], ['td', 'ro', 'md', 'ad'], ['nl', 'lu'], ['sv', 'ni', 'hn'],
  ['ci', 'ie'], ['ps', 'jo', 'sd'], ['lr', 'us', 'my'], ['qa', 'bh'],
]
const flagChoices = new Map(flags.map(([code, , level]) => {
  const similar = similarFlags.find(group => group.includes(code)) ?? []
  return [code, flags.filter(([other, , difficulty]) =>
    difficulty === level && other !== code && !similar.includes(other)).map(([, name]) => countryName(name))]
}))

function flagCard([code, name]: typeof flags[number]): Card {
  const historic = code === 'af'
  return {
    source: 'geography', category: geoPacks.flags, flag: code,
    prompt: historic ? 'Which country used this tricolour before 2021?' : 'Which country or territory does this flag represent?',
    options: [countryName(name), ...shuffle(flagChoices.get(code)!).slice(0, 3)], correct: 0,
    explanation: historic ? 'Afghanistan used this black, red and green tricolour before 2021.' :
      `This is the flag of ${name}.`,
    reference: 'https://flagicons.lipis.dev/',
  }
}

export function worldCard([code, country, capital, level]: typeof world[number], format: typeof formats[number]): Card {
  if (format === 'flags') return flagCard([code, country, level])
  const peers = world.filter(row => row[3] === level)
  const askCapital = format === 'capitals'
  return {
    source: 'geography', category: geoPacks[format],
    prompt: askCapital ? `What is the capital of ${country}?` : `${capital} is the capital of which country?`,
    options: askCapital ? choices(capital, peers.map(row => row[2])) :
      choices(countryName(country), peers.map(row => countryName(row[1]))),
    correct: 0, explanation: `${capital} is the capital of ${country}.`,
    reference: code === 'kz' ? 'https://www.gov.kz/memleket/entities/astana?lang=en' : 'https://www.geonames.org/countries/',
  }
}

export function geographyPool(mode: Mode, settings: QuizSettings, recent: string[] = []): Card[] {
  if (settings.pack === 'nigeria') return states.map(row => stateCard(row, mode))

  // Both modes cover the whole atlas. Each room and solo player tracks its own history.
  const matches = (level: string) => !settings.difficulties.length || settings.difficulties.includes(level)
  if (settings.pack === 'flags') return flags.filter(row => matches(row[2])).map(flagCard)
  const pool = world.filter(row => matches(row[3]))
  const selected = formats.find(key => key === settings.pack)
  if (selected) return pool.map(row => worldCard(row, selected))

  // One question per country. Prefer countries with the most unseen formats,
  // then balance formats among equally fresh choices.
  const rank = freshness(recent)
  const groups = shuffle(pool).map(row => {
    const options = shuffle(formats).map(format => worldCard(row, format))
    const fresh = options.filter(card => rank(cardKey(card)) < 0)
    return { options, fresh }
  }).sort((a, b) => b.fresh.length - a.fresh.length)
  const counts = new Map<string, number>()
  const usage = (card: Card) => counts.get(card.category) ?? 0
  return groups.map(({ options }) => {
    const [card] = options.sort((a, b) => rank(cardKey(a)) - rank(cardKey(b)) || usage(a) - usage(b))
    counts.set(card.category, usage(card) + 1)
    return card
  })
}

export function geographyCards(mode: Mode, settings: QuizSettings, recent: string[] = []) {
  const pool = geographyPool(mode, settings, recent)
  return !settings.pack || settings.pack === 'world' ? pool.slice(0, settings.count) : pool
}
