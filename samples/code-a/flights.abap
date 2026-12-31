REPORT z_flights.

" Lists the flights with free seats, the fullest first.
PARAMETERS p_carr TYPE sflight-carrid DEFAULT 'LH'.

SELECT carrid, connid, fldate, seatsmax, seatsocc
  FROM sflight
  WHERE carrid = @p_carr
    AND seatsocc < sflight~seatsmax
  ORDER BY seatsocc DESCENDING
  INTO TABLE @DATA(flights).

LOOP AT flights INTO DATA(flight).
  DATA(free) = flight-seatsmax - flight-seatsocc.
  WRITE: / flight-carrid, flight-connid, flight-fldate, free.
ENDLOOP.

IF sy-subrc <> 0.
  MESSAGE 'No free seats left' TYPE 'I'.
ENDIF.
