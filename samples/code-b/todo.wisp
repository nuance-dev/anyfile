(ns todo.core
  (:require [wisp.string :refer [upper-case join]]))

(def tasks [{:title "Water the plants" :done false}
            {:title "Call the dentist" :done true}
            {:title "Sharpen the pencils" :done false}])

(defn open [tasks]
  (filter (fn [task] (not (:done task))) tasks))

(defn line
  "One task as a line of text"
  [task]
  (str (if (:done task) "[x] " "[ ] ") (:title task)))

(defmacro unless [condition form]
  `(if ~condition nil ~form))

(.log console (join "\n" (map line tasks)))
(unless (empty? (open tasks))
  (.log console (upper-case (str (count (open tasks)) " still to do"))))
