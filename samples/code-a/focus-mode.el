;;; focus-mode.el --- Hide everything but the text  -*- lexical-binding: t; -*-

;; Version: 0.1
;; Package-Requires: ((emacs "27.1"))

;;; Code:

(defgroup focus nil
  "Write without looking at buttons."
  :group 'convenience)

(defcustom focus-width 72
  "Columns of text in the middle of the window."
  :type 'integer)

(defvar-local focus--saved nil)

(defun focus--centre ()
  "Give the window margins so that the text is `focus-width' wide."
  (let ((margin (max 0 (/ (- (window-total-width) focus-width) 2))))
    (set-window-margins nil margin margin)))

;;;###autoload
(define-minor-mode focus-mode
  "Toggle a quiet page."
  :lighter " Focus"
  (if focus-mode
      (progn
        (setq focus--saved mode-line-format
              mode-line-format nil)
        (add-hook 'window-configuration-change-hook #'focus--centre nil t)
        (focus--centre))
    (setq mode-line-format focus--saved)
    (remove-hook 'window-configuration-change-hook #'focus--centre t)
    (set-window-margins nil 0 0)))

(provide 'focus-mode)
;;; focus-mode.el ends here
