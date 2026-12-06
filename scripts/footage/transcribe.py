"""Return timed speech from a local, normalized WAV. Model files are installed on the worker."""
import json
import os
import sys
import wave
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel(os.environ.get("FINALFRAME_WHISPER_MODEL", "small"), device="cpu",
                     compute_type="int8", cpu_threads=4, local_files_only=True)
with wave.open(sys.argv[1], "rb") as recording:
    if (recording.getframerate(), recording.getnchannels(), recording.getsampwidth()) != (16000, 1, 2):
        raise ValueError("Expected normalized 16 kHz mono PCM")
    samples = np.frombuffer(recording.readframes(recording.getnframes()), dtype="<i2").astype(np.float32) / 32768
segments, _ = model.transcribe(samples, vad_filter=True, beam_size=3)
speech = [{"start": s.start, "end": s.end, "text": s.text.strip()} for s in segments if s.text.strip()]
segmentation = os.environ.get("FINALFRAME_DIARIZATION_MODEL")
embedding = os.environ.get("FINALFRAME_SPEAKER_MODEL")
if speech and segmentation and embedding:
    import sherpa_onnx as sherpa
    config = sherpa.OfflineSpeakerDiarizationConfig(
        segmentation=sherpa.OfflineSpeakerSegmentationModelConfig(
            pyannote=sherpa.OfflineSpeakerSegmentationPyannoteModelConfig(model=segmentation)),
        embedding=sherpa.SpeakerEmbeddingExtractorConfig(model=embedding),
        clustering=sherpa.FastClusteringConfig(num_clusters=-1, threshold=0.5))
    if not config.validate():
        raise ValueError("Invalid local speaker models")
    turns = sherpa.OfflineSpeakerDiarization(config).process(samples).sort_by_start_time()
    for line in speech:
        overlaps = [(min(line["end"], t.end) - max(line["start"], t.start), t.speaker) for t in turns]
        if overlaps and max(overlaps)[0] > 0:
            line["speaker"] = "Speaker " + str(max(overlaps)[1] + 1)
print(json.dumps(speech))
