module main

import net.http
import sync
import time

struct Page {
	url  string
	size int
	took time.Duration
}

fn fetch(url string) !Page {
	watch := time.new_stopwatch()
	res := http.get(url)!
	if res.status_code != 200 {
		return error('${url} answered ${res.status_code}')
	}
	return Page{
		url: url
		size: res.body.len
		took: watch.elapsed()
	}
}

fn main() {
	urls := ['https://vlang.io', 'https://example.org']
	mut threads := []thread !Page{}
	for url in urls {
		threads << spawn fetch(url)
	}
	for t in threads {
		page := t.wait() or {
			eprintln(err)
			continue
		}
		println('${page.url:-24} ${page.size:8} bytes in ${page.took.milliseconds()} ms')
	}
}
