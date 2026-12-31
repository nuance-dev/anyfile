; ModuleID = 'factorial.c'
source_filename = "factorial.c"
target triple = "x86_64-unknown-linux-gnu"

@.text = private unnamed_addr constant [11 x i8] c"%d! = %ld\0A\00", align 1

declare i32 @printf(ptr nocapture readonly, ...)

define i64 @factorial(i32 %n) {
entry:
  %small = icmp slt i32 %n, 2
  br i1 %small, label %done, label %loop

loop:
  %i = phi i32 [ %n, %entry ], [ %next, %loop ]
  %sum = phi i64 [ 1, %entry ], [ %product, %loop ]
  %wide = sext i32 %i to i64
  %product = mul nsw i64 %sum, %wide
  %next = add nsw i32 %i, -1
  %more = icmp sgt i32 %i, 2
  br i1 %more, label %loop, label %done

done:
  %result = phi i64 [ 1, %entry ], [ %product, %loop ]
  ret i64 %result
}

define i32 @main() {
  %f = call i64 @factorial(i32 10)
  %ignored = call i32 (ptr, ...) @printf(ptr @.text, i32 10, i64 %f)
  ret i32 0
}
