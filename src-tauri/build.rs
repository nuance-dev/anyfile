fn main() {
    // the day of the build, so that an old copy can say that it is old without asking anybody
    println!("cargo:rustc-env=BUILT={}", std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(0, |d| d.as_secs() / 86400));
    // Only the commands named here exist for the page, and only as far as capabilities/main.json lets it.
    let app = tauri_build::AppManifest::new().commands(&["read", "weigh", "sibling", "step", "title", "shape", "pick", "first", "ready", "lights", "close", "quit", "write", "keep", "dirty", "ask", "left", "about", "look", "arrived", "renew", "again", "page", "wanted"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("tauri build");
}
