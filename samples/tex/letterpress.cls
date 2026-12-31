% A class for one-page letters. Made for the test.
\NeedsTeXFormat{LaTeX2e}
\ProvidesClass{letterpress}[2026/03/04 v0.9 One-page letters]
\DeclareOption*{\PassOptionsToClass{\CurrentOption}{article}}
\ProcessOptions\relax
\LoadClass[11pt]{article}
\RequirePackage[margin=32mm]{geometry}
\newcommand{\sender}[1]{\def\lp@sender{#1}}
\newcommand{\receiver}[1]{\def\lp@receiver{#1}}
\newenvironment{letterbody}[1]{%
  \noindent\begin{flushright}\lp@sender\end{flushright}
  \noindent\lp@receiver\par\vspace{2\baselineskip}
  \noindent #1,\par\medskip}{\par\bigskip\noindent Yours,\par\lp@sender}
\pagestyle{empty}
\endinput
