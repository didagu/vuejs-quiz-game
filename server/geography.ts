import type { Card } from '../shared/protocol.ts'
import { shuffle } from '../shared/sample.ts'
import { geoPacks, type QuizSettings } from '../shared/settings.ts'
import { modeFor, type Mode } from './mode.ts'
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

export function worldCard([code, country, capital, level]: typeof world[number], format: typeof formats[number]): Card {
  const peers = world.filter(row => row[3] === level)
  const flag = format === 'flags'
  const askCapital = format === 'capitals'
  return {
    source: 'geography', category: geoPacks[format],
    ...(flag ? { flag: code } : {}),
    prompt: flag ? 'Which country flies this flag?' :
      askCapital ? `What is the capital of ${country}?` : `${capital} is the capital of which country?`,
    options: askCapital ? choices(capital, peers.map(row => row[2])) :
      choices(countryName(country), peers.map(row => countryName(row[1]))),
    correct: 0, explanation: `${capital} is the capital of ${country}.`,
    reference: flag ? 'https://flagicons.lipis.dev/' : code === 'kz' ?
      'https://www.gov.kz/memleket/entities/astana?lang=en' : 'https://www.geonames.org/countries/',
  }
}

export function geographyCards(mode: Mode, settings: QuizSettings): Card[] {
  if (settings.pack === 'nigeria') return shuffle(states).slice(0, 25).map(row => stateCard(row, mode))

  // Keep a country's flag and both capital prompts in the same mode.
  const pool = world.filter(([code, , , level]) => modeFor(code) === mode &&
    (!settings.difficulties.length || settings.difficulties.includes(level)))
  const selected = formats.find(key => key === settings.pack)
  const mix = shuffle(formats)
  // Deal a balanced mix even for a five-question game. Single-format games
  // offer extra candidates so mixDeck can prioritize unseen cards on replay.
  return shuffle(pool).slice(0, selected ? 25 : settings.count)
    .map((row, i) => worldCard(row, selected ?? mix[i % mix.length]))
}
