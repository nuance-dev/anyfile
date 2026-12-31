/* Peterson's algorithm: never two processes inside at once */
bool flag[2];
byte turn, inside;

active [2] proctype user()
{
    byte other = 1 - _pid;
again:
    flag[_pid] = true;
    turn = other;
    (flag[other] == false || turn == _pid);

    inside++;
    assert(inside == 1);
    inside--;

    flag[_pid] = false;
    goto again
}

ltl progress { []<> (inside == 1) }
