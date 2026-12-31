//%attributes = {"invisible":true}
// Is a year a leap year?
C_LONGINT($1;$year)
C_BOOLEAN($0)

$year:=$1

Case of
	: (Mod($year;400)=0)
		$0:=True
	: (Mod($year;100)=0)
		$0:=False
	Else
		$0:=(Mod($year;4)=0)
End case
