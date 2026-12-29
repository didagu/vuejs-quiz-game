package catalog

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"unicode/utf8"
)

// A struct decode alone accepts repeated and case-insensitive field names.
// Read the keys explicitly so a typo cannot silently overwrite an answer.
func decode(line []byte) (Question, error) {
	var q Question
	if !utf8.Valid(line) {
		return q, fmt.Errorf("invalid UTF-8")
	}
	d := json.NewDecoder(bytes.NewReader(line))
	if t, err := d.Token(); err != nil || t != json.Delim('{') {
		return q, fmt.Errorf("expected a JSON object")
	}
	fields := map[string]any{
		"prompt": &q.Prompt, "answer": &q.Answer, "wrong": &q.Wrong,
		"explanation": &q.Explanation, "source": &q.Source, "fact": &q.Fact,
		"difficulty": &q.Difficulty, "category": &q.Category, "pack": &q.Pack,
	}
	for d.More() {
		t, err := d.Token()
		if err != nil {
			return q, err
		}
		name, ok := t.(string)
		if !ok || fields[name] == nil {
			return q, fmt.Errorf("unknown or repeated field %q", name)
		}
		if err := d.Decode(fields[name]); err != nil {
			return q, fmt.Errorf("%s: %w", name, err)
		}
		delete(fields, name)
	}
	if _, err := d.Token(); err != nil {
		return q, err
	}
	if _, err := d.Token(); err != io.EOF {
		return q, fmt.Errorf("unexpected data after JSON object")
	}
	// Missing and null fields leave zero values, which validation rejects.
	return q, nil
}
