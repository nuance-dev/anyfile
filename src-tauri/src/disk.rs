//! What a window may read: the files a person gave it, and what lies in the same folder. The page is never trusted with a path of its own.
use std::{cmp::Ordering, collections::HashMap, ffi::OsStr, fs, io::{self, Read, Seek, SeekFrom, Write}, iter::Peekable, path::{Component, Path, PathBuf}, str::Chars, time::SystemTime};

pub const LIMIT: u64 = 1 << 31;
pub const PIECE: u64 = 1 << 30;

#[derive(Debug, PartialEq)]
pub enum No { Unknown, Outside, Missing, TooLarge }

/// Every path the page holds was handed out here, so a path that is not in the list was made up. The text is the key because a name on disk need not be Unicode.
#[derive(Default)]
pub struct Given(HashMap<String, PathBuf>);

impl Given {
    /// The person chose this file. A folder stands for the first file in it.
    pub fn give(&mut self, chosen: &Path) -> Option<String> {
        if chosen.is_dir() {
            let folder = fs::canonicalize(chosen).ok()?;
            let first = listing(&folder).into_iter().next()?;
            return Some(self.hand_out(folder.join(first)));
        }
        if !chosen.is_file() { return None; }
        let folder = fs::canonicalize(chosen.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or(Path::new("."))).ok()?;
        Some(self.hand_out(folder.join(chosen.file_name()?)))
    }

    fn hand_out(&mut self, real: PathBuf) -> String { let text = real.to_string_lossy().into_owned(); self.0.insert(text.clone(), real); text }

    pub fn file(&self, path: &str) -> Result<PathBuf, No> { self.0.get(path).cloned().ok_or(No::Unknown) }

    /// The system's note that one of these came from the internet, if there is one.
    pub fn foreign(&self) -> Option<Vec<u8>> { self.0.values().find_map(|p| tag::read(p)) }

    /// A file beside an opened one, or in a folder below it. Names come out of the file itself, so they are hostile until proven otherwise.
    pub fn beside(&self, path: &str, name: &str) -> Result<PathBuf, No> {
        let file = self.file(path)?;
        let folder = file.parent().ok_or(No::Outside)?;
        let inside = tidy(name).ok_or(No::Outside)?;
        let real = fs::canonicalize(folder.join(&inside)).or_else(|_| fs::canonicalize(any_case(folder, &inside).ok_or(std::io::ErrorKind::NotFound)?)).map_err(|_| No::Missing)?;
        if !real.starts_with(folder) { return Err(No::Outside); }
        if real.is_file() { Ok(real) } else { Err(No::Missing) }
    }

    /// The next file in the folder, round and round. None when there is no other.
    pub fn step(&mut self, path: &str, by: i64) -> Option<String> {
        let file = self.file(path).ok()?;
        let (folder, name) = (file.parent()?, file.file_name()?);
        let all = listing(folder);
        let n = all.len() as i64;
        if n == 0 { return None; }
        let to = match all.binary_search_by(|x| natural(x, name)) {
            Ok(i) => i as i64 + by % n,
            Err(i) => i as i64 + by % n - i64::from(by > 0),
        }.rem_euclid(n) as usize;
        (all[to] != name).then(|| self.hand_out(folder.join(&all[to])))
    }
}

/// "a/./b/../c" becomes "a/c". None for absolute names, names that climb out, and anything hidden.
fn tidy(name: &str) -> Option<PathBuf> {
    let name = name.replace('\\', "/");
    if name.contains('\0') || (cfg!(windows) && name.contains(':')) { return None; }
    let mut out: Vec<&OsStr> = vec![];
    for part in Path::new(&name).components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => { out.pop()?; }
            Component::Normal(s) if !s.to_string_lossy().starts_with('.') => out.push(s),
            _ => return None,
        }
    }
    (!out.is_empty()).then(|| out.iter().collect())
}

/// Files made on Windows or a Mac often name their neighbours in the wrong case.
fn any_case(folder: &Path, inside: &Path) -> Option<PathBuf> {
    let mut at = folder.to_path_buf();
    for part in inside.components() {
        let straight = at.join(part);
        at = if straight.exists() { straight } else {
            let want = part.as_os_str().to_string_lossy().to_lowercase();
            fs::read_dir(&at).ok()?.flatten().find(|e| e.file_name().to_string_lossy().to_lowercase() == want)?.path()
        };
    }
    Some(at)
}

/// The visible files of a folder in natural order. Links that lead out of the folder are left out.
fn listing(folder: &Path) -> Vec<std::ffi::OsString> {
    let mut all: Vec<_> = fs::read_dir(folder).into_iter().flatten().flatten().filter(|e| {
        if e.file_name().to_string_lossy().starts_with('.') || concealed(e) { return false; }
        match e.file_type() { Ok(t) if t.is_symlink() => fs::canonicalize(e.path()).is_ok_and(|r| r.is_file() && r.starts_with(folder)), Ok(t) => t.is_file(), Err(_) => false }
    }).map(|e| e.file_name()).collect();
    all.sort_by(|a, b| natural(a, b));
    all
}

#[cfg(windows)]
fn concealed(e: &fs::DirEntry) -> bool { use std::os::windows::fs::MetadataExt; e.metadata().is_ok_and(|m| m.file_attributes() & 0x6 != 0) }
#[cfg(not(windows))]
fn concealed(_: &fs::DirEntry) -> bool { false }

/// "2.png" before "10.png", capitals ignored. Falls back to the exact name, so two different names are never equal.
pub fn natural(a: &OsStr, b: &OsStr) -> Ordering {
    let (x, y) = (a.to_string_lossy().to_lowercase(), b.to_string_lossy().to_lowercase());
    let (mut p, mut q) = (x.chars().peekable(), y.chars().peekable());
    loop {
        let o = match (p.peek(), q.peek()) {
            (None, None) => return a.cmp(b),
            (None, _) => Ordering::Less,
            (_, None) => Ordering::Greater,
            (Some(c), Some(d)) if c.is_ascii_digit() && d.is_ascii_digit() => { let (m, n) = (number(&mut p), number(&mut q)); m.len().cmp(&n.len()).then_with(|| m.cmp(&n)) }
            _ => p.next().cmp(&q.next()),
        };
        if o.is_ne() { return o; }
    }
}
/// The digits without leading zeros: any length, so nothing overflows.
fn number(c: &mut Peekable<Chars>) -> String { let mut s = String::new(); while let Some(d) = c.next_if(char::is_ascii_digit) { if d != '0' || !s.is_empty() { s.push(d); } } s }

/// The whole file in one buffer of exactly its size.
pub fn read(path: &Path) -> Result<Vec<u8>, No> {
    let size = fs::metadata(path).ok().filter(|m| m.is_file()).ok_or(No::Missing)?.len();
    if size > LIMIT { return Err(No::TooLarge); }
    let mut out = Vec::new();
    out.try_reserve_exact(size as usize + 1).map_err(|_| No::TooLarge)?;
    fs::File::open(path).and_then(|f| f.take(LIMIT).read_to_end(&mut out)).map_err(|_| No::Missing)?;
    Ok(out)
}

pub fn size(path: &Path) -> Result<u64, No> { fs::metadata(path).ok().filter(|m| m.is_file()).map(|m| m.len()).ok_or(No::Missing) }

/// Part of a file, for one too big to hold: as much as there is of `n` bytes, and never more than a page may ask for at once.
pub fn piece(path: &Path, at: u64, n: u64) -> Result<Vec<u8>, No> {
    let n = n.min(size(path)?.saturating_sub(at)); if n > PIECE { return Err(No::TooLarge); } if n == 0 { return Ok(vec![]); }
    let mut out = Vec::new();
    out.try_reserve_exact(n as usize).map_err(|_| No::TooLarge)?;
    fs::File::open(path).and_then(|mut f| { f.seek(SeekFrom::Start(at))?; f.take(n).read_to_end(&mut out) }).map_err(|_| No::Missing)?;
    Ok(out)
}

/// What a file looked like when it was read, to notice that somebody else has changed it since.
pub fn mark(path: &Path) -> Option<(u64, SystemTime)> { fs::metadata(path).ok().and_then(|m| Some((m.len(), m.modified().ok()?))) }

/// Puts new contents in a file. In one that exists they are written beside it first, so that a full disk or a crash never leaves half a file; then into the file itself, which keeps its tags, rights and place.
pub fn write(path: &Path, data: &[u8]) -> Result<(), (io::Error, Option<PathBuf>)> {
    let plain = |e: io::Error| (e, None); let fill = |mut f: fs::File| { f.write_all(data)?; f.sync_all() };
    match fs::metadata(path) { Ok(m) if m.permissions().readonly() => return Err(plain(io::ErrorKind::PermissionDenied.into())), Err(e) if e.kind() == io::ErrorKind::NotFound => return fs::write(path, data).map_err(plain), _ => {} }
    let real = fs::canonicalize(path).map_err(plain)?; let name = real.file_name().unwrap_or_default().to_string_lossy().into_owned();
    // a file with that name already there is not ours: it may be what a crash left behind
    let made = (0..99).map(|n| real.with_file_name(format!(".{name}.muestro-{}-{n}", std::process::id()))).find_map(|p| match fs::OpenOptions::new().write(true).create_new(true).open(&p) { Ok(f) => Some(Ok((p, f))), Err(e) if e.kind() == io::ErrorKind::AlreadyExists => None, Err(e) => Some(Err(e)) });
    let safe = match made {
        Some(Ok((p, f))) => { if let Err(e) = fill(f) { let _ = fs::remove_file(&p); return Err(plain(e)); } Some(p) }
        Some(Err(e)) if e.kind() != io::ErrorKind::PermissionDenied => return Err(plain(e)),
        _ => None,   // no room beside it: only the old contents in memory
    };
    let old = read(&real).ok();
    if let Err(e) = fs::OpenOptions::new().write(true).truncate(true).open(&real).and_then(fill) {
        if let Some(o) = old { let _ = fs::write(&real, o); }
        // the new contents are whole in the file beside it: it gets a name that people can see
        return Err((e, safe.map(|safe| { let seen = (1..99).map(|n| real.with_file_name(format!("Copy {n} of {name}"))).find(|p| !p.exists()).unwrap_or_else(|| safe.clone()); if fs::rename(&safe, &seen).is_ok() { seen } else { safe } })));
    }
    if let Some(s) = safe { let _ = fs::remove_file(s); }
    Ok(())
}

/* A Mac and Windows write on a file that it was downloaded, and warn before a program in it is started. What is taken out of such a file has to carry the same words. */

#[cfg(target_os = "macos")]
pub mod tag {
    use std::{ffi::{CStr, CString, c_char, c_int, c_void}, os::unix::ffi::OsStrExt, path::Path, ptr::null_mut};
    unsafe extern "C" {
        fn getxattr(path: *const c_char, name: *const c_char, value: *mut c_void, size: usize, position: u32, options: c_int) -> isize;
        fn setxattr(path: *const c_char, name: *const c_char, value: *const c_void, size: usize, position: u32, options: c_int) -> c_int;
    }
    const NAME: &CStr = c"com.apple.quarantine";
    pub fn read(path: &Path) -> Option<Vec<u8>> {
        let p = CString::new(path.as_os_str().as_bytes()).ok()?; let n = unsafe { getxattr(p.as_ptr(), NAME.as_ptr(), null_mut(), 0, 0, 0) }; if n <= 0 { return None; }
        let mut out = vec![0u8; n as usize]; let n = unsafe { getxattr(p.as_ptr(), NAME.as_ptr(), out.as_mut_ptr().cast(), out.len(), 0, 0) }; if n <= 0 { return None; } out.truncate(n as usize); Some(out)
    }
    pub fn write(path: &Path, value: &[u8]) { if let Ok(p) = CString::new(path.as_os_str().as_bytes()) { unsafe { setxattr(p.as_ptr(), NAME.as_ptr(), value.as_ptr().cast(), value.len(), 0, 0); } } }
}
#[cfg(windows)]
pub mod tag {
    use std::{fs, path::{Path, PathBuf}};
    fn beside(path: &Path) -> PathBuf { let mut p = path.as_os_str().to_owned(); p.push(":Zone.Identifier"); p.into() }
    /// Zones 3 and 4 are the internet and places that are not trusted. The address it came from stays behind.
    pub fn read(path: &Path) -> Option<Vec<u8>> { let t = fs::read(beside(path)).ok()?; let t = String::from_utf8_lossy(&t); t.lines().any(|l| matches!(l.trim(), "ZoneId=3" | "ZoneId=4")).then(|| b"[ZoneTransfer]\r\nZoneId=3\r\n".to_vec()) }
    pub fn write(path: &Path, value: &[u8]) { let _ = fs::write(beside(path), value); }
}
#[cfg(not(any(target_os = "macos", windows)))]
pub mod tag { use std::path::Path; pub fn read(_: &Path) -> Option<Vec<u8>> { None } pub fn write(_: &Path, _: &[u8]) {} }

#[cfg(test)]
mod tests {
    use super::*;

    #[test] fn writes_in_place() {
        let root = place("write"); let f = root.join("in/model.obj"); let before = mark(&f); write(&f, b"new contents").unwrap();
        assert_eq!(fs::read(&f).unwrap(), b"new contents"); assert_ne!(before, mark(&f)); assert!(!fs::read_dir(root.join("in")).unwrap().flatten().any(|e| e.file_name().to_string_lossy().contains("muestro-")));
        let left = root.join(format!("in/.model.obj.muestro-{}-0", std::process::id())); fs::write(&left, "from a crash").unwrap(); write(&f, b"new contents").unwrap(); assert_eq!(fs::read(&left).unwrap(), b"from a crash"); write(&root.join("in/new.txt"), b"new").unwrap(); assert_eq!(fs::read(root.join("in/new.txt")).unwrap(), b"new");
        let mut p = fs::metadata(&f).unwrap().permissions(); p.set_readonly(true); fs::set_permissions(&f, p).unwrap(); assert!(write(&f, b"x").is_err()); assert_eq!(fs::read(&f).unwrap(), b"new contents");
        #[cfg(unix)] { std::os::unix::fs::symlink(root.join("in/model.mtl"), root.join("in/link")).unwrap(); write(&root.join("in/link"), b"through").unwrap(); assert_eq!(fs::read(root.join("in/model.mtl")).unwrap(), b"through"); assert!(fs::symlink_metadata(root.join("in/link")).unwrap().is_symlink()); }
    }

    /// Needs a disk of 1 MB: `MUESTRO_SMALL=/that/disk cargo test full_disk`
    #[test] fn full_disk() {
        let Some(root) = std::env::var_os("MUESTRO_SMALL").map(PathBuf::from) else { return }; let (f, old, new) = (root.join("a.txt"), vec![b'a'; 300 << 10], vec![b'b'; 600 << 10]); fs::write(&f, &old).unwrap();
        // whether there is room for one copy depends on the disk; what is there has to be whole, and nothing may be left behind
        for _ in 0..2 { let (_, copy) = write(&f, &new).unwrap_err(); assert_eq!(fs::read(&f).unwrap(), old); if let Some(c) = copy { assert_eq!(fs::read(c).unwrap(), new); } }
        for e in fs::read_dir(&root).unwrap().flatten() { let n = e.file_name(); let n = n.to_string_lossy(); if !n.starts_with("._") && e.path() != f && e.metadata().unwrap().is_file() { assert_eq!(fs::read(e.path()).unwrap(), new, "{n}"); } }
    }

    /// A folder of its own for each test: a secret outside, a file inside.
    fn place(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("muestro-test-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&root);
        fs::create_dir_all(root.join("in/textures")).unwrap();
        for f in ["secret.txt", "in/model.obj", "in/model.mtl", "in/textures/Wood.PNG", "in/.hidden", "in/10.png", "in/9.png"] { fs::write(root.join(f), f).unwrap(); }
        fs::canonicalize(root).unwrap()
    }
    fn opened(root: &Path) -> (Given, String) { let mut g = Given::default(); let p = g.give(&root.join("in/model.obj")).unwrap(); (g, p) }
    fn sorted(names: &[&str]) -> Vec<String> { let mut v: Vec<_> = names.iter().map(std::ffi::OsString::from).collect(); v.sort_by(|a, b| natural(a, b)); v.into_iter().map(|s| s.into_string().unwrap()).collect() }

    #[test] fn only_what_was_given_is_read() {
        let root = place("given"); let (g, p) = opened(&root);
        assert_eq!(read(&g.file(&p).unwrap()).unwrap(), b"in/model.obj");
        for made_up in [root.join("secret.txt"), root.join("in/model.mtl"), root.join("in/../secret.txt"), root.join("in")] { assert_eq!(g.file(made_up.to_str().unwrap()), Err(No::Unknown)); }
        assert_eq!(Given::default().file(&p), Err(No::Unknown));
        assert_eq!(g.beside(root.join("secret.txt").to_str().unwrap(), "in/model.obj"), Err(No::Unknown));
    }
    #[test] fn siblings_stay_in_the_folder() {
        let root = place("siblings"); let (g, p) = opened(&root);
        for ok in ["model.mtl", "./model.mtl", "textures/../model.mtl", "MODEL.MTL"] { assert_eq!(g.beside(&p, ok).unwrap(), root.join("in/model.mtl"), "{ok}"); }
        for ok in ["textures/Wood.PNG", "textures\\Wood.PNG", "Textures/wood.png"] { assert_eq!(g.beside(&p, ok).unwrap(), root.join("in/textures/Wood.PNG"), "{ok}"); }
        let absolute = root.join("secret.txt"); let there_and_back = "../in/model.mtl";
        for no in ["../secret.txt", "..\\secret.txt", "textures/../../secret.txt", "..", "", ".", ".hidden", "/etc/passwd", "model.mtl\0", there_and_back, absolute.to_str().unwrap()] { assert_eq!(g.beside(&p, no), Err(No::Outside), "{no:?}"); }
        for no in ["nothing.png", "textures"] { assert_eq!(g.beside(&p, no), Err(No::Missing), "{no}"); }
    }
    #[cfg(unix)]
    #[test] fn links_do_not_lead_out() {
        use std::os::unix::fs::symlink;
        let root = place("links"); let (mut g, p) = opened(&root);
        symlink(root.join("secret.txt"), root.join("in/link.txt")).unwrap(); symlink(&root, root.join("in/up")).unwrap();
        assert_eq!(g.beside(&p, "link.txt"), Err(No::Outside)); assert_eq!(g.beside(&p, "up/secret.txt"), Err(No::Outside));
        let mut at = p.clone(); for _ in 0..9 { at = g.step(&at, 1).unwrap(); assert!(!at.ends_with("link.txt")); }
        // but a link the person opened is their choice
        assert_eq!(read(&{ let l = g.give(&root.join("in/link.txt")).unwrap(); g.file(&l).unwrap() }).unwrap(), b"secret.txt");
    }
    #[test] fn steps_go_round_in_natural_order() {
        let root = place("steps"); let mut g = Given::default(); let mut at = g.give(&root.join("in/9.png")).unwrap(); let mut seen = vec![];
        for _ in 0..4 { at = g.step(&at, 1).unwrap(); seen.push(Path::new(&at).file_name().unwrap().to_str().unwrap().to_owned()); assert!(g.file(&at).is_ok()); }
        assert_eq!(seen, ["10.png", "model.mtl", "model.obj", "9.png"]);
        assert!(g.step(&at, -1).unwrap().ends_with("model.obj")); assert!(g.step(&at, i64::MIN).is_some() || g.step(&at, i64::MAX).is_some());
        fs::remove_file(root.join("in/9.png")).unwrap(); assert!(g.step(&at, 1).unwrap().ends_with("10.png")); assert!(g.step(&at, -1).unwrap().ends_with("model.obj"));
        assert_eq!(g.step("/etc/passwd", 1), None);
    }
    #[test] fn pieces_end_with_the_file() {
        let root = place("pieces"); let p = root.join("in/model.obj"); assert_eq!(size(&p), Ok(12));
        assert_eq!(piece(&p, 3, 5).unwrap(), b"model"); assert_eq!(piece(&p, 9, 500).unwrap(), b"obj"); assert_eq!(piece(&p, 12, 5).unwrap(), b""); assert_eq!(piece(&p, u64::MAX, u64::MAX).unwrap(), b"");
        assert_eq!(piece(&root.join("in"), 0, 1), Err(No::Missing)); assert_eq!(size(&root.join("none")), Err(No::Missing));
        let big = root.join("in/big.bin"); fs::File::create(&big).unwrap().set_len(5 << 30).unwrap(); assert_eq!(size(&big), Ok(5 << 30)); assert_eq!(piece(&big, (5 << 30) - 2, 9).unwrap(), [0, 0]); assert_eq!(piece(&big, 0, PIECE + 1), Err(No::TooLarge)); fs::remove_file(big).unwrap();
    }
    #[test] fn a_lone_file_has_no_next() { let root = place("lone"); let mut g = Given::default(); let p = g.give(&root.join("in/textures")).unwrap(); assert!(p.ends_with("Wood.PNG")); assert_eq!(g.step(&p, 1), None); }
    #[test] fn a_download_stays_marked() {
        let root = place("marked"); let (mut g, p) = opened(&root); assert_eq!(g.foreign(), None); let to = root.join("in/out.exe");
        #[cfg(windows)] let words: &[u8] = b"[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=https://example.com/secret\r\n";
        #[cfg(not(windows))] let words: &[u8] = b"0081;65920080;Safari;";
        tag::write(&g.file(&p).unwrap(), words); g.give(&root.join("in/9.png")).unwrap(); write(&to, b"x").unwrap();
        #[cfg(any(windows, target_os = "macos"))] { let w = g.foreign().unwrap(); tag::write(&to, &w); assert!(tag::read(&to).is_some()); assert!(!String::from_utf8_lossy(&w).contains("example.com")); let f = g.file(&p).unwrap(); write(&f, b"edited").unwrap(); assert!(tag::read(&f).is_some(), "an edited download is still a download"); }
        #[cfg(not(any(windows, target_os = "macos")))] assert_eq!(g.foreign(), None);
    }
    #[test] fn natural_order() {
        assert_eq!(sorted(&["img12.png", "img10.png", "IMG2.png", "img1.png", "a", "B", "img002.png"]), ["a", "B", "img1.png", "IMG2.png", "img002.png", "img10.png", "img12.png"]);
        assert_eq!(sorted(&["99999999999999999999999999", "100000000000000000000000000", "7"]), ["7", "99999999999999999999999999", "100000000000000000000000000"]);
        assert_eq!(sorted(&["1.10", "1.9", "1", "01"]), ["01", "1", "1.9", "1.10"]);
    }
    #[test] fn too_large_and_not_a_file() {
        let root = place("large"); let f = fs::File::create(root.join("big")).unwrap(); f.set_len(LIMIT + 1).unwrap();
        assert_eq!(read(&root.join("big")), Err(No::TooLarge)); assert_eq!(read(&root), Err(No::Missing));
        #[cfg(unix)] assert_eq!(read(Path::new("/dev/zero")), Err(No::Missing));
    }
}
