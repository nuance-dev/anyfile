/* Growth of seedlings under three kinds of light */
data seedlings;
    input light $ day height @@;
    datalines;
red 1 2.1  red 7 4.0  red 14 7.2
blue 1 2.0 blue 7 3.1 blue 14 5.0
white 1 2.2 white 7 4.4 white 14 8.9
;
run;

proc sort data=seedlings;
    by light day;
run;

%macro summary(var);
    proc means data=seedlings n mean std maxdec=2;
        class light;
        var &var;
    run;
%mend summary;
%summary(height)

proc glm data=seedlings;
    class light;
    model height = light day light*day;
    lsmeans light / pdiff adjust=tukey;
run;
quit;
