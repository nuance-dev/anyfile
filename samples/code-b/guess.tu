% Guess the number
var secret, guess : int
var tries : int := 0

randint (secret, 1, 100)
put "I am thinking of a number from 1 to 100."

loop
    put "Your guess: " ..
    get guess
    tries += 1
    if guess < secret then
        put "Higher"
    elsif guess > secret then
        put "Lower"
    end if
    exit when guess = secret
end loop

put "Yes! It took you ", tries, " tries."

View.Set ("graphics")
for i : 1 .. 10
    drawfilloval (Rand.Int (0, maxx), Rand.Int (0, maxy), 12, 12, Rand.Int (9, 14))
    delay (120)
end for
