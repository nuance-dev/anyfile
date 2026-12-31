; Counts down from ten, one instruction at a time
.class public Countdown
.super java/lang/Object

.method public <init>()V
   aload_0
   invokespecial java/lang/Object/<init>()V
   return
.end method

.method public static main([Ljava/lang/String;)V
   .limit stack 3
   .limit locals 2

   bipush 10
   istore_1

Loop:
   getstatic java/lang/System/out Ljava/io/PrintStream;
   iload_1
   invokevirtual java/io/PrintStream/println(I)V
   iinc 1 -1
   iload_1
   ifge Loop

   getstatic java/lang/System/out Ljava/io/PrintStream;
   ldc "Lift off!"
   invokevirtual java/io/PrintStream/println(Ljava/lang/String;)V
   return
.end method
