//! What only Windows has: it asks every window before signing out or shutting down, and takes silence as a yes.
use crate::{leave_all, Desk};
use std::{sync::OnceLock, thread};
use tauri::{AppHandle, Manager, WebviewWindow};
use windows_sys::{core::w, Win32::{Foundation::{HWND, LPARAM, LRESULT, WPARAM}, System::Shutdown::{ShutdownBlockReasonCreate, ShutdownBlockReasonDestroy}, UI::{Shell::{DefSubclassProc, SetWindowSubclass}, WindowsAndMessaging::{WM_ENDSESSION, WM_QUERYENDSESSION}}}};

static APP: OnceLock<AppHandle> = OnceLock::new();

/// From now on a window with unsaved changes keeps Windows from signing out, says why, and asks.
pub fn watch(window: &WebviewWindow) {
    let _ = APP.set(window.app_handle().clone()); let w = window.clone();
    let _ = window.run_on_main_thread(move || if let Ok(h) = w.hwnd() {
        // SAFETY: a live window of this thread, and a function that lasts as long as the app.
        unsafe { SetWindowSubclass(h.0.cast(), Some(hear), 1, 0); }
    });
}

unsafe extern "system" fn hear(window: HWND, message: u32, w: WPARAM, l: LPARAM, _: usize, _: usize) -> LRESULT {
    if message == WM_QUERYENDSESSION && let Some(app) = APP.get() && app.state::<Desk>().changed() {
        // SAFETY: the window is the one Windows is talking to right now.
        unsafe { ShutdownBlockReasonCreate(window, w!("Some changes are not saved yet.")); }
        let app = app.clone(); thread::spawn(move || leave_all(&app));
        return 0;
    }
    if message == WM_ENDSESSION && w == 0 { unsafe { ShutdownBlockReasonDestroy(window); } return 0; }
    // SAFETY: everything else goes where it was going.
    unsafe { DefSubclassProc(window, message, w, l) }
}
