Option Explicit

' Tidies the active sheet: trims text, drops empty rows, stripes the rest
Public Sub CleanSheet()
    Dim ws As Worksheet, cell As Range
    Dim r As Long, removed As Long

    Set ws = ActiveSheet
    Application.ScreenUpdating = False
    On Error GoTo Finish

    For Each cell In ws.UsedRange.Cells
        If VarType(cell.Value) = vbString Then cell.Value = Trim$(cell.Value)
    Next cell

    For r = ws.UsedRange.Rows.Count To 1 Step -1
        If WorksheetFunction.CountA(ws.Rows(r)) = 0 Then
            ws.Rows(r).Delete
            removed = removed + 1
        ElseIf r Mod 2 = 0 Then
            ws.UsedRange.Rows(r).Interior.Color = RGB(245, 247, 250)
        End If
    Next r

Finish:
    Application.ScreenUpdating = True
    If Err.Number <> 0 Then
        MsgBox Err.Description, vbExclamation
    Else
        MsgBox removed & " empty rows removed.", vbInformation
    End If
End Sub
