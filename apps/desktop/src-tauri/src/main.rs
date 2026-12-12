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
use tauri_plugin_updater::{Update, UpdaterExt};

/// Délai laissé au serveur pour finir un Passage et fermer SQLite avant l'arrêt forcé.
const SHUTDOWN_GRACE: Duration = Duration::from_secs(12);
/// Fréquence de mise à jour du menu de l'icône et de relève des notifications.
const POLL_EVERY: Duration = Duration::from_secs(15);
/// Recherche d'une nouvelle version de l'app : peu après le lancement, puis toutes les 6 h.
const UPDATE_FIRST: Duration = Duration::from_secs(60);
const UPDATE_EVERY: Duration = Duration::from_secs(6 * 3600);
// macOS : icône « modèle » monochrome que le système adapte au thème de la barre de menus. Ailleurs (zone de
// notification souvent sombre) : le signe aux couleurs de la marque.
#[cfg(target_os = "macos")]
const TRAY_ICON: &[u8] = include_bytes!("../icons/tray.png");
#[cfg(not(target_os = "macos"))]
const TRAY_ICON: &[u8] = include_bytes!("../icons/tray-color.png");
const TRAY_ALERT_ICON: &[u8] = include_bytes!("../icons/tray-alert.png");

/// Relances automatiques du serveur s'il s'arrête de lui-même : au plus tant dans la fenêtre de temps.
const MAX_RESTARTS: usize = 5;
const RESTART_WINDOW: Duration = Duration::from_secs(300);

struct Server {
    child: Mutex<Option<CommandChild>>,
    port: u16,
    token: String,
    data_dir: String,
    exited: Arc<AtomicBool>,
    /// Arrêt demandé (sortie de l'app, mise à jour) : un arrêt du serveur n'est alors pas une panne.
    stopping: AtomicBool,
    /// Heures des dernières relances, pour ne pas boucler sur un serveur qui ne démarre plus.
    restarts: Mutex<Vec<Instant>>,
    tray_hint_shown: AtomicBool,
    updates_enabled: AtomicBool,
    /// Mise à jour trouvée et vérifiée, en attente du clic « Installer ».
    pending_update: Mutex<Option<Update>>,
    update_item: Mutex<Option<MenuItem<tauri::Wry>>>,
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
    let update_item = MenuItem::with_id(
        app,
        "install_update",
        "Application à jour",
        false,
        None::<&str>,
    )?;
    *app.state::<Server>()
        .update_item
        .lock()
        .expect("verrou du menu") = Some(update_item.clone());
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
            &update_item,
            &MenuItem::with_id(app, "open", "Ouvrir mail-sorter", true, None::<&str>)?,
            &MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?,
        ],
    )?;
    let tray = TrayIconBuilder::with_id("main")
        .icon_templated(Image::from_bytes(TRAY_ICON)?)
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
                "install_update" => install_update(app.clone()),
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
                // La pastille d'alerte est en couleur : l'icône n'est « modèle » qu'au repos (macOS ;
                // ailleurs, `icon_templated` équivaut à `icon`).
                let _ = if alert {
                    tray.set_icon(Some(image))
                } else {
                    tray.set_icon_templated(Some(image))
                };
            }
            server.tray_hint_shown.store(
                state["trayHintShown"].as_bool().unwrap_or(false),
                Ordering::SeqCst,
            );
            server.updates_enabled.store(
                state["updatesEnabled"].as_bool().unwrap_or(true),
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

/// Cherche une nouvelle version (signature vérifiée par la clé publique du projet, `tauri.conf.json`).
fn check_for_update(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let server = app.state::<Server>();
        if !server.updates_enabled.load(Ordering::SeqCst) {
            return;
        }
        let Ok(updater) = app.updater() else { return };
        // Version de développement ou pas encore de Release : l'échec est silencieux.
        let Ok(Some(update)) = updater.check().await else {
            return;
        };
        let version = update.version.clone();
        let already_known = server
            .pending_update
            .lock()
            .expect("verrou de la mise à jour")
            .as_ref()
            .is_some_and(|u| u.version == version);
        if let Some(item) = server.update_item.lock().expect("verrou du menu").as_ref() {
            let _ = item.set_text(format!("Installer la version {version}"));
            let _ = item.set_enabled(true);
        }
        *server
            .pending_update
            .lock()
            .expect("verrou de la mise à jour") = Some(update);
        if !already_known {
            notify(
                &app,
                &format!("mail-sorter {version} est disponible"),
                "Installez-la depuis le menu de l'icône de mail-sorter.",
            );
        }
    });
}

/// Arrête proprement le serveur (Passage terminé, base fermée), installe la mise à jour, puis relance l'app.
fn install_update(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let server = app.state::<Server>();
        let Some(update) = server
            .pending_update
            .lock()
            .expect("verrou de la mise à jour")
            .take()
        else {
            return;
        };
        if let Some(item) = server.update_item.lock().expect("verrou du menu").as_ref() {
            let _ = item.set_text("Installation de la mise à jour…");
            let _ = item.set_enabled(false);
        }
        stop_server(&server);
        // La base est migrée au prochain démarrage du serveur, avec copie de sécurité préalable.
        match update.download_and_install(|_, _| {}, || {}).await {
            Ok(()) => app.restart(),
            Err(e) => {
                notify(
                    &app,
                    "Mise à jour impossible",
                    &format!("{e}. Relancez mail-sorter."),
                );
                app.exit(1);
            }
        }
    });
}

/// Arrêt propre du serveur, puis forcé après délai.
fn stop_server(server: &Server) {
    server.stopping.store(true, Ordering::SeqCst);
    let Some(child) = server.child.lock().expect("verrou du sidecar").take() else {
        return;
    };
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

/// Lance le serveur en sidecar. Le jeton passe par l'entrée standard : il n'apparaît jamais dans la liste des
/// processus. Si le serveur s'arrête sans qu'on l'ait demandé, il est relancé (voir `restart_server`).
fn spawn_server(
    app: &AppHandle,
    port: u16,
    token: &str,
    data_dir: &str,
    exited: Arc<AtomicBool>,
) -> tauri::Result<CommandChild> {
    let (mut events, mut child) = app
        .shell()
        .sidecar("mail-sorter")
        .map_err(|e| tauri::Error::Anyhow(e.into()))?
        .args([
            "--data-dir",
            data_dir,
            "--host",
            "127.0.0.1",
            "--port",
            &port.to_string(),
            "--session-token-stdin",
        ])
        .spawn()
        .map_err(|e| tauri::Error::Anyhow(e.into()))?;
    child
        .write(format!("{token}\n").as_bytes())
        .map_err(|e| tauri::Error::Anyhow(e.into()))?;
    exited.store(false, Ordering::SeqCst);
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        while let Some(event) = events.recv().await {
            match event {
                CommandEvent::Stdout(line) | CommandEvent::Stderr(line) => {
                    print!("{}", String::from_utf8_lossy(&line));
                }
                CommandEvent::Terminated(_) => {
                    exited.store(true, Ordering::SeqCst);
                    let h = handle.clone();
                    std::thread::spawn(move || restart_server(&h));
                }
                _ => {}
            }
        }
    });
    Ok(child)
}

/// Le serveur s'est arrêté de lui-même : on le relance et on rouvre la session de la fenêtre. Au-delà de
/// `MAX_RESTARTS` arrêts en `RESTART_WINDOW`, on abandonne et on prévient l'utilisateur.
fn restart_server(app: &AppHandle) {
    let Some(server) = app.try_state::<Server>() else {
        return;
    };
    if server.stopping.load(Ordering::SeqCst) {
        return;
    }
    let attempts = {
        let mut r = server.restarts.lock().expect("verrou des relances");
        r.retain(|t| t.elapsed() < RESTART_WINDOW);
        r.push(Instant::now());
        r.len()
    };
    if attempts > MAX_RESTARTS {
        notify(
            app,
            "mail-sorter s'est arrêté",
            "Le serveur s'est arrêté plusieurs fois de suite. Quittez puis relancez l'application.",
        );
        return;
    }
    // Attente croissante : 1 s, 2 s, 4 s…
    std::thread::sleep(Duration::from_secs(1 << (attempts - 1).min(4)));
    match spawn_server(app, server.port, &server.token, &server.data_dir, server.exited.clone()) {
        Ok(child) => {
            *server.child.lock().expect("verrou du sidecar") = Some(child);
            open_session_when_ready(app, server.port, &server.token);
        }
        Err(e) => eprintln!("Relance du serveur impossible : {e}"),
    }
}

/// Attend que le serveur écoute (au plus 30 s), puis ouvre la session de la webview.
fn open_session_when_ready(app: &AppHandle, port: u16, token: &str) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let session_url = format!("http://127.0.0.1:{port}/__desktop/session?token={token}");
    std::thread::spawn(move || {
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
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let data_dir = app.path().app_data_dir()?;
            std::fs::create_dir_all(&data_dir)?;
            let port = free_port();
            let token = new_token();
            let data_dir = data_dir.to_str().expect("chemin de données non UTF-8").to_string();
            let exited = Arc::new(AtomicBool::new(false));
            let child = spawn_server(app.handle(), port, &token, &data_dir, exited.clone())?;
            open_session_when_ready(app.handle(), port, &token);

            app.manage(Server {
                child: Mutex::new(Some(child)),
                port,
                token,
                data_dir,
                exited,
                stopping: AtomicBool::new(false),
                restarts: Mutex::new(Vec::new()),
                tray_hint_shown: AtomicBool::new(true),
                updates_enabled: AtomicBool::new(true),
                pending_update: Mutex::new(None),
                update_item: Mutex::new(None),
            });
            setup_tray(app.handle())?;
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                std::thread::sleep(UPDATE_FIRST);
                loop {
                    check_for_update(handle.clone());
                    std::thread::sleep(UPDATE_EVERY);
                }
            });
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
        // Arrêt propre d'abord (Passage en cours terminé, SQLite fermée), arrêt forcé seulement après délai.
        RunEvent::Exit => stop_server(&handle.state::<Server>()),
        _ => {}
    });
}
