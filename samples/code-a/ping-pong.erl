%% Two processes that play for a while.
-module(ping_pong).
-export([start/1, ping/2, pong/0]).

-record(ball, {hits = 0 :: non_neg_integer()}).

start(Rounds) when Rounds > 0 ->
    Pong = spawn(?MODULE, pong, []),
    spawn(?MODULE, ping, [Rounds, Pong]).

ping(0, Pong) ->
    Pong ! finished,
    io:format("ping is tired~n");
ping(N, Pong) ->
    Pong ! {self(), #ball{hits = N}},
    receive
        {pong, #ball{hits = H}} ->
            io:format("ping got ~p~n", [H])
    after 1000 ->
        exit(nobody_there)
    end,
    ping(N - 1, Pong).

pong() ->
    receive
        finished ->
            io:format("pong goes home~n");
        {From, Ball = #ball{hits = H}} ->
            From ! {pong, Ball#ball{hits = H * 2}},
            pong()
    end.
