import json
import os
import subprocess
import urllib.error
import urllib.request

# Cấu hình thư mục làm việc qua DEMO_WORK_DIR (mặc định ./demo-work)
BASE = os.environ.get("DEMO_WORK_DIR") or "./demo-work"
C = os.path.join(BASE, "clips")
EC = os.path.join(BASE, "emergency-clip")
AUDIO_DIR = os.path.join(BASE, "audio-beats")
os.makedirs(AUDIO_DIR, exist_ok=True)

API_KEY = os.environ.get("VIENEU_API_KEY", "").strip()
VOICE = os.environ.get("VIENEU_VOICE", "nhat-phong")

with open(os.path.join(C, "timeline.json"), "r", encoding="utf-8") as fp:
    RAW_TIMELINE = json.load(fp)


def probe(p: str) -> float:
    return float(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", p],
            text=True,
        ).strip()
    )


def synth_tts(text: str, out_wav: str, voice: str = VOICE) -> None:
    if os.path.exists(out_wav) and os.path.getsize(out_wav) > 1000:
        return
    if API_KEY:
        payload = json.dumps({"input": text, "voice": voice, "model": "v4", "response_format": "wav"}, ensure_ascii=False).encode("utf-8")
        req = urllib.request.Request(
            "https://api.vieneu.io/api/v1/audio/speech",
            data=payload,
            headers={
                "Authorization": f"Bearer {API_KEY}",
                "Content-Type": "application/json",
                "User-Agent": "demo-video-tts/1.0",
            },
            method="POST",
        )
        try:
            with urllib.request.urlopen(req, timeout=120) as resp:
                data = resp.read()
        except urllib.error.HTTPError as err:
            detail = err.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"VieNeu API error HTTP {err.code}: {detail}") from err
        with open(out_wav, "wb") as f:
            f.write(data)
        return

    from vieneu import Vieneu

    tts = Vieneu()
    audio = tts.infer(text, voice=voice)
    tts.save(audio, out_wav)


def fmt_mmss(sec: float) -> str:
    s = max(0, int(round(sec)))
    return f"{s // 60:02d}:{s % 60:02d}"


def build_plan(intro_slides: list, scenes: list, outro_slide: tuple, xfade: float = 0.45, base_tempo: float = 1.08) -> dict:
    for sid, _, text in intro_slides:
        wav = os.path.join(AUDIO_DIR, f"{sid}.wav")
        synth_tts(text, wav)

    for sc in scenes:
        twav = os.path.join(AUDIO_DIR, f"trans-{sc['key']}.wav")
        synth_tts(sc["transition_text"], twav)
        sc["trans_wav"] = twav
        sc["trans_raw_dur"] = probe(twav)
        for idx, st in enumerate(sc["steps"]):
            wav = os.path.join(AUDIO_DIR, f"{sc['key']}-{idx:02d}.wav")
            synth_tts(st["text"], wav)
            st["wav"] = wav
            st["tts_raw_dur"] = probe(wav)

    outro_wav = os.path.join(AUDIO_DIR, f"{outro_slide[0]}.wav")
    synth_tts(outro_slide[2], outro_wav)

    timeline_out = {
        "xfade": xfade,
        "base_tempo": base_tempo,
        "slides_intro": [],
        "scenes": [],
        "slide_outro": None,
    }
    global_cursor = 0.0

    for sid, img, _ in intro_slides:
        wav = os.path.join(AUDIO_DIR, f"{sid}.wav")
        raw_tts = probe(wav)
        dur = round(raw_tts / base_tempo + 0.75, 2)
        timeline_out["slides_intro"].append(
            {
                "id": sid,
                "img": img,
                "wav": wav,
                "tts_raw": round(raw_tts, 3),
                "tempo": base_tempo,
                "audio_start": round(global_cursor + 0.25, 3),
                "scene_start": round(global_cursor, 3),
                "dur": dur,
            }
        )
        global_cursor = global_cursor + dur - xfade

    for sc in scenes:
        trans_dur = round(sc["trans_raw_dur"] / base_tempo + 0.70, 2)
        trans_slide = {
            "id": f"trans-{sc['key']}",
            "img": f"trans-{sc['key']}.png",
            "wav": sc["trans_wav"],
            "tts_raw": round(sc["trans_raw_dur"], 3),
            "tempo": base_tempo,
            "audio_start": round(global_cursor + 0.25, 3),
            "scene_start": round(global_cursor, 3),
            "dur": trans_dur,
        }
        global_cursor = global_cursor + trans_dur - xfade

        clip_end = round(min(probe(sc["desktop"]), probe(sc["mobile"])), 2)
        marks = sc["raw_marks"]
        scene_entry = {
            "key": sc["key"],
            "role_badge": sc["role_badge"],
            "role_name": sc["role_name"],
            "count_label": sc["count_label"],
            "title": sc["title"],
            "accent": sc["accent"],
            "desktop": sc["desktop"],
            "mobile": sc["mobile"],
            "transition": trans_slide,
            "scene_start": round(global_cursor, 3),
            "steps": [],
        }

        local_t = 0.0
        for idx, st in enumerate(sc["steps"]):
            raw_t0 = marks[idx]
            raw_t1 = marks[idx + 1] if idx + 1 < len(marks) else clip_end
            raw_step_dur = max(1.0, round(raw_t1 - raw_t0, 3))
            raw_tts = st["tts_raw_dur"]
            tempo = base_tempo
            tts_play = raw_tts / tempo
            if tts_play + 0.45 > raw_step_dur * 1.45:
                tempo = min(1.24, max(base_tempo, raw_tts / max(2.2, raw_step_dur * 1.45 - 0.45)))
                tts_play = raw_tts / tempo
            seg_dur = round(max(raw_step_dur, tts_play + 0.45), 2)
            abs_t = global_cursor + local_t
            scene_entry["steps"].append(
                {
                    "idx": idx,
                    "label": st["label"],
                    "detail": st["detail"],
                    "time_label": fmt_mmss(abs_t),
                    "iso_time": f"PT{int(round(abs_t))}S",
                    "raw_t0": raw_t0,
                    "raw_t1": raw_t1,
                    "raw_dur": raw_step_dur,
                    "seg_dur": seg_dur,
                    "local_start": round(local_t, 3),
                    "audio_start": round(abs_t + 0.15, 3),
                    "tempo": round(tempo, 3),
                    "wav": st["wav"],
                    "tts_raw": round(raw_tts, 3),
                }
            )
            local_t += seg_dur

        scene_entry["dur"] = round(local_t, 2)
        timeline_out["scenes"].append(scene_entry)
        global_cursor = global_cursor + local_t - xfade

    raw_outro_tts = probe(outro_wav)
    outro_dur = round(raw_outro_tts / base_tempo + 0.9, 2)
    timeline_out["slide_outro"] = {
        "id": outro_slide[0],
        "img": outro_slide[1],
        "wav": outro_wav,
        "tts_raw": round(raw_outro_tts, 3),
        "tempo": base_tempo,
        "audio_start": round(global_cursor + 0.25, 3),
        "scene_start": round(global_cursor, 3),
        "dur": outro_dur,
    }
    timeline_out["total_dur"] = round(global_cursor + outro_dur, 2)
    return timeline_out
