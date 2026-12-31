mod capture;
mod dropped_attachment;
mod level;
mod queue;
mod resample;
mod state;

use capture::{CaptureEngine, CaptureSnapshot, OutputDevice, PcmChunk};
use dropped_attachment::DroppedAttachment;
use std::sync::Arc;
use tauri::State;

#[tauri::command]
fn list_output_devices(engine: State<Arc<CaptureEngine>>) -> Result<Vec<OutputDevice>, String> {
    engine.list_output_devices()
}

#[tauri::command]
fn start_capture(
    engine: State<Arc<CaptureEngine>>,
    device_id: Option<String>,
) -> Result<CaptureSnapshot, String> {
    engine.start(device_id)
}

#[tauri::command]
fn pause_capture(engine: State<Arc<CaptureEngine>>) -> Result<CaptureSnapshot, String> {
    engine.pause()
}

#[tauri::command]
fn resume_capture(engine: State<Arc<CaptureEngine>>) -> Result<CaptureSnapshot, String> {
    engine.resume()
}

#[tauri::command]
fn stop_capture(engine: State<Arc<CaptureEngine>>) -> Result<CaptureSnapshot, String> {
    engine.stop()
}

#[tauri::command]
fn get_capture_snapshot(engine: State<Arc<CaptureEngine>>) -> CaptureSnapshot {
    engine.snapshot()
}

#[tauri::command]
fn drain_pcm_frames(engine: State<Arc<CaptureEngine>>) -> Vec<PcmChunk> {
    engine.drain_pcm_frames()
}

#[tauri::command]
fn read_dropped_attachment(path: String) -> Result<DroppedAttachment, String> {
    dropped_attachment::read_dropped_attachment(&path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let engine = Arc::new(CaptureEngine::new());
    let emitter_engine = Arc::clone(&engine);
    let shutdown_engine = Arc::clone(&engine);

    tauri::Builder::default()
        .manage(engine)
        .setup(move |app| {
            capture::spawn_snapshot_emitter(emitter_engine, app.handle().clone());
            Ok(())
        })
        .on_window_event(move |_window, event| {
            if matches!(event, tauri::WindowEvent::Destroyed) {
                shutdown_engine.shutdown();
            }
        })
        .invoke_handler(tauri::generate_handler![
            list_output_devices,
            start_capture,
            pause_capture,
            resume_capture,
            stop_capture,
            get_capture_snapshot,
            drain_pcm_frames,
            read_dropped_attachment
        ])
        .run(tauri::generate_context!())
        .expect("error while running Conversation Assistant");
}
