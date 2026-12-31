//! The window around the page: one per file, shaped like what is in it.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod disk;
#[cfg(target_os = "macos")]
mod mac;
mod update;
#[cfg(windows)]
mod windows;

use disk::{Given, No};
use std::{collections::HashMap, path::{Path, PathBuf}, sync::{atomic::{AtomicBool, Ordering}, Mutex}, thread, time::{Duration, Instant, SystemTime}};
use tauri::{http, AppHandle, DragDropEvent, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, PhysicalSize, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent, ipc::{InvokeBody, Request, Response}, webview::{Color, NewWindowResponse}, window::Monitor};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind, MessageDialogResult};

const LEAST: (f64, f64) = (420., 320.);
/// Where the app's own page lives.
const HOME: &str = if cfg!(dev) { "http://localhost:5199" } else if cfg!(windows) { "http://tauri.localhost" } else { "tauri://localhost" };
/// What somebody else's page may do, and what it may not without the person's word: anything that needs the internet.
const BOX: &str = "sandbox allow-scripts allow-forms allow-pointer-lock";
const OFFLINE: &str = "default-src data: blob: 'unsafe-inline' 'unsafe-eval'; form-action 'none'; frame-src 'none'; object-src 'none'";

struct Pane {
    given: Given,
    /// A file is here or on its way.
    taken: bool,
    /// A file has been read, so there is something on screen.
    full: bool,
    /// The page has asked for its first file; from then on it hears about new ones by event.
    asked: bool,
    waiting: Option<String>,
    shown: bool,
    /// The person set the size, so it is theirs.
    sized: bool,
    /// Size changes until this moment, or to this size, are the app's own.
    ours: Instant,
    want: (f64, f64),
    /// The middle of the window where the app last put it.
    mid: Option<(f64, f64)>,
    size: Option<PhysicalSize<u32>>,
    /// How each file looked when it was read.
    seen: HashMap<String, (u64, SystemTime)>,
    /// There are changes that nobody has saved.
    dirty: bool,
    /// The window was asked to close and the page is asking the person, since this moment; `busy` counts the questions on screen and the files being written.
    leaving: Option<Instant>,
    busy: u32,
}

#[derive(Default)]
pub(crate) struct Desk { panes: Mutex<HashMap<String, Pane>>, made: Mutex<u32>, quitting: AtomicBool }

impl Desk {
    /// Does any window hold changes that are not on the disk?
    pub(crate) fn unsaved(&self) -> bool { self.panes.lock().unwrap().values().any(|p| p.dirty) }
    /// A name for a new window, written down while the list is still held, so that two starts at once cannot both make the first one.
    fn name(&self, panes: &mut HashMap<String, Pane>) -> String {
        let n = { let mut made = self.made.lock().unwrap(); *made += 1; *made }; let label = format!("w{n}");
        panes.insert(label.clone(), Pane { given: Given::default(), taken: false, full: false, asked: false, waiting: None, shown: false, sized: false, ours: Instant::now() + Duration::from_secs(2), want: (0., 0.), mid: None, size: None, seen: HashMap::new(), dirty: false, leaving: None, busy: 0 });
        label
    }
    /// An empty window or a new name, spoken for while the list is still held: a second file that arrives a moment later must not take the same one.
    fn claim(&self, panes: &mut HashMap<String, Pane>) -> (String, bool) {
        let free = panes.iter().find(|(_, p)| !p.taken).map(|(l, _)| l.clone()); let new = free.is_none(); let label = free.unwrap_or_else(|| self.name(panes));
        if let Some(p) = panes.get_mut(&label) { p.taken = true; } (label, new)
    }
    fn with<T>(&self, label: &str, f: impl FnOnce(&mut Pane) -> T) -> Option<T> { self.panes.lock().unwrap().get_mut(label).map(f) }
    fn ours(&self, label: &str) { self.with(label, |p| p.ours = Instant::now() + Duration::from_millis(700)); }
}

/// A link that may leave the app, for the browser or the mail program. Some mail programs attach any file that a letter's address names, so only the harmless parts of one go along.
fn outside(mut u: tauri::Url) -> Option<String> {
    match u.scheme() {
        "http" | "https" | "tel" => {}
        "mailto" => { let rest = u.query().unwrap_or_default().split('&').filter(|p| matches!(p.split('=').next().unwrap_or_default().to_ascii_lowercase().as_str(), "to" | "cc" | "bcc" | "subject" | "body")).collect::<Vec<_>>().join("&"); u.set_query((!rest.is_empty()).then_some(&rest)); }
        _ => return None,
    }
    Some(u.into())
}

/* What the page may ask. Each window reads only what it was given itself. */

#[tauri::command(async)]
fn read(window: WebviewWindow, desk: State<Desk>, path: String) -> Result<Response, String> {
    let got = desk.with(window.label(), |p| p.given.file(&path)).unwrap_or(Err(No::Unknown)).and_then(|f| disk::read(&f));
    // when the first file fails the window is empty again
    desk.with(window.label(), |p| { p.full |= got.is_ok(); p.taken = p.full; if let Some(m) = p.given.file(&path).ok().and_then(|f| disk::mark(&f)) { p.seen.insert(path.clone(), m); } });
    got.map(Response::new).map_err(|e| {
        let name = Path::new(&path).file_name().unwrap_or_default().to_string_lossy();
        let why = match e { No::TooLarge => format!("“{name}” is too large to open. The limit is 2 GB."), _ => format!("“{name}” could not be read.") };
        if e != No::Unknown { show(&window); window.dialog().message(&why).title("Muestro").kind(MessageDialogKind::Warning).parent(&window).show(|_| {}); }
        why
    })
}

/// How big a file is. One that is too big to hold is then read through `piece`.
#[tauri::command(async)]
fn weigh(window: WebviewWindow, desk: State<Desk>, path: String) -> Result<u64, String> {
    desk.with(window.label(), |p| p.given.file(&path)).unwrap_or(Err(No::Unknown)).and_then(|f| disk::size(&f)).map_err(|_| "This file could not be read.".into())
}

/// piece://localhost/?path=…&at=…&n=… is part of a file, for the window that was given it. The page's workers wait for the answer, which they cannot do with a command.
fn piece(app: &AppHandle, label: &str, address: &str) -> http::Response<Vec<u8>> {
    let ask: HashMap<String, String> = tauri::Url::parse(address).map(|u| u.query_pairs().into_owned().collect()).unwrap_or_default();
    let number = |k: &str| ask.get(k).and_then(|v| v.parse::<u64>().ok());
    let got = match (ask.get("path"), number("at"), number("n")) {
        (Some(path), Some(at), Some(n)) => app.state::<Desk>().with(label, |p| p.given.file(path)).unwrap_or(Err(No::Unknown)).and_then(|f| disk::piece(&f, at, n)),
        _ => Err(No::Unknown),
    };
    if got.is_ok() { app.state::<Desk>().with(label, |p| { p.full = true; p.taken = true; if number("at") == Some(0) && let Some(path) = ask.get("path") && let Some(m) = p.given.file(path).ok().and_then(|f| disk::mark(&f)) { p.seen.insert(path.clone(), m); } }); }
    // the app's own page has another address than the piece, and only that page may read the answer: not somebody else's page in a frame of this window
    http::Response::builder().status(if got.is_ok() { 200 } else { 404 }).header("access-control-allow-origin", HOME).header("content-type", "application/octet-stream").header("cache-control", "no-store").body(got.unwrap_or_default()).unwrap()
}

#[tauri::command(async)]
fn sibling(window: WebviewWindow, desk: State<Desk>, path: String, name: String) -> Result<Response, ()> {
    let file = desk.with(window.label(), |p| p.given.file(&path).map(|_| p.given.beside(&path, &name))).ok_or(())?.map_err(|_| ())?.map_err(|_| ())?;
    // it is there, but the App Store's app has not been allowed to look beside the file yet
    #[cfg(target_os = "macos")]
    if mac::boxed() && std::fs::File::open(&file).is_err() { if let Some(f) = Path::new(&path).parent() { mac::room(&window, f, &format!("“{}” has parts in this folder. Press Open to let Muestro read them.", called(Path::new(&path)))); } }
    disk::read(&file).map(Response::new).map_err(|_| ())
}

#[tauri::command(async)]
fn step(window: WebviewWindow, desk: State<Desk>, path: String, by: i64) -> Option<String> {
    #[cfg(target_os = "macos")]
    if let Some(f) = desk.with(window.label(), |p| p.given.file(&path).ok())?.as_deref().and_then(Path::parent) { mac::room(&window, f, "Press Open to let Muestro read the other files in this folder."); }
    desk.with(window.label(), |p| p.given.step(&path, by))?
}

#[tauri::command(async)]
fn title(window: WebviewWindow, title: String) { let _ = window.set_title(if title.is_empty() { "Muestro" } else { &title }); }

#[tauri::command(async)]
fn shape(window: WebviewWindow, desk: State<Desk>, w: f64, h: f64) {
    let theirs = desk.with(window.label(), |p| p.sized).unwrap_or(true) || window.is_maximized().unwrap_or(false) || window.is_fullscreen().unwrap_or(false);
    if !theirs && w.is_finite() && h.is_finite() && w >= 1. && h >= 1. { let _ = take_shape(&window, &desk, w, h); }
    show(&window);
}

/// The person picks; an empty window takes the first file, the others get windows of their own.
#[tauri::command(async)]
fn pick(window: WebviewWindow, desk: State<Desk>) -> Option<String> {
    let mut files = window.dialog().file().set_parent(&window).blocking_pick_files()?.into_iter().filter_map(|f| f.into_path().ok()).collect::<Vec<_>>();
    let here = desk.with(window.label(), |p| { if p.taken { return None; } while !files.is_empty() { if let Some(t) = p.given.give(&files.remove(0)) { p.taken = true; return Some(t); } } None })?;
    if !files.is_empty() { open(window.app_handle(), files, None); }
    here
}

#[tauri::command(async)]
fn first(window: WebviewWindow, desk: State<Desk>) -> Option<String> {
    let path = desk.with(window.label(), |p| { p.asked = true; p.waiting.take() })?;
    if path.is_none() { let _ = take_shape(&window, &desk, 860., 620.); show(&window); }
    path
}

/// Something is on screen, or there is nothing to wait for.
#[tauri::command(async)]
fn ready(window: WebviewWindow) { show(&window); }

/// The three buttons of a Mac window appear when the pointer comes near.
#[tauri::command(async)]
fn lights(window: WebviewWindow) {
    #[cfg(target_os = "macos")]
    mac::lights(window);
    #[cfg(not(target_os = "macos"))]
    let _ = window;
}

/// The page sends the whole file as it should be, and in a header which one it is.
fn sent<'a>(request: &'a Request<'_>) -> Result<(String, &'a [u8]), String> {
    let path = request.headers().get("path").and_then(|h| h.to_str().ok()).map(|h| percent_encoding::percent_decode_str(h).decode_utf8_lossy().into_owned()).ok_or("no path")?;
    match request.body() { InvokeBody::Raw(b) => Ok((path, b)), _ => Err("This could not be saved.".into()) }
}
fn unwritten(name: &str, e: &std::io::Error) -> String {
    match e.kind() { std::io::ErrorKind::PermissionDenied | std::io::ErrorKind::ReadOnlyFilesystem => format!("“{name}” is read-only."), std::io::ErrorKind::StorageFull => "The disk is full.".into(), _ => format!("“{name}” could not be saved.") }
}
fn put(to: &Path, data: &[u8]) -> Result<(), String> {
    disk::write(to, data).map_err(|(e, copy)| match copy { Some(c) => format!("{} Your version is beside it as “{}”.", unwritten(&called(to), &e), called(&c)), None => unwritten(&called(to), &e) })
}
fn called(path: &Path) -> String { path.file_name().unwrap_or_default().to_string_lossy().into_owned() }

/// While this lives, a window with changes does not close by force. The page gets its time to answer afterwards.
struct Busy(WebviewWindow);
const PATIENCE: Duration = Duration::from_secs(5);
impl Busy { fn new(w: &WebviewWindow) -> Self { w.state::<Desk>().with(w.label(), |p| p.busy += 1); Busy(w.clone()) } }
impl Drop for Busy { fn drop(&mut self) { self.0.state::<Desk>().with(self.0.label(), |p| { p.busy -= 1; if p.leaving.is_some() { p.leaving = Some(Instant::now()); } }); } }

/// Saves an opened file. None: it had changed on the disk in the meantime, and the person kept that.
#[tauri::command(async)]
fn write(window: WebviewWindow, desk: State<Desk>, request: Request<'_>) -> Result<Option<String>, String> {
    let _busy = Busy::new(&window); let (path, data) = sent(&request)?;
    let (file, seen) = desk.with(window.label(), |p| p.given.file(&path).map(|f| (f, p.seen.get(&path).copied()))).unwrap_or(Err(No::Unknown)).map_err(|_| "This could not be saved.")?;
    let name = called(&file); let now = disk::mark(&file);
    if now.is_some() && now != seen && !window.dialog().message(format!("Another app has changed “{name}” since it was opened. Save over it?")).title("Muestro").kind(MessageDialogKind::Warning).buttons(MessageDialogButtons::OkCancelCustom("Save".into(), "Cancel".into())).parent(&window).blocking_show() { return Ok(None); }
    put(&file, data)?;
    desk.with(window.label(), |p| if let Some(m) = disk::mark(&file) { p.seen.insert(path.clone(), m); }); Ok(Some(path))
}

/// Saves something that has no place on the disk yet, such as a file out of an archive.
#[tauri::command(async)]
fn keep(window: WebviewWindow, desk: State<Desk>, request: Request<'_>) -> Result<Option<String>, String> {
    let _busy = Busy::new(&window); let (name, data) = sent(&request)?; let Some(to) = window.dialog().file().set_file_name(called(Path::new(&name))).set_parent(&window).blocking_save_file().and_then(|f| f.into_path().ok()) else { return Ok(None) };
    put(&to, data)?;
    // what comes out of a download is as foreign as the download
    if let Some(words) = desk.with(window.label(), |p| p.given.foreign()).flatten() { disk::tag::write(&to, &words); }
    Ok(desk.with(window.label(), |p| { let t = p.given.give(&to)?; if let Some(m) = disk::mark(&to) { p.seen.insert(t.clone(), m); } Some(t) }).flatten())
}

#[tauri::command(async)]
fn dirty(window: WebviewWindow, desk: State<Desk>, on: bool) { desk.with(window.label(), |p| p.dirty = on); }

/// Save, throw away, or stay: before a changed file goes.
#[tauri::command(async)]
fn ask(window: WebviewWindow, name: String) -> &'static str {
    let _busy = Busy::new(&window); let _ = window.set_focus();
    let (yes, no, stay) = ("Save", "Don’t Save", "Cancel");
    let got = window.dialog().message("Your changes will be lost if you don’t save them.").title(format!("Save the changes to “{name}”?")).kind(MessageDialogKind::Info).buttons(MessageDialogButtons::YesNoCancelCustom(yes.into(), no.into(), stay.into())).parent(&window).blocking_show_with_result();
    match got { MessageDialogResult::Yes => "save", MessageDialogResult::No => "drop", MessageDialogResult::Custom(s) if s == yes => "save", MessageDialogResult::Custom(s) if s == no => "drop", _ => "stay" }
}

/// The answer to "leave": the window may close, or it stays.
#[tauri::command(async)]
fn left(window: WebviewWindow, desk: State<Desk>, go: bool) {
    desk.with(window.label(), |p| { p.leaving = None; if go { p.dirty = false; } });
    if go { let _ = window.close(); if desk.quitting.load(Ordering::Acquire) { let app = window.app_handle().clone(); let label = window.label().to_owned(); thread::spawn(move || { for _ in 0..40 { if app.get_webview_window(&label).is_none() { break; } thread::sleep(Duration::from_millis(50)); } leave_all(&app); }); } } else { desk.quitting.store(false, Ordering::Release); }
}
impl Desk {
    /// Something somewhere is not saved yet.
    #[allow(dead_code)]
    pub(crate) fn changed(&self) -> bool { self.panes.lock().unwrap().values().any(|p| p.dirty) }
}
/// Quits, after every window with changes has been asked about, one at a time.
pub(crate) fn leave_all(app: &AppHandle) {
    let desk = app.state::<Desk>(); let next = desk.panes.lock().unwrap().iter().find(|(_, p)| p.dirty).map(|(l, _)| l.clone());
    match next.and_then(|l| app.get_webview_window(&l)) { Some(w) => { desk.quitting.store(true, Ordering::Release); let _ = w.unminimize(); let _ = w.set_focus(); let _ = w.close(); } None => app.exit(0) }
}

#[tauri::command(async)]
fn close(window: WebviewWindow) { let _ = window.close(); }

#[tauri::command(async)]
fn quit(app: AppHandle) { leave_all(&app); }

/* Windows */

/// Shapes the window like its content: natural size, but never more than four fifths of the screen. Its middle stays where it was.
fn take_shape(window: &WebviewWindow, desk: &Desk, w: f64, h: f64) -> tauri::Result<()> {
    let Some(screen) = window.current_monitor()?.or(window.primary_monitor()?) else { return Ok(()) };
    let (x, y, aw, ah) = area(&screen);
    let (w, h) = fit(w, h, aw * 0.8, ah * 0.8);
    let scale = window.scale_factor()?;
    let (old, at) = (window.outer_size()?.to_logical::<f64>(scale), window.outer_position()?.to_logical::<f64>(scale));
    let inner = window.inner_size()?.to_logical::<f64>(scale);
    let (fw, fh) = (w + (old.width - inner.width).max(0.), h + (old.height - inner.height).max(0.));
    let (shown, just, mid) = desk.with(window.label(), |p| { p.want = (w * scale, h * scale); (p.shown, Instant::now() < p.ours, p.mid) }).unwrap_or((true, false, None));
    // a window nobody has seen has no place yet, and one that the app has only just placed may not know its place yet
    let (cx, cy) = if let (true, true, Some(m)) = (shown, just, mid) { m } else if shown && !just { (at.x + old.width / 2., at.y + old.height / 2.) } else { let d = nudge(window.label()); (x + aw / 2. + d, y + ah / 2. + d) };
    desk.ours(window.label());
    window.set_size(LogicalSize::new(w, h))?;
    let (px, py) = (within(cx - fw / 2., x, aw - fw), within(cy - fh / 2., y, ah - fh));
    desk.with(window.label(), |p| p.mid = Some((px + fw / 2., py + fh / 2.)));
    window.set_position(LogicalPosition::new(px, py))
}
/// Each new window sits a little lower and to the right of the one before.
fn nudge(label: &str) -> f64 { label[1..].parse::<u32>().map_or(0., |n| f64::from((n - 1) % 8) * 26.) }
fn within(v: f64, from: f64, room: f64) -> f64 { v.min(from + room).max(from).round() }
fn area(m: &Monitor) -> (f64, f64, f64, f64) { let (a, k) = (m.work_area(), m.scale_factor()); let (p, s) = (a.position.to_logical::<f64>(k), a.size.to_logical::<f64>(k)); (p.x, p.y, s.width, s.height) }
fn fit(w: f64, h: f64, most_w: f64, most_h: f64) -> (f64, f64) { let k = (most_w / w).min(most_h / h).min(1.); ((w * k).round().max(LEAST.0), (h * k).round().max(LEAST.1)) }

/// Windows are made unseen and appear once their content has its shape, so nothing jumps.
fn show(window: &WebviewWindow) {
    let desk = window.state::<Desk>();
    if desk.with(window.label(), |p| std::mem::replace(&mut p.shown, true)) != Some(false) { return; }
    desk.ours(window.label());
    let _ = window.show();
    let _ = window.set_focus();
}

/// Hands files to windows. `into` names the window they were dropped on; without it an empty window is used before a new one is made. Never call this on the main thread once the app runs: on Windows, making a window there can lock up.
fn open(app: &AppHandle, files: Vec<PathBuf>, mut into: Option<String>) {
    let desk = app.state::<Desk>();
    for file in files {
        let mut claimed = false; let label = into.take().or_else(|| {
            let mut panes = desk.panes.lock().unwrap();
            let (l, new) = desk.claim(&mut panes); drop(panes); claimed = true;
            if new { build(app, l).ok() } else { Some(l) }
        });
        let Some(label) = label else { continue };
        let Some(tell) = desk.with(&label, |p| { let Some(t) = p.given.give(&file) else { if claimed { p.taken = false; } return None; }; p.taken = true; if p.asked { Some(Some(t)) } else { p.waiting = Some(t); Some(None) } }) else { continue };
        let Some(window) = app.get_webview_window(&label) else { continue };
        match tell {
            Some(Some(path)) => { let _ = window.unminimize(); let _ = window.set_focus(); let _ = app.emit_to(EventTarget::webview_window(&label), "open", path); }
            Some(None) => {}
            None => show(&window),
        }
    }
}

fn make(app: &AppHandle) -> tauri::Result<String> { let desk = app.state::<Desk>(); let label = desk.name(&mut desk.panes.lock().unwrap()); build(app, label) }

/// The window for a name that `Desk::name` has given out.
fn build(app: &AppHandle, label: String) -> tauri::Result<String> {
    let desk = app.state::<Desk>();
    let b = WebviewWindowBuilder::new(app, &label, WebviewUrl::default()).title("Muestro").inner_size(860., 620.).min_inner_size(LEAST.0, LEAST.1).center().visible(false)
        .on_navigation(|u| matches!(u.scheme(), "tauri" | "page" | "about") || u.host_str() == Some("page.localhost") || u.host_str() == Some("tauri.localhost") || (cfg!(debug_assertions) && u.host_str() == Some("localhost")))
        .on_new_window(|u, _| { if let Some(u) = outside(u) { let _ = open::that_detached(u); } NewWindowResponse::Deny })
        .on_download(|_, _| false);
    #[cfg(target_os = "macos")]
    let b = b.title_bar_style(tauri::TitleBarStyle::Overlay).hidden_title(true).accept_first_mouse(true);
    let window = match b.build() { Ok(w) => w, Err(e) => { desk.panes.lock().unwrap().remove(&label); return Err(e); } };
    #[cfg(windows)]
    windows::watch(&window);
    let _ = window.set_background_color(Some(if matches!(window.theme(), Ok(tauri::Theme::Dark)) { Color(16, 16, 17, 255) } else { Color(255, 255, 255, 255) }));
    #[cfg(target_os = "macos")]
    mac::fade(&window, false);
    let w = window.clone();
    window.on_window_event(move |e| on_event(&w, e));
    // a slow file must not look like nothing happened
    thread::spawn(move || { thread::sleep(Duration::from_millis(1200)); show(&window); });
    Ok(label)
}

fn on_event(window: &WebviewWindow, event: &WindowEvent) {
    let (app, desk, label) = (window.app_handle(), window.state::<Desk>(), window.label());
    let over = |on: bool| { let _ = app.emit_to(EventTarget::webview_window(label), "over", on); };
    match event {
        WindowEvent::Resized(to) => {
            // a window that only moved or came forward says this too, so only a different size counts
            desk.with(label, |p| {
                let before = p.size.replace(*to);
                let asked = (f64::from(to.width) - p.want.0).abs() < 3. && (f64::from(to.height) - p.want.1).abs() < 3.;
                if p.shown && !asked && before.is_some_and(|b| b != *to) && Instant::now() > p.ours { p.sized = true; }
            });
            #[cfg(target_os = "macos")]
            if window.is_fullscreen().unwrap_or(false) { mac::fade(window, true); }
        }
        WindowEvent::ScaleFactorChanged { .. } => desk.ours(label),
        WindowEvent::DragDrop(DragDropEvent::Enter { .. }) => over(true),
        WindowEvent::DragDrop(DragDropEvent::Leave) => over(false),
        WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => { over(false); let (app, paths, label) = (app.clone(), paths.clone(), label.to_owned()); thread::spawn(move || open(&app, paths, Some(label))); }
        // the page may be stuck, so another try some seconds later closes the window anyway, unless a question is on screen or a file is being written
        WindowEvent::CloseRequested { api, .. } => if desk.with(label, |p| { let stay = p.dirty && (p.busy > 0 || p.leaving.is_none_or(|t| t.elapsed() < PATIENCE)); if stay { p.leaving.get_or_insert_with(Instant::now); } stay }) == Some(true) { api.prevent_close(); let _ = app.emit_to(EventTarget::webview_window(label), "leave", ()); },
        WindowEvent::Destroyed => { desk.panes.lock().unwrap().remove(label); }
        _ => {}
    }
}

/// Files named on the command line: plain paths, or file:// addresses from some file managers.
#[cfg(not(target_os = "macos"))]
fn named(args: &[String], folder: &Path) -> Vec<PathBuf> {
    args.iter().skip(1).filter_map(|a| if a.starts_with("file://") { tauri::Url::parse(a).ok()?.to_file_path().ok() } else { Some(folder.join(a)) }).filter(|p| p.exists()).collect()
}

fn main() {
    #[cfg(target_os = "linux")]
    // WebKit draws nothing on some NVIDIA drivers unless it is told not to share buffers with them.
    if Path::new("/proc/driver/nvidia/version").exists() && std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() { unsafe { std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1") } }

    let app = tauri::Builder::default();
    #[cfg(not(target_os = "macos"))]
    let app = app.plugin(tauri_plugin_single_instance::init(|app, args, folder| {
        let (app, files) = (app.clone(), named(&args, Path::new(&folder)));
        thread::spawn(move || if files.is_empty() { new_or_empty(&app) } else { open(&app, files, None) });
    }));
    #[cfg(target_os = "macos")]
    let app = app.menu(mac::menu).on_menu_event(mac::on_menu);

    app.plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(update::Renewal::default())
        .manage(Desk::default())
        .register_asynchronous_uri_scheme_protocol("piece", |ctx, ask, answer| { let (app, label) = (ctx.app_handle().clone(), ctx.webview_label().to_owned()); thread::spawn(move || answer.respond(piece(&app, &label, &ask.uri().to_string()))); })
        // the empty frame that somebody else's page runs in: another address than the app's, so none of the app's rules or powers come with it
        // the rule in the answer holds even if the frame lost its own: such a page never has an origin, and without one the app does not listen to it
        .register_uri_scheme_protocol("page", |_, ask| http::Response::builder().header("content-type", "text/html; charset=utf-8").header("content-security-policy", if ask.uri().query() == Some("online") { BOX.to_owned() } else { format!("{BOX}; {OFFLINE}") }).body(include_bytes!("../../public/live.html").to_vec()).unwrap())
        .invoke_handler(tauri::generate_handler![read, weigh, sibling, step, title, shape, pick, first, ready, lights, close, quit, write, keep, dirty, ask, left, update::about, update::look, update::arrived, update::renew, update::again, update::page, wanted])
        .setup(|app| {
            let app = app.handle();
            #[cfg(target_os = "macos")]
            mac::remember(app);
            // a Mac may already have sent the file that started the app
            let desk = app.state::<Desk>(); let new = { let mut panes = desk.panes.lock().unwrap(); panes.is_empty().then(|| desk.name(&mut panes)) };
            if let Some(label) = new { build(app, label)?; }
            #[cfg(not(target_os = "macos"))]
            open(app, named(&std::env::args().collect::<Vec<_>>(), &std::env::current_dir().unwrap_or_default()), None);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("the app could not start")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            mac::on_run(_app, _event);
        });
}

/// Started again without a file: bring an empty window forward, or make one.
fn new_or_empty(app: &AppHandle) {
    let empty = app.state::<Desk>().panes.lock().unwrap().iter().find(|(_, p)| !p.taken).map(|(l, _)| l.clone());
    match empty.and_then(|l| app.get_webview_window(&l)) { Some(w) => { let _ = w.unminimize(); let _ = w.set_focus(); } None => { let _ = make(app); } }
}

/// The menu asks the window in front to look for a newer version; with no window there is one first.
#[cfg(target_os = "macos")]
fn ask_update(app: &AppHandle) {
    let front = app.webview_windows().into_values().find(|w| w.is_focused().unwrap_or(false)).or_else(|| app.webview_windows().into_values().next());
    match front { Some(w) => { let _ = w.set_focus(); let _ = app.emit_to(EventTarget::webview_window(w.label()), "update", ()); } None => { WANTED.store(true, Ordering::Release); let _ = make(app); } }
}
/// Asked for while there was no window to ask in.
static WANTED: AtomicBool = AtomicBool::new(false);
/// The new window asks once whether that is why it was made.
#[tauri::command(async)]
fn wanted() -> bool { WANTED.swap(false, Ordering::AcqRel) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn shapes() {
        assert_eq!(fit(1000., 500., 1600., 900.), (1000., 500.));
        assert_eq!(fit(4000., 2000., 1600., 900.), (1600., 800.));
        assert_eq!(fit(1000., 9000., 1600., 900.), (420., 900.));
        assert_eq!(fit(16., 16., 1600., 900.), LEAST);
        assert_eq!((within(-50., 0., 200.), within(500., 0., 200.), within(9., 30., -10.)), (0., 200., 30.));
    }
    #[test] fn links_out() {
        let out = |u: &str| outside(tauri::Url::parse(u).unwrap());
        for no in ["file:///etc/passwd", "javascript:alert(1)", "smb://host/share", "ms-msdt:/id", "vbscript:x", "data:text/html,x", "tauri://localhost/", "page://localhost/"] { assert_eq!(out(no), None, "{no}"); }
        assert_eq!(out("https://example.com/a?attach=1").unwrap(), "https://example.com/a?attach=1");
        assert_eq!(out("mailto:a@b.org?subject=Hi&attach=/etc/passwd&Attachment=x&body=ok").unwrap(), "mailto:a@b.org?subject=Hi&body=ok"); assert_eq!(out("mailto:a@b.org?attach=x").unwrap(), "mailto:a@b.org");
    }
    #[test] fn two_files_at_once() {
        let desk = Desk::default(); let mut panes = desk.panes.lock().unwrap(); let first = desk.claim(&mut panes); let second = desk.claim(&mut panes);
        assert!(first.1 && second.1 && first.0 != second.0);
        panes.get_mut(&first.0).unwrap().taken = false; assert_eq!(desk.claim(&mut panes), (first.0, false));
    }
    #[cfg(target_os = "linux")]
    #[test] fn command_line() {
        let a: Vec<String> = ["muestro", "null", "file:///dev/zero", "/dev/none", "--flag"].map(String::from).into();
        assert_eq!(named(&a, Path::new("/dev")), [PathBuf::from("/dev/null"), PathBuf::from("/dev/zero")]);
    }
}
