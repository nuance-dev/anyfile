/ volume weighted average price by symbol and five minute bar
n:100000
trade:([]time:asc 09:30:00.000+n?23400000;sym:n?`AAA`BBB`CCC;price:100+n?10f;size:100*1+n?50)

vwap:select vwap:size wavg price,volume:sum size by sym,bar:5 xbar time.minute from trade
show 5#vwap

/ last price as of each quote
quote:([]time:asc 09:30:00.000+n?23400000;sym:n?`AAA`BBB`CCC;bid:99+n?10f)
joined:aj[`sym`time;quote;trade]

spread:{[t;s] exec avg price-bid from t where sym=s}
show s!spread[joined] each s:`AAA`BBB`CCC
