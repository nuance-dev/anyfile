(ns tic-tac-toe.core
  (:require [clojure.string :as str]))

(def lines
  [[0 1 2] [3 4 5] [6 7 8]    ; rows
   [0 3 6] [1 4 7] [2 5 8]    ; columns
   [0 4 8] [2 4 6]])          ; diagonals

(def empty-board (vec (repeat 9 nil)))

(defn winner [board]
  (some (fn [line]
          (let [[a b c] (map board line)]
            (when (and a (= a b c)) a)))
        lines))

(defn moves [board]
  (keep-indexed #(when (nil? %2) %1) board))

(defn show [board]
  (->> board
       (map #(case % :x "X" :o "O" "·"))
       (partition 3)
       (map (partial str/join " "))
       (str/join \newline)))

(defn play []
  (loop [board empty-board, players (cycle [:x :o])]
    (cond
      (winner board)         (println (show board) "\nWon by" (name (winner board)))
      (empty? (moves board)) (println (show board) "\nA draw")
      :else (recur (assoc board (rand-nth (moves board)) (first players))
                   (rest players)))))

(play)
