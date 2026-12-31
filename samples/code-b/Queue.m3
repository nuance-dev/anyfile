MODULE Queue EXPORTS Main;

IMPORT IO, Fmt, Thread;

TYPE
  Node = REF RECORD value: INTEGER; next: Node := NIL END;

VAR
  head, tail: Node := NIL;
  mu := NEW(MUTEX);
  ready := NEW(Thread.Condition);

PROCEDURE Put (v: INTEGER) =
  VAR n := NEW(Node, value := v);
  BEGIN
    LOCK mu DO
      IF tail = NIL THEN head := n ELSE tail.next := n END;
      tail := n;
    END;
    Thread.Signal(ready);
  END Put;

PROCEDURE Get (): INTEGER =
  VAR v: INTEGER;
  BEGIN
    LOCK mu DO
      WHILE head = NIL DO Thread.Wait(mu, ready) END;
      v := head.value;
      head := head.next;
      IF head = NIL THEN tail := NIL END;
    END;
    RETURN v;
  END Get;

BEGIN
  FOR i := 1 TO 5 DO Put(i * i) END;
  FOR i := 1 TO 5 DO IO.Put(Fmt.Int(Get()) & "\n") END;
END Queue.
