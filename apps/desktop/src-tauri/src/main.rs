// Coquille de l'app installée : lance le serveur mail-sorter en sidecar (port libre sur 127.0.0.1, jeton de
// session aléatoire transmis par l'entrée standard), l'affiche dans la fenêtre, et l'arrête proprement.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{Manager, RunEvent};
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// Délai laissé au serveur pour finir un Passage et fermer SQLite avant l'arrêt forcé.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(12);

struct Server {
    child: Mutex<Option<CommandChild>>,
    port: u16,
    token: String,
    exited: Arc<AtomicBool>,
}

/// Port libre choisi par le système sur l'interface locale.
fn free_port() -> u16 {
    TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .expect("aucun port local disponible")
}

/// Jeton de session : 32 octets aléatoires du système, en hexadécimal.
fn new_token() -> String {
    let mut bytes = [0u8; 32];
    getrandom::getrandom(&mut bytes).expect("générateur aléatoire du système indisponible");
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Demande l'arrêt propre au serveur (route protégée par le jeton). Fonctionne aussi sous Windows, sans signal.
fn request_shutdown(port: u16, token: &str) -> bool {
    let Ok(mut stream) = TcpStream::connect(("127.0.0.1", port)) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let request = format!(
        "POST /__desktop/shutdown HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nx-desktop-token: {token}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut response = [0u8; 32];
    let n = stream.read(&mut response).unwrap_or(0);
    String::from_utf8_lossy(&response[..n]).contains(" 202 ")
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let port = free_port();
            let token = new_token();
            let (mut events, mut child) = app
                .shell()
                .sidecar("mail-sorter")?
                .args([
                    "--data-dir",
                    data_dir.to_str().expect("chemin de données non UTF-8"),
                    "--host",
                    "127.0.0.1",
                    "--port",
                    &port.to_string(),
                    "--session-token-stdin",
                ])
                .spawn()?;
            // Le jeton passe par l'entrée standard : il n'apparaît jamais dans la liste des processus.
            child.write(format!("{token}\n").as_bytes())?;

            let exited = Arc::new(AtomicBool::new(false));
            let exited_flag = exited.clone();
            tauri::async_runtime::spawn(async move {
                while let Some(event) = events.recv().await {
                    match event {
                        CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                            print!("{}", String::from_utf8_lossy(&line));
                        }
                        CommandEvent::Terminated(_) => {
                            exited_flag.store(true, Ordering::SeqCst);
                        }
                        _ => {}
                    }
                }
            });

            let window = app.get_webview_window("main").expect("fenêtre principale absente");
            let session_url = format!("http://127.0.0.1:{port}/__desktop/session?token={token}");
            std::thread::spawn(move || {
                // Attend que le serveur écoute (au plus 30 s), puis ouvre la session de la webview.
                let deadline = Instant::now() + Duration::from_secs(30);
                while Instant::now() < deadline {
                    if TcpStream::connect(("127.0.0.1", port)).is_ok() {
                        if let Ok(url) = session_url.parse() {
                            let _ = window.navigate(url);
                        }
                        return;
                    }
                    std::thread::sleep(Duration::from_millis(100));
                }
            });

            app.manage(Server { child: Mutex::new(Some(child)), port, token, exited });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("démarrage de l'application impossible");

    app.run(|handle, event| {
        if let RunEvent::Exit = event {
            let server = handle.state::<Server>();
            let Some(child) = server.child.lock().expect("verrou du sidecar").take() else { return };
            // Arrêt propre d'abord (Passage en cours terminé, SQLite fermée), arrêt forcé seulement après délai.
            if request_shutdown(server.port, &server.token) {
                let deadline = Instant::now() + SHUTDOWN_GRACE;
                while Instant::now() < deadline && !server.exited.load(Ordering::SeqCst) {
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
            if !server.exited.load(Ordering::SeqCst) {
                let _ = child.kill();
            }
        }
    });
}
