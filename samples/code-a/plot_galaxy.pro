; Draws a spiral galaxy out of random stars
pro plot_galaxy, n_stars, arms=arms, seed=seed
  compile_opt idl2
  on_error, 2

  if n_elements(n_stars) eq 0 then n_stars = 5000
  if ~keyword_set(arms) then arms = 2

  radius = sqrt(randomu(seed, n_stars))
  arm    = fix(randomu(seed, n_stars) * arms)
  angle  = 6.0 * radius + arm * 2 * !pi / arms + 0.25 * randomn(seed, n_stars)

  x = radius * cos(angle)
  y = radius * sin(angle)

  p = scatterplot(x, y, symbol='.', sym_color='white', $
                  background_color='midnight blue', $
                  aspect_ratio=1, axis_style=0, $
                  title=string(n_stars, format='(I0, " stars")'))

  print, 'Mean distance: ', mean(radius)
end
