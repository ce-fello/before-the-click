package webui

import (
	"bytes"
	"crypto/sha256"
	"embed"
	"fmt"
	"io/fs"
	"mime"
	"net/http"
	"path"
	"regexp"
	"strconv"
	"strings"
	"time"
)

//go:embed dist/*
var files embed.FS
var hashedAsset = regexp.MustCompile(`^/assets/[^/]+-[A-Za-z0-9_-]{8,}\.(js|css)$`)

type asset struct {
	data, gzip                []byte
	tag, gzipTag, contentType string
}

func Handler() http.Handler {
	root, _ := fs.Sub(files, "dist")
	assets := loadAssets(root)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Security-Policy", "default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; worker-src 'self'; media-src 'self' blob:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-cache")
		if r.Method != "GET" && r.Method != "HEAD" {
			w.Header().Set("Allow", "GET, HEAD")
			http.Error(w, "Method not allowed", 405)
			return
		}
		name := r.URL.Path
		if name == "/" {
			name = "/index.html"
		}
		file, ok := assets[name]
		if !ok {
			http.NotFound(w, r)
			return
		}
		data, tag := file.data, file.tag
		if len(file.gzip) > 0 {
			w.Header().Set("Vary", "Accept-Encoding")
			if acceptsGzip(r.Header.Get("Accept-Encoding")) {
				data, tag = file.gzip, file.gzipTag
				w.Header().Set("Content-Encoding", "gzip")
			}
		}
		if hashedAsset.MatchString(name) {
			w.Header().Set("Cache-Control", "public, max-age=31536000, immutable")
		}
		w.Header().Set("ETag", tag)
		w.Header().Set("Content-Type", file.contentType)
		http.ServeContent(w, r, name, time.Time{}, bytes.NewReader(data))
	})
}
func acceptsGzip(header string) bool {
	wildcard := false
	for _, entry := range strings.Split(strings.ToLower(header), ",") {
		parts := strings.Split(strings.TrimSpace(entry), ";")
		q := 1.0
		for _, param := range parts[1:] {
			if key, value, ok := strings.Cut(strings.TrimSpace(param), "="); ok && key == "q" {
				v, e := strconv.ParseFloat(value, 64)
				if e != nil || v < 0 || v > 1 {
					q = 0
				} else {
					q = v
				}
			}
		}
		if parts[0] == "gzip" {
			return q > 0
		}
		if parts[0] == "*" {
			wildcard = q > 0
		}
	}
	return wildcard
}

func loadAssets(root fs.FS) map[string]asset {
	assets := map[string]asset{}
	fs.WalkDir(root, ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil || d.IsDir() || strings.HasSuffix(name, ".gz") {
			return err
		}
		data, err := fs.ReadFile(root, name)
		if err != nil {
			return err
		}
		zipped, _ := fs.ReadFile(root, name+".gz")
		assets["/"+name] = asset{
			data:        data,
			gzip:        zipped,
			tag:         fmt.Sprintf(`"%x"`, sha256.Sum256(data)),
			gzipTag:     fmt.Sprintf(`"%x-gzip"`, sha256.Sum256(zipped)),
			contentType: mime.TypeByExtension(path.Ext(name)),
		}
		return nil
	})
	return assets
}
