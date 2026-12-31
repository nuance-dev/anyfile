#lang racket/gui

;; Draws a Koch snowflake in a window
(require racket/draw)

(define (koch dc x y length angle depth)
  (define (forward x y l a)
    (values (+ x (* l (cos a))) (+ y (* l (sin a)))))
  (cond
    [(zero? depth)
     (define-values (x2 y2) (forward x y length angle))
     (send dc draw-line x y x2 y2)
     (values x2 y2)]
    [else
     (for/fold ([x x] [y y]) ([turn (list 0 (- (/ pi 3)) (/ pi 3) 0)])
       (koch dc x y (/ length 3) (+ angle turn) (sub1 depth)))]))

(define frame (new frame% [label "Snowflake"] [width 480] [height 480]))
(new canvas% [parent frame]
     [paint-callback
      (lambda (canvas dc)
        (send dc set-smoothing 'aligned)
        (for/fold ([x 90] [y 330] #:result (void)) ([a (list (- (/ pi 3)) (/ pi 3) pi)])
          (koch dc x y 300 a 4)))])
(send frame show #t)
