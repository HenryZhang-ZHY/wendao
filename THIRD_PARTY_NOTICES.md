# Third-party components

Wendao (闻道) is a local desktop transcription app. Its own source code is in
this repository under the MIT license; the following third-party components
are redistributed with the portable Windows release.

| Component | Version / file | License | Project |
| --- | --- | --- | --- |
| Qwen3-ASR-1.7B, Q6_K GGUF | `Qwen3-ASR-1.7B-Q6_K.gguf` (handy-computer conversion) | Apache-2.0 (inherited from the base model) | <https://huggingface.co/Qwen/Qwen3-ASR-1.7B> |
| transcribe.cpp | 0.6.0, Python binding and native DLLs | MIT; bundled ggml/miniz/Silero VAD notices are in the package metadata | <https://github.com/handy-computer/transcribe.cpp> |
| CPython embeddable | 3.12.10, Windows x64 | Python Software Foundation License Version 2 | <https://www.python.org/> |
| NumPy | 2.3.5, Windows x64 wheel | BSD-3-Clause | <https://numpy.org/> |
| FFmpeg | `ffmpeg.exe`, version N-92722-gf22fcd4483 | GPLv3 (`--enable-gpl --enable-version3`) | <https://ffmpeg.org/> |
| NSH / Native Shell runtime | 0.10.1, embedded in `Wendao.exe` | Apache-2.0 | <https://github.com/longbridge/nsh> |
| shadcn-nsh | 0.24.0, copied UI components under `components/ui` and `lib/ui` | MIT; adapted NSH gallery parts Apache-2.0; Lucide icon paths ISC, Feather-derived parts MIT | <https://github.com/aningdev/shadcn-nsh> |

The license texts shipped by the Python packages are kept in
`resources/engine/pydeps/*.dist-info/` and `resources/python/LICENSE.txt`.
The GPLv3 text for the bundled FFmpeg executable is in
`licenses/FFmpeg-GPLv3.txt`; FFmpeg source is available from
<https://github.com/FFmpeg/FFmpeg>. FFmpeg is invoked only as a separate helper
process to extract a mono 16 kHz WAV from the selected local file.
The shadcn-nsh license and its NOTICE (covering Apache-2.0 adapted parts,
Lucide ISC paths and Feather MIT-derived icons) are in
`licenses/shadcn-nsh-LICENSE.txt` and `licenses/shadcn-nsh-NOTICE.txt`.

## Optional CUDA runtime

The worker uses the CUDA runtime DLLs (`cudart64_12.dll`, `cublas64_12.dll`,
`cublasLt64_12.dll`) that are already installed by LM Studio when they are
available on the machine, for faster inference on NVIDIA GPUs. They are not
redistributed in this archive. Without them the package automatically uses
Vulkan or, as a last resort, the CPU backend; neither path uploads audio.

## Optional DeepSeek API

DeepSeek is not bundled and no DeepSeek API key is included. If the user
configures their own key, the worker sends the episode title, podcast name and
show notes to `https://api.deepseek.com` to generate transcription hints. The
API key is encrypted for the current Windows user with DPAPI and stored only
in the local `resources\engine\settings.json`. Without a configured key (or
when disabled) no DeepSeek request is made.
