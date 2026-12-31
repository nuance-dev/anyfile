script "Dice"

local sRolls

on mouseUp
   put rollDice(2, 6) into tTotal
   put "You rolled" && tTotal into field "Result"
   add 1 to sRolls[tTotal]
   showChart
end mouseUp

function rollDice pHowMany, pSides
   local tSum
   repeat pHowMany times
      add random(pSides) to tSum
   end repeat
   return tSum
end rollDice

-- Draws a bar for every total so far
private command showChart
   lock screen
   repeat with i = 2 to 12
      set the height of graphic ("bar" & i) to max(2, sRolls[i] * 4)
      set the bottom of graphic ("bar" & i) to 300
   end repeat
   unlock screen with visual effect dissolve fast
end showChart
