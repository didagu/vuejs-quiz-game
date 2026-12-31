# World geography question bank

Countries, World capitals and World mix use a curated list of 156 countries across Africa, Asia, Europe, the Americas, and Oceania. Easy, medium, and hard have 52 entries each. The levels reflect how familiar the countries and capitals are likely to be to a general audience.

Each row in `server/world.ts` contains a lowercase ISO 3166-1 alpha-2 country code, an English country name, a capital, and a difficulty. Country names include a definite article where it belongs in a sentence. Capital names retain common diacritics and English spellings.

This list omits countries with multiple seats of government, disputed or changing capital answers, and selected flag lookalikes. Both solo and live games use the full list. Each game in World mix draws at most one clue per country. The fresh count includes each country that has at least one unused clue.

World flags adds [54 entries](../server/extra-flags.ts) using codes and names adapted from the flag-icons catalogue. The 210 entries include countries and territories. There are 58 Easy, 75 Medium and 77 Hard flags. The Afghanistan clue explicitly asks about the historical tricolour. Similar designs such as Indonesia and Monaco never appear as competing answers.

- The [Countries dataset](https://github.com/mledoze/countries) supplies the initial codes, country names and capitals. The adapted [world data](../server/world.ts) is available under the same [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
- [GeoNames country information](https://www.geonames.org/countries/) provides an independent country and capital reference.
- [UN Statistics Division M49 classifications](https://unstats.un.org/unsd/methodology/m49/) provides country and region classifications.
- [Astana city government](https://www.gov.kz/memleket/entities/astana?lang=en) confirms the current name used for Kazakhstan's capital.

The build includes SVGs from [flag-icons](https://github.com/lipis/flag-icons) in its 4:3 format with the MIT license in `/flags/LICENSE`. Only the current flag loads during a question.

## Nigerian states

The [states and capitals table](https://en.wikipedia.org/wiki/States_of_Nigeria) lists the 36 pairs in [the Nigerian states pack](../server/geography.ts). The Federal Capital Territory is excluded. Each state has one question per mode. If solo asks for the state, live asks for its capital, and vice versa.
