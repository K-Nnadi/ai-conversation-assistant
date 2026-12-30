use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum CaptureStatus {
    Idle,
    Capturing,
    Paused,
    Error,
}

impl CaptureStatus {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Idle => "idle",
            Self::Capturing => "capturing",
            Self::Paused => "paused",
            Self::Error => "error",
        }
    }
}

pub fn can_transition(from: CaptureStatus, to: CaptureStatus) -> bool {
    matches!(
        (from, to),
        (CaptureStatus::Idle, CaptureStatus::Capturing)
            | (CaptureStatus::Idle, CaptureStatus::Error)
            | (CaptureStatus::Capturing, CaptureStatus::Paused)
            | (CaptureStatus::Capturing, CaptureStatus::Idle)
            | (CaptureStatus::Capturing, CaptureStatus::Error)
            | (CaptureStatus::Paused, CaptureStatus::Capturing)
            | (CaptureStatus::Paused, CaptureStatus::Idle)
            | (CaptureStatus::Paused, CaptureStatus::Error)
            | (CaptureStatus::Error, CaptureStatus::Idle)
            | (CaptureStatus::Error, CaptureStatus::Capturing)
    )
}

pub fn transition(from: CaptureStatus, to: CaptureStatus) -> Result<CaptureStatus, String> {
    if can_transition(from, to) {
        Ok(to)
    } else {
        Err(format!(
            "Invalid capture transition: {} -> {}",
            from.as_str(),
            to.as_str()
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allows_start_pause_resume_stop() {
        assert!(can_transition(CaptureStatus::Idle, CaptureStatus::Capturing));
        assert!(can_transition(
            CaptureStatus::Capturing,
            CaptureStatus::Paused
        ));
        assert!(can_transition(
            CaptureStatus::Paused,
            CaptureStatus::Capturing
        ));
        assert!(can_transition(CaptureStatus::Capturing, CaptureStatus::Idle));
        assert!(can_transition(CaptureStatus::Paused, CaptureStatus::Idle));
    }

    #[test]
    fn rejects_pause_from_idle() {
        assert!(transition(CaptureStatus::Idle, CaptureStatus::Paused).is_err());
    }
}
