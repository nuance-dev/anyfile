(define-keyset 'accounts-admin (read-keyset "admin"))

(module accounts 'accounts-admin
  @doc "Balances that can be moved but never made from nothing"

  (defschema account
    balance:decimal
    guard:guard)

  (deftable ledger:{account})

  (defcap DEBIT (who:string)
    (enforce-guard (at 'guard (read ledger who))))

  (defun transfer (from:string to:string amount:decimal)
    (enforce (> amount 0.0) "Amount must be positive")
    (with-capability (DEBIT from)
      (with-read ledger from { "balance" := a }
        (enforce (<= amount a) "Not enough funds")
        (update ledger from { "balance": (- a amount) }))
      (with-read ledger to { "balance" := b }
        (update ledger to { "balance": (+ b amount) })))))

(create-table ledger)
