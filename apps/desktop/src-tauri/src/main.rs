// Coquille de l'app installée : lance le serveur mail-sorter en sidecar (port libre sur 127.0.0.1, jeton de
// session aléatoire transmis par l'entrée standard), l'affiche dans la fenêtre, vit dans la barre de menus
// quand la fenêtre est fermée, et arrête le serveur proprement à la sortie. Toute la logique (état, alertes,
// préférences) est dans le serveur : la coquille ne fait qu'interroger et afficher.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_shell::process::{CommandChild, CommandEvent};
use tauri_plugin_shell::ShellExt;

/// Délai laissé au serveur pour finir un Passage et fermer SQLite avant l'arrêt forcé.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(12);
/// Fréquence de mise à jour du menu de l'icône et de relève des notifications.
const POLL_EVERY: Duration = Duration::from_secs(15);
const TRAY_ICON: &[u8] = include_bytes!("../icons/tray.png");
const TRAY_ALERT_ICON: &[u8] = include_bytes!("../icons/tray-alert.png");

struct Server {
    child: Mutex<Option<CommandChild>>,
    port: u16,
    token: String,
    exited: Arc<AtomicBool>,
    tray_hint_shown: AtomicBool,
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

/// Requête HTTP minimale vers le serveur local, authentifiée par le jeton. Renvoie (statut, corps).
fn call(
    port: u16,
    token: &str,
    method: &str,
    path: &str,
    body: Option<&str>,
) -> Option<(u16, String)> {
    let mut stream = TcpStream::connect(("127.0.0.1", port)).ok()?;
    stream.set_read_timeout(Some(Duration::from_secs(5))).ok()?;
    let body = body.unwrap_or("");
    let request = format!(
        "{method} {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nx-desktop-token: {token}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    stream.write_all(request.as_bytes()).ok()?;
    let mut raw = Vec::new();
    let _ = stream.read_to_end(&mut raw);
    let text = String::from_utf8_lossy(&raw).to_string();
    let status = text.split(' ').nth(1)?.parse().ok()?;
    let body = text
        .split_once("\r\n\r\n")
        .map(|(_, b)| b.to_string())
        .unwrap_or_default();
    Some((status, body))
}

fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

fn notify(app: &AppHandle, title: &str, body: &str) {
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Construit l'icône et son menu ; la boucle de mise à jour tourne dans un fil à part.
fn setup_tray(app: &AppHandle) -> tauri::Result<()> {
    let status = MenuItem::with_id(app, "status", "Démarrage…", false, None::<&str>)?;
    let pause = Submenu::with_items(
        app,
        "Pause globale",
        true,
        &[
            &MenuItem::with_id(app, "pause_1h", "Pendant 1 h", true, None::<&str>)?,
            &MenuItem::with_id(app, "pause_tomorrow", "Jusqu'à demain", true, None::<&str>)?,
            &MenuItem::with_id(app, "pause_indefinite", "Indéfiniment", true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "resume", "Reprendre", true, None::<&str>)?,
        ],
    )?;
    let menu = Menu::with_items(
        app,
        &[
            &status,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "run", "Trier maintenant", true, None::<&str>)?,
            &pause,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "open", "Ouvrir mail-sorter", true, None::<&str>)?,
            &MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?,
        ],
    )?;
    let tray = TrayIconBuilder::with_id("main")
        .icon(Image::from_bytes(TRAY_ICON)?)
        .tooltip("mail-sorter")
        .menu(&menu)
        .show_menu_on_left_click(cfg!(target_os = "macos"))
        .on_menu_event(|app, event| {
            let server = app.state::<Server>();
            let (port, token) = (server.port, server.token.clone());
            let post = move |path: &'static str, body: Option<&'static str>| {
                std::thread::spawn(move || call(port, &token, "POST", path, body));
            };
            match event.id().as_ref() {
                "run" => post("/api/passages/run-all", None),
                "pause_1h" => post("/api/scheduler/pause", Some(r#"{"duration":"1h"}"#)),
                "pause_tomorrow" => {
                    post("/api/scheduler/pause", Some(r#"{"duration":"tomorrow"}"#))
                }
                "pause_indefinite" => {
                    post("/api/scheduler/pause", Some(r#"{"duration":"indefinite"}"#))
                }
                "resume" => post("/api/scheduler/resume", None),
                "open" => show_window(app),
                "quit" => app.exit(0),
                _ => {}
            }
        })
        .on_tray_icon_event(|tray, event| {
            // Windows et Linux : un clic gauche ouvre la fenêtre (le menu est au clic droit).
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                show_window(tray.app_handle());
            }
        })
        .build(app)?;

    let app = app.clone();
    std::thread::spawn(move || loop {
        poll(&app, &status, &tray);
        std::thread::sleep(POLL_EVERY);
    });
    Ok(())
}

/// Met à jour le menu et l'icône, relève les notifications, aligne le lancement à l'ouverture de session.
fn poll(app: &AppHandle, status: &MenuItem<tauri::Wry>, tray: &tauri::tray::TrayIcon) {
    let server = app.state::<Server>();
    if let Some((200, body)) = call(server.port, &server.token, "GET", "/api/desktop/tray", None) {
        if let Ok(state) = serde_json::from_str::<serde_json::Value>(&body) {
            let summary = state["summary"].as_str().unwrap_or("");
            let text = match state["pausedLabel"].as_str() {
                Some(label) => format!("{label} · {summary}"),
                None => summary.to_string(),
            };
            let _ = status.set_text(text);
            let alert = state["alert"].as_bool().unwrap_or(false);
            let icon = if alert { TRAY_ALERT_ICON } else { TRAY_ICON };
            if let Ok(image) = Image::from_bytes(icon) {
                let _ = tray.set_icon(Some(image));
            }
            server.tray_hint_shown.store(
                state["trayHintShown"].as_bool().unwrap_or(false),
                Ordering::SeqCst,
            );
            // Le choix est fait dans l'interface ; la coquille l'applique au système.
            let wanted = state["autostart"].as_bool().unwrap_or(false);
            let launcher = app.autolaunch();
            if launcher.is_enabled().unwrap_or(false) != wanted {
                let _ = if wanted {
                    launcher.enable()
                } else {
                    launcher.disable()
                };
            }
        }
    }
    if let Some((200, body)) = call(
        server.port,
        &server.token,
        "GET",
        "/api/desktop/notifications",
        None,
    ) {
        if let Ok(serde_json::Value::Array(items)) = serde_json::from_str(&body) {
            for n in items {
                notify(
                    app,
                    n["title"].as_str().unwrap_or("mail-sorter"),
                    n["body"].as_str().unwrap_or(""),
                );
            }
        }
    }
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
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
                        CommandEvent::Terminated(_) => exited_flag.store(true, Ordering::SeqCst),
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

            app.manage(Server {
                child: Mutex::new(Some(child)),
                port,
                token,
                exited,
                tray_hint_shown: AtomicBool::new(true),
            });
            setup_tray(app.handle())?;
            Ok(())
        })
        .on_window_event(|window, event| {
            // Fermer la fenêtre ne quitte pas : l'app reste dans la barre de menus et continue de trier.
            if let WindowEvent::CloseRequested { api, .. } = event {
                api.prevent_close();
                let _ = window.hide();
                let app = window.app_handle();
                let server = app.state::<Server>();
                if !server.tray_hint_shown.swap(true, Ordering::SeqCst) {
                    notify(
                        app,
                        "mail-sorter continue de trier",
                        "L'application reste dans la barre de menus. Pour quitter, utilisez le menu de son icône.",
                    );
                    let (port, token) = (server.port, server.token.clone());
                    std::thread::spawn(move || call(port, &token, "POST", "/api/desktop/tray-hint", None));
                }
            }
        })
        .build(tauri::generate_context!())
        .expect("démarrage de l'application impossible");

    app.run(|handle, event| match event {
        // macOS : un clic sur l'icône du Dock rouvre la fenêtre.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => show_window(handle),
        RunEvent::Exit => {
            let server = handle.state::<Server>();
            let Some(child) = server.child.lock().expect("verrou du sidecar").take() else {
                return;
            };
            // Arrêt propre d'abord (Passage en cours terminé, SQLite fermée), arrêt forcé seulement après délai.
            if matches!(
                call(
                    server.port,
                    &server.token,
                    "POST",
                    "/__desktop/shutdown",
                    None
                ),
                Some((202, _))
            ) {
                let deadline = Instant::now() + SHUTDOWN_GRACE;
                while Instant::now() < deadline && !server.exited.load(Ordering::SeqCst) {
                    std::thread::sleep(Duration::from_millis(100));
                }
            }
            if !server.exited.load(Ordering::SeqCst) {
                let _ = child.kill();
            }
        }
        _ => {}
    });
}
