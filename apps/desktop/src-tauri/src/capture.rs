use crate::level::{compute_level, mix_to_mono, LevelReading};
use crate::queue::BoundedQueue;
use crate::resample::{f32_to_i16_pcm, resample_linear, TARGET_SAMPLE_RATE};
use crate::state::{transition, CaptureStatus};
use base64::Engine;
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{Sample, SampleFormat, Stream, StreamConfig};
use parking_lot::Mutex;
use serde::Serialize;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

const QUEUE_CAPACITY: usize = 32;
const PCM_QUEUE_CAPACITY: usize = 40;
const PCM_FRAME_BYTES: usize = 3_200;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputDevice {
    pub id: String,
    pub name: String,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CaptureSnapshot {
    pub status: String,
    pub device_id: Option<String>,
    pub device_name: Option<String>,
    pub rms: f32,
    pub peak: f32,
    pub frames_captured: u64,
    pub overruns: u64,
    pub pcm_overruns: u64,
    pub sample_rate: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PcmChunk {
    pub sample_rate: u32,
    pub channels: u16,
    pub encoding: String,
    pub pcm_base64: String,
}

struct SharedCapture {
    status: CaptureStatus,
    device_id: Option<String>,
    device_name: Option<String>,
    level: LevelReading,
    frames_captured: u64,
    error: Option<String>,
    queue: BoundedQueue<LevelReading>,
    pcm_queue: BoundedQueue<Vec<u8>>,
    pcm_pending: Vec<u8>,
    source_sample_rate: u32,
}

pub struct CaptureEngine {
    shared: Arc<Mutex<SharedCapture>>,
    stream: Mutex<Option<Stream>>,
    overruns: Arc<AtomicU64>,
    running: AtomicBool,
}

impl CaptureEngine {
    pub fn new() -> Self {
        Self {
            shared: Arc::new(Mutex::new(SharedCapture {
                status: CaptureStatus::Idle,
                device_id: None,
                device_name: None,
                level: LevelReading { rms: 0.0, peak: 0.0 },
                frames_captured: 0,
                error: None,
                queue: BoundedQueue::new(QUEUE_CAPACITY),
                pcm_queue: BoundedQueue::new(PCM_QUEUE_CAPACITY),
                pcm_pending: Vec::new(),
                source_sample_rate: TARGET_SAMPLE_RATE,
            })),
            stream: Mutex::new(None),
            overruns: Arc::new(AtomicU64::new(0)),
            running: AtomicBool::new(true),
        }
    }

    pub fn is_running(&self) -> bool {
        self.running.load(Ordering::SeqCst)
    }

    pub fn shutdown(&self) {
        self.running.store(false, Ordering::SeqCst);
        let _ = self.stop();
    }

    pub fn list_output_devices(&self) -> Result<Vec<OutputDevice>, String> {
        let host = cpal::default_host();
        let default_name = host
            .default_output_device()
            .and_then(|device| device.name().ok());
        let devices = host
            .output_devices()
            .map_err(|error| format!("Unable to list output devices: {error}"))?;

        let mut listed = Vec::new();
        for device in devices {
            let name = device
                .name()
                .unwrap_or_else(|_| "Unknown output device".to_string());
            listed.push(OutputDevice {
                id: name.clone(),
                is_default: default_name.as_ref() == Some(&name),
                name,
            });
        }
        Ok(listed)
    }

    pub fn snapshot(&self) -> CaptureSnapshot {
        let mut shared = self.shared.lock();
        while let Some(level) = shared.queue.pop() {
            if shared.status == CaptureStatus::Capturing {
                shared.level = level;
            }
        }
        if shared.status != CaptureStatus::Capturing {
            shared.level = LevelReading { rms: 0.0, peak: 0.0 };
        }
        CaptureSnapshot {
            status: shared.status.as_str().to_string(),
            device_id: shared.device_id.clone(),
            device_name: shared.device_name.clone(),
            rms: shared.level.rms,
            peak: shared.level.peak,
            frames_captured: shared.frames_captured,
            overruns: self.overruns.load(Ordering::Relaxed) + shared.queue.dropped(),
            pcm_overruns: shared.pcm_queue.dropped(),
            sample_rate: TARGET_SAMPLE_RATE,
            error: shared.error.clone(),
        }
    }

    pub fn drain_pcm_frames(&self) -> Vec<PcmChunk> {
        let mut shared = self.shared.lock();
        let mut frames = Vec::new();
        while let Some(pcm) = shared.pcm_queue.pop() {
            frames.push(PcmChunk {
                sample_rate: TARGET_SAMPLE_RATE,
                channels: 1,
                encoding: "pcm_s16le".to_string(),
                pcm_base64: base64::engine::general_purpose::STANDARD.encode(pcm),
            });
        }
        frames
    }

    pub fn start(&self, device_id: Option<String>) -> Result<CaptureSnapshot, String> {
        match self.start_inner(device_id) {
            Ok(snapshot) => Ok(snapshot),
            Err(message) => {
                self.release_stream();
                let mut shared = self.shared.lock();
                shared.status = CaptureStatus::Error;
                shared.error = Some(message.clone());
                shared.level = LevelReading { rms: 0.0, peak: 0.0 };
                Err(message)
            }
        }
    }

    fn start_inner(&self, device_id: Option<String>) -> Result<CaptureSnapshot, String> {
        {
            let shared = self.shared.lock();
            if shared.status == CaptureStatus::Capturing {
                drop(shared);
                return Ok(self.snapshot());
            }
            transition(shared.status, CaptureStatus::Capturing)?;
        }

        self.release_stream();

        let host = cpal::default_host();
        let device = select_output_device(&host, device_id.as_deref())?;
        let device_name = device
            .name()
            .unwrap_or_else(|_| "Unknown output device".to_string());
        let supported = device.default_output_config().map_err(|error| {
            format!("No default output config for {device_name}: {error}")
        })?;
        let sample_format = supported.sample_format();
        let channels = supported.channels() as usize;
        let source_sample_rate = supported.sample_rate().0;
        let config: StreamConfig = supported.into();

        let shared = Arc::clone(&self.shared);
        let overruns = Arc::clone(&self.overruns);
        let error_shared = Arc::clone(&self.shared);

        let stream = match sample_format {
            SampleFormat::F32 => build_loopback_stream::<f32>(
                &device,
                &config,
                channels,
                source_sample_rate,
                shared,
                overruns,
                error_shared,
            ),
            SampleFormat::I16 => build_loopback_stream::<i16>(
                &device,
                &config,
                channels,
                source_sample_rate,
                shared,
                overruns,
                error_shared,
            ),
            SampleFormat::U16 => build_loopback_stream::<u16>(
                &device,
                &config,
                channels,
                source_sample_rate,
                shared,
                overruns,
                error_shared,
            ),
            other => Err(format!("Unsupported sample format: {other:?}")),
        }?;

        stream
            .play()
            .map_err(|error| format!("Unable to start loopback stream: {error}"))?;

        {
            let mut shared = self.shared.lock();
            shared.status = CaptureStatus::Capturing;
            shared.device_id = Some(device_name.clone());
            shared.device_name = Some(device_name);
            shared.error = None;
            shared.level = LevelReading { rms: 0.0, peak: 0.0 };
            shared.source_sample_rate = source_sample_rate;
            shared.pcm_pending.clear();
            shared.pcm_queue = BoundedQueue::new(PCM_QUEUE_CAPACITY);
        }
        *self.stream.lock() = Some(stream);
        Ok(self.snapshot())
    }

    pub fn pause(&self) -> Result<CaptureSnapshot, String> {
        {
            let shared = self.shared.lock();
            transition(shared.status, CaptureStatus::Paused)?;
        }
        if let Some(stream) = self.stream.lock().as_ref() {
            stream
                .pause()
                .map_err(|error| format!("Unable to pause capture: {error}"))?;
        }
        let mut shared = self.shared.lock();
        shared.status = CaptureStatus::Paused;
        shared.level = LevelReading { rms: 0.0, peak: 0.0 };
        shared.queue = BoundedQueue::new(QUEUE_CAPACITY);
        shared.pcm_pending.clear();
        shared.pcm_queue = BoundedQueue::new(PCM_QUEUE_CAPACITY);
        drop(shared);
        Ok(self.snapshot())
    }

    pub fn resume(&self) -> Result<CaptureSnapshot, String> {
        {
            let shared = self.shared.lock();
            transition(shared.status, CaptureStatus::Capturing)?;
        }
        if let Some(stream) = self.stream.lock().as_ref() {
            stream
                .play()
                .map_err(|error| format!("Unable to resume capture: {error}"))?;
        } else {
            return Err("No capture stream is available to resume".to_string());
        }
        self.shared.lock().status = CaptureStatus::Capturing;
        Ok(self.snapshot())
    }

    pub fn stop(&self) -> Result<CaptureSnapshot, String> {
        {
            let shared = self.shared.lock();
            if shared.status == CaptureStatus::Idle {
                drop(shared);
                return Ok(self.snapshot());
            }
            if shared.status != CaptureStatus::Error {
                transition(shared.status, CaptureStatus::Idle)?;
            }
        }
        self.release_stream();
        let mut shared = self.shared.lock();
        shared.status = CaptureStatus::Idle;
        shared.device_id = None;
        shared.device_name = None;
        shared.level = LevelReading { rms: 0.0, peak: 0.0 };
        shared.frames_captured = 0;
        shared.error = None;
        shared.queue = BoundedQueue::new(QUEUE_CAPACITY);
        shared.pcm_pending.clear();
        shared.pcm_queue = BoundedQueue::new(PCM_QUEUE_CAPACITY);
        drop(shared);
        self.overruns.store(0, Ordering::Relaxed);
        Ok(self.snapshot())
    }

    fn release_stream(&self) {
        if let Some(stream) = self.stream.lock().take() {
            let _ = stream.pause();
            drop(stream);
        }
    }
}

impl Drop for CaptureEngine {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn select_output_device(
    host: &cpal::Host,
    device_id: Option<&str>,
) -> Result<cpal::Device, String> {
    if let Some(device_id) = device_id {
        let devices = host
            .output_devices()
            .map_err(|error| format!("Unable to list output devices: {error}"))?;
        for device in devices {
            if device.name().ok().as_deref() == Some(device_id) {
                return Ok(device);
            }
        }
        return Err(format!("Output device not found: {device_id}"));
    }

    host.default_output_device()
        .ok_or_else(|| "No default output device is available".to_string())
}

fn build_loopback_stream<T>(
    device: &cpal::Device,
    config: &StreamConfig,
    channels: usize,
    source_sample_rate: u32,
    shared: Arc<Mutex<SharedCapture>>,
    overruns: Arc<AtomicU64>,
    error_shared: Arc<Mutex<SharedCapture>>,
) -> Result<Stream, String>
where
    T: cpal::SizedSample,
    f32: cpal::FromSample<T>,
{
    device
        .build_input_stream(
            config,
            move |data: &[T], _| {
                let mut mono_source = Vec::with_capacity(data.len());
                for sample in data {
                    mono_source.push(Sample::to_sample::<f32>(*sample));
                }
                let mono = mix_to_mono(&mono_source, channels);
                let level = compute_level(&mono);
                let resampled = resample_linear(&mono, source_sample_rate, TARGET_SAMPLE_RATE);
                let pcm = f32_to_i16_pcm(&resampled);
                let mut state = shared.lock();
                if state.status != CaptureStatus::Capturing {
                    return;
                }
                state.frames_captured += 1;
                let before = state.queue.dropped();
                state.queue.push(level);
                if state.queue.dropped() > before {
                    overruns.fetch_add(1, Ordering::Relaxed);
                }
                state.pcm_pending.extend_from_slice(&pcm);
                while state.pcm_pending.len() >= PCM_FRAME_BYTES {
                    let frame: Vec<u8> = state.pcm_pending.drain(..PCM_FRAME_BYTES).collect();
                    state.pcm_queue.push(frame);
                }
            },
            move |error| {
                let mut state = error_shared.lock();
                state.status = CaptureStatus::Error;
                state.error = Some(format!("Capture stream error: {error}"));
            },
            None,
        )
        .map_err(|error| format!("Unable to open WASAPI loopback stream: {error}"))
}

pub fn spawn_snapshot_emitter(engine: Arc<CaptureEngine>, app: tauri::AppHandle) {
    thread::spawn(move || {
        while engine.is_running() {
            let snapshot = engine.snapshot();
            let _ = tauri::Emitter::emit(&app, "capture-update", snapshot);
            thread::sleep(Duration::from_millis(50));
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn shutdown_stops_the_snapshot_emitter() {
        let engine = CaptureEngine::new();
        assert!(engine.is_running());
        engine.shutdown();
        assert!(!engine.is_running());
        assert_eq!(engine.snapshot().status, "idle");
    }

    #[test]
    fn stop_from_idle_returns_without_deadlock() {
        let engine = CaptureEngine::new();
        let snapshot = engine.stop().expect("idle stop should succeed");
        assert_eq!(snapshot.status, "idle");
    }
}
