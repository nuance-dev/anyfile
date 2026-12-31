;;; Guesses an animal by asking questions.
(deftemplate animal
   (slot name (type SYMBOL))
   (multislot traits))

(deffacts zoo
   (animal (name penguin) (traits bird swims))
   (animal (name eagle)   (traits bird flies))
   (animal (name whale)   (traits mammal swims)))

(deffunction yes-or-no (?question)
   (printout t ?question " (yes/no) ")
   (eq (read) yes))

(defrule ask-about-trait
   (declare (salience 10))
   (animal (traits $? ?trait $?))
   (not (asked ?trait))
   =>
   (assert (asked ?trait))
   (if (yes-or-no (str-cat "Is it: " ?trait "?"))
      then (assert (has ?trait))))

(defrule found
   (animal (name ?name) (traits ?a ?b))
   (has ?a)
   (has ?b)
   =>
   (printout t "It is a " ?name "!" crlf))
