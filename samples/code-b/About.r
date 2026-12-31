#include "Types.r"
#include "SysTypes.r"

resource 'WIND' (128, "About") {
    {40, 40, 200, 360},
    dBoxProc, visible, noGoAway, 0x0,
    "About this program",
    centerMainScreen
};

resource 'STR#' (129, "Greetings") {
    {
        "Good morning",
        "Good afternoon",
        "Good evening"
    }
};

resource 'vers' (1) {
    0x01, 0x20, final, 0x00, verUS,
    "1.2",
    "1.2, made with care"
};

data 'TEXT' (200) {
    $"4865 6C6C 6F0D"        /* Hello */
};
