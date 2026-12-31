#!/usr/bin/env hy
"Python with parentheses: says whether to take an umbrella."
(import json
        sys
        urllib.request [urlopen])
(require hyrule [-> ->> unless])

(setv URL "https://api.example.org/forecast?city={}")

(defn forecast [city]
  (with [response (urlopen (.format URL city))]
    (-> response .read json.loads (get "hours"))))

(defclass Umbrella []
  (defn __init__ [self [limit 0.4]]
    (setv self.limit limit))
  (defn needed? [self hours]
    (any (gfor hour hours (> (get hour "rain") self.limit)))))

(when (= __name__ "__main__")
  (setv city (if (> (len sys.argv) 1) (get sys.argv 1) "Bergen"))
  (print (cond
           (.needed? (Umbrella) (forecast city)) f"Take an umbrella to {city}."
           True "Leave it at home.")))
