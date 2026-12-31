C     AREA OF A TRIANGLE FROM ITS SIDES, AFTER HERON
      PROGRAM HERON
      INTEGER I
      REAL A, B, C, S, AREA
      REAL SIDES(3,2)
      DATA SIDES /3.0, 4.0, 5.0, 5.0, 12.0, 13.0/
C
      DO 20 I = 1, 2
         A = SIDES(1,I)
         B = SIDES(2,I)
         C = SIDES(3,I)
         IF (A+B .LE. C) GO TO 10
         S = (A + B + C) / 2.0
         AREA = SQRT(S * (S-A) * (S-B) * (S-C))
         WRITE (*,100) A, B, C, AREA
         GO TO 20
   10    WRITE (*,*) 'NOT A TRIANGLE'
   20 CONTINUE
      STOP
  100 FORMAT (' SIDES ', 3F6.1, '   AREA ', F8.2)
      END
