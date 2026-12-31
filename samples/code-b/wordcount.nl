#!/usr/bin/env newlisp
; Counts the words in a file and shows the ten most frequent
(set 'text (lower-case (read-file (main-args 2))))
(define Words:Words)

(dolist (w (find-all "[a-z']+" text))
  (Words w (inc (or (Words w) 0))))

(dolist (pair (0 10 (sort (Words) (fn (a b) (> (a 1) (b 1))))))
  (println (format "%6d  %s" (pair 1) (pair 0))))
(exit)
