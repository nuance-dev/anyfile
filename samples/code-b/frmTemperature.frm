VERSION 5.00
Begin VB.Form frmTemperature 
   Caption         =   "Temperature"
   ClientHeight    =   1815
   ClientLeft      =   60
   ClientTop       =   345
   ClientWidth     =   3735
   ScaleHeight     =   1815
   ScaleWidth      =   3735
   StartUpPosition =   3  'Windows Default
   Begin VB.TextBox txtCelsius 
      Height          =   375
      Left            =   1680
      TabIndex        =   0
      Text            =   "20"
      Top             =   240
      Width           =   1575
   End
   Begin VB.Label lblResult 
      Caption         =   "68 F"
      Height          =   375
      Left            =   1680
      TabIndex        =   1
      Top             =   960
      Width           =   1575
   End
End
Attribute VB_Name = "frmTemperature"
Attribute VB_GlobalNameSpace = False
Attribute VB_Creatable = False
Attribute VB_PredeclaredId = True
Attribute VB_Exposed = False
Option Explicit

Private Sub txtCelsius_Change()
    If IsNumeric(txtCelsius.Text) Then
        lblResult.Caption = Format$(CDbl(txtCelsius.Text) * 9 / 5 + 32, "0.0") & " F"
    Else
        lblResult.Caption = "?"
    End If
End Sub
