use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::Duration;
#[allow(unused_imports)]
use tauri::{Emitter, Manager, State};
#[cfg(desktop)]
use tauri::menu::{MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use tauri_plugin_dialog::DialogExt;

struct VideoHandle {
    file: File,
    path: PathBuf,
    size: u64,
}

struct AppState {
    authorized_paths: Mutex<HashSet<PathBuf>>,
    video_handles: Mutex<HashMap<u64, VideoHandle>>,
    next_video_id: AtomicU64,
}

impl Default for AppState {
    fn default() -> Self {
        Self {
            authorized_paths: Mutex::new(HashSet::new()),
            video_handles: Mutex::new(HashMap::new()),
            next_video_id: AtomicU64::new(1),
        }
    }
}

// ---------------------------------------------------------------------------
// Compartir biblioteca por la red local (PC -> móvil, misma wifi)
// ---------------------------------------------------------------------------

#[derive(Clone, Serialize)]
struct ShareInfo {
    ip: String,
    puerto: u16,
    token: String,
    equipo: String,
    activo: bool,
}

struct ShareState {
    info: Mutex<ShareInfo>,
}

impl Default for ShareState {
    fn default() -> Self {
        Self {
            info: Mutex::new(ShareInfo {
                ip: "127.0.0.1".to_string(),
                puerto: 47812,
                token: String::new(),
                equipo: nombre_equipo(),
                activo: false,
            }),
        }
    }
}

#[derive(Deserialize, Serialize, Clone, Default)]
struct EntradaClase {
    #[serde(default)] id: String,
    #[serde(default)] archivo: String,
    #[serde(default)] nombre: String,
    #[serde(default)] cancion: String,
    #[serde(default)] duracion: f64,
    #[serde(default)] puntos: f64,
    #[serde(default)] fecha: f64,
    #[serde(default)] tamano: f64,
    #[serde(default, rename = "conAudio")] con_audio: bool,
}

#[derive(Serialize, Deserialize)]
struct IndiceCompartido {
    app: String,
    equipo: String,
    actualizado: u64,
    entradas: Vec<EntradaClase>,
}

#[derive(Serialize)]
struct PublicarResultado {
    ok: bool,
    necesita: Vec<String>,
}

fn nombre_equipo() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "PC".to_string())
}

fn ip_local() -> String {
    // "Conectar" un UDP no manda paquetes, pero revela la IP de salida hacia la red.
    if let Ok(sock) = UdpSocket::bind("0.0.0.0:0") {
        if sock.connect("8.8.8.8:80").is_ok() {
            if let Ok(addr) = sock.local_addr() {
                let ip = addr.ip().to_string();
                if !ip.starts_with("127.") {
                    return ip;
                }
            }
        }
    }
    "127.0.0.1".to_string()
}

fn token_simple() -> String {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let pid = std::process::id() as u128;
    format!("{:X}{:X}", nanos & 0xFFFFFF, pid & 0xFFFF)
}

fn archivo_seguro(nombre: &str) -> Option<String> {
    let base = Path::new(nombre).file_name()?.to_string_lossy().to_string();
    let limpio: String = base
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '-'
            } else {
                c
            }
        })
        .collect();
    let bajo = limpio.to_ascii_lowercase();
    if !bajo.ends_with(".cadence") || limpio.trim().is_empty() {
        return None;
    }
    Some(limpio)
}

fn dir_compartir() -> Option<PathBuf> {
    static DIR: OnceLock<PathBuf> = OnceLock::new();
    Some(
        DIR.get_or_init(|| {
            let mut p = std::env::temp_dir();
            p.push("cadence-compartir");
            let _ = fs::create_dir_all(&p);
            p
        })
        .clone(),
    )
}

fn leer_indice_compartir() -> Vec<EntradaClase> {
    let Some(dir) = dir_compartir() else { return Vec::new(); };
    let path = dir.join("indice.json");
    let Ok(texto) = fs::read_to_string(path) else { return Vec::new(); };
    let Ok(ind) = serde_json::from_str::<IndiceCompartido>(&texto) else { return Vec::new(); };
    ind.entradas
}

fn escribir_indice_compartir(entradas: Vec<EntradaClase>, equipo: &str) -> Result<(), String> {
    let dir = dir_compartir().ok_or("Sin carpeta temporal")?;
    let path = dir.join("indice.json");
    let tmp = dir.join("indice.json.tmp");
    let actualizado = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0);
    let ind = IndiceCompartido {
        app: "cadence".to_string(),
        equipo: equipo.to_string(),
        actualizado,
        entradas,
    };
    let texto = serde_json::to_string(&ind).map_err(|e| e.to_string())?;
    fs::write(&tmp, texto).map_err(|e| e.to_string())?;
    fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    Ok(())
}

fn respuesta_http(status: &str, content_type: &str, body: &[u8]) -> Vec<u8> {
    let header = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, OPTIONS\r\nAccess-Control-Allow-Headers: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let mut out = header.into_bytes();
    out.extend_from_slice(body);
    out
}

fn leer_peticion(stream: &mut std::net::TcpStream) -> Option<String> {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(5)));
    let mut buf = [0u8; 4096];
    let mut data: Vec<u8> = Vec::new();
    loop {
        match stream.read(&mut buf) {
            Ok(0) => break,
            Ok(n) => {
                data.extend_from_slice(&buf[..n]);
                if data.windows(4).any(|w| w == b"\r\n\r\n") || data.len() > 16 * 1024 {
                    break;
                }
            }
            Err(_) => break,
        }
    }
    if data.is_empty() { return None; }
    String::from_utf8(data).ok()
}

fn hex_val(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

fn url_decode(s: &str) -> String {
    let bytes = s.as_bytes();
    let mut out: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(a), Some(b)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                out.push(a * 16 + b);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn ruta_y_query(req: &str) -> (String, HashMap<String, String>) {
    let first = req.lines().next().unwrap_or("");
    let mut partes = first.split_whitespace();
    let _metodo = partes.next().unwrap_or("");
    let objetivo = partes.next().unwrap_or("/");
    let mut trozos = objetivo.splitn(2, '?');
    let ruta = trozos.next().unwrap_or("/").to_string();
    let mut q = HashMap::new();
    if let Some(qs) = trozos.next() {
        for par in qs.split('&') {
            if par.is_empty() { continue; }
            let mut kv = par.splitn(2, '=');
            let k = url_decode(kv.next().unwrap_or(""));
            let v = url_decode(kv.next().unwrap_or(""));
            q.insert(k, v);
        }
    }
    (ruta, q)
}

fn metodo_http(req: &str) -> String {
    req.lines()
        .next()
        .unwrap_or("")
        .split_whitespace()
        .next()
        .unwrap_or("GET")
        .to_string()
}

fn manejar_http(mut stream: std::net::TcpStream, info: ShareInfo) {
    let Some(req) = leer_peticion(&mut stream) else { return; };
    let metodo = metodo_http(&req);
    if metodo == "OPTIONS" {
        let _ = stream.write_all(&respuesta_http("204 No Content", "text/plain; charset=utf-8", b""));
        return;
    }
    if metodo != "GET" {
        let _ = stream.write_all(&respuesta_http(
            "405 Method Not Allowed",
            "text/plain; charset=utf-8",
            b"Metodo no permitido",
        ));
        return;
    }
    let (ruta, q) = ruta_y_query(&req);

    if ruta == "/ping" {
        let body = serde_json::json!({
            "app": "cadence",
            "puerto": info.puerto,
            "token": info.token,
            "equipo": info.equipo,
        })
        .to_string();
        let _ = stream.write_all(&respuesta_http("200 OK", "application/json; charset=utf-8", body.as_bytes()));
        return;
    }

    let token_ok = q.get("token").map(|t| t == &info.token).unwrap_or(false);
    if !token_ok {
        let _ = stream.write_all(&respuesta_http("403 Forbidden", "text/plain; charset=utf-8", b"Cadence: token incorrecto"));
        return;
    }

    if ruta == "/lista" {
        let entradas = leer_indice_compartir();
        let body = serde_json::json!({
            "app": "cadence",
            "equipo": info.equipo,
            "version": 1,
            "clases": entradas,
        })
        .to_string();
        let _ = stream.write_all(&respuesta_http("200 OK", "application/json; charset=utf-8", body.as_bytes()));
        return;
    }

    if let Some(resto) = ruta.strip_prefix("/clase/") {
        let nombre = archivo_seguro(&url_decode(resto));
        let Some(nombre) = nombre else {
            let _ = stream.write_all(&respuesta_http("400 Bad Request", "text/plain; charset=utf-8", b"Nombre no valido"));
            return;
        };
        let entradas = leer_indice_compartir();
        let existe = entradas.iter().any(|e| e.archivo == nombre);
        if !existe {
            let _ = stream.write_all(&respuesta_http("404 Not Found", "text/plain; charset=utf-8", b"Esa clase ya no esta en el PC"));
            return;
        }
        let Some(dir) = dir_compartir() else { return; };
        let path = dir.join(&nombre);
        match fs::read(&path) {
            Ok(bytes) => {
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Length: {}\r\nContent-Disposition: attachment; filename=\"{}\"\r\nAccess-Control-Allow-Origin: *\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n",
                    bytes.len(),
                    nombre.replace('"', "")
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&bytes);
            }
            Err(_) => {
                let _ = stream.write_all(&respuesta_http("404 Not Found", "text/plain; charset=utf-8", b"Falta el archivo de la clase"));
            }
        }
        return;
    }

    let _ = stream.write_all(&respuesta_http("404 Not Found", "text/plain; charset=utf-8", b"Cadence"));
}

fn arrancar_compartir(share: &ShareState) {
    let (ip, puerto, token, equipo) = {
        let mut info = share.info.lock().unwrap();
        if info.activo {
            return;
        }
        info.ip = ip_local();
        info.puerto = 47812;
        info.token = token_simple();
        info.equipo = nombre_equipo();
        info.activo = true;
        (info.ip.clone(), info.puerto, info.token.clone(), info.equipo.clone())
    };
    let _ = dir_compartir();

    let info_http = ShareInfo { ip: ip.clone(), puerto, token: token.clone(), equipo: equipo.clone(), activo: true };
    thread::spawn(move || match TcpListener::bind(("0.0.0.0", puerto)) {
        Ok(listener) => {
            println!("Cadence: compartiendo clases en http://{}:{} (UDP 47811)", info_http.ip, info_http.puerto);
            for stream in listener.incoming().flatten() {
                let info = info_http.clone();
                thread::spawn(move || manejar_http(stream, info));
            }
        }
        Err(e) => {
            eprintln!("Cadence: no se pudo abrir el puerto de compartir: {}", e);
        }
    });

    let info_udp = ShareInfo { ip, puerto, token, equipo, activo: true };
    thread::spawn(move || match UdpSocket::bind(("0.0.0.0", 47811u16)) {
        Ok(sock) => {
            println!("Cadence: escuchando descubrimiento UDP en 47811");
            let mut buf = [0u8; 1024];
            loop {
                let Ok((n, src)) = sock.recv_from(&mut buf) else { continue; };
                let msg = String::from_utf8_lossy(&buf[..n]).to_lowercase();
                if !msg.contains("cadence_discover") {
                    continue;
                }
                let resp = serde_json::json!({
                    "app": "cadence",
                    "puerto": info_udp.puerto,
                    "token": info_udp.token,
                    "equipo": info_udp.equipo,
                })
                .to_string();
                let _ = sock.send_to(resp.as_bytes(), src);
            }
        }
        Err(e) => {
            eprintln!("Cadence: no se pudo escuchar UDP 47811: {}", e);
        }
    });
}

#[derive(Serialize)]
struct OpenedFile {
    path: String,
    kind: String,
}

#[derive(Serialize)]
struct VideoClosed {
    size: u64,
}

fn classify_kind(path: &Path) -> &'static str {
    match path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .as_deref()
    {
        Some("cadence") | Some("json") => "project",
        _ => "audio",
    }
}

/// Descripción del filtro del diálogo de guardar, por extensión.
#[cfg(desktop)]
fn descripcion_extension(ext: &str) -> &'static str {
    match ext {
        "cadence" => "Clase de Cadence",
        "json" => "Proyecto JSON",
        "png" => "Imagen PNG",
        "mp4" => "Vídeo MP4",
        _ => "Archivo",
    }
}

/// Deja un nombre que se pueda escribir en cualquier sistema: sin separadores,
/// sin caracteres reservados y sin puntos al final (Windows los rechaza).
fn nombre_seguro(nombre: &str) -> String {
    let limpio: String = nombre
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let limpio = limpio.trim().trim_matches('.').trim();
    if limpio.is_empty() {
        "clase-cadence".to_string()
    } else {
        limpio.to_string()
    }
}

/// Carpeta de guardado en Android/iOS, sin diálogos del sistema.
///
/// En el móvil no hay "guardar como": se escribe en la carpeta pública de la
/// app (`Android/data/<paquete>/files/Download`), que sí se ve desde el
/// explorador de archivos y por USB, y se devuelve la ruta exacta para que la
/// interfaz pueda enseñarla.
#[cfg(mobile)]
fn destino_movil(app: &tauri::AppHandle, nombre: &str) -> Result<String, String> {
    let base = app
        .path()
        .download_dir()
        .or_else(|_| app.path().document_dir())
        .or_else(|_| app.path().app_data_dir())
        .map_err(|e| format!("La app no tiene carpeta de guardado: {e}"))?;
    let dir = base.join("Cadence");
    fs::create_dir_all(&dir).map_err(|e| format!("No se pudo crear {}: {e}", dir.display()))?;
    Ok(dir.join(nombre).to_string_lossy().to_string())
}

/// Pregunta dónde guardar (escritorio) o elige la carpeta de la app (móvil).
///
/// Devuelve la ruta exacta, o `None` si el usuario cancela el diálogo.
#[tauri::command]
async fn elegir_destino(
    app: tauri::AppHandle,
    nombre: String,
    #[allow(unused_variables)] extension: Option<String>,
) -> Result<Option<String>, String> {
    let nombre = nombre_seguro(&nombre);

    #[cfg(desktop)]
    {
        let ext = extension
            .as_deref()
            .map(|e| e.trim_start_matches('.').trim().to_ascii_lowercase())
            .filter(|e| !e.is_empty() && e.chars().all(|c| c.is_ascii_alphanumeric()))
            .unwrap_or_else(|| "bin".to_string());
        let filtro = descripcion_extension(&ext);
        let picked = app
            .dialog()
            .file()
            .set_file_name(&nombre)
            .add_filter(filtro, &[ext.as_str()])
            .blocking_save_file();
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path = file_path
            .into_path()
            .map_err(|e| format!("Ruta inválida: {e}"))?;
        Ok(Some(path.to_string_lossy().to_string()))
    }

    #[cfg(mobile)]
    {
        Ok(Some(destino_movil(&app, &nombre)?))
    }
}

/// Bytes a partir del base64 que manda la interfaz.
fn decode_b64(datos: &str) -> Result<Vec<u8>, String> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD
        .decode(datos.as_bytes())
        .map_err(|e| format!("Datos inválidos: {e}"))
}

#[tauri::command]
async fn abrir_archivo(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
) -> Result<Option<OpenedFile>, String> {
    let picked = app
        .dialog()
        .file()
        .add_filter(
            "Clases y música",
            &[
                "cadence", "json", "mp3", "wav", "ogg", "m4a", "aac", "flac", "webm",
            ],
        )
        .add_filter("Clases de Cadence", &["cadence", "json"])
        .add_filter(
            "Música",
            &["mp3", "wav", "ogg", "m4a", "aac", "flac", "webm"],
        )
        .blocking_pick_file();

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let path = file_path
        .into_path()
        .map_err(|e| format!("Ruta inválida: {e}"))?;
    let kind = classify_kind(&path).to_string();
    let path_str = path.to_string_lossy().to_string();

    if let Ok(mut auth) = state.authorized_paths.lock() {
        auth.insert(path);
    }

    Ok(Some(OpenedFile {
        path: path_str,
        kind,
    }))
}

#[tauri::command]
fn leer_archivo(ruta: String, state: State<'_, AppState>) -> Result<Vec<u8>, String> {
    let path = PathBuf::from(&ruta);
    let authorized = state
        .authorized_paths
        .lock()
        .map(|auth| auth.contains(&path))
        .unwrap_or(false);

    if !authorized {
        return Err("Archivo no autorizado".to_string());
    }

    fs::read(&path).map_err(|e| format!("No se pudo leer el archivo: {e}"))
}

#[tauri::command]
async fn guardar_proyecto(
    app: tauri::AppHandle,
    nombre: String,
    contenido: String,
) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_file_name(&nombre)
        .add_filter("Clase de Cadence", &["cadence", "json"])
        .blocking_save_file();

    let Some(file_path) = picked else {
        return Ok(None);
    };

    let path = file_path
        .into_path()
        .map_err(|e| format!("Ruta inválida: {e}"))?;
    fs::write(&path, contenido.as_bytes())
        .map_err(|e| format!("No se pudo guardar el proyecto: {e}"))?;

    Ok(Some(path.to_string_lossy().to_string()))
}

#[tauri::command]
async fn guardar_video(
    app: tauri::AppHandle,
    nombre: String,
) -> Result<Option<String>, String> {
    let nombre = nombre_seguro(&nombre);

    #[cfg(desktop)]
    {
        let picked = app
            .dialog()
            .file()
            .set_file_name(&nombre)
            .add_filter("Vídeo MP4", &["mp4"])
            .blocking_save_file();
        let Some(file_path) = picked else {
            return Ok(None);
        };
        let path = file_path
            .into_path()
            .map_err(|e| format!("Ruta inválida: {e}"))?;
        Ok(Some(path.to_string_lossy().to_string()))
    }

    #[cfg(mobile)]
    {
        Ok(Some(destino_movil(&app, &nombre)?))
    }
}

#[tauri::command]
fn video_abrir(destino: String, state: State<'_, AppState>) -> Result<Option<u64>, String> {
    let path = PathBuf::from(&destino);
    if let Some(parent) = path.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent)
                .map_err(|e| format!("No se pudo crear {}: {e}", parent.display()))?;
        }
    }
    let file = OpenOptions::new()
        .create(true)
        .write(true)
        .truncate(true)
        .open(&path)
        .map_err(|e| format!("No se pudo abrir el archivo: {e}"))?;

    let id = state.next_video_id.fetch_add(1, Ordering::Relaxed);
    let mut handles = state
        .video_handles
        .lock()
        .map_err(|_| "Error de bloqueo".to_string())?;
    handles.insert(
        id,
        VideoHandle {
            file,
            path,
            size: 0,
        },
    );
    Ok(Some(id))
}

#[tauri::command]
fn video_escribir(id: u64, datos: String, state: State<'_, AppState>) -> Result<bool, String> {
    let bytes = decode_b64(&datos)?;
    let mut handles = state
        .video_handles
        .lock()
        .map_err(|_| "Error de bloqueo".to_string())?;
    let Some(handle) = handles.get_mut(&id) else {
        return Ok(false);
    };
    handle
        .file
        .write_all(&bytes)
        .map_err(|e| format!("Error al escribir el archivo: {e}"))?;
    handle.size += bytes.len() as u64;
    Ok(true)
}

#[tauri::command]
fn video_parchear(
    id: u64,
    at: u64,
    datos: String,
    state: State<'_, AppState>,
) -> Result<bool, String> {
    let bytes = decode_b64(&datos)?;
    let mut handles = state
        .video_handles
        .lock()
        .map_err(|_| "Error de bloqueo".to_string())?;
    let Some(handle) = handles.get_mut(&id) else {
        return Ok(false);
    };
    let end_pos = handle
        .file
        .seek(SeekFrom::End(0))
        .map_err(|e| format!("Error de seek: {e}"))?;
    handle
        .file
        .seek(SeekFrom::Start(at))
        .map_err(|e| format!("Error de seek: {e}"))?;
    handle
        .file
        .write_all(&bytes)
        .map_err(|e| format!("Error al parchear el archivo: {e}"))?;
    handle
        .file
        .seek(SeekFrom::Start(end_pos))
        .map_err(|e| format!("Error de seek: {e}"))?;
    Ok(true)
}

#[tauri::command]
fn video_cerrar(id: u64, state: State<'_, AppState>) -> Result<Option<VideoClosed>, String> {
    let mut handles = state
        .video_handles
        .lock()
        .map_err(|_| "Error de bloqueo".to_string())?;
    let Some(mut handle) = handles.remove(&id) else {
        return Ok(None);
    };
    let _ = handle.file.flush();
    Ok(Some(VideoClosed { size: handle.size }))
}

#[tauri::command]
fn video_abortar(id: u64, state: State<'_, AppState>) -> Result<(), String> {
    let mut handles = state
        .video_handles
        .lock()
        .map_err(|_| "Error de bloqueo".to_string())?;
    if let Some(handle) = handles.remove(&id) {
        let path = handle.path.clone();
        drop(handle);
        let _ = fs::remove_file(path);
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Comandos que usa la interfaz para publicar la biblioteca en la wifi local.
// ---------------------------------------------------------------------------

#[tauri::command]
fn compartir_estado(share: State<'_, ShareState>) -> ShareInfo {
    share.info.lock().unwrap().clone()
}

#[tauri::command]
fn compartir_indice(
    entradas: Vec<EntradaClase>,
    share: State<'_, ShareState>,
) -> PublicarResultado {
    let (activo, equipo) = {
        let info = share.info.lock().unwrap();
        (info.activo, info.equipo.clone())
    };
    if !activo {
        return PublicarResultado {
            ok: false,
            necesita: Vec::new(),
        };
    }

    let mut limpias: Vec<EntradaClase> = Vec::new();
    let mut nombres: HashSet<String> = HashSet::new();
    for mut e in entradas {
        let Some(nombre) = archivo_seguro(&e.archivo) else {
            continue;
        };
        if !nombres.insert(nombre.clone()) {
            continue;
        }
        e.archivo = nombre.clone();
        if e.id.is_empty() {
            let id: String = nombre
                .to_ascii_lowercase()
                .chars()
                .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
                .collect();
            e.id = format!("f{id}");
        }
        if e.nombre.is_empty() {
            e.nombre = nombre
                .strip_suffix(".cadence")
                .or_else(|| nombre.strip_suffix(".CADENCE"))
                .unwrap_or(&nombre)
                .to_string();
        }
        limpias.push(e);
    }

    let Some(dir) = dir_compartir() else {
        return PublicarResultado {
            ok: false,
            necesita: Vec::new(),
        };
    };

    // Los .cadence que ya no están en la biblioteca no deben seguir sirviéndose.
    if let Ok(rd) = fs::read_dir(&dir) {
        for ent in rd.flatten() {
            let path = ent.path();
            let Some(n) = path.file_name().and_then(|x| x.to_str()) else {
                continue;
            };
            if n.to_ascii_lowercase().ends_with(".cadence") && !nombres.contains(n) {
                let _ = fs::remove_file(path);
            }
        }
    }

    if escribir_indice_compartir(limpias.clone(), &equipo).is_err() {
        return PublicarResultado {
            ok: false,
            necesita: Vec::new(),
        };
    }

    let mut necesita: Vec<String> = Vec::new();
    for e in &limpias {
        let path = dir.join(&e.archivo);
        let falta = match fs::metadata(&path) {
            Ok(m) => e.tamano <= 0.0 || (m.len() as f64) != e.tamano,
            Err(_) => true,
        };
        if falta {
            necesita.push(e.archivo.clone());
        }
    }

    PublicarResultado {
        ok: true,
        necesita,
    }
}

#[tauri::command]
fn compartir_archivo(
    nombre: String,
    datos: String,
    share: State<'_, ShareState>,
) -> bool {
    if !share.info.lock().unwrap().activo {
        return false;
    }
    let Some(nombre) = archivo_seguro(&nombre) else {
        return false;
    };
    let Ok(bytes) = decode_b64(&datos) else {
        return false;
    };
    let Some(dir) = dir_compartir() else {
        return false;
    };
    fs::write(dir.join(nombre), bytes).is_ok()
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::default())
        .manage(ShareState::default())
        .setup(|app| {
            // El menú de la app solo existe en escritorio. En Android no hay
            // barra de menús y `set_menu` no está soportado: si se llamara,
            // el arranque de la APK fallaría.
            #[cfg(desktop)]
            {
                // Servidor local: el móvil se trae las clases por la misma wifi.
                let share = app.state::<ShareState>();
                arrancar_compartir(&share);

                let abrir = MenuItemBuilder::with_id("abrir", "Abrir...")
                    .accelerator("CmdOrCtrl+O")
                    .build(app)?;
                let guardar = MenuItemBuilder::with_id("guardar", "Guardar")
                    .accelerator("CmdOrCtrl+S")
                    .build(app)?;
                let guardar_clase = MenuItemBuilder::with_id("guardar-clase", "Guardar clase (.cadence)")
                    .accelerator("CmdOrCtrl+Shift+S")
                    .build(app)?;
                let compartir = MenuItemBuilder::with_id("compartir", "Compartir con el móvil...")
                    .build(app)?;
                let salir = MenuItemBuilder::with_id("salir", "Salir")
                    .accelerator("CmdOrCtrl+Q")
                    .build(app)?;

                let archivo_menu = SubmenuBuilder::new(app, "Archivo")
                    .item(&abrir)
                    .item(&guardar)
                    .item(&guardar_clase)
                    .item(&compartir)
                    .separator()
                    .item(&salir)
                    .build()?;

                let menu = MenuBuilder::new(app).item(&archivo_menu).build()?;
                app.set_menu(menu)?;

                app.on_menu_event(|app_handle, event| match event.id().as_ref() {
                    "abrir" => {
                        let _ = app_handle.emit("cadence:abrir", ());
                    }
                    "guardar" => {
                        let _ = app_handle.emit("cadence:guardar", ());
                    }
                    "guardar-clase" => {
                        let _ = app_handle.emit("cadence:guardar-clase", ());
                    }
                    "compartir" => {
                        let share = app_handle.state::<ShareState>();
                        let info = share.info.lock().unwrap().clone();
                        let msg = if info.activo {
                            format!(
                                "Cadence esta compartiendo en {}\n\nEn el movil:\n1. Abre Cadence y entra en «Mis clases».\n2. Pulsa «Del PC».\n3. Si no lo encuentra, escribe esta direccion: {}\n\nLos dos aparatos tienen que estar en la misma wifi.\nSi Windows pregunta, permite Cadence en redes privadas.\n\nEquipo: {}\nPuerto: {}",
                                info.ip, info.ip, info.equipo, info.puerto
                            )
                        } else {
                            "No se pudo abrir la red local. Puede que el puerto este ocupado o el firewall lo bloquee.".to_string()
                        };
                        app_handle
                            .dialog()
                            .message(msg)
                            .title("Pasar las clases al movil")
                            .show(|_| {});
                    }
                    "salir" => {
                        app_handle.exit(0);
                    }
                    _ => {}
                });
            }

            #[cfg(mobile)]
            let _ = app;

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            abrir_archivo,
            leer_archivo,
            elegir_destino,
            guardar_proyecto,
            guardar_video,
            video_abrir,
            video_escribir,
            video_parchear,
            video_cerrar,
            video_abortar,
            compartir_estado,
            compartir_indice,
            compartir_archivo,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
