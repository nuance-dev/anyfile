MODULE Sieve;
(* Counts primes with the sieve of Eratosthenes *)

FROM InOut IMPORT WriteString, WriteCard, WriteLn;

CONST Max = 1000;

VAR
  prime: ARRAY [2..Max] OF BOOLEAN;
  i, k, count: CARDINAL;

BEGIN
  FOR i := 2 TO Max DO prime[i] := TRUE END;
  count := 0;
  FOR i := 2 TO Max DO
    IF prime[i] THEN
      INC(count);
      k := i + i;
      WHILE k <= Max DO
        prime[k] := FALSE;
        INC(k, i)
      END
    END
  END;
  WriteString("Primes found: "); WriteCard(count, 5); WriteLn
END Sieve.
