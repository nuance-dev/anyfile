;; Land gently. Up burns fuel.
(local gravity 40)
(var ship {:x 400 :y 60 :vy 0 :fuel 100 :state :falling})

(fn thrust [dt]
  (when (and (love.keyboard.isDown :up) (> ship.fuel 0))
    (set ship.vy (- ship.vy (* 90 dt)))
    (set ship.fuel (- ship.fuel (* 20 dt)))))

(fn land []
  (set ship.state (if (< ship.vy 30) :landed :crashed)))

(fn love.update [dt]
  (when (= ship.state :falling)
    (thrust dt)
    (set ship.vy (+ ship.vy (* gravity dt)))
    (set ship.y (+ ship.y (* ship.vy dt)))
    (when (> ship.y 540) (land))))

(fn love.draw []
  (love.graphics.polygon :fill
    ship.x (- ship.y 12) (- ship.x 9) (+ ship.y 9) (+ ship.x 9) (+ ship.y 9))
  (match ship.state
    :landed  (love.graphics.print "A good landing" 340 200)
    :crashed (love.graphics.print "You will be missed" 330 200)
    _        (love.graphics.print (.. "Fuel " (math.floor ship.fuel)) 20 20)))
