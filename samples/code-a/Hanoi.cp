MODULE ObxHanoi;
	(* Moves a tower, never a big disk onto a small one. *)
	IMPORT StdLog;

	VAR moves: INTEGER;

	PROCEDURE Move (n: INTEGER; from, via, to: CHAR);
	BEGIN
		IF n > 0 THEN
			Move(n - 1, from, to, via);
			StdLog.Char(from); StdLog.String(" -> "); StdLog.Char(to); StdLog.Ln;
			INC(moves);
			Move(n - 1, via, from, to)
		END
	END Move;

	PROCEDURE Do*;
	BEGIN
		moves := 0;
		Move(5, "A", "B", "C");
		StdLog.Int(moves); StdLog.String(" moves"); StdLog.Ln
	END Do;

END ObxHanoi.
