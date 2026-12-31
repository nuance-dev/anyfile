       IDENTIFICATION DIVISION.
       PROGRAM-ID. PAYROLL.
      *> Pays everyone, with overtime after forty hours.
       DATA DIVISION.
       WORKING-STORAGE SECTION.
       01  WS-EMPLOYEES.
           05  FILLER         PIC X(17) VALUE "HOPPER    0452500".
           05  FILLER         PIC X(17) VALUE "HAMILTON  0383100".
       01  WS-TABLE REDEFINES WS-EMPLOYEES.
           05  WS-EMP OCCURS 2 TIMES INDEXED BY IX.
               10  EMP-NAME   PIC X(10).
               10  EMP-HOURS  PIC 9(3).
               10  EMP-RATE   PIC 99V99.
       01  WS-PAY             PIC 9(5)V99.
       01  WS-SHOWN           PIC $$,$$9.99.

       PROCEDURE DIVISION.
       MAIN-PARA.
           PERFORM VARYING IX FROM 1 BY 1 UNTIL IX > 2
               PERFORM COMPUTE-PAY
               MOVE WS-PAY TO WS-SHOWN
               DISPLAY EMP-NAME(IX) " EARNS " WS-SHOWN
           END-PERFORM
           STOP RUN.

       COMPUTE-PAY.
           IF EMP-HOURS(IX) > 40
               COMPUTE WS-PAY ROUNDED =
                   (40 + (EMP-HOURS(IX) - 40) * 1.5) * EMP-RATE(IX)
           ELSE
               MULTIPLY EMP-HOURS(IX) BY EMP-RATE(IX) GIVING WS-PAY
           END-IF.
