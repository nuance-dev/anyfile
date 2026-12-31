' Warns about disks that are almost full
Option Explicit

Const LIMIT_PERCENT = 10
Dim fso, drive, free, report

Set fso = CreateObject("Scripting.FileSystemObject")
report = ""

For Each drive In fso.Drives
    If drive.DriveType = 2 And drive.IsReady Then
        free = drive.FreeSpace / drive.TotalSize * 100
        If free < LIMIT_PERCENT Then
            report = report & drive.DriveLetter & ":  " & _
                FormatNumber(free, 1) & "% free" & vbCrLf
        End If
    End If
Next

If report = "" Then
    WScript.Echo "All disks have room."
Else
    MsgBox report, vbExclamation, "Disks almost full"
    WScript.Quit 1
End If
