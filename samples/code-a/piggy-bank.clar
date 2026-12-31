;; A piggy bank that opens after a given block.
(define-constant err-too-early (err u100))
(define-constant err-nothing (err u101))
(define-constant opens-at u150000)

(define-map savings principal uint)

(define-read-only (get-savings (who principal))
  (default-to u0 (map-get? savings who)))

(define-public (save (amount uint))
  (begin
    (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    (map-set savings tx-sender (+ (get-savings tx-sender) amount))
    (ok amount)))

(define-public (smash)
  (let ((me tx-sender)
        (amount (get-savings tx-sender)))
    (asserts! (>= block-height opens-at) err-too-early)
    (asserts! (> amount u0) err-nothing)
    (map-delete savings me)
    (as-contract (stx-transfer? amount tx-sender me))))
