;; Endless lists: each tail is computed only when somebody asks
(define-syntax stream-cons
  (syntax-rules ()
    ((_ a b) (cons a (delay b)))))

(define (stream-cdr s) (force (cdr s)))

(define (stream-take s n)
  (if (zero? n)
      '()
      (cons (car s) (stream-take (stream-cdr s) (- n 1)))))

(define (stream-filter keep? s)
  (if (keep? (car s))
      (stream-cons (car s) (stream-filter keep? (stream-cdr s)))
      (stream-filter keep? (stream-cdr s))))

(define (integers n) (stream-cons n (integers (+ n 1))))

(define (sieve s)
  (let ((p (car s)))
    (stream-cons p
      (sieve (stream-filter (lambda (n) (not (zero? (modulo n p))))
                            (stream-cdr s))))))

(display (stream-take (sieve (integers 2)) 20))
(newline)
