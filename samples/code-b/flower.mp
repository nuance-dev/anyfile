outputtemplate := "%j-%c.svg";
prologues := 3;

beginfig(1);
  u := 1cm;
  path petal;
  petal := (0,0){dir 30} .. (3u,0){dir -90} .. {dir 150}(0,0) .. cycle;
  for i = 0 upto 11:
    fill petal rotated (30i) withcolor (i/12)[red, blue];
    draw petal rotated (30i) withpen pencircle scaled .4pt;
  endfor;
  fill fullcircle scaled .8u withcolor (1, .8, .1);
  label.bot(btex Twelve petals etex, (0, -3.4u));
endfig;

end
