# Learn Go with the QuizBolt question compiler

Start with `npm run questions:stats` from the repo root. It loads the Nigerian questions, validates them and tells you how many are available for solo and live play. Go runs on your machine and in CI. The Cloudflare Worker still runs TypeScript.

With Go 1.25+ on your PATH, try the same code directly from this directory.

```sh
go run ./cmd/quizbolt stats
go run ./cmd/quizbolt validate
go run ./cmd/quizbolt compile
go test ./...
```

## Follow one question

1. Open [the culture bank](../content/ng/culture.jsonl). Each line is a complete JSON object. Edit one and Git shows one changed line. Keep the fact ID stable when rephrasing a question.
2. In [main.go](cmd/quizbolt/main.go), find `questions, err := catalog.Load(*dir)`. Go returns both values together. The caller checks the error before using the questions. The `run` function takes an `io.Writer`, so tests can read its output from a buffer instead of launching a process.
3. In [catalog.go](internal/catalog/catalog.go), compare the Go struct with the [TypeScript test type](../tests/naija-source.ts). The field `Wrong []string` is like `wrong: string[]`. The JSON tag maps the exported Go name to the lowercase key in the file. The [decoder](internal/catalog/decode.go) rejects misspelled or repeated keys. Validation checks the choices and uses a map to record where each normalized prompt, fact ID and explanation first appeared. These checks cannot verify a source's accuracy or catch every paraphrase.
4. In [pack.go](internal/pack/pack.go), `ids` is like a TypeScript `Map<string, number>`. The lookup `id, ok := ids[q.Source]` distinguishes an absent source from the first source, whose index is zero. Each row stores the index, so repeated links take less space.
5. Compare `live` with [modeFor](../server/mode.ts). Go iterates Unicode code points, while JavaScript's `charCodeAt(0)` reads a UTF-16 unit. Both implementations must agree or a live question could also appear in solo play. [The parity test](../tests/naija.test.ts) checks every row against the original questions.

The compiler writes a temporary file and renames it to `generated/ng.json` after success. Keep that file out of Git and the browser assets. [The Worker](../server/naija.ts) reads the versioned rows and expands selected questions into cards. If you reorder the columns, update the version, reader and tests together.

## First exercise

Add a difficulty breakdown to `stats`. Start in [main_test.go](cmd/quizbolt/main_test.go) with an assertion that the fixture reports one easy question. Run `go test ./cmd/quizbolt -run TestCommands` and watch it fail. Then use a `map[string]int` to count each difficulty in a loop. Print easy, medium and hard in a fixed order because Go map iteration order can change. Check that the three counts add up to the total and that `validate` still writes no file.

## Measure the packing step

```sh
go test ./internal/pack -run '^$' -bench BenchmarkCompile -benchmem
```

This benchmark starts with validated questions in memory. It excludes reading files, writing JSON and running the game. To measure the whole Worker bundle, run `npm run deploy:check` from the repository root and look for the compressed upload size.
