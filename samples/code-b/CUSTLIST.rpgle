**free
// Lists customers who owe more than a given amount
ctl-opt dftactgrp(*no) actgrp(*caller) option(*srcstmt);

dcl-f CUSTMAST usage(*input) keyed;
dcl-f QPRINT printer(132);

dcl-pi *n;
  limit packed(9:2) const;
end-pi;

dcl-ds line len(132) qualified;
  name    char(30) pos(1);
  balance char(14) pos(35);
end-ds;

dcl-s count int(10) inz(0);

read CUSTMAST;
dow not %eof(CUSTMAST);
  if BALANCE > limit;
    line.name = CUSTNAME;
    line.balance = %editc(BALANCE: 'J');
    write QPRINT line;
    count += 1;
  endif;
  read CUSTMAST;
enddo;

dsply ('Customers listed: ' + %char(count));
*inlr = *on;
