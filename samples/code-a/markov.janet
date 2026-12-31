#!/usr/bin/env janet
# Makes nonsense out of any text, one plausible word at a time.

(def words-peg
  (peg/compile '(any (+ (<- (some (range "az" "AZ" "''"))) 1))))

(defn chain
  "Which words follow which?"
  [text]
  (def follows @{})
  (def words (peg/match words-peg text))
  (each [a b] (partition 2 (interleave words (drop 1 words)))
    (update follows a |(array/push (or $ @[]) b)))
  follows)

(defn babble [follows start n]
  (var word start)
  (seq [_ :range [0 n] :while word]
    (def said word)
    (set word (when-let [next (follows word)]
                (in next (math/floor (* (math/random) (length next))))))
    said))

(defn main [_ path &opt n]
  (default n "30")
  (math/seedrandom (os/time))
  (def follows (chain (slurp path)))
  (print (string/join (babble follows "the" (scan-number n)) " ")))
