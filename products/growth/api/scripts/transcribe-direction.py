#!/usr/bin/env python3
"""Transcribe a short caption direction with the local faster-whisper model."""

import json
import subprocess
import sys

import numpy as np


def decode(path: str) -> np.ndarray:
    """Decode through ffmpeg so older PyAV builds cannot block transcription."""
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", path,
         "-f", "f32le", "-acodec", "pcm_f32le", "-ac", "1", "-ar", "16000", "-"],
        check=True,
        capture_output=True,
    )
    return np.frombuffer(result.stdout, dtype=np.float32).copy()


def main() -> int:
    if len(sys.argv) != 3:
        print(json.dumps({"error": "usage: transcribe-direction.py MODEL AUDIO"}))
        return 2
    model_name, audio_path = sys.argv[1], sys.argv[2]
    try:
        from faster_whisper import WhisperModel
    except Exception:
        print(json.dumps({"error": "faster_whisper_unavailable"}))
        return 3
    try:
        audio = decode(audio_path)
    except Exception:
        print(json.dumps({"error": "audio_decode_failed"}))
        return 4
    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(audio, beam_size=1, vad_filter=True)
    text = " ".join(segment.text.strip() for segment in segments if segment.text.strip())
    print(json.dumps({"text": text.strip()}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
