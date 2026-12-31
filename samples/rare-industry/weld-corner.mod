%%%
  VERSION:1
  LANGUAGE:ENGLISH
%%%

MODULE WeldCorner
  ! Two short seams on a corner bracket, then home.
  PERS tooldata tTorch := [TRUE,[[62.4,0,348.1],[0.9239,0,0.3827,0]],[3.2,[12,0,140],[1,0,0,0],0,0,0]];
  PERS wobjdata wTable := [FALSE,TRUE,"",[[850,-300,420],[1,0,0,0]],[[0,0,0],[1,0,0,0]]];
  CONST jointtarget jHome := [[0,-20,25,0,60,0],[9E9,9E9,9E9,9E9,9E9,9E9]];
  CONST robtarget pNear := [[0,0,80],[0,0.7071,0.7071,0],[0,0,0,0],[9E9,9E9,9E9,9E9,9E9,9E9]];
  CONST robtarget pStart := [[0,0,2],[0,0.7071,0.7071,0],[0,0,0,0],[9E9,9E9,9E9,9E9,9E9,9E9]];
  CONST robtarget pCorner := [[120,0,2],[0,0.7071,0.7071,0],[0,0,0,0],[9E9,9E9,9E9,9E9,9E9,9E9]];
  CONST robtarget pEnd := [[120,90,2],[0,0.7071,0.7071,0],[0,0,0,0],[9E9,9E9,9E9,9E9,9E9,9E9]];
  VAR num nParts := 0;

  PROC main()
    MoveAbsJ jHome, v500, fine, tTorch;
    WHILE DInput(diPartReady) = 1 DO
      Seam;
      Incr nParts;
      TPWrite "Parts welded: " \Num:=nParts;
    ENDWHILE
    MoveAbsJ jHome, v500, fine, tTorch;
  ENDPROC

  PROC Seam()
    MoveJ pNear, v300, z10, tTorch \WObj:=wTable;
    MoveL pStart, v100, fine, tTorch \WObj:=wTable;
    SetDO doArc, 1;
    MoveL pCorner, v10, z1, tTorch \WObj:=wTable;
    MoveL pEnd, v10, fine, tTorch \WObj:=wTable;
    SetDO doArc, 0;
    MoveL Offs(pEnd,0,0,80), v300, z10, tTorch \WObj:=wTable;
  ENDPROC
ENDMODULE
