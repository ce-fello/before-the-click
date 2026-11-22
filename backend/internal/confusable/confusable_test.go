package confusable

import "testing"

func TestPinnedData(t *testing.T) {
	if len(mappings) < 6000 {
		t.Fatal("confusables table incomplete")
	}
	for _, pair := range [][2]string{{"а", "a"}, {"ο", "o"}, {"m", "rn"}, {"é", "e\u0301"}, {"ӏ", "l"}} {
		if Skeleton(pair[0]) != Skeleton(pair[1]) {
			t.Fatal(pair)
		}
	}
	if Skeleton("café") == Skeleton("cafe") {
		t.Fatal("diacritics were lost")
	}
}
