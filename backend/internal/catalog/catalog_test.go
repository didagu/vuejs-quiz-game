package catalog

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

const row = `{"prompt":"Capital of Nigeria?","answer":"Abuja","wrong":["Kano","Lagos","Ibadan"],"explanation":"Abuja is the capital.","source":"https://example.org/facts","fact":"ng:capital","difficulty":"easy","category":"places","pack":"general"}`

func write(t *testing.T, dir, file, data string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, file), []byte(data), 0600); err != nil {
		t.Fatal(err)
	}
}

func TestLoad(t *testing.T) {
	dir := t.TempDir()
	write(t, dir, "ignored.json", "invalid")
	if _, err := Load(dir); err == nil {
		t.Fatal("accepted empty catalog")
	}
	second := strings.NewReplacer("Capital of Nigeria?", "Capital of Oyo?", "Abuja is the capital.", "Ibadan is the capital.", "ng:capital", "oyo:capital", "Abuja", "Ibadan", "Ibadan", "Abuja").Replace(row)
	write(t, dir, "b.jsonl", second)
	write(t, dir, "a.jsonl", row+"\n")
	got, err := Load(dir)
	if err != nil || len(got) != 2 || got[0].Answer != "Abuja" || got[1].Answer != "Ibadan" {
		t.Fatalf("Load returned %v, %v", got, err)
	}

	for _, tc := range []struct{ field, original, duplicate string }{
		{"prompt", "Capital of Oyo?", "Cápital OF Nigeria!"},
		{"explanation", "Ibadan is the capital.", "Abuja is the CAPÍTAL"},
		{"fact", "oyo:capital", "ＮＧ-capital"},
	} {
		t.Run(tc.field, func(t *testing.T) {
			write(t, dir, "b.jsonl", strings.Replace(second, tc.original, tc.duplicate, 1))
			questions, err := Load(dir)
			if questions != nil || err == nil || !strings.Contains(err.Error(), "b.jsonl:1: duplicate "+tc.field) || !strings.Contains(err.Error(), "a.jsonl:1") {
				t.Fatalf("got %v, %v", questions, err)
			}
		})
	}
}

func TestInvalidRow(t *testing.T) {
	dir := t.TempDir()
	for _, tc := range []struct{ from, to, want string }{
		{row, "", "JSON object"},
		{row, strings.Repeat("a", 70000), "too long"},
		{"}", "} {}", "unexpected data"},
		{"}", `,"answer":"Lagos"}`, "repeated"},
		{"prompt", "Prompt", "unknown"},
		{`"answer":"Abuja",`, "", "choice"},
		{`"Abuja"`, "true", "answer"},
		{"https://", "http://", "HTTPS"},
		{"example.org", "", "HTTPS"},
		{"easy", "tricky", "difficulty"},
		{"places", "space", "category"},
		{"general", "party", "pack"},
		{"ng:capital", "!!!", "fact"},
		{"Kano", "ABÚJA", "duplicate choice"},
		{"Ibadan", "Lagos!", "duplicate choice"},
		{`,"Ibadan"`, "", "three choices"},
		{"Abuja", strings.Repeat("a", 101), "choice"},
		{"Capital of Nigeria?", strings.Repeat("a", 229) + "💡", "prompt"},
		{"Abuja is the capital.", strings.Repeat("a", 401), "explanation"},
		{"Lagos", " Lagos", "choice"},
		{"Capital", "Capital &amp;", "prompt"},
	} {
		bad := strings.Replace(row, tc.from, tc.to, 1)
		write(t, dir, "a.jsonl", row+"\n"+bad+"\n")
		if got, err := Load(dir); got != nil || err == nil || !strings.Contains(err.Error(), "a.jsonl:2:") || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("expected %s on line 2, got %v", tc.want, err)
		}
	}
}

func FuzzDecode(f *testing.F) {
	f.Add([]byte(row))
	f.Add([]byte(`{"wrong":[null]}`))
	f.Fuzz(func(t *testing.T, data []byte) {
		q, err := decode(data)
		if err != nil || q.validate() != nil {
			return
		}
		b, err := json.Marshal(q)
		if err != nil {
			t.Fatal(err)
		}
		again, err := decode(b)
		if err != nil || !reflect.DeepEqual(q, again) {
			t.Fatalf("round trip changed question: %v, %v", again, err)
		}
	})
}
