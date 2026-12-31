package rings;

simple Station
{
    parameters:
        int address;
        volatile double sendInterval @unit(s) = default(exponential(1s));
        @display("i=device/pc");
    gates:
        input in;
        output out;
}

network TokenRing
{
    parameters:
        int n = default(8);
    types:
        channel Cable extends ned.DatarateChannel
        {
            datarate = 16Mbps;
            delay = 50us;
        }
    submodules:
        station[n]: Station {
            address = index;
            @display("p=200,200,ring");
        }
    connections:
        for i=0..n-1 {
            station[i].out --> Cable --> station[(i+1) % n].in;
        }
}
