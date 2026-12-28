import type { Card } from '../shared/protocol.ts'
import { sample } from '../shared/sample.ts'

// Keep live answers out of the solo bundle.
const questions: Card[] = [
  {
    category: 'Space',
    prompt: 'On the Moon, which of these would stay the same as on Earth?',
    options: ['Your weight', 'Your mass', 'Your jump height', 'A pendulum’s period'],
    correct: 1,
    explanation: 'Gravity changes your weight, but the amount of matter in your body stays the same.',
  },
  {
    category: 'Music',
    prompt: 'A guitarist puts a capo across the second fret. What happens to the open strings?',
    options: ['They get louder', 'They drop an octave', 'They rise two semitones', 'They go silent'],
    correct: 2,
    explanation: 'Each fret shortens the vibrating string by one musical half step.',
  },
  {
    category: 'Design',
    prompt: 'A printer runs out of the K cartridge in a CMYK set. Which ink is missing?',
    options: ['Cyan', 'Magenta', 'Yellow', 'Black'],
    correct: 3,
    explanation: 'K stands for the key plate, usually printed in black.',
  },
  {
    category: 'Geography',
    prompt: 'Which capital would you reach by crossing the Øresund Bridge from Malmö?',
    options: ['Copenhagen', 'Stockholm', 'Oslo', 'Helsinki'],
    correct: 0,
    explanation: 'The Øresund link connects Malmö in Sweden to Copenhagen in Denmark.',
  },
  {
    category: 'Nature',
    prompt: 'What do honeybees point out with the angle of a waggle dance?',
    options: ['Flower color', 'Wind speed', 'Direction to food', 'Age of the queen'],
    correct: 2,
    explanation: 'The angle of the waggle run gives a direction relative to the Sun.',
  },
  {
    category: 'Sport',
    prompt: 'A tennis player wins a standard set 6–0. What do fans call that score?',
    options: ['A bagel', 'A duck', 'A spare', 'A double fault'],
    correct: 0,
    explanation: 'The zero resembles a bagel. Two such sets make a double bagel.',
  },
  {
    category: 'Food',
    prompt: 'Which part of a ginger plant do you grate into a stir-fry?',
    options: ['A bulb', 'A seed pod', 'A taproot', 'An underground stem'],
    correct: 3,
    explanation: 'Ginger grows as a rhizome, a stem that spreads underground.',
  },
  {
    category: 'Computing',
    prompt: 'What does the first pair of digits in the web color #FF8040 control?',
    options: ['Opacity', 'Red', 'Blue', 'Green'],
    correct: 1,
    explanation: 'Six-digit hex colors list red, green and blue in that order.',
  },
  {
    category: 'Language',
    prompt: 'What do the words “listen” and “silent” make when paired?',
    options: ['Anagrams', 'Homophones', 'Palindromes', 'Synonyms'],
    correct: 0,
    explanation: 'Anagrams rearrange exactly the same letters to form a new word or phrase.',
  },
  {
    category: 'Physics',
    prompt: 'Why does a metal bench feel colder than wood at the same chilly temperature?',
    options: ['Metal makes cold air', 'Wood produces heat', 'Metal draws heat faster', 'Wood reflects all light'],
    correct: 2,
    explanation: 'Metal conducts heat away from your skin more quickly than wood.',
  },
  {
    category: 'Art',
    prompt: 'An artist builds a picture from tiny pieces of colored glass. What is the result?',
    options: ['A lithograph', 'A mosaic', 'A charcoal sketch', 'An etching'],
    correct: 1,
    explanation: 'A mosaic combines small pieces called tesserae into a larger image.',
  },
  {
    category: 'Numbers',
    prompt: 'A clock reads 3:30. What is the smaller angle between its hands?',
    options: ['90°', '60°', '105°', '75°'],
    correct: 3,
    explanation: 'The hour hand has moved 15° past three, leaving 75° to six.',
  },
]

export function deck(count: number) {
  return sample(questions, count)
}
