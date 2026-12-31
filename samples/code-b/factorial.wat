(module
  ;; Factorials, once by calling itself and once with a loop
  (import "console" "log" (func $log (param i64)))
  (memory (export "memory") 1)
  (data (i32.const 0) "factorial")

  (func $recursive (export "recursive") (param $n i64) (result i64)
    (if (result i64) (i64.lt_u (local.get $n) (i64.const 2))
      (then (i64.const 1))
      (else
        (i64.mul
          (local.get $n)
          (call $recursive (i64.sub (local.get $n) (i64.const 1)))))))

  (func $loop (export "loop") (param $n i64) (result i64)
    (local $product i64)
    (local.set $product (i64.const 1))
    (block $done
      (loop $next
        (br_if $done (i64.eqz (local.get $n)))
        (local.set $product (i64.mul (local.get $product) (local.get $n)))
        (local.set $n (i64.sub (local.get $n) (i64.const 1)))
        (br $next)))
    (local.get $product))

  (func (export "main")
    (call $log (call $recursive (i64.const 10)))
    (call $log (call $loop (i64.const 20)))))
