"""Local Qwen3-ASR worker for Wendao (闻道).

The GUI starts this file with the bundled embeddable Python.  It decodes one
recording with FFmpeg, splits the PCM at quiet pauses, runs the bundled
Qwen3-ASR-1.7B GGUF through transcribe.cpp, and writes only the transcript as
Markdown.  Machine-readable progress lines go to stdout; diagnostics go to
stderr and never become part of the output file.
"""
from __future__ import annotations

import argparse
import ctypes
import glob
from html.parser import HTMLParser
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
import wave
from pathlib import Path
from typing import Any, Iterable, Sequence

ENGINE_DIR = Path(__file__).resolve().parent
RESOURCES_DIR = ENGINE_DIR.parent
PYDEPS_DIR = ENGINE_DIR / "pydeps"
if str(PYDEPS_DIR) not in sys.path:
    sys.path.insert(0, str(PYDEPS_DIR))

import numpy as np

EVENT_PREFIX = "QASR_EVENT "
DEFAULT_MODEL = RESOURCES_DIR / "models" / "Qwen3-ASR-1.7B-Q6_K.gguf"
DEFAULT_FFMPEG = RESOURCES_DIR / "tools" / "ffmpeg.exe"
SAMPLE_RATE = 16000
CHUNK_TARGET_SEC = 100.0
CHUNK_SEARCH_SEC = 12.0
MIN_TAIL_SEC = 20.0
HISTORY_SCHEMA_VERSION = 1
MAX_EPISODE_HTML_BYTES = 5 * 1024 * 1024

_DLL_DIRECTORIES: list[Any] = []
_CUDA_LIBRARIES: list[Any] = []


class WorkerError(Exception):
    """A failure whose message is suitable for the desktop UI."""

    def __init__(self, code: str, message: str, detail: str = "") -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.detail = detail


def _configure_streams() -> None:
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="backslashreplace", newline="\n")
        except (AttributeError, ValueError):
            pass


def emit(event_type: str, **fields: Any) -> None:
    payload = {"type": event_type, **fields}
    sys.stdout.write(EVENT_PREFIX + json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n")
    sys.stdout.flush()


def log(message: str) -> None:
    sys.stderr.write(message.rstrip() + "\n")
    sys.stderr.flush()


def cleanup_stale_workdirs() -> None:
    """Remove audio work folders left behind when an earlier run was killed."""
    for old in ENGINE_DIR.glob("qwen3-asr-*"):
        try:
            if old.is_dir():
                shutil.rmtree(old)
                log(f"Removed stale work directory: {old.name}")
        except OSError as exc:
            log(f"Could not remove stale work directory {old.name}: {exc}")


def choose_backend_kind(available: Iterable[str], requested: str = "auto") -> str:
    available_set = set(available)
    requested = (requested or "auto").lower()
    if requested != "auto":
        if requested not in available_set:
            raise WorkerError(
                "BACKEND_UNAVAILABLE",
                f"当前电脑无法使用 {requested.upper()} 推理后端，请改用自动模式。",
            )
        return requested
    for kind in ("cuda", "vulkan", "cpu"):
        if kind in available_set:
            return kind
    raise WorkerError("NO_BACKEND", "没有找到可用的本地推理后端。")


def _quietest_cut(
    samples: np.ndarray,
    lo: int,
    hi: int,
    sample_rate: int,
    target_center: int,
) -> int:
    """Return the centre of the lowest-energy short window in [lo, hi]."""
    frame_len = max(1, int(sample_rate * 0.08))
    hop = max(1, int(sample_rate * 0.02))
    val_end = min(len(samples), hi + frame_len)
    starts = np.arange(lo, hi + 1, hop, dtype=np.int64)
    starts = starts[starts + frame_len <= val_end]
    if len(starts) == 0:
        return int(max(0, min(len(samples), target_center)))
    region = samples[lo:val_end].astype(np.float64)
    prefix = np.concatenate(([0.0], np.cumsum(region * region)))
    offsets = starts - lo
    energies = prefix[offsets + frame_len] - prefix[offsets]
    centers = starts + frame_len // 2
    distances = np.abs(centers - target_center)
    winner = int(np.lexsort((distances, energies))[0])
    return int(min(hi, centers[winner]))


def plan_chunks(
    samples: np.ndarray,
    sample_rate: int,
    target_sec: float = CHUNK_TARGET_SEC,
    search_sec: float = CHUNK_SEARCH_SEC,
    min_tail_sec: float = MIN_TAIL_SEC,
) -> list[tuple[int, int]]:
    """Split a recording at low-energy pauses, covering every sample once.

    A recording no longer than target + search is kept intact.  Longer ones
    are cut around the preferred target duration, inside a search window; the
    quietest 80 ms window wins, with the choice nearest the target breaking
    ties.  The final remainder is never forced into a tiny fragment.
    """
    total = int(len(samples))
    if total == 0:
        return []
    target_i = int(target_sec * sample_rate)
    search_i = int(search_sec * sample_rate)
    min_tail_i = int(min_tail_sec * sample_rate)
    if target_i <= 0 or search_i < 0 or total <= target_i + search_i:
        return [(0, total)]

    ranges: list[tuple[int, int]] = []
    start = 0
    while total - start > target_i + search_i:
        lo = start + max(1, target_i - search_i)
        hi = min(start + target_i + search_i, total - min_tail_i)
        if hi <= lo:
            hi = min(total - 1, start + target_i + search_i)
        cut = _quietest_cut(samples, lo, hi, sample_rate, start + target_i)
        cut = max(start + 1, min(total - 1, cut))
        ranges.append((start, cut))
        start = cut
    ranges.append((start, total))
    return ranges


def format_transcript(texts: Sequence[str]) -> str:
    paragraphs = [text.strip() for text in texts if text and text.strip()]
    if not paragraphs:
        return ""
    return "\n\n".join(paragraphs) + "\n"


class _JsonLdParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._active = False
        self._attrs: dict[str, str] = {}
        self._buffer: list[str] = []
        self.blocks: list[tuple[dict[str, str], str]] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() == "script":
            values = {key.lower(): (value or "") for key, value in attrs}
            if values.get("type", "").lower() == "application/ld+json":
                self._active = True
                self._attrs = values
                self._buffer = []

    def handle_data(self, data: str) -> None:
        if self._active:
            self._buffer.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._active:
            self.blocks.append((self._attrs, "".join(self._buffer)))
            self._active = False
            self._attrs = {}
            self._buffer = []


def extract_xiaoyuzhou_url(text: str) -> str:
    """Return a canonical episode URL from a pasted link or shared text."""
    match = re.search(
        r"https?://(?:www\.)?xiaoyuzhoufm\.com/episode/([0-9A-Za-z]+)",
        text or "",
        flags=re.IGNORECASE,
    )
    if not match:
        raise WorkerError(
            "URL_INVALID",
            "请粘贴小宇宙单集链接，例如 https://www.xiaoyuzhoufm.com/episode/…",
        )
    return f"https://www.xiaoyuzhoufm.com/episode/{match.group(1)}"


def parse_xiaoyuzhou_html(html_text: str) -> dict[str, str]:
    """Extract the PodcastEpisode JSON-LD embedded in a Xiaoyuzhou page."""
    parser = _JsonLdParser()
    parser.feed(html_text)
    parser.close()
    documents: list[tuple[dict[str, str], dict[str, Any]]] = []
    for attrs, body in parser.blocks:
        try:
            value = json.loads(body)
        except (ValueError, TypeError):
            continue
        if isinstance(value, dict):
            documents.append((attrs, value))
    chosen: dict[str, Any] | None = None
    for attrs, value in documents:
        if attrs.get("name", "").lower() == "schema:podcast-show" or value.get("@type") == "PodcastEpisode":
            chosen = value
            break
    if chosen is None:
        raise WorkerError("META_NOT_FOUND", "这个页面里没有找到小宇宙节目的结构化数据，请确认是单集链接。")

    title = str(chosen.get("name") or "").strip()
    description = str(chosen.get("description") or "").replace("\r\n", "\n").replace("\r", "\n").strip()
    media = chosen.get("associatedMedia") or {}
    if isinstance(media, list):
        media = media[0] if media else {}
    audio_url = str(media.get("contentUrl") or "").strip() if isinstance(media, dict) else ""
    if not title or not audio_url:
        raise WorkerError("META_INVALID", "节目页面缺少标题或音频下载地址。")
    parsed = urllib.parse.urlsplit(audio_url)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https" or not (host == "xyzcdn.net" or host.endswith(".xyzcdn.net")):
        raise WorkerError("META_INVALID", "节目给出的音频地址不在受信任的 xyzcdn.net 域名下。")
    series = chosen.get("partOfSeries") or {}
    podcast = str(series.get("name") or "").strip() if isinstance(series, dict) else ""
    source_url = str(chosen.get("url") or "").strip()
    return {
        "title": title,
        "description": description,
        "audioUrl": audio_url,
        "sourceUrl": source_url,
        "podcast": podcast,
        "datePublished": str(chosen.get("datePublished") or ""),
        "timeRequired": str(chosen.get("timeRequired") or ""),
    }


def fetch_episode_info(url: str) -> dict[str, str]:
    canonical = extract_xiaoyuzhou_url(url)
    request = urllib.request.Request(
        canonical,
        headers={
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
            "Accept": "text/html,application/xhtml+xml",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.6",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read(MAX_EPISODE_HTML_BYTES + 1)
            charset = response.headers.get_content_charset() or "utf-8"
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        raise WorkerError("URL_FETCH_FAILED", "无法获取小宇宙页面，请检查网络连接或链接是否有效。", str(exc)) from exc
    if len(raw) > MAX_EPISODE_HTML_BYTES:
        raise WorkerError("META_INVALID", "小宇宙页面响应过大，已停止解析。")
    try:
        html_text = raw.decode(charset, errors="replace")
    except LookupError:
        html_text = raw.decode("utf-8", errors="replace")
    info = parse_xiaoyuzhou_html(html_text)
    # The requested canonical link is what the user wants to reopen later even
    # if the HTML omits or rewrites its own url field.
    info["sourceUrl"] = canonical
    return info


def download_audio(
    url: str,
    destination: Path,
    progress: Any = None,
    referer: str | None = None,
) -> int:
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
        "Accept": "*/*",
    }
    if referer:
        headers["Referer"] = referer
    request = urllib.request.Request(url, headers=headers)
    received = 0
    total = 0
    last_report = 0.0
    try:
        with urllib.request.urlopen(request, timeout=45) as response:
            raw_total = response.headers.get("Content-Length")
            try:
                total = max(0, int(raw_total)) if raw_total else 0
            except ValueError:
                total = 0
            if progress:
                progress(0, total)
            with open(destination, "wb") as output:
                while True:
                    chunk = response.read(1024 * 1024)
                    if not chunk:
                        break
                    output.write(chunk)
                    received += len(chunk)
                    now = time.monotonic()
                    if progress and (now - last_report >= 0.1 or (total and received >= total)):
                        progress(received, total)
                        last_report = now
                if total and received < total:
                    raise OSError(f"incomplete download: got {received} of {total} bytes")
            if progress and received != 0 and (not total or last_report == 0.0):
                progress(received, total or None)
    except WorkerError:
        raise
    except (urllib.error.URLError, TimeoutError, OSError) as exc:
        try:
            destination.unlink(missing_ok=True)
        except OSError:
            pass
        raise WorkerError("AUDIO_DOWNLOAD_FAILED", "节目音频下载失败，请检查网络连接后重试。", str(exc)) from exc
    return received


def make_safe_stem(title: str, max_length: int = 80) -> str:
    """A readable Windows filename stem derived from a podcast episode title."""
    clean = re.sub(r'[\x00-\x1f\x7f<>:"/\\|?*]+', "_", title.strip())
    clean = re.sub(r"[ \t]+", " ", clean).strip(" .")
    if not clean:
        clean = "未命名播客"
    reserved = {"CON", "PRN", "AUX", "NUL", "COM1", "COM2", "COM3", "COM4", "LPT1", "LPT2", "LPT3"}
    if clean.split(".")[0].upper() in reserved:
        clean = "_" + clean
    clean = clean[:max_length].rstrip(" .")
    return clean or "未命名播客"


def unique_output_path(directory: Path, stem: str, suffix: str = ".md") -> Path:
    for attempt in range(1000):
        extra = "" if attempt == 0 else f" ({attempt + 1})"
        candidate = directory / f"{stem}{extra}{suffix}"
        if not candidate.exists():
            return candidate
    raise WorkerError("OUTPUT_WRITE_FAILED", "应用输出目录中无法分配唯一的文件名。")


def save_history_entry(history_dir: Path, fields: dict[str, Any]) -> str:
    """Persist one self-contained, append-only history record as JSON."""
    history_dir = Path(history_dir).resolve()
    history_dir.mkdir(parents=True, exist_ok=True)
    for _ in range(20):
        stamp = time.strftime("%Y%m%dT%H%M%S", time.gmtime())
        history_id = f"{stamp}-{secrets.token_hex(4)}"
        record = {
            "schemaVersion": HISTORY_SCHEMA_VERSION,
            "id": history_id,
            "createdAt": int(time.time() * 1000),
            **fields,
        }
        target = history_dir / f"{history_id}.json"
        try:
            with open(target, "x", encoding="utf-8", newline="\n") as stream:
                json.dump(record, stream, ensure_ascii=False, indent=2)
                stream.write("\n")
                stream.flush()
                os.fsync(stream.fileno())
            return history_id
        except FileExistsError:
            continue
        except OSError as exc:
            raise WorkerError("HISTORY_WRITE_FAILED", "无法写入本地转写历史。", str(exc)) from exc
    raise WorkerError("HISTORY_WRITE_FAILED", "无法为本地转写历史分配唯一编号。")


def write_transcript(output_path: Path, texts: Sequence[str]) -> str:
    content = format_transcript(texts)
    if not content:
        raise WorkerError("EMPTY_RESULT", "没有识别到可转写的语音内容。")
    output_path = output_path.resolve()
    if output_path.exists():
        raise WorkerError("OUTPUT_EXISTS", "同名转写稿已经存在，为避免覆盖已停止保存。")
    try:
        output_path.parent.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise WorkerError(
            "OUTPUT_WRITE_FAILED",
            "无法在原文件旁边保存 Markdown。",
            f"cannot create directory {output_path.parent}: {exc}",
        ) from exc

    created = False
    try:
        # Create the final file exclusively ("x").  Do not use tempfile's
        # random-name retry loop here: on Windows a directory ACL refusal is
        # reported as PermissionError, which tempfile treats like a collision
        # and retries thousands of times, pinning a CPU core at 99%.
        with open(output_path, "x", encoding="utf-8", newline="\n") as stream:
            created = True
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
    except FileExistsError as exc:
        raise WorkerError("OUTPUT_EXISTS", "同名转写稿已经存在，为避免覆盖已停止保存。") from exc
    except OSError as exc:
        if created:
            try:
                output_path.unlink()
            except OSError:
                pass
        raise WorkerError(
            "OUTPUT_WRITE_FAILED",
            "无法在原文件旁边保存 Markdown。",
            str(exc),
        ) from exc
    return content


def save_transcript(
    output_path: Path,
    texts: Sequence[str],
    fallback_dir: Path | None = None,
) -> tuple[Path, str]:
    """Write beside the source when allowed, otherwise into the app's folder.

    The returned path is the file actually written.  Security software on
    some Windows machines lets a user save in a folder but denies the bundled
    Python executable there; the app-owned fallback keeps transcription
    useful instead of failing (or spinning) at 99%.
    """
    output_path = output_path.resolve()
    try:
        content = write_transcript(output_path, texts)
        return output_path, content
    except WorkerError as exc:
        if exc.code != "OUTPUT_WRITE_FAILED":
            raise
        original_error = exc

    fallback = (fallback_dir or (ENGINE_DIR / "outputs")).resolve()
    try:
        fallback.mkdir(parents=True, exist_ok=True)
    except OSError as exc:
        raise WorkerError(
            "OUTPUT_WRITE_FAILED",
            "无法保存转写稿：原文件所在文件夹和应用输出目录都不可写，请检查权限或剩余空间。",
            f"source: {original_error.detail}; fallback directory {fallback}: {exc}",
        ) from exc

    for attempt in range(1000):
        suffix = "" if attempt == 0 else f" ({attempt + 1})"
        candidate = fallback / f"{output_path.stem}{suffix}{output_path.suffix}"
        try:
            content = write_transcript(candidate, texts)
            log(
                f"Output folder was not writable ({original_error.detail}); "
                f"saved app-owned fallback {candidate}"
            )
            return candidate.resolve(), content
        except WorkerError as exc:
            if exc.code == "OUTPUT_EXISTS":
                continue
            raise WorkerError(
                "OUTPUT_WRITE_FAILED",
                "无法保存转写稿：原文件所在文件夹和应用输出目录都不可写，请检查权限或剩余空间。",
                f"source: {original_error.detail}; fallback {candidate}: {exc.detail or exc.message}",
            ) from exc
    raise WorkerError("OUTPUT_WRITE_FAILED", "应用输出目录中无法分配唯一的文件名。")


def decode_audio(ffmpeg_path: Path, input_path: Path, wav_path: Path) -> None:
    if not ffmpeg_path.is_file():
        raise WorkerError("FFMPEG_MISSING", "找不到内置的音频解码器，请重新安装本工具。")
    command = [
        str(ffmpeg_path),
        "-hide_banner",
        "-loglevel",
        "error",
        "-nostdin",
        "-y",
        "-i",
        str(input_path),
        "-vn",
        "-sn",
        "-dn",
        "-map",
        "0:a:0",
        "-ac",
        "1",
        "-ar",
        str(SAMPLE_RATE),
        "-c:a",
        "pcm_s16le",
        str(wav_path),
    ]
    creation_flags = getattr(subprocess, "CREATE_NO_WINDOW", 0)
    try:
        completed = subprocess.run(
            command,
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
            creationflags=creation_flags,
            check=False,
        )
    except OSError as exc:
        raise WorkerError("INPUT_UNREADABLE", "无法启动音频解码器，无法读取这个文件。", str(exc)) from exc
    if completed.returncode != 0:
        detail = completed.stderr.decode("utf-8", errors="replace").strip()
        log("FFmpeg decode failed:\n" + detail[-3000:])
        raise WorkerError(
            "INPUT_UNREADABLE",
            "无法读取这个音频或视频文件。请确认文件没有损坏，并且里面包含可播放的音轨。",
            detail[-800:],
        )


def read_pcm(wav_path: Path) -> np.ndarray:
    try:
        with wave.open(str(wav_path), "rb") as wav:
            if wav.getnchannels() != 1 or wav.getframerate() != SAMPLE_RATE or wav.getsampwidth() != 2:
                raise WorkerError("DECODE_FAILED", "解码后的音频格式异常，无法送入本地模型。")
            raw = wav.readframes(wav.getnframes())
    except WorkerError:
        raise
    except (OSError, EOFError, wave.Error) as exc:
        raise WorkerError("DECODE_FAILED", "解码后的音频无法读取，文件里可能没有可转写的声音。", str(exc)) from exc
    samples = np.frombuffer(raw, dtype="<i2")
    if len(samples) == 0:
        raise WorkerError("INPUT_EMPTY", "没有检测到可转写的音频内容。")
    return samples


def _configure_cuda_runtime() -> None:
    """Use LM Studio's CUDA runtime DLLs when present; Vulkan/CPU stay portable."""
    if os.name != "nt":
        return
    candidates: list[Path] = [ENGINE_DIR / "cuda-vendor"]
    userprofile = os.environ.get("USERPROFILE")
    if userprofile:
        vendor_root = Path(userprofile) / ".lmstudio" / "extensions" / "backends" / "vendor"
        candidates.extend(Path(p) for p in sorted(glob.glob(str(vendor_root / "win-llama-cuda12-vendor-*"))))
        candidates.append(vendor_root / "win-llama-cuda12-vendor-v2")
    required = ("cudart64_12.dll", "cublasLt64_12.dll", "cublas64_12.dll")
    vendor: Path | None = None
    seen: set[str] = set()
    for candidate in candidates:
        key = str(candidate).lower()
        if key in seen:
            continue
        seen.add(key)
        if all((candidate / name).is_file() for name in required):
            vendor = candidate
            break
    if vendor is None:
        return
    try:
        _DLL_DIRECTORIES.append(os.add_dll_directory(str(vendor)))
        os.environ["PATH"] = str(vendor) + os.pathsep + os.environ.get("PATH", "")
        for name in required[1:] + required[:1]:
            _CUDA_LIBRARIES.append(ctypes.WinDLL(str(vendor / name)))
        log(f"CUDA runtime found: {vendor}")
    except OSError as exc:
        log(f"CUDA runtime could not be loaded, falling back: {exc}")


def _load_transcribe() -> Any:
    _configure_cuda_runtime()
    try:
        import transcribe_cpp  # type: ignore
    except Exception as exc:
        raise WorkerError(
            "ENGINE_MISSING",
            "本地转写引擎加载失败，请重新安装本工具。",
            f"{type(exc).__name__}: {exc}",
        ) from exc
    return transcribe_cpp


def _model_for_backend(
    transcribe_cpp: Any,
    model_path: Path,
    requested: str,
) -> tuple[Any, str, Any]:
    try:
        devices = list(transcribe_cpp.backends())
    except Exception as exc:
        raise WorkerError("ENGINE_MISSING", "无法检测本机的推理设备，请重新安装本工具。", str(exc)) from exc
    kind = choose_backend_kind((device.kind for device in devices), requested)
    device = next(device for device in devices if device.kind == kind)
    if not model_path.is_file():
        raise WorkerError("MODEL_MISSING", "找不到 Qwen3-ASR 模型文件，请重新安装本工具。")
    try:
        model = transcribe_cpp.Model(model_path, device=device)
    except Exception as exc:
        # A broken GPU driver should not make the CPU path unusable.
        if kind != "cpu":
            log(f"{kind} model load failed: {type(exc).__name__}: {exc}")
            try:
                cpu = next(device for device in devices if device.kind == "cpu")
                model = transcribe_cpp.Model(model_path, device=cpu)
                kind = "cpu"
                device = cpu
            except Exception as cpu_exc:
                raise WorkerError("MODEL_LOAD_FAILED", "本地模型加载失败。", str(cpu_exc)) from cpu_exc
        else:
            raise WorkerError("MODEL_LOAD_FAILED", "本地模型加载失败。", str(exc)) from exc
    return model, kind, device


def run_job(args: argparse.Namespace) -> int:
    url_source = getattr(args, "url", None)
    url_mode = bool(url_source)
    input_path = Path(args.input).resolve() if not url_mode else None
    output_path = Path(args.output).resolve() if getattr(args, "output", "") else None
    model_path = Path(args.model).resolve()
    ffmpeg_path = Path(args.ffmpeg).resolve()
    started = time.monotonic()
    episode: dict[str, str] | None = None

    if url_mode:
        try:
            extract_xiaoyuzhou_url(url_source)
        except WorkerError:
            raise
    elif input_path is None or not input_path.is_file():
        raise WorkerError("INPUT_NOT_FOUND", "找不到刚拖入的文件，它可能已被移动或删除。")
    if output_path is not None and output_path.exists():
        raise WorkerError("OUTPUT_EXISTS", "同名转写稿已经存在，为避免覆盖已停止保存。")
    if not url_mode and output_path is None:
        raise WorkerError("OUTPUT_REQUIRED", "缺少本地转写的输出路径。")

    with tempfile.TemporaryDirectory(prefix="qwen3-asr-") as temporary:
        temporary_dir = Path(temporary)
        wav_path = temporary_dir / "audio_16k_mono.wav"
        if url_mode:
            emit("stage", stage="resolve", label="正在解析小宇宙节目页面…", percent=1)
            episode = fetch_episode_info(url_source)
            log(f"Xiaoyuzhou episode: {episode['title']} / {episode['podcast']} / {episode['audioUrl']}")
            emit("metadata", **episode)
            suffix = Path(urllib.parse.urlsplit(episode["audioUrl"]).path).suffix.lower()
            if not re.fullmatch(r"\.[a-z0-9]{1,8}", suffix):
                suffix = ".m4a"
            input_path = temporary_dir / f"podcast_audio{suffix}"
            emit(
                "stage",
                stage="download",
                label="正在下载节目音频…",
                percent=2,
                audio_url=episode["audioUrl"],
            )
            last_download_percent = -1

            def report_download(received: int, total: int | None) -> None:
                nonlocal last_download_percent
                if total and total > 0:
                    percent = min(10, 2 + int(8 * received / total))
                else:
                    percent = 2
                if percent != last_download_percent:
                    last_download_percent = percent
                    emit(
                        "download",
                        received_bytes=received,
                        total_bytes=total or 0,
                        percent=percent,
                    )

            download_audio(episode["audioUrl"], input_path, report_download, referer=episode["sourceUrl"])
            output_dir = Path(args.fallback_dir).resolve() if args.fallback_dir else (ENGINE_DIR / "outputs")
            try:
                output_dir.mkdir(parents=True, exist_ok=True)
            except OSError as exc:
                raise WorkerError("OUTPUT_WRITE_FAILED", "无法创建应用输出目录。", str(exc)) from exc
            output_path = unique_output_path(output_dir, make_safe_stem(episode["title"]) + "_转写")

        assert input_path is not None and output_path is not None
        emit("stage", stage="decode", label="正在从音频中提取声音…", percent=11)
        decode_audio(ffmpeg_path, input_path, wav_path)
        samples = read_pcm(wav_path)
        duration_sec = len(samples) / SAMPLE_RATE
        ranges = plan_chunks(samples, SAMPLE_RATE)
        log(
            f"Audio: {duration_sec:.2f}s, {len(samples)} samples; "
            f"{len(ranges)} chunks: " + ", ".join(f"{(b-a)/SAMPLE_RATE:.1f}s" for a, b in ranges)
        )
        emit(
            "stage",
            stage="decode_done",
            label=f"音频时长 {int(duration_sec // 60):02d}:{int(duration_sec % 60):02d}，准备加载模型…",
            percent=12,
            duration_sec=round(duration_sec, 2),
            total=len(ranges),
        )
        emit("stage", stage="model", label="正在加载本地 Qwen3-ASR 模型…", percent=13)
        transcribe_cpp = _load_transcribe()
        model, backend, device = _model_for_backend(transcribe_cpp, model_path, args.backend)
        log(f"Using {backend} ({device.name}) for {model.arch} / {model.variant}")
        try:
            texts: list[str] = []
            languages: list[str] = []
            total = len(ranges)
            transcription_started = time.monotonic()
            with model.session() as session:
                for index, (start, end) in enumerate(ranges, 1):
                    pcm = samples[start:end].astype(np.float32) / np.float32(32768.0)
                    result = session.run(pcm)
                    text = (result.text or "").strip()
                    if text:
                        texts.append(text)
                    if getattr(result, "language", None):
                        languages.append(str(result.language))
                    elapsed = time.monotonic() - transcription_started
                    eta = (elapsed / index) * (total - index)
                    percent = 16 + int(82 * index / total)
                    emit(
                        "progress",
                        stage="transcribe",
                        completed=index,
                        total=total,
                        percent=min(98, percent),
                        elapsed_sec=round(elapsed, 1),
                        eta_sec=round(max(0.0, eta), 1),
                        detected_language=languages[-1] if languages else "",
                    )
        except WorkerError:
            raise
        except Exception as exc:
            raise WorkerError(
                "TRANSCRIBE_FAILED",
                "本地模型转写时出错，请重试；若反复出现，请查看应用日志。",
                f"{type(exc).__name__}: {exc}",
            ) from exc
        finally:
            try:
                model.close()
            except Exception:
                pass

        emit("stage", stage="save", label="正在整理并保存 Markdown…", percent=99)
        fallback_dir = Path(args.fallback_dir).resolve() if args.fallback_dir else None
        saved_path, content = save_transcript(output_path, texts, fallback_dir)
        language = max(set(languages), key=languages.count) if languages else ""
        elapsed_sec = round(time.monotonic() - started, 1)
        if episode is not None:
            title = episode["title"]
            source_url = episode["sourceUrl"]
            source_name = Path(urllib.parse.unquote(urllib.parse.urlsplit(episode["audioUrl"]).path)).name
        else:
            title = input_path.stem
            source_url = str(input_path)
            source_name = input_path.name
        history_dir = Path(args.history_dir).resolve() if args.history_dir else (ENGINE_DIR / "history")
        history_fields: dict[str, Any] = {
            "title": title,
            "sourceType": "url" if episode is not None else "file",
            "source": source_url,
            "sourceName": source_name,
            "outputPath": str(saved_path),
            "text": content,
            "durationSec": round(duration_sec, 2),
            "elapsedSec": elapsed_sec,
            "characters": len(content.strip()),
            "chunks": len(ranges),
            "backend": backend,
            "language": language,
        }
        if episode is not None:
            history_fields["episode"] = episode
        try:
            history_id = save_history_entry(history_dir, history_fields)
        except Exception as history_exc:
            log(f"History could not be saved: {type(history_exc).__name__}: {history_exc}")
            history_id = ""
        emit(
            "result",
            output=str(saved_path),
            characters=len(content.strip()),
            chunks=len(ranges),
            duration_sec=round(duration_sec, 2),
            elapsed_sec=elapsed_sec,
            backend=backend,
            language=language,
            historyId=history_id,
            title=title,
            sourceType="url" if episode is not None else "file",
            percent=100,
        )
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description="Local Qwen3-ASR worker")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--input", help="audio or video file to transcribe")
    source.add_argument("--url", help="Xiaoyuzhou episode link to fetch, download and transcribe")
    parser.add_argument("--output", default="", help="Markdown output path for local input (never overwritten)")
    parser.add_argument("--model", default=str(DEFAULT_MODEL))
    parser.add_argument("--ffmpeg", default=str(DEFAULT_FFMPEG))
    parser.add_argument("--backend", default="auto", choices=("auto", "cuda", "vulkan", "cpu"))
    parser.add_argument("--fallback-dir", default="", help="app-owned output folder used when the source folder is not writable")
    parser.add_argument("--history-dir", default="", help="folder for persistent transcript history records")
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    _configure_streams()
    cleanup_stale_workdirs()
    args = build_parser().parse_args(argv)
    try:
        return run_job(args)
    except WorkerError as exc:
        log(f"WorkerError [{exc.code}]: {exc.message} {exc.detail}")
        emit("error", code=exc.code, message=exc.message)
        return 1
    except Exception as exc:  # keep an unexpected failure readable in the GUI
        log(traceback.format_exc())
        emit("error", code="ENGINE_ERROR", message=f"转写引擎遇到意外错误：{type(exc).__name__}: {exc}")
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
