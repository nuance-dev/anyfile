#tag Window
Begin Window Window1
   Backdrop        =   0
   CloseButton     =   True
   Height          =   240
   Title           =   "Tip calculator"
   Visible         =   True
   Width           =   360
   Begin TextField BillField
      Left            =   20
      Text            =   "42.00"
      Top             =   20
      Width           =   120
   End
   Begin Label TipLabel
      Left            =   20
      Text            =   ""
      Top             =   60
      Width           =   320
   End
End
#tag EndWindow

#tag WindowCode
	#tag Method, Flags = &h21
		Private Function Tip(bill As Double, percent As Double) As Double
		  Return Round(bill * percent) / 100
		End Function
	#tag EndMethod
#tag EndWindowCode

#tag Events BillField
	#tag Event
		Sub TextChange()
		  Dim bill As Double = Val(Me.Text)
		  TipLabel.Text = "15% is " + Format(Tip(bill, 15), "0.00")
		End Sub
	#tag EndEvent
#tag EndEvents
