// Package catalog loads and validates QuizBolt's Naija question files.
package catalog

import (
	"bufio"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf16"

	"golang.org/x/text/unicode/norm"
)

type Question struct {
	Prompt      string   `json:"prompt"`
	Answer      string   `json:"answer"`
	Wrong       []string `json:"wrong"`
	Explanation string   `json:"explanation"`
	Source      string   `json:"source"`
	Fact        string   `json:"fact"`
	Difficulty  string   `json:"difficulty"`
	Category    string   `json:"category"`
	Pack        string   `json:"pack"`
}

// Load preserves filename and line order. A bad row invalidates the whole catalog.
func Load(dir string) ([]Question, error) {
	files, err := os.ReadDir(dir)
	if err != nil {
		return nil, err
	}
	var questions []Question
	seen := make(map[string]string)
	for _, file := range files {
		if file.IsDir() || filepath.Ext(file.Name()) != ".jsonl" {
			continue
		}
		rows, err := loadFile(filepath.Join(dir, file.Name()), seen)
		if err != nil {
			return nil, err
		}
		questions = append(questions, rows...)
	}
	if len(questions) == 0 {
		return nil, fmt.Errorf("%s: no JSONL questions", dir)
	}
	return questions, nil
}

func loadFile(path string, seen map[string]string) ([]Question, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()

	var rows []Question
	s := bufio.NewScanner(file)
	for s.Scan() {
		where := fmt.Sprintf("%s:%d", path, len(rows)+1)
		q, err := decode(s.Bytes())
		if err != nil {
			return nil, fmt.Errorf("%s: %w", where, err)
		}
		if err := q.validate(); err != nil {
			return nil, fmt.Errorf("%s: %w", where, err)
		}
		for _, field := range []struct{ name, value string }{
			{"prompt", q.Prompt}, {"fact", q.Fact}, {"explanation", q.Explanation},
		} {
			id := field.name + ":" + key(field.value)
			if first, ok := seen[id]; ok {
				return nil, fmt.Errorf("%s: duplicate %s (first at %s)", where, field.name, first)
			}
			seen[id] = where
		}
		rows = append(rows, q)
	}
	if err := s.Err(); err != nil {
		return nil, fmt.Errorf("%s:%d: %w", path, len(rows)+1, err)
	}
	return rows, nil
}

// Match the catalog tests in TypeScript, including accent-insensitive comparisons.
func key(value string) string {
	return strings.Map(func(r rune) rune {
		if unicode.IsLetter(r) || unicode.IsNumber(r) {
			return unicode.ToLower(r)
		}
		return -1
	}, norm.NFKD.String(value))
}

var invalidText = regexp.MustCompile(`[[:cntrl:]|]|  |&(?:amp|quot|#[0-9]+);`)

func validateText(name, value string, limit int) error {
	if strings.TrimSpace(value) != value || invalidText.MatchString(value) || key(value) == "" {
		return fmt.Errorf("empty or malformed %s", name)
	}
	// JavaScript string lengths count UTF-16 code units.
	if len(utf16.Encode([]rune(value))) > limit {
		return fmt.Errorf("%s exceeds %d characters", name, limit)
	}
	return nil
}

func (q Question) validate() error {
	if !slices.Contains([]string{"music", "screen", "sport", "pidgin", "food", "life", "books", "campus", "places", "history", "civic"}, q.Category) {
		return fmt.Errorf("invalid category %q", q.Category)
	}
	if !slices.Contains([]string{"general", "street", "nineties", "music", "diaspora"}, q.Pack) {
		return fmt.Errorf("invalid pack %q", q.Pack)
	}
	if !slices.Contains([]string{"easy", "medium", "hard"}, q.Difficulty) {
		return fmt.Errorf("invalid difficulty %q", q.Difficulty)
	}
	u, err := url.Parse(q.Source)
	if err != nil || u.Scheme != "https" || u.Hostname() == "" || u.User != nil || strings.ContainsAny(q.Source, " \\") {
		return fmt.Errorf("source must be an HTTPS URL")
	}
	if err := validateText("prompt", q.Prompt, 230); err != nil {
		return err
	}
	if err := validateText("explanation", q.Explanation, 400); err != nil {
		return err
	}
	if err := validateText("fact", q.Fact, 100); err != nil {
		return err
	}
	if len(q.Wrong) != 3 {
		return fmt.Errorf("wrong must contain three choices")
	}
	seen := make(map[string]bool)
	for _, choice := range append([]string{q.Answer}, q.Wrong...) {
		if err := validateText("choice", choice, 100); err != nil {
			return err
		}
		id := key(choice)
		if seen[id] {
			return fmt.Errorf("duplicate choice %q", choice)
		}
		seen[id] = true
	}
	return nil
}
