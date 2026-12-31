-- What the weather is like, in English
concrete WeatherEng of Weather = {

  flags language = en_GB ;

  lincat
    Report = {s : Str} ;
    Day    = {s : Str ; tense : Tense} ;
    Sky    = {s : Tense => Str} ;

  param
    Tense = Past | Present | Future ;

  lin
    Say day sky = {s = day.s ++ sky.s ! day.tense} ;

    Yesterday = {s = "yesterday" ; tense = Past} ;
    Today     = {s = "today"     ; tense = Present} ;
    Tomorrow  = {s = "tomorrow"  ; tense = Future} ;

    Rain  = weather "rained" "it is raining" "rain" ;
    Snow  = weather "snowed" "it is snowing" "snow" ;

  oper
    weather : Str -> Str -> Str -> {s : Tense => Str} =
      \was,is,will -> {
        s = table {
          Past    => "it" ++ was ;
          Present => is ;
          Future  => "it will" ++ will
        }
      } ;
}
