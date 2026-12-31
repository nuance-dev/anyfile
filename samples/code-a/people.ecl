// Counts people by city on a whole cluster
IMPORT Std;

Person := RECORD
  STRING20  name;
  UNSIGNED1 age;
  STRING15  city;
END;

people := DATASET('~demo::people', Person, CSV(HEADING(1)));

adults := people(age >= 18);

CityCount := RECORD
  adults.city;
  UNSIGNED4 howMany := COUNT(GROUP);
  DECIMAL5_1 meanAge := AVE(GROUP, adults.age);
END;

byCity := TABLE(adults, CityCount, city, FEW);

OUTPUT(TOPN(byCity, 10, -howMany), NAMED('Largest'));
OUTPUT(Std.Str.ToUpperCase('done'));
