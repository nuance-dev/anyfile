#include <xs1.h>
#include <platform.h>
#include <print.h>

out port led = XS1_PORT_1A;

// Two tasks that talk over a channel, each on its own core
void ping(chanend c) {
    timer t;
    unsigned time;
    t :> time;
    for (int i = 0; i < 10; i++) {
        c <: i;
        c :> int answer;
        printintln(answer);
        time += 10000000;
        t when timerafter(time) :> void;
    }
}

void pong(chanend c) {
    int on = 0;
    while (1) {
        select {
            case c :> int n:
                on = !on;
                led <: on;
                c <: n * n;
                break;
        }
    }
}

int main(void) {
    chan c;
    par {
        on tile[0]: ping(c);
        on tile[0]: pong(c);
    }
    return 0;
}
