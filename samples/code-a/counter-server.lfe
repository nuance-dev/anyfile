;; A counter that lives in its own process
(defmodule counter-server
  (behaviour gen_server)
  (export (start_link 0) (hit 0) (count 0))
  (export (init 1) (handle_call 3) (handle_cast 2)))

(defun server-name () 'counter-server)

(defun start_link ()
  (gen_server:start_link `#(local ,(server-name)) (MODULE) '() '()))

(defun hit ()   (gen_server:cast (server-name) 'hit))
(defun count () (gen_server:call (server-name) 'count))

(defun init (_args) `#(ok #M(hits 0)))

(defun handle_cast
  (('hit state)
   `#(noreply ,(maps:update_with 'hits (lambda (n) (+ n 1)) state))))

(defun handle_call
  (('count _from state)
   `#(reply ,(maps:get 'hits state) ,state))
  ((message _from state)
   (io:format "What is ~p?~n" (list message))
   `#(reply #(error unknown) ,state)))
