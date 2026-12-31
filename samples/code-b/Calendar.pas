program Calendar;

{ Prints one month as a small calendar }

uses
  SysUtils, DateUtils;

procedure PrintMonth(Year, Month: Word);
var
  First: TDateTime;
  Day, Column: Integer;
begin
  First := EncodeDate(Year, Month, 1);
  WriteLn(FormatDateTime('mmmm yyyy', First):18);
  WriteLn('Mo Tu We Th Fr Sa Su');
  Column := DayOfTheWeek(First);
  Write('':(Column - 1) * 3);
  for Day := 1 to DaysInMonth(First) do
  begin
    Write(Day:2, ' ');
    if (Column mod 7) = 0 then
      WriteLn;
    Inc(Column);
  end;
  WriteLn;
end;

begin
  PrintMonth(2024, 2);
end.
