"""Offline worker. The parent owns its lifetime and passes a local media file."""
import json
import os
from pathlib import Path
import sys
import wave

os.environ["HF_HUB_OFFLINE"] = "1"
os.environ["TOKENIZERS_PARALLELISM"] = "false"

def main():
    model_dir, audio, device = sys.argv[1:]
    if not Path(model_dir, "tokenizer.json").is_file():
        raise ValueError("Missing local model/tokenizer.json")
    # Bundled Windows runtimes often carry CUDA libraries alongside torch.
    dlls = Path(sys.prefix, "Lib", "site-packages", "torch", "lib")
    if os.name == "nt" and dlls.is_dir():
        os.environ["PATH"] = str(dlls) + os.pathsep + os.environ.get("PATH", "")
        dll_handle = os.add_dll_directory(str(dlls))
    from faster_whisper import WhisperModel

    model = WhisperModel(model_dir, device=device, compute_type="int8_float16" if device == "cuda" else "int8",
                         local_files_only=True, cpu_threads=4)
    import numpy as np
    if audio == "--call":
        # One request at a time. No files or cross-utterance conditioning.
        import base64
        for line in sys.stdin.buffer:
            raw = base64.b64decode(line.strip(), validate=True)
            samples = np.frombuffer(raw, dtype="<i2").astype(np.float32) / 32768.0
            segments, _ = model.transcribe(samples, vad_filter=True, beam_size=1, condition_on_previous_text=False)
            print(json.dumps("".join(s.text for s in segments).strip(), ensure_ascii=True), flush=True)
            del raw, samples, segments, line
        return
    with wave.open(audio, "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (16000, 1, 2):
            raise ValueError("Expected 16 kHz mono PCM")
        samples = np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(np.float32) / 32768.0
    segments, _ = model.transcribe(samples, vad_filter=True, beam_size=3, condition_on_previous_text=False)
    lines = [{"from": s.start, "to": s.end, "text": s.text.strip()} for s in segments if s.text.strip()]
    print(json.dumps(lines, ensure_ascii=True), flush=True)

if __name__ == "__main__":
    main()
