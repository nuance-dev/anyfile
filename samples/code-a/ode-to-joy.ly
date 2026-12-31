\version "2.24.0"

\header {
  title = "Ode to Joy"
  composer = "Ludwig van Beethoven"
  tagline = ##f
}

melody = \relative c'' {
  \key d \major
  \time 4/4
  \tempo "Allegro assai" 4 = 80
  fis4\p fis g a | a g fis e | d d e fis | fis4. e8 e2 |
  fis4 fis g a | a g fis e | d d e fis | e4. d8 d2 \bar "|."
}

words = \lyricmode {
  Freu -- de, schö -- ner Göt -- ter -- fun -- ken,
  Toch -- ter aus E -- ly -- si -- um,
}

bass = \relative c {
  \clef bass
  \key d \major
  d2 a' | d, a' | b fis | a a, |
  d2 a' | d, a' | b fis | a4 a, d2 |
}

\score {
  <<
    \new Staff { \new Voice = "tune" \melody }
    \new Lyrics \lyricsto "tune" \words
    \new Staff \bass
  >>
  \layout { }
  \midi { }
}
