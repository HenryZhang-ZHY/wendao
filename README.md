# 闻道 · Wendao

> 把录音和小宇宙播客，变成文字。

闻道（Wendao）是一款本地优先的 **Windows 语音转文字桌面应用**。把音频或视频拖进窗口，或者粘贴一个小宇宙单集链接，它会在本机用 Qwen3-ASR 完成转写，自动保存 Markdown，并把节目简介和转写全文留在可回看的本地历史中。界面基于 shadcn-nsh 的 shadcn/ui neutral 主题；链接任务还可以选择用自己的 DeepSeek API Key 先生成术语表和背景提示，再交给 Qwen。

![闻道首页](docs/screenshots/idle.png)

## 下载

预编译版本只发布 **Windows x64**，见 [Releases](https://github.com/HenryZhang-ZHY/wendao/releases/latest)。最新已发布版本是 **v1.1.0**；main 分支上的 v1.2.0 逐段实时预览源码已经就绪，但 Windows 发行包尚未发布。

- `Wendao-win64-v1.1.0.zip`：最新已发布完整便携包，约 2 GB，内含模型、运行时与 FFmpeg
- `Wendao-win64-v1.1.0.zip.sha256`：压缩包的 SHA-256 校验值

整个目录就是程序，**不要只把 exe 单独拷走**。解压后双击 `Wendao.exe`，不需要安装 Python、Node、LM Studio。不用 DeepSeek 也完全可以转写，不需要配置任何 API Key。

> 当前构建未做代码签名，首次启动时 Windows SmartScreen 可能显示未知发布者提示。可以核对上面的 SHA-256 后运行。

## 功能

- **本地文件转写**：拖入音频或视频，或从资源管理器的“打开方式”选择闻道；也支持把文件路径作为启动参数。
- **小宇宙单集链接**：粘贴单集 URL（整段分享文案也可以），从页面返回的 `schema:podcast-show` JSON-LD 中读取标题、节目简介和 `associatedMedia.contentUrl`，直接下载音频并转写。
- **可选的 DeepSeek 术语提示**：配置自己的 API Key 后，根据标题、播客名和简介生成一组专有名词词表与一段背景 prompt，供 Qwen3-ASR 的 `vocabulary` / `prompt` 使用；未配置或已关闭时完全跳过。
- **节目资料**：结果页同时显示播客名、发布日期、节目简介和音频直链，方便核对来源。
- **长录音分段**：在较安静的停顿处切分，约 1–2 分钟一段；显示完成段数、预计剩余时间，可随时取消。
- **边转写边阅读**：每完成一段，worker 立即单独发出 `partial` 事件，界面在正式保存 Markdown 之前就把这一段追加到右侧转写画布。默认自动跟随最新文字，也可以点“暂停跟随”先翻看前文，再点“继续跟随”回到最新段。
- **Markdown 与非覆盖保存**：本地文件优先保存到源文件同目录；重名自动使用 ` (2)`、` (3)`。源目录不可写或任务来自链接时，保存到应用自己的 `resources\engine\outputs\`，界面始终显示实际路径。
- **本地转写历史**：每次成功转写自动存一条独立 JSON 记录，包含完整正文、时长、字数和节目资料。关闭再打开应用仍可回看、复制全文或打开所在文件夹。
- **本机推理**：支持 CUDA、Vulkan 和 CPU 回退，不依赖在线转写 API。
- **shadcn/ui neutral 界面**：基于 shadcn-nsh 0.24.0，近黑与近白中性色、扁平表面、8 点控件与 14 点卡片；侧栏负责转写、历史与 BYOK 配置。

![小宇宙链接转写结果：节目简介、音频直链和转写全文](docs/screenshots/podcast-success.png)

![逐段实时转写：进度在左侧，已完成的第一段已显示在右侧](docs/screenshots/streaming.png)

![本地转写历史](docs/screenshots/history.png)

![DeepSeek BYOK 设置](docs/screenshots/deepseek-settings.png)

## 使用

### 转写本地文件

1. 把 `.m4a`、`.mp3`、`.wav`、`.flac`、`.mp4`、`.mov`、`.mkv` 等文件拖到窗口任意位置。
2. 等待进度走完。视频只取第一条音轨，画面会被忽略。每段完成后，右侧预览区立刻显示这一段文字；时间较长时可以暂停自动跟随去读前文。
3. 在结果页阅读、拖选或复制全文。Markdown 文件命名为 `原文件名_转写.md`；已有同名稿时绝不覆盖。

支持的扩展名：`m4a mp3 wav flac ogg oga opus aac wma amr aiff aif m4b mp4 m4v mov mkv webm avi wmv flv mpg mpeg ts mts m2ts 3gp`。只要内置 FFmpeg 能解出音轨即可转写。

### 转写小宇宙单集

1. 把 `https://www.xiaoyuzhoufm.com/episode/…` 粘贴到首页顶部输入框，按 Enter 或点“转写链接”。
2. 应用先读取节目标题、简介、发布日期和音频直链。若已在左下角开启 DeepSeek，会先根据简介生成词表和背景提示；否则直接进入下载与本地转写。
3. 完成后在左侧查看节目简介与音频直链，右侧查看全文。链接任务的 Markdown 保存为 `resources\engine\outputs\<节目标题>_转写.md`。

目前只接受小宇宙**单集页面**，不包括播客主页、节目列表、RSS 或其他播客平台。

### DeepSeek 智能提示（BYOK，可选）

点击左下角的 DeepSeek 状态按钮，可以填写自己的 API Key、选择模型（默认 `deepseek-flash`）并启用或暂停智能提示。它只影响小宇宙链接任务：

1. 解析标题、节目名和简介后，把这三项元数据发送到 `https://api.deepseek.com/chat/completions`，以 JSON Output 要求返回 `vocabulary` 和 `prompt`。
2. 词表会去除空项、重复项和过长条目，最多保留 40 项；prompt 会压缩空白并限制在 1000 字符内（请求中要求模型不超过约 160 字）。
3. worker 把词表传入 transcribe.cpp 的 `vocabulary`，把背景传入 `prompt`，再开始逐段 Qwen3-ASR 推理。生成结果会显示在进度与结果页，并与正文一起保存在历史中。
4. 没有配置 Key、关闭智能提示，或在网络不可用/未配置的非链接任务中，不发起任何 DeepSeek 请求。即使 DeepSeek 返回错误、限流或无效 JSON，也会显示原因并继续本地转写，不丢任务。

API Key 以当前 Windows 用户的 **DPAPI** 加密后存到 `resources\engine\settings.json`；界面只回传 `••••1234` 形式的提示和是否已配置，不回显完整 Key，也不会把 Key 写入转写历史。发送给 DeepSeek 的只有节目标题、播客名和简介，**音频与转写正文不会发送给 DeepSeek**。使用前请自行确认节目简介是否包含不便外传的内容。模型名可改成账户可用的其他 DeepSeek 模型。

### 历史记录

左侧的“历史记录”会列出本机所有成功的转写，按时间倒序排列。点选任意记录即可查看节目简介、音频直链、DeepSeek 词表和 prompt（若当时启用）以及转写全文，也可以复制或打开输出文件所在文件夹。

历史记录保存在应用目录的 `resources\engine\history\`，每条记录都包含正文，因此原 Markdown 被移动后仍可阅读。升级或移动应用时请保留这个目录。历史不会上传或云同步。

### 输出与隐私

- **转写稿正文**是纯文本 Markdown，只有文字和段落，不包含标题、时间戳、日志或调试信息。
- **本地文件任务不联网**。只有小宇宙链接任务会由 worker 直接 GET 节目 HTML（`www.xiaoyuzhoufm.com`）和其 CDN 音频（`*.xyzcdn.net`），以及仅在你启用 BYOK 时向 `api.deepseek.com` 发送标题、播客名和简介；音频与转写稿不会上传。
- 应用没有遥测。模型下载仅在从源码准备运行时时手动发生；发行包已内置所需模型和运行时。
- 取消或失败不会留下转写稿。取消时被强制结束的进程可能留下临时音频目录，下一次转写启动时会自动清理。

## 环境与已知限制

- 预编译发行版仅支持 **Windows x64**，未构建 ARM64、macOS 或 Linux 版本。
- 默认按 **CUDA → Vulkan → CPU** 选择推理后端。若机器上已有可用的 CUDA 运行库（例如 LM Studio 提供的 runtime）会优先使用；否则使用内置 Vulkan 后端，再回退 CPU。运行库不会被复制进发行包。
  - CUDA 通常最快；CPU 回退可能很慢；实际速度取决于显卡、驱动与音频长度。
- Qwen3-ASR 自动给出标点和数字，但同音字、专名、口音和背景音乐仍可能造成误识别；DeepSeek 词表和 prompt 只是识别偏置，不能保证全部拼对，正式引用前请核对原音频。
- 不做翻译、说话人分离、逐字时间戳或自动校对，也不会调用云端模型“润色”转写文本；可选的 DeepSeek 步骤只在转写前生成术语与上下文。
- 小宇宙页面的结构由第三方决定；页面改版或网络受限时会显示中文错误并停止，不会使用旧稿硬凑结果。

## 从源码构建

需要：Windows x64、[NSH](https://github.com/longbridge/nsh) `0.10.x`、Python 3.12、Git 和 PowerShell 5.1+。需要网络一次，以下载模型与第三方运行时。

```powershell
git clone https://github.com/HenryZhang-ZHY/wendao.git
cd wendao

# 1. 下载模型、CPython embeddable、FFmpeg、transcribe.cpp 与 NumPy 到被忽略的 resources\
powershell -ExecutionPolicy Bypass -File scripts\prepare_runtime.ps1

# 2. 类型检查、自动化测试、NSH 打包、拷齐资源并生成 ZIP 与 SHA-256
powershell -ExecutionPolicy Bypass -File scripts\package.ps1
```

如果 `python` 不在 PATH 中，可以传 `-Python C:\Path\python.exe` 给 `scripts\package.ps1`。发行物输出到 `dist\Wendao-win64-v<version>\` 和同名 `.zip`。

打包默认不会把本机的 `resources\engine\outputs\` 或 `history\` 放入发行物，避免把个人转写稿带进公开下载包。仅在进行个人原地升级时，才显式传 `-IncludeLocalHistory` 让脚本把旧版目录中的输出和历史复制到新版目录。

Git 仓库只保存源代码、测试、文档和许可；约 2 GB 的二进制运行时不入库。`scripts\prepare_runtime.ps1` 会从各上游项目下载：

- transcribe.cpp 0.6.0 的 Python binding 与 Windows 原生后端
- CPython 3.12.10 embeddable、NumPy 2.3.5、FFmpeg
- `handy-computer/Qwen3-ASR-1.7B-gguf` 的 Q6_K 转换（若本机 LM Studio 已有同文件则复用）

### 源码结构

```text
App.tsx                 入口：注册桌面生命周期，挂载窗口与 AppView
src/AppView.tsx         shadcn-nsh 界面：转写、进度、节目资料、历史、BYOK 设置
src/runner.ts           启动 PowerShell 桥，解析转写事件和设置读写协议
src/service.ts          界面与 worker 的类型契约
src/core.ts             URI 校验、输出命名、格式化
src/podcast.ts          小宇宙单集链接规范化
src/history.ts          历史记录校验、排序、读取与旧版输出迁移
src/intake.ts           “打开方式”和启动参数接收队列
src/lifecycle.ts        单实例窗口生命周期
components/ui/          由 shadcn-nsh CLI 复制、归项目所有的界面组件
lib/ui/、themes/        shadcn-nsh 运行时；theme.json 是 shadcn/ui neutral 主题
resources/engine/       worker.py 与 run_worker.ps1（受版本控制）
tests/test_worker.py    worker 的分段、保存、后端、链接解析、下载、历史和 DeepSeek 测试
tests/fixtures/         来自真实小宇宙页面的 JSON-LD HTML 测试夹具
scripts/                准备运行时、打包、图标生成
docs/screenshots/       界面截图
```

### 测试

```powershell
nsh check
nsh test                                      # 27 项 NSH 界面/工具测试
python -m unittest discover -s tests -v       # 25 项 worker 测试
```

自动化测试覆盖：链接规范化和真实 JSON-LD 解析、失败页面与缺失字段、HTTP 分块下载、逐段 `partial` 事件按顺序先于进度并跳过空段、提示参数应用于每段、实时预览与暂停/继续跟随、历史持久化与非覆盖、Windows 输出路径、权限错误不重试、源目录不可写时转存、链接输入和节目简介展示、历史列表与复制、窗口生命周期；BYOK 部分覆盖 Windows DPAPI 加密保存/读取/清除、保留旧 Key、禁用/未配置时不请求 DeepSeek、Chat Completions 请求格式、词表清洗、失败降级、设置界面与生成结果展示。

此外曾用真实 Windows 渲染后端完成端到端验证：20 秒 M4A 经应用自己的 worker 转写并保存，真实 worker 日志确认在 `progress` 与 `result` 之前发出 `partial`，且该段文字与最终 Markdown 完全一致；用户给出的小宇宙 96 分钟单集成功解析出 852 字简介和 89.3 MB 音频，完整下载并以 CUDA 转写 **59/59 段、35,874 字，用时约 216 秒**；新进程可重新读取本地历史，并可打开真实输出文件夹。v1.1.0 的设置对话框在真实 Windows 路径上通过 PowerShell/Python 桥保存过 DPAPI 密文、重新读取并成功清除；DeepSeek 请求/响应协议用本地模拟的 Chat Completions 端点验证，未使用任何人的真实 API Key。

## 技术栈与许可

- 界面：[NSH (Native Shell)](https://github.com/longbridge/nsh) 0.10.x，Win32 / Direct2D 原生窗口
- 界面组件：[shadcn-nsh](https://github.com/aningdev/shadcn-nsh) 0.24.0（复制到项目内），主题为 shadcn/ui neutral
- 推理：[transcribe.cpp](https://github.com/handy-computer/transcribe.cpp) 0.6.0 + [Qwen3-ASR-1.7B](https://huggingface.co/Qwen/Qwen3-ASR-1.7B) Q6_K GGUF
- 可选术语提示：DeepSeek Chat Completions API，由用户提供自己的 Key，不随项目分发
- 音频解码：FFmpeg（作为独立进程调用）
- 本项目自身源代码采用 [MIT License](LICENSE)，Copyright (c) 2026 Henry Zhang。

发行 ZIP 还包含采用各自许可证的第三方组件（Qwen3-ASR 模型、transcribe.cpp、CPython、NumPy、FFmpeg、NSH、shadcn-nsh 等）。详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与发行包内的 `licenses\`。其中 FFmpeg 可执行文件以 GPLv3 分发，本项目仅以独立进程调用它。

感谢 Qwen 团队、transcribe.cpp 作者、NSH 与 shadcn-nsh 项目提供的基础工作。
