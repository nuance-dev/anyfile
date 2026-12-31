fn main() {
    // Only the commands named here exist for the page, and only as far as capabilities/main.json lets it.
    let app = tauri_build::AppManifest::new().commands(&["read", "weigh", "sibling", "step", "title", "shape", "pick", "first", "ready", "lights", "close", "quit", "write", "keep", "dirty", "ask", "left"]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(app)).expect("tauri build");
}
