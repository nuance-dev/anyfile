// Command linkcheck looks at many addresses at the same time.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"sync"
	"time"
)

type result struct {
	url    string
	status int
	took   time.Duration
	err    error
}

func check(ctx context.Context, url string) result {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()

	start := time.Now()
	req, err := http.NewRequestWithContext(ctx, http.MethodHead, url, nil)
	if err != nil {
		return result{url: url, err: err}
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return result{url: url, err: err}
	}
	defer res.Body.Close()
	return result{url, res.StatusCode, time.Since(start), nil}
}

func main() {
	if len(os.Args) < 2 {
		fmt.Fprintln(os.Stderr, "usage: linkcheck url...")
		os.Exit(2)
	}

	results := make(chan result)
	var wg sync.WaitGroup
	for _, url := range os.Args[1:] {
		wg.Add(1)
		go func() {
			defer wg.Done()
			results <- check(context.Background(), url)
		}()
	}
	go func() { wg.Wait(); close(results) }()

	for r := range results {
		switch {
		case errors.Is(r.err, context.DeadlineExceeded):
			fmt.Printf("slow   %s\n", r.url)
		case r.err != nil:
			fmt.Printf("broken %s: %v\n", r.url, r.err)
		default:
			fmt.Printf("%d    %s (%s)\n", r.status, r.url, r.took.Round(time.Millisecond))
		}
	}
}
