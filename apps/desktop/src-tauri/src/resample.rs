pub const TARGET_SAMPLE_RATE: u32 = 16_000;

pub fn resample_linear(input: &[f32], from_hz: u32, to_hz: u32) -> Vec<f32> {
    if input.is_empty() || from_hz == 0 || to_hz == 0 {
        return Vec::new();
    }
    if from_hz == to_hz {
        return input.to_vec();
    }

    let ratio = from_hz as f64 / to_hz as f64;
    let output_len = ((input.len() as f64) / ratio).round().max(1.0) as usize;
    let mut output = Vec::with_capacity(output_len);
    for i in 0..output_len {
        let src = i as f64 * ratio;
        let left = src.floor() as usize;
        let right = (left + 1).min(input.len() - 1);
        let frac = (src - left as f64) as f32;
        let sample = input[left.min(input.len() - 1)] * (1.0 - frac) + input[right] * frac;
        output.push(sample);
    }
    output
}

pub fn f32_to_i16_pcm(samples: &[f32]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(samples.len() * 2);
    for sample in samples {
        let clamped = sample.clamp(-1.0, 1.0);
        let value = (clamped * 32767.0).round() as i16;
        bytes.extend_from_slice(&value.to_le_bytes());
    }
    bytes
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_length_when_rates_match() {
        let input = vec![0.0, 0.5, -0.5];
        assert_eq!(resample_linear(&input, 16_000, 16_000), input);
    }

    #[test]
    fn downsamples_to_target_rate() {
        let input = vec![0.0; 480];
        let output = resample_linear(&input, 48_000, 16_000);
        assert_eq!(output.len(), 160);
    }

    #[test]
    fn encodes_pcm16le() {
        let bytes = f32_to_i16_pcm(&[0.0, 1.0, -1.0]);
        assert_eq!(bytes.len(), 6);
        assert_eq!(&bytes[0..2], &0i16.to_le_bytes());
        assert_eq!(&bytes[2..4], &32767i16.to_le_bytes());
        assert_eq!(&bytes[4..6], &(-32767i16).to_le_bytes());
    }
}
