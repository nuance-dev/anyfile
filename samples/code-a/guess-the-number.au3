#include <MsgBoxConstants.au3>

; The computer thinks of a number.
Local $iSecret = Random(1, 100, 1)
Local $iTries = 0, $iGuess

Do
    $iGuess = InputBox("Guess", "A number from 1 to 100", "")
    If @error Then Exit
    $iTries += 1

    Select
        Case $iGuess < $iSecret
            ToolTip("Higher")
        Case $iGuess > $iSecret
            ToolTip("Lower")
    EndSelect
Until $iGuess = $iSecret

MsgBox($MB_ICONINFORMATION, "Yes!", "You needed " & $iTries & " tries.")
