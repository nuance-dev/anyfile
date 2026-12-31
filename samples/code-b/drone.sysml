package Drone {
    import ScalarValues::*;
    import SI::*;

    part def Battery {
        attribute capacity : Real;     // watt hours
        port power : PowerPort;
    }

    port def PowerPort {
        out attribute voltage : Real;
    }

    part def Rotor {
        attribute maxThrust : Real;    // newton
        in port power : ~PowerPort;
    }

    part quadcopter {
        attribute mass : Real = 1.2;   // kilogram
        part battery : Battery { :>> capacity = 60.0; }
        part rotors : Rotor[4] { :>> maxThrust = 6.5; }
        connect battery.power to rotors.power;
    }

    requirement def CanHover {
        doc /* Thrust must be at least twice the weight. */
        subject craft = quadcopter;
        require constraint { 4 * 6.5 >= 2 * craft.mass * 9.81 }
    }

    state flight {
        entry; then grounded;
        state grounded;
        accept TakeOff then flying;
        state flying;
        accept Land then grounded;
    }
}
