// Package pack builds the compact data imported by the Worker.
package pack

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"unicode"
	"unicode/utf16"

	"github.com/didagu/quizbolt/backend/internal/catalog"
	"golang.org/x/text/cases"
	"golang.org/x/text/language"
	"golang.org/x/text/unicode/norm"
)

// A row's field order is the wire format. Keep it in sync with server/naija.ts.
// Only the source index is numeric. Fact IDs stay in the editorial files.
type Row [10]any

type Bank struct {
	Version int      `json:"version"`
	Sources []string `json:"sources"`
	Solo    []Row    `json:"solo"`
	Live    []Row    `json:"live"`
}

// Match server/mode.ts. JS iterates code points but charCodeAt(0) returns
// the first UTF-16 unit even for a letter outside the basic plane.
func live(prompt string, lower cases.Caser) bool {
	var hash uint32
	for _, r := range lower.String(norm.NFKC.String(prompt)) {
		if !unicode.IsLetter(r) && !unicode.IsNumber(r) {
			continue
		}
		if r > 0xffff {
			r, _ = utf16.EncodeRune(r)
		}
		hash = hash*31 + uint32(r)
	}
	return hash&1 == 1
}

func Compile(questions []catalog.Question) Bank {
	bank := Bank{Version: 1, Sources: []string{}, Solo: []Row{}, Live: []Row{}}
	ids := make(map[string]int)
	lower := cases.Lower(language.Und)
	for _, q := range questions {
		id, ok := ids[q.Source]
		if !ok {
			id = len(bank.Sources)
			bank.Sources = append(bank.Sources, q.Source)
			ids[q.Source] = id
		}
		row := Row{q.Prompt, q.Answer, q.Wrong[0], q.Wrong[1], q.Wrong[2], q.Explanation, id, q.Difficulty, q.Category, q.Pack}
		if live(q.Prompt, lower) {
			bank.Live = append(bank.Live, row)
		} else {
			bank.Solo = append(bank.Solo, row)
		}
	}
	return bank
}

// Write replaces the previous pack only after every byte is written.
func Write(path string, bank Bank) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".quiz-*")
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	enc := json.NewEncoder(f)
	enc.SetEscapeHTML(false)
	if err := enc.Encode(bank); err != nil {
		f.Close()
		return fmt.Errorf("encode bank: %w", err)
	}
	if err := f.Close(); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
