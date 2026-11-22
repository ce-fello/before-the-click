package webui

import (
	"bytes"
	"compress/gzip"
	"io"
	"io/fs"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestStaticCompressionCachingAndRevalidation(t *testing.T) {
	var assetPath string
	fs.WalkDir(files, "dist/assets", func(p string, d fs.DirEntry, e error) error {
		if e == nil && strings.HasSuffix(p, ".js") {
			assetPath = strings.TrimPrefix(p, "dist")
		}
		return e
	})
	if assetPath == "" {
		t.Fatal("build assets first")
	}
	h := Handler()
	request := func(path, encoding, etag string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		r.Header.Set("Accept-Encoding", encoding)
		r.Header.Set("If-None-Match", etag)
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		return w
	}
	plain := request(assetPath, "gzip;q=0", "")
	zipped := request(assetPath, "gzip", "")
	if zipped.Header().Get("Content-Encoding") != "gzip" || !strings.Contains(zipped.Header().Get("Cache-Control"), "immutable") {
		t.Fatal(zipped.Header())
	}
	reader, e := gzip.NewReader(bytes.NewReader(zipped.Body.Bytes()))
	if e != nil {
		t.Fatal(e)
	}
	defer reader.Close()
	data, e := io.ReadAll(reader)
	if e != nil || !bytes.Equal(data, plain.Body.Bytes()) || len(data) <= zipped.Body.Len() {
		t.Fatal("bad gzip", e)
	}
	if got := request(assetPath, "gzip", zipped.Header().Get("ETag")); got.Code != 304 || got.Body.Len() != 0 {
		t.Fatal(got.Code)
	}
	if got := request("/", "", ""); got.Code != 200 || got.Header().Get("Cache-Control") != "no-cache" || got.Header().Get("ETag") == "" {
		t.Fatal(got.Header())
	}
	if got := request("/missing.js", "", ""); got.Code != 404 {
		t.Fatal(got.Code)
	}
}
