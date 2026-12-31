MODULE Hanoi;

IMPORT Out;

VAR moves: LONGINT;

PROCEDURE Move (n: INTEGER; from, to, via: CHAR);
BEGIN
  IF n > 0 THEN
    Move(n - 1, from, via, to);
    INC(moves);
    Out.String("disc "); Out.Int(n, 0);
    Out.String(": "); Out.Char(from); Out.String(" to "); Out.Char(to); Out.Ln;
    Move(n - 1, via, to, from)
  END
END Move;

PROCEDURE Run*;
BEGIN
  moves := 0;
  Move(4, "A", "C", "B");
  Out.Int(moves, 0); Out.String(" moves"); Out.Ln
END Run;

BEGIN
  Run
END Hanoi.
