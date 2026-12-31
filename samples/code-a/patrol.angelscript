// A guard who walks between two points and shouts when he sees you.
class Guard : Actor
{
    array<vector3> path;
    uint next = 0;
    float speed = 1.5f;

    void think(Player@ player)
    {
        if (player !is null && canSee(player))
        {
            say("Halt!");
            @target = player;
            return;
        }
        if (moveTowards(path[next], speed))
            next = (next + 1) % path.length();
    }
}

funcdef void ALARM(Guard@);
