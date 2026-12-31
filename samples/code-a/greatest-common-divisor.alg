begin
  comment Euclid, about 300 BC, written down again in ALGOL 60;

  integer procedure gcd(m, n);
    value m, n; integer m, n;
  begin
    integer r;
    loop:
      if n = 0 then goto done;
      r := m - n * (m div n);
      m := n;
      n := r;
      goto loop;
    done:
      gcd := m
  end gcd;

  integer i;
  for i := 1 step 1 until 10 do
    outinteger(1, gcd(120, i * 9))
end
