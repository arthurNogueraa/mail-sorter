// PROTOTYPE : coquille Tauri qui lance le binaire Bun en sidecar, ouvre la webview dessus, et l'arrête à la sortie.
use std::sync::Mutex;
use tauri::{Manager, RunEvent};
use tauri_plugin_shell::{process::CommandChild, ShellExt};

struct Sidecar(Mutex<Option<CommandChild>>);
const PORT: u16 = 4811;

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let (_rx, child) = app.shell().sidecar("mail-sorter-proto")?
                .args(["--data-dir", data_dir.to_str().unwrap(), "--port", &PORT.to_string()])
                .spawn()?;
            println!("sidecar pid={} data={}", child.pid(), data_dir.display());
            app.manage(Sidecar(Mutex::new(Some(child))));
            let win = app.get_webview_window("main").unwrap();
            std::thread::spawn(move || {
                for _ in 0..50 {
                    if std::net::TcpStream::connect(("127.0.0.1", PORT)).is_ok() {
                        let _ = win.navigate(format!("http://127.0.0.1:{PORT}/").parse().unwrap());
                        return;
                    }
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("erreur Tauri");
    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            if let Some(child) = handle.state::<Sidecar>().0.lock().unwrap().take() {
                println!("arrêt du sidecar pid={}", child.pid());
                let _ = child.kill();
            }
        }
    });
}
