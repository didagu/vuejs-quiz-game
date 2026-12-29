package pack

import (
	"github.com/didagu/quizbolt/backend/internal/catalog"
	"reflect"
	"testing"
)

func TestCompile(t *testing.T) {
	q := catalog.Question{Prompt: "B", Answer: "a", Wrong: []string{"b", "c", "d"}, Explanation: "why", Source: "https://example.com", Difficulty: "easy", Category: "food", Pack: "street"}
	rows := []catalog.Question{q}
	// These all map to live in server/mode.ts, including the Deseret letter
	// whose first UTF-16 unit is odd even though its code point is even.
	for _, prompt := range []string{"Ａ", "𐐀", "Ẹ", "E\u0323", "a！２"} {
		q.Prompt = prompt
		rows = append(rows, q)
	}
	bank := Compile(rows)
	if bank.Version != 1 || !reflect.DeepEqual(bank.Sources, []string{q.Source}) || len(bank.Live) != 5 || len(bank.Solo) != 1 {
		t.Fatalf("unexpected bank: %+v", bank)
	}
	want := Row{"B", "a", "b", "c", "d", "why", 0, "easy", "food", "street"}
	if bank.Solo[0] != want {
		t.Fatalf("row = %v", bank.Solo[0])
	}
	for i, row := range bank.Live {
		want[0] = rows[i+1].Prompt
		if row != want {
			t.Errorf("row %d = %v", i, row)
		}
	}
}

func BenchmarkCompile(b *testing.B) {
	questions, err := catalog.Load("../../../content/ng")
	if err != nil {
		b.Fatal(err)
	}
	for b.Loop() {
		Compile(questions)
	}
}
