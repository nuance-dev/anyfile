; Rolls dice in a channel: !roll 2d6
on *:TEXT:!roll*:#:{
  var %what = $iif($2, $2, 1d6)
  if (!$regex(%what, /^(\d{1,2})d(\d{1,3})$/i)) { notice $nick Use it like this: !roll 2d6 | return }
  var %count = $regml(1), %sides = $regml(2), %total = 0, %i = 1, %rolls
  while (%i <= %count) {
    var %n = $rand(1, %sides)
    inc %total %n
    %rolls = $addtok(%rolls, %n, 32)
    inc %i
  }
  msg $chan $nick rolled %what $+ : %rolls (total $+(,%total,) $+ )
}

alias dice {
  if ($1 isnum) echo -a You rolled $rand(1, $1)
  else echo -a Usage: /dice <sides>
}

menu channel {
  Dice
  .Six sides: dice 6
  .Twenty sides: dice 20
}
