# QuizBolt Originals

The Worker serves 240 original questions in 11 English and Nigerian Pidgin packs. Family favourites has 20 questions in each mode. Each of the other ten packs has 10 per mode. Longer requests can therefore offer a shorter game. Originals do not use the external trivia provider or difficulty filters.

The [catalogue reader](../server/curated.ts) splits rows from [the pack files](../server/originals/) into alternating solo and live entries. **Append in solo/live pairs** to keep published questions in their original mode. Each row contains a pack-local slug, prompt, correct choice, three wrong choices and an explanation, separated by vertical bars. The optional last field is a positive integer revision, defaulting to 1. Keep the slug on correction and increment the revision. The full ID includes the pack. Keep each prompt unique across modes and across the Naija catalogue. The common deck sampler shuffles choices before play.

## Editorial basis

The family puzzles, household conversations, party scenes, school problems and travel examples are invented. Prices, transport allowances and time offsets belong only to the examples. Pidgin spelling and traditional sayings vary by speaker and region.

- NYSC Chronicles uses the [official NYSC service year overview](https://www.nysc.gov.ng/serviceyear.html) for its four segments, camp activities, posting priorities, community service and passing out.
- Food, childhood games and Pidgin scenarios draw on the [existing culture notes](ng/culture.md) and their [per-question sources](ng/culture.jsonl), including All Nigerian Recipes and Chef Lola's Kitchen.
- The city clues combine Nigerian state capitals and slogans from the [knowledge catalogue](ng/knowledge.jsonl) with landmarks and university names. See also the [geography notes](geography.md).

## Checking a change

Run `npm run build` and then `npx tsx --test tests/originals.test.ts` for identifiers, choices, disjoint prompts and deck behaviour. Run `npx tsx tests/originals.e2e.ts` with Chromium installed to play a mobile Family quiz and join a two-browser NYSC game against a temporary local Worker.
