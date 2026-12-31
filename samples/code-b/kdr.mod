TITLE Delayed rectifier potassium channel

NEURON {
    SUFFIX kdr
    USEION k READ ek WRITE ik
    RANGE gbar, g
    GLOBAL ninf, taun
}

UNITS {
    (mV) = (millivolt)
    (mA) = (milliamp)
    (S)  = (siemens)
}

PARAMETER {
    gbar = 0.036 (S/cm2)
}

STATE { n }

ASSIGNED {
    v (mV)  ek (mV)  ik (mA/cm2)  g (S/cm2)
    ninf  taun (ms)
}

BREAKPOINT {
    SOLVE states METHOD cnexp
    g = gbar * n^4
    ik = g * (v - ek)
}

INITIAL { rates(v)  n = ninf }

DERIVATIVE states {
    rates(v)
    n' = (ninf - n) / taun
}

PROCEDURE rates(v (mV)) {
    LOCAL a, b
    a = 0.01 * (v + 55) / (1 - exp(-(v + 55) / 10))
    b = 0.125 * exp(-(v + 65) / 80)
    taun = 1 / (a + b)
    ninf = a * taun
}
