import json
import math
import os
import struct
import subprocess
import wave

BASE = os.environ.get("DEMO_WORK_DIR") or "./demo-work"
F = os.path.join(BASE, "frames")
TL = os.path.join(F, "timelines")
WORK = os.path.join(BASE, "timeline-render")
SYNC_JSON = os.path.join(BASE, "timeline-synced.json")
OUT_VIDEO = os.environ.get("DEMO_VIDEO_OUT") or os.path.join(BASE, "demo-final.mp4")
os.makedirs(WORK, exist_ok=True)

with open(SYNC_JSON, "r", encoding="utf-8") as fp:
    plan = json.load(fp)


def probe(p: str) -> float:
    return float(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", p],
            text=True,
        ).strip()
    )


def build_bgm(path: str, total_dur: float) -> None:
    sr = 48000
    n_samples = int(sr * (total_dur + 0.25))
    chords = [
        [261.63, 329.63, 392.00, 493.88],
        [220.00, 261.63, 329.63, 392.00],
        [174.61, 220.00, 261.63, 329.63],
        [196.00, 246.94, 293.66, 329.63],
    ]
    with wave.open(path, "w") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(sr)
        frames = bytearray()
        for i in range(n_samples):
            t = i / sr
            chord_idx = int(t // 4.0) % len(chords)
            local_t = t % 4.0
            bar_env = min(1.0, local_t / 0.4) * min(1.0, (4.0 - local_t) / 0.4)
            master = min(1.0, t / 1.5) * min(1.0, (total_dur - t) / 2.0)
            freqs = chords[chord_idx]
            vl = vr = 0.0
            for idx, f in enumerate(freqs):
                s1 = math.sin(2.0 * math.pi * f * t)
                s2 = math.sin(2.0 * math.pi * (f * 1.002) * t) * 0.5
                p = 0.45 + 0.1 * (idx % 2)
                vl += (s1 + s2) * p
                vr += (s1 + s2) * (1.0 - p)
            amp = 0.052 * bar_env * max(0.0, master)
            frames += struct.pack(
                "<hh",
                max(-32767, min(32767, int(vl * amp * 32767))),
                max(-32767, min(32767, int(vr * amp * 32767))),
            )
        wf.writeframes(frames)


scene_clips = []
all_audio_events = []

for s in plan["slides_intro"]:
    all_audio_events.append((s["wav"], s["audio_start"], s["tempo"]))

for sc in plan["scenes"]:
    tr = sc["transition"]
    all_audio_events.append((tr["wav"], tr["audio_start"], tr["tempo"]))
    key = sc["key"]
    steps = sc["steps"]

    d_segs, m_segs = [], []
    for st in steps:
        idx = st["idx"]
        t0, t1 = st["raw_t0"], st["raw_t1"]
        raw_d = max(0.2, t1 - t0)
        seg_d = st["seg_dur"]
        factor = seg_d / raw_d
        d_sub = os.path.join(WORK, f"{key}-d-{idx}.mp4")
        m_sub = os.path.join(WORK, f"{key}-m-{idx}.mp4")
        subprocess.run(
            ["ffmpeg", "-y", "-ss", f"{t0:.3f}", "-to", f"{t1:.3f}", "-i", sc["desktop"], "-vf", f"fps=30,scale=1364:926,setpts={factor:.5f}*PTS,setsar=1", "-t", f"{seg_d:.3f}", "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "18", d_sub],
            check=True,
        )
        subprocess.run(
            ["ffmpeg", "-y", "-ss", f"{t0:.3f}", "-to", f"{t1:.3f}", "-i", sc["mobile"], "-vf", f"fps=30,scale=426:940,setpts={factor:.5f}*PTS,setsar=1", "-t", f"{seg_d:.3f}", "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "18", m_sub],
            check=True,
        )
        d_segs.append(d_sub)
        m_segs.append(m_sub)
        all_audio_events.append((st["wav"], st["audio_start"], st["tempo"]))

    d_cat = os.path.join(WORK, f"{key}-desktop-sync.mp4")
    m_cat = os.path.join(WORK, f"{key}-mobile-sync.mp4")
    d_list = os.path.join(WORK, f"{key}-d.txt")
    m_list = os.path.join(WORK, f"{key}-m.txt")
    with open(d_list, "w", encoding="utf-8") as fp:
        fp.writelines([f"file '{os.path.basename(p)}'\n" for p in d_segs])
    with open(m_list, "w", encoding="utf-8") as fp:
        fp.writelines([f"file '{os.path.basename(p)}'\n" for p in m_segs])
    subprocess.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", d_list, "-c", "copy", d_cat], check=True)
    subprocess.run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", m_list, "-c", "copy", m_cat], check=True)

    dur = round(min(probe(d_cat), probe(m_cat)), 2)
    inputs = [
        "-loop", "1", "-t", str(dur), "-r", "30", "-i", os.path.join(F, "bg-dual.png"),
        "-i", d_cat,
        "-i", m_cat,
        "-loop", "1", "-t", str(dur), "-r", "30", "-i", os.path.join(F, "mobile-mask.png"),
    ]
    for st in steps:
        inputs += ["-loop", "1", "-t", str(dur), "-r", "30", "-i", os.path.join(TL, f"{key}-{st['idx']}.png")]

    fc = [
        "[1:v]fps=30,scale=1364:926,setsar=1[d]",
        "[2:v]fps=30,scale=426:940,format=rgba,setsar=1[m_raw]",
        "[3:v]fps=30,format=gray,setsar=1[mask]",
        "[m_raw][mask]alphamerge[m_round]",
        "[0:v][d]overlay=36:98:shortest=1[t0]",
        "[t0][m_round]overlay=1444:70:shortest=1[cur0]",
    ]
    prev = "cur0"
    for i, st in enumerate(steps):
        ts = st["local_start"] if i > 0 else 0.0
        te = steps[i + 1]["local_start"] if i + 1 < len(steps) else dur + 1.0
        out_l = "v" if i == len(steps) - 1 else f"cur{i + 1}"
        fmt = ",format=yuv420p" if i == len(steps) - 1 else ""
        fc.append(f"[{prev}][{4 + i}:v]overlay=52:626:enable='between(t,{ts:.3f},{te:.3f})':shortest=1{fmt}[{out_l}]")
        prev = out_l

    seg_out = os.path.join(WORK, f"scene-{key}.mp4")
    subprocess.run(["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(fc), "-map", "[v]", "-c:v", "libx264", "-preset", "fast", "-crf", "19", seg_out], check=True)
    scene_clips.append((key, seg_out, probe(seg_out)))

outro = plan["slide_outro"]
all_audio_events.append((outro["wav"], outro["audio_start"], outro["tempo"]))

xf = plan["xfade"]
v_blocks = []
for s in plan["slides_intro"]:
    v_blocks.append(("img", os.path.join(F, s["img"]), s["dur"]))
for idx, (_, path_vid, d_real) in enumerate(scene_clips):
    tr = plan["scenes"][idx]["transition"]
    v_blocks.append(("img", os.path.join(TL, tr["img"]), tr["dur"]))
    v_blocks.append(("vid", path_vid, d_real))
v_blocks.append(("img", os.path.join(F, outro["img"]), outro["dur"]))

v_inputs = []
for kind, src, d in v_blocks:
    v_inputs += ["-loop", "1", "-t", str(d), "-r", "30", "-i", src] if kind == "img" else ["-i", src]

prep = [f"[{i}:v]fps=30,format=yuva420p,setsar=1[s{i}]" for i in range(len(v_blocks))]
xf_filters, cur, prev = [], v_blocks[0][2], "s0"
for i in range(1, len(v_blocks)):
    off = round(cur - xf, 3)
    out_l = "v_out" if i == len(v_blocks) - 1 else f"x{i}"
    tail = ",format=yuv420p" if i == len(v_blocks) - 1 else ""
    xf_filters.append(f"[{prev}][s{i}]xfade=transition=fade:duration={xf}:offset={off:.3f}{tail}[{out_l}]")
    prev = out_l
    cur = off + v_blocks[i][2]

total_dur = round(cur, 2)
vid_silent = os.path.join(WORK, "video-silent.mp4")
subprocess.run(["ffmpeg", "-y", *v_inputs, "-filter_complex", ";".join(prep + xf_filters), "-map", "[v_out]", "-c:v", "libx264", "-preset", "fast", "-crf", "19", vid_silent], check=True)

bgm_path = os.path.join(WORK, "bgm-synced.wav")
build_bgm(bgm_path, total_dur)

a_inputs = ["-i", vid_silent, "-i", bgm_path]
afilt = ["[1:a]volume=0.38[bgm]"]
mix = ["[bgm]"]
for idx, (wav_path, audio_start, tempo) in enumerate(all_audio_events):
    a_inputs += ["-i", wav_path]
    ms = int(round(audio_start * 1000))
    lbl = f"v{idx}"
    afilt.append(f"[{idx + 2}:a]aresample=48000,atempo={tempo:.3f},adelay={ms}|{ms},volume=1.50[{lbl}]")
    mix.append(f"[{lbl}]")

fade_st = max(1.0, total_dur - 2.0)
afilt.append(f"{''.join(mix)}amix=inputs={len(mix)}:duration=first:normalize=0,afade=t=out:st={fade_st:.2f}:d=2.0[aout]")
subprocess.run(["ffmpeg", "-y", *a_inputs, "-filter_complex", ";".join(afilt), "-map", "0:v", "-map", "[aout]", "-c:v", "copy", "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", OUT_VIDEO], check=True)
print(f"OUT_OK: {OUT_VIDEO} ({os.path.getsize(OUT_VIDEO)} bytes, dur={total_dur:.2f}s)")
