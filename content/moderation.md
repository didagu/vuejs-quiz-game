# Community review

Reports and suggested Naija questions go to a private Cloudflare D1 queue. The game does not collect a nickname, room code or email with feedback. Free text can still contain personal information. Keep the queue private. Only the reviewed public question fields are exported.

## Operator workflow

Use an account authorized for QuizBolt D1 through Wrangler. Run the following from the repository root after installing dependencies and compiling questions. Omitting `--remote` selects the local database. Apply the schema once with `npx wrangler d1 migrations apply quizbolt-community --local` for development.

1. Run `npm run community -- list --remote` to see up to 100 pending items and `npm run community -- show ID --remote` to inspect one. Treat every entry as untrusted. Verify claims independently, even when a source is supplied.
2. For a report, compare the supplied prompt, question ID and revision to the current source. Fix the source through review, update the revision if the answer changes, then run `npm run community -- resolve ID --remote`. Discard frivolous reports with the same resolve action.
3. For a submission, check publication permission, accuracy, explanation, regional ambiguity, originality, suitability for families, source quality, personal data, duplicates and all distractors. Run `npm run community -- approve ID --remote` or `npm run community -- reject ID --remote`. Decisions are logged in review_events.
4. Run `npm run community -- export --remote`. Review the diff of content/community.json. Only approved entries belong there. Run tests and publish through a pull request. The existing mode split and category filters apply. Approval alone never publishes.
5. To recall an entry, run `npm run community -- withdraw ID --remote`, export again and merge the removal. Existing prepared games retain their frozen decks. To correct a withdrawn contribution, submit the corrected version for review again. Export assigns a stable revision from its approval event, reserving revision 1 for legacy questions. Reports on the old revision remain distinct.

When a new environment is provisioned, create its own D1 binding and apply migrations before enabling feedback. An unavailable queue returns an error to the sender and does not interrupt play.

## Verify locally

Run `npx tsx tests/moderation.e2e.ts` after the build to exercise the Worker and CLI with a new temporary local database and synthetic entries. The test removes that database when it finishes. Run `npm run community -- preview` to inspect the approved public fields of your local queue without overwriting the release catalogue. A custom local database directory can be selected with `QUIZBOLT_LOCAL_D1`. Production export still requires `--remote`.
