# An egg timer

An egg needs a time, and the time depends on how you like it.

    minutes =
      soft: 5
      medium: 7
      hard: 10

If nobody says anything, we make it medium.

    boil = (taste = 'medium') ->
      seconds = minutes[taste] * 60

Nothing is worse than a pan you forgot, so the timer says how long is left.

      tick = ->
        console.log "#{Math.floor seconds / 60}:#{"#{seconds % 60}".padStart 2, '0'}"
        if seconds-- > 0 then setTimeout tick, 1000 else console.log 'Eat!'
      tick()

    boil process.argv[2]
