module: points
synopsis: Points that can be added, and shapes that can be asked.

define class <point> (<object>)
  constant slot point-x :: <real>, required-init-keyword: x:;
  constant slot point-y :: <real>, required-init-keyword: y:;
end class <point>;

define method \+ (a :: <point>, b :: <point>) => (sum :: <point>)
  make(<point>, x: a.point-x + b.point-x, y: a.point-y + b.point-y)
end method;

define generic describe (thing) => (words :: <string>);

define method describe (p :: <point>) => (words :: <string>)
  format-to-string("(%d, %d)", p.point-x, p.point-y)
end method;

define method describe (n == 0) => (words :: <string>)
  "nothing at all"
end method;

define function main () => ()
  let p = make(<point>, x: 1, y: 2);
  for (i from 1 to 3)
    p := p + p;
    format-out("%s\n", describe(p));
  end for;
end function main;

main();
