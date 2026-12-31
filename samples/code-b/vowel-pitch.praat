# Writes the mean pitch and formants of every vowel to a table
form Measure vowels
    sentence Sound_file recording.wav
    sentence Grid_file recording.TextGrid
    positive Tier 1
endform

sound = Read from file: sound_file$
grid = Read from file: grid_file$
selectObject: sound
pitch = To Pitch: 0, 75, 500
selectObject: sound
formant = To Formant (burg): 0, 5, 5500, 0.025, 50

writeInfoLine: "vowel", tab$, "f0", tab$, "F1", tab$, "F2"
selectObject: grid
n = Get number of intervals: tier
for i to n
    selectObject: grid
    label$ = Get label of interval: tier, i
    if index_regex (label$, "^[aeiou]$")
        t1 = Get start time of interval: tier, i
        t2 = Get end time of interval: tier, i
        mid = (t1 + t2) / 2
        selectObject: pitch
        f0 = Get mean: t1, t2, "Hertz"
        selectObject: formant
        f1 = Get value at time: 1, mid, "hertz", "Linear"
        f2 = Get value at time: 2, mid, "hertz", "Linear"
        appendInfoLine: label$, tab$, fixed$ (f0, 1), tab$, fixed$ (f1, 0), tab$, fixed$ (f2, 0)
    endif
endfor
