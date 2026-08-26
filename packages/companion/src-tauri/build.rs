fn main() {
    // cdylib is only needed for Android (Java/JNI entry point). The
    // desktop build uses only rlib; adding cdylib there causes a
    // MinGW 64K export-limit error on Windows (the windows/windows-sys
    // crate generates 105K+ exports for the DLL).
    if std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default() == "android" {
        println!("cargo:rustc-crate-type=cdylib");
    }
    tauri_build::build()
}