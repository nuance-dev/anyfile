; Who is coming to the party? A page to say so.
(= guests* (table)  limit* 20)

(def coming ()
  (keep [guests* _] (sort < (keys guests*))))

(def room-left ()
  (- limit* (len (coming))))

(mac page (title . body)
  `(tag html
     (tag head (tag title (pr ,title)))
     (tag body (tag h1 (pr ,title)) ,@body)))

(defop party req
  (page "The party"
    (tag ul
      (each g (coming)
        (tag li (pr g))))
    (if (> (room-left) 0)
        (aform (fn (req)
                 (let name (arg req "name")
                   (unless (blank name)
                     (= (guests* name) t))
                   (prn "See you there, " name)))
          (input "name")
          (submit "I am coming"))
        (pr "The house is full."))))

(def start-party ((o port 8080))
  (prn "Doors open on " port)
  (asv port))
