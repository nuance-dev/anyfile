$PBExportHeader$n_timer.sru
$PBExportComments$A stopwatch
forward
global type n_timer from nonvisualobject
end type
end forward

global type n_timer from nonvisualobject autoinstantiate
end type

type variables
private long il_start
end variables

forward prototypes
public subroutine of_start ()
public function decimal of_elapsed ()
end prototypes

public subroutine of_start ();
il_start = CPU()
end subroutine

public function decimal of_elapsed ();
// Seconds since of_start was called
long ll_now
ll_now = CPU()
if ll_now < il_start then return -1
return (ll_now - il_start) / 1000.0
end function
