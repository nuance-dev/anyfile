* Wages and schooling, with a table and a graph
version 17
clear all
set more off

sysuse nlsw88, clear

gen lwage = ln(wage)
label variable lwage "Log hourly wage"

foreach v of varlist wage grade tenure {
    quietly summarize `v', detail
    display "`v': median " %6.2f r(p50) ", mean " %6.2f r(mean)
}

regress lwage grade c.tenure##c.tenure i.union, vce(robust)
estimates store full

margins union, at(tenure = (0(5)25))
marginsplot, title("Wages by years in the job") ///
    ytitle("Predicted log wage") scheme(s2color)
graph export "wages.png", replace width(1600)

esttab full using wages.tex, replace se label r2
