% The Hamming numbers, computed lazily
declare
fun lazy {Times N H}
   case H of X|H2 then N*X|{Times N H2} end
end

fun lazy {Merge Xs Ys}
   case Xs#Ys of (X|Xr)#(Y|Yr) then
      if X < Y then X|{Merge Xr Ys}
      elseif X > Y then Y|{Merge Xs Yr}
      else X|{Merge Xr Yr} end
   end
end

local H in
   H = 1|{Merge {Times 2 H} {Merge {Times 3 H} {Times 5 H}}}
   {Browse {List.take H 20}}
end
