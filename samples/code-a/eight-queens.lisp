;;;; Eight queens, none of them in danger.

(defpackage :queens
  (:use :cl)
  (:export #:solve #:show))
(in-package :queens)

(defun safe-p (row queens)
  "True when a queen at ROW in the next column attacks nobody."
  (loop for other in queens
        for distance from 1
        never (or (= row other)
                  (= (abs (- row other)) distance))))

(defun solve (n &optional (queens '()))
  (if (= (length queens) n)
      (list queens)
      (loop for row below n
            when (safe-p row queens)
              append (solve n (cons row queens)))))

(defun show (queens)
  (dolist (row queens)
    (format t "~{~a~^ ~}~%"
            (loop for column below (length queens)
                  collect (if (= column row) #\Q #\.)))))

(let ((all (solve 8)))
  (format t "~r solutions, the first:~2%" (length all))
  (show (first all)))
