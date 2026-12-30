#[derive(Debug, Clone, Copy, PartialEq)]
pub struct LevelReading {
    pub rms: f32,
    pub peak: f32,
}

pub fn compute_level(samples: &[f32]) -> LevelReading {
    if samples.is_empty() {
        return LevelReading { rms: 0.0, peak: 0.0 };
    }

    let mut sum_squares = 0.0_f32;
    let mut peak = 0.0_f32;
    for sample in samples {
        let magnitude = sample.abs();
        if magnitude > peak {
            peak = magnitude;
        }
        sum_squares += sample * sample;
    }

    LevelReading {
        rms: (sum_squares / samples.len() as f32).sqrt(),
        peak,
    }
}

pub fn mix_to_mono(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }

    interleaved
        .chunks(channels)
        .map(|frame| frame.iter().copied().sum::<f32>() / channels as f32)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use approx::assert_relative_eq;

    #[test]
    fn silence_is_zero() {
        let level = compute_level(&[0.0, 0.0, 0.0]);
        assert_eq!(level.rms, 0.0);
        assert_eq!(level.peak, 0.0);
    }

    #[test]
    fn computes_rms_and_peak() {
        let level = compute_level(&[0.5, -0.5, 0.5, -0.5]);
        assert_relative_eq!(level.peak, 0.5);
        assert_relative_eq!(level.rms, 0.5);
    }

    #[test]
    fn mixes_stereo_to_mono() {
        let mono = mix_to_mono(&[1.0, -1.0, 0.5, 0.5], 2);
        assert_eq!(mono, vec![0.0, 0.5]);
    }
}
