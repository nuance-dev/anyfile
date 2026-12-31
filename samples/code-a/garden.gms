$title What to plant in a small garden

Set
   v 'vegetables' / tomato, bean, pumpkin, lettuce /
   r 'resources'  / area, water, hours /;

Parameter
   worth(v) 'euros per plant'
      / tomato 6, bean 2.5, pumpkin 9, lettuce 1.2 /
   have(r)  'what there is'
      / area 24, water 90, hours 30 /;

Table need(r,v) 'what each plant takes'
             tomato   bean   pumpkin   lettuce
   area         0.4    0.2       1.5      0.1
   water        2.0    0.8       3.0      0.5
   hours        0.8    0.3       0.5      0.1;

* Half a pumpkin is not a plan
Integer Variable plants(v) 'how many of each';
Variable harvest 'euros in autumn';

plants.up(v) = 40;

Equation total, enough(r);

total..      harvest =e= sum(v, worth(v)*plants(v));
enough(r)..  sum(v, need(r,v)*plants(v)) =l= have(r);

Model garden / all /;
option optCr = 0;
solve garden using mip maximizing harvest;
display plants.l, harvest.l, enough.m;
