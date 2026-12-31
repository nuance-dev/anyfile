" Shows the headings of a Markdown file in a side window
if exists('g:loaded_toc') | finish | endif
let g:loaded_toc = 1
let g:toc_width = get(g:, 'toc_width', 32)

function! s:Headings() abort
  let items = []
  let fenced = 0
  for lnum in range(1, line('$'))
    let text = getline(lnum)
    if text =~# '^```' | let fenced = !fenced | endif
    if !fenced && text =~# '^#\+\s'
      let depth = len(matchstr(text, '^#\+')) - 1
      call add(items, {'bufnr': bufnr('%'), 'lnum': lnum,
            \ 'text': repeat('  ', depth) . substitute(text, '^#\+\s*', '', '')})
    endif
  endfor
  return items
endfunction

function! s:Open() abort
  call setloclist(0, s:Headings(), 'r')
  execute 'vertical topleft lopen' g:toc_width
  setlocal nonumber winfixwidth
  syntax match TocBar /^.\{-}|.\{-}|\s/ conceal
endfunction

command! Toc call <SID>Open()
augroup toc
  autocmd!
  autocmd FileType markdown nnoremap <buffer> <leader>t :Toc<CR>
augroup END
