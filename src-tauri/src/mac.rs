//! What only a Mac has: the menu bar, files that arrive while the app runs, and the three buttons in the corner.
use crate::{new_or_empty, open};
use objc2::{class, ffi::class_addMethod, msg_send, runtime::{AnyObject, Bool, Imp, Sel}, sel};
use objc2_app_kit::{NSAnimatablePropertyContainer, NSWindow, NSWindowButton};
use objc2_foundation::{NSData, NSString, NSURL, NSURLBookmarkCreationOptions, NSURLBookmarkResolutionOptions};
use std::{fs, hash::{DefaultHasher, Hash, Hasher}, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, Ordering}, Mutex, OnceLock}, thread, time::Duration};
use tauri::{AppHandle, Emitter, EventTarget, Manager, RunEvent, Wry, WebviewWindow, menu::{AboutMetadata, Menu, MenuEvent, MenuItem, PredefinedMenuItem as Item, Submenu}};
use tauri_plugin_dialog::DialogExt;

pub fn menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let about = AboutMetadata { name: Some("Muestro".into()), version: Some(app.package_info().version.to_string()), ..Default::default() };
    let own = |id: &str, text: &str, key: &str| MenuItem::with_id(app, id, text, true, Some(key));
    let line = || Item::separator(app);
    let first = Submenu::with_items(app, "Muestro", true, &[&Item::about(app, Some("About Muestro"), Some(about))?])?;
    if !boxed() { first.append(&MenuItem::with_id(app, "update", "Check for Updates…", true, None::<&str>)?)?; }
    first.append_items(&[&line()?, &Item::hide(app, None)?, &Item::hide_others(app, None)?, &line()?, &own("quit", "Quit Muestro", "Cmd+Q")?])?;
    Menu::with_items(app, &[
        &first,
        &Submenu::with_items(app, "File", true, &[&own("open", "Open…", "Cmd+O")?, &line()?, &own("close", "Close", "Cmd+W")?, &own("s", "Save", "Cmd+S")?])?,
        &Submenu::with_items(app, "Edit", true, &[&own("z", "Undo", "Cmd+Z")?, &own("Z", "Redo", "Cmd+Shift+Z")?, &line()?, &Item::cut(app, None)?, &Item::copy(app, None)?, &Item::paste(app, None)?, &Item::select_all(app, None)?])?,
        &Submenu::with_items(app, "View", true, &[&own("0", "Fit", "Cmd+0")?, &own("1", "Actual Size", "Cmd+1")?, &own("=", "Zoom In", "Cmd+=")?, &own("-", "Zoom Out", "Cmd+-")?])?,
    ])
}

pub fn on_menu(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    if id == "quit" { crate::leave_all(app); }
    else if id == "update" { crate::ask_update(app); }
    else if id == "open" {
        let to = app.clone();
        app.dialog().file().pick_files(move |files| { let files: Vec<_> = files.into_iter().flatten().filter_map(|f| f.into_path().ok()).collect(); thread::spawn(move || open(&to, files, None)); });
    } else if id == "close" {
        // the system's own Close asks the red button, which counts as switched off while it is faded out
        if let Some(w) = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)) { let _ = w.close(); }
    } else if let Some(w) = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)) {
        let _ = app.emit_to(EventTarget::webview_window(w.label()), "key", id);
    }
}

/// Quit in the Dock, a log out and a shut down ask the app's delegate instead of the menu, and one that has no answer is taken as a yes.
fn answer_quit(app: &AppHandle) {
    static APP: OnceLock<AppHandle> = OnceLock::new();
    extern "C-unwind" fn may(_: *mut AnyObject, _: Sel, _: *mut AnyObject) -> usize {
        let Some(app) = APP.get().filter(|a| a.state::<crate::Desk>().changed()) else { return 1 };
        thread::spawn(move || crate::leave_all(app)); 0   // not now: the windows with changes ask first, and the last answer quits
    }
    if APP.set(app.clone()).is_err() { return; }
    // SAFETY: this runs once on the main thread, and `may` has the arguments and the answer that AppKit expects of applicationShouldTerminate:.
    unsafe {
        let it: *mut AnyObject = msg_send![class!(NSApplication), sharedApplication]; let who: *mut AnyObject = msg_send![it, delegate]; let Some(kind) = who.as_ref().map(|w| w.class()) else { return };
        class_addMethod(std::ptr::from_ref(kind).cast_mut(), sel!(applicationShouldTerminate:), std::mem::transmute::<extern "C-unwind" fn(*mut AnyObject, Sel, *mut AnyObject) -> usize, Imp>(may), c"Q@:@".as_ptr());
    }
}

pub fn on_run(app: &AppHandle, event: RunEvent) {
    match event {
        RunEvent::Ready => answer_quit(app),
        RunEvent::Opened { urls } => { let (app, files) = (app.clone(), urls.iter().filter_map(|u| u.to_file_path().ok()).collect()); thread::spawn(move || open(&app, files, None)); }
        RunEvent::Reopen { has_visible_windows: false, .. } => { let app = app.clone(); thread::spawn(move || new_or_empty(&app)); }
        // closing the last window leaves the app in the Dock, as other document apps do
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        _ => {}
    }
}

/* The app from the App Store lives in Apple's sandbox: it may only read what a person picked. What lies beside a file needs a yes for the folder, once. */

pub fn boxed() -> bool { std::env::var_os("APP_SANDBOX_CONTAINER_ID").is_some() }
fn kept(app: &AppHandle) -> Option<PathBuf> { app.path().app_data_dir().ok().map(|d| d.join("folders")) }

/// Folders that were allowed before stay allowed.
pub fn remember(app: &AppHandle) {
    if !boxed() { return; }
    for e in kept(app).and_then(|d| fs::read_dir(d).ok()).into_iter().flatten().flatten() {
        let Ok(b) = fs::read(e.path()) else { continue }; let mut stale = Bool::NO;
        // SAFETY: plain Foundation calls on values that live here. The access is meant to last as long as the app runs, so it is never given back.
        let there = unsafe { NSURL::URLByResolvingBookmarkData_options_relativeToURL_bookmarkDataIsStale_error(&NSData::with_bytes(&b), NSURLBookmarkResolutionOptions::WithSecurityScope, None, &mut stale) }.is_ok_and(|u| unsafe { u.startAccessingSecurityScopedResource() });
        if !there || stale.as_bool() { let _ = fs::remove_file(e.path()); }
    }
}

/// Asks for the folder of a file, unless it can be read already or the answer was no. One question at a time.
pub fn room(window: &WebviewWindow, folder: &Path, why: &str) -> bool {
    static NO: Mutex<Vec<PathBuf>> = Mutex::new(vec![]);
    if !boxed() { return true; }
    let mut no = NO.lock().unwrap(); if fs::read_dir(folder).is_ok() { return true; } if no.iter().any(|f| f == folder) { return false; }
    let picked = window.dialog().file().set_title(why).set_directory(folder).set_parent(window).blocking_pick_folder().and_then(|f| f.into_path().ok());
    if fs::read_dir(folder).is_err() { no.push(folder.to_owned()); return false; }
    if let (Some(p), Some(d)) = (picked, kept(window.app_handle())) {
        let url = NSURL::fileURLWithPath(&NSString::from_str(&p.to_string_lossy())); let mut h = DefaultHasher::new(); p.hash(&mut h);
        if let Ok(b) = url.bookmarkDataWithOptions_includingResourceValuesForKeys_relativeToURL_error(NSURLBookmarkCreationOptions::WithSecurityScope, None, None) { let _ = fs::create_dir_all(&d); let _ = fs::write(d.join(format!("{:x}", h.finish())), b.to_vec()); }
    }
    true
}

static WATCHING: AtomicBool = AtomicBool::new(false);

/// Shows the buttons, then hides them again when the pointer has gone. The page cannot see the pointer once it is over the buttons, so the app keeps watch itself.
pub fn lights(window: WebviewWindow) {
    fade(&window, true);
    if WATCHING.swap(true, Ordering::AcqRel) { return; }
    thread::spawn(move || {
        while near(&window) { thread::sleep(Duration::from_millis(350)); }
        WATCHING.store(false, Ordering::Release);
        if !window.is_fullscreen().unwrap_or(true) { fade(&window, false); }
    });
}

fn near(window: &WebviewWindow) -> bool {
    let (Ok(c), Ok(p), Ok(s), Ok(k)) = (window.cursor_position(), window.outer_position(), window.outer_size(), window.scale_factor()) else { return false };
    let (x, y) = (c.x - f64::from(p.x), c.y - f64::from(p.y));
    x > -8. * k && y > -8. * k && x < f64::from(s.width) + 8. * k && y < 56. * k
}

pub fn fade(window: &WebviewWindow, on: bool) {
    let w = window.clone();
    let _ = window.run_on_main_thread(move || {
        let Ok(p) = w.ns_window() else { return };
        // SAFETY: the pointer belongs to this live window, and AppKit is only touched on the main thread.
        let ns = unsafe { &*p.cast::<NSWindow>() };
        for kind in [NSWindowButton::CloseButton, NSWindowButton::MiniaturizeButton, NSWindowButton::ZoomButton] {
            // never quite 0: the system counts a button nobody can see as switched off, and Cmd+M and screen readers press it
            if let Some(b) = ns.standardWindowButton(kind) { b.animator().setAlphaValue(if on { 1. } else { 0.01 }); }
        }
    });
}
