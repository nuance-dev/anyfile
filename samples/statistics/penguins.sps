* Encoding: UTF-8.
* Body mass of the Palmer penguins, by species and sex.

GET FILE='penguins.sav'.
DATASET NAME penguins WINDOW=FRONT.

COMPUTE bill_ratio = bill_length_mm / bill_depth_mm.
VARIABLE LABELS bill_ratio 'Bill length over depth'.
FORMATS bill_ratio (F5.2).
EXECUTE.

RECODE body_mass_g (LOWEST THRU 3500=1) (3500 THRU 4750=2) (4750 THRU HIGHEST=3) INTO size.
VALUE LABELS size 1 'Small' 2 'Medium' 3 'Large'.

FREQUENCIES VARIABLES=species island sex
  /BARCHART PERCENT
  /ORDER=ANALYSIS.

SORT CASES BY species.
SPLIT FILE LAYERED BY species.
DESCRIPTIVES VARIABLES=bill_length_mm bill_depth_mm flipper_length_mm body_mass_g
  /STATISTICS=MEAN STDDEV MIN MAX.
SPLIT FILE OFF.

UNIANOVA body_mass_g BY species sex
  /METHOD=SSTYPE(3)
  /POSTHOC=species(TUKEY)
  /PLOT=PROFILE(species*sex)
  /CRITERIA=ALPHA(0.05)
  /DESIGN=species sex species*sex.

GRAPH
  /SCATTERPLOT(BIVAR)=flipper_length_mm WITH body_mass_g BY species
  /TITLE='Longer flippers, heavier birds'.
