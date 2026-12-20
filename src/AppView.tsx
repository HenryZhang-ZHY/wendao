import { Clipboard, effect, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { openPath } from "nsh/desktop";
import fs from "fs/promises";
import { dirname } from "path";
import {
  formatBytes,
  formatDuration,
  formatElapsed,
  inspectDroppedUri,
  nextOutputPath,
} from "./core";
import {
  EpisodeInfo,
  TranscriptionEvent,
  TranscriptionResult,
  TranscriptionRun,
  TranscriptionService,
  TranscriptionServiceError,
} from "./service";
import { nameFromLocalPath, pendingOpenPaths, takePendingOpenPath } from "./intake";
import { HistoryEntry, formatHistoryDate, loadHistory as loadStoredHistory } from "./history";
import { normalizeXiaoyuzhouUrl } from "./podcast";

const FONT = '"Segoe UI Variable Display", "Microsoft YaHei UI", "Segoe UI", sans-serif';
const C = {
  bg: "#08111F",
  surface: "#0E1A2C",
  surfaceRaised: "#122239",
  surfaceHover: "#182C47",
  border: "#243750",
  borderSoft: "#1A2B43",
  text: "#F4F7FB",
  textSoft: "#DEE7F2",
  muted: "#95A8C0",
  faint: "#6B809C",
  accent: "#5FE3C0",
  accentStrong: "#2DD4BF",
  accentInk: "#06211F",
  accentDim: "#0D3435",
  accentBorder: "#23655F",
  danger: "#FF9A88",
  dangerDim: "#361B23",
  dangerBorder: "#813D4B",
  amber: "#F8C66B",
};

type Phase = "idle" | "working" | "success" | "error";

function TinyWave(props: { color: string; maxHeight: number; barWidth: number; gap: number }) {
  const unit = props.maxHeight / 36;
  const bar = (height: number) => (
    <View
      style={{
        width: props.barWidth,
        height: Math.round(height * unit),
        borderRadius: props.barWidth / 2,
        backgroundColor: props.color,
      }}
    />
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: props.gap }}>
      {bar(12)}
      {bar(24)}
      {bar(36)}
      {bar(20)}
      {bar(29)}
      {bar(14)}
    </View>
  );
}

function BrandMark(props: { size: number }) {
  return (
    <View
      style={{
        width: props.size,
        height: props.size,
        borderRadius: Math.round(props.size * 0.29),
        backgroundColor: C.accent,
        alignItems: "center",
        justifyContent: "center",
        boxShadow: [{ x: 0, y: 8, blur: 22, spread: -7, color: "#705FE3C0" }],
      }}
    >
      <TinyWave
        color={C.accentInk}
        maxHeight={Math.round(props.size * 0.48)}
        barWidth={props.size >= 72 ? 6 : 3.5}
        gap={props.size >= 72 ? 5 : 3}
      />
    </View>
  );
}

function Button(props: {
  label: string | (() => string);
  onPress: () => void;
  kind?: "primary" | "secondary" | "quiet";
  testID?: string;
}) {
  const value = () => (typeof props.label === "function" ? props.label() : props.label);
  const primary = props.kind === "primary";
  const quiet = props.kind === "quiet";
  return (
    <View
      role="button"
      focusable
      accessibilityLabel={value()}
      testID={props.testID}
      onPress={props.onPress}
      style={{
        paddingHorizontal: 19,
        paddingVertical: 12,
        borderRadius: 12,
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: primary ? C.accent : quiet ? "transparent" : C.surfaceRaised,
        borderWidth: primary ? 0 : 1,
        borderColor: quiet ? C.borderSoft : C.border,
      }}
      hoverStyle={{
        backgroundColor: primary ? "#79F2D2" : quiet ? C.surface : C.surfaceHover,
        borderColor: C.accentBorder,
      }}
      activeStyle={{ opacity: 0.72 }}
    >
      <Text
        style={{
          fontFamily: FONT,
          fontSize: 14.5,
          fontWeight: "600",
          color: primary ? C.accentInk : quiet ? C.muted : C.textSoft,
          numberOfLines: 1,
        }}
      >
        {value()}
      </Text>
    </View>
  );
}

function Header(props: { historyCount: number; historyActive: boolean; onHistory: () => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
        <BrandMark size={46} />
        <View style={{ gap: 2 }}>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 10.5,
              lineHeight: 15,
              fontWeight: "700",
              letterSpacing: 2.2,
              color: C.accent,
            }}
          >
            WENDAO · 闻道
          </Text>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 21,
              lineHeight: 29,
              fontWeight: "700",
              color: C.text,
            }}
          >
            本地语音转文字
          </Text>
        </View>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View
          role="button"
          testID="history-button"
          accessibilityLabel="打开转写历史"
          onPress={props.onHistory}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 7,
            paddingHorizontal: 13,
            paddingVertical: 8,
            borderRadius: 99,
            backgroundColor: props.historyActive ? C.accentDim : C.surface,
            borderWidth: 1,
            borderColor: props.historyActive ? C.accentBorder : C.border,
          }}
          hoverStyle={{ backgroundColor: C.surfaceHover, borderColor: C.accentBorder }}
          activeStyle={{ opacity: 0.72 }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 12.5, fontWeight: "600", color: props.historyActive ? C.accent : C.textSoft }}>
            {`历史记录${props.historyCount > 0 ? ` · ${props.historyCount}` : ""}`}
          </Text>
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 13,
            paddingVertical: 8,
            borderRadius: 99,
            backgroundColor: "#0C252B",
            borderWidth: 1,
            borderColor: "#1D4A49",
          }}
        >
          <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.accent }} />
          <Text style={{ fontFamily: FONT, fontSize: 12.5, fontWeight: "600", color: "#A6EBDD" }}>
            100% 本机处理
          </Text>
        </View>
      </View>
    </View>
  );
}

function IdleView(props: {
  dragActive: boolean;
  notice: string;
  linkValue: string;
  onLinkChange: (value: string) => void;
  onSubmitLink: () => void;
}) {
  const formats = ["M4A", "MP3", "WAV", "FLAC", "MP4", "MOV", "MKV"];
  return (
    <View style={{ flex: 1 }}>
      <View style={{ marginTop: 5, marginBottom: 16, gap: 7 }}>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 43,
            lineHeight: 56,
            fontWeight: "700",
            letterSpacing: -0.7,
            color: C.text,
          }}
        >
          把录音，变成文字。
        </Text>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 17,
            lineHeight: 28,
            color: C.muted,
          }}
        >
          拖入一个音频或视频文件，或粘贴小宇宙单集链接，Qwen3-ASR 在本机完成转写。
        </Text>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 15 }}>
        <View
          style={{
            flex: 1,
            height: 47,
            borderRadius: 14,
            backgroundColor: C.surface,
            borderWidth: 1,
            borderColor: C.border,
            paddingHorizontal: 15,
            justifyContent: "center",
          }}
        >
          <Input
            testID="link-input"
            value={props.linkValue}
            onChange={({ value }) => props.onLinkChange(value)}
            onSubmit={() => props.onSubmitLink()}
            submitBehavior="submit"
            placeholder="粘贴小宇宙单集链接，例如 https://www.xiaoyuzhoufm.com/episode/…"
            style={{
              fontFamily: FONT,
              fontSize: 14.5,
              height: 43,
              color: C.text,
              placeholderColor: C.faint,
            }}
          />
        </View>
        <Button label="转写链接" kind="primary" onPress={props.onSubmitLink} testID="link-submit" />
      </View>

      <View
        testID="drop-card"
        accessibilityLabel="文件拖放区"
        style={{
          flex: 1,
          minHeight: 250,
          borderRadius: 26,
          backgroundColor: props.dragActive ? "#0D3033" : "#0C182A",
          borderWidth: 2,
          borderStyle: props.dragActive ? "solid" : "dashed",
          borderColor: props.dragActive ? C.accent : "#2B4663",
          alignItems: "center",
          justifyContent: "center",
          paddingHorizontal: 32,
          paddingVertical: 30,
          gap: 14,
          boxShadow: [
            { x: 0, y: 18, blur: 46, spread: -18, color: "#66000000" },
          ],
        }}
      >
        <View
          style={{
            width: 96,
            height: 96,
            borderRadius: 32,
            backgroundColor: props.dragActive ? "#164D4B" : C.accentDim,
            borderWidth: 1,
            borderColor: props.dragActive ? C.accent : C.accentBorder,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 5,
          }}
        >
          <TinyWave color={C.accent} maxHeight={42} barWidth={6} gap={5} />
        </View>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 28,
            lineHeight: 38,
            fontWeight: "700",
            color: props.dragActive ? C.accent : C.text,
          }}
        >
          {props.dragActive ? "松开鼠标，开始转写" : "把文件拖到这里"}
        </Text>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 15,
            lineHeight: 24,
            color: C.muted,
          }}
        >
          直接拖进窗口任意位置，不用点按钮。
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 9, marginTop: 6 }}>
          {formats.map((format) => (
            <View
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 8,
                backgroundColor: "#12243B",
                borderWidth: 1,
                borderColor: C.borderSoft,
              }}
            >
              <Text
                style={{
                  fontFamily: FONT,
                  fontSize: 11,
                  lineHeight: 16,
                  fontWeight: "700",
                  letterSpacing: 0.8,
                  color: C.faint,
                }}
              >
                {format}
              </Text>
            </View>
          ))}
        </View>

        <View
          style={{
            marginTop: 3,
            minHeight: 25,
            paddingHorizontal: 15,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            accessibilityLiveRegion="polite"
            style={{
              fontFamily: FONT,
              fontSize: 14,
              lineHeight: 22,
              textAlign: "center",
              color: props.notice ? C.amber : C.faint,
            }}
          >
            {props.notice || "常见音频、视频格式均可 · 一次一个文件"}
          </Text>
        </View>
      </View>

      <View
        style={{
          marginTop: 20,
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
        }}
      >
        <Text style={{ fontFamily: FONT, fontSize: 12.5, color: C.faint }}>
          音频转写在本机完成；小宇宙链接仅用于读取页面和下载节目音频。
        </Text>
        <Text style={{ fontFamily: FONT, fontSize: 12.5, color: C.faint }}>
          自动保存 Markdown 与本地历史，重启后仍可回看。
        </Text>
      </View>
    </View>
  );
}

function WorkingView(props: {
  fileName: string;
  fileSize: number;
  badge: string;
  sourceHint: string;
  progress: number;
  stageLabel: string;
  completed: number;
  total: number;
  elapsedSec: number;
  etaSec: number;
  busyNotice: string;
  onCancel: () => void;
}) {
  const percent = () => Math.max(0, Math.min(100, Math.round(props.progress)));
  const width = () => `${Math.max(2, percent())}%` as `${number}%`;
  const summary = () => {
    const parts: string[] = [];
    if (props.total > 0 && props.completed > 0) parts.push(`已完成 ${props.completed} / ${props.total} 段`);
    if (props.elapsedSec > 0) parts.push(`已用时 ${formatElapsed(props.elapsedSec)}`);
    if (props.completed > 0 && props.completed < props.total) {
      parts.push(`预计剩余 ${formatElapsed(props.etaSec)}`);
    }
    return parts.length > 0 ? parts.join("  ·  ") : "本地离线处理中…";
  };
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 15,
          marginTop: 2,
          marginBottom: 18,
        }}
      >
        <View
          style={{
            width: 52,
            height: 52,
            borderRadius: 16,
            backgroundColor: C.accentDim,
            borderWidth: 1,
            borderColor: C.accentBorder,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              fontFamily: FONT,
              fontSize: props.badge.length > 3 ? 10.5 : 12.5,
              fontWeight: "700",
              letterSpacing: 0.4,
              color: C.accent,
              numberOfLines: 1,
            }}
          >
            {props.badge}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 20,
              lineHeight: 28,
              fontWeight: "700",
              color: C.text,
              numberOfLines: 1,
            }}
          >
            {props.fileName}
          </Text>
          <Text style={{ fontFamily: FONT, fontSize: 13.5, color: C.muted }}>
            {props.sourceHint || (props.fileSize > 0 ? `${formatBytes(props.fileSize)} · ` : "") + "本地离线转写"}
          </Text>
        </View>
        <View
          style={{
            paddingHorizontal: 13,
            paddingVertical: 7,
            borderRadius: 99,
            backgroundColor: C.accentDim,
            borderWidth: 1,
            borderColor: C.accentBorder,
          }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 12.5, fontWeight: "600", color: C.accent }}>
            正在转写
          </Text>
        </View>
      </View>

      <View
        style={{
          flex: 1,
          minHeight: 360,
          borderRadius: 24,
          backgroundColor: C.surface,
          borderWidth: 1,
          borderColor: C.border,
          paddingHorizontal: 36,
          paddingVertical: 34,
          justifyContent: "center",
          gap: 20,
          boxShadow: [{ x: 0, y: 20, blur: 52, spread: -20, color: "#66000000" }],
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 24 }}>
          <View style={{ gap: 6 }}>
            <Text
              style={{
                fontFamily: FONT,
                fontSize: 11.5,
                fontWeight: "700",
                letterSpacing: 2,
                color: C.accent,
              }}
            >
              TRANSCRIBING LOCALLY
            </Text>
            <Text
              accessibilityLabel={`转写进度 ${percent()}%`}
              style={{ fontFamily: FONT, fontSize: 70, lineHeight: 82, fontWeight: "700", color: C.text }}
            >
              {`${percent()}%`}
            </Text>
          </View>
          <View style={{ flex: 1, alignItems: "flex-end", paddingBottom: 10, gap: 5 }}>
            <Text
              style={{
                fontFamily: FONT,
                fontSize: 19,
                lineHeight: 29,
                fontWeight: "600",
                color: C.textSoft,
                textAlign: "right",
                numberOfLines: 2,
              }}
            >
              {props.stageLabel}
            </Text>
            <Text
              style={{
                fontFamily: FONT,
                fontSize: 13.5,
                lineHeight: 22,
                color: C.muted,
                textAlign: "right",
              }}
            >
              {summary()}
            </Text>
          </View>
        </View>

        <View style={{ gap: 10 }}>
          <View
            style={{
              height: 12,
              borderRadius: 6,
              backgroundColor: "#1A2B43",
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: width(),
                height: 12,
                borderRadius: 6,
                backgroundColor: C.accent,
                boxShadow: [{ x: 0, y: 0, blur: 14, spread: 0, color: "#665FE3C0" }],
              }}
            />
          </View>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={{ fontFamily: FONT, fontSize: 12.5, color: C.faint }}>0%</Text>
            <Text style={{ fontFamily: FONT, fontSize: 12.5, color: C.faint }}>100%</Text>
          </View>
        </View>

        <View
          style={{
            marginTop: 2,
            paddingTop: 18,
            borderTopWidth: 1,
            borderTopColor: C.borderSoft,
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
          }}
        >
          <View style={{ width: 5, height: 5, borderRadius: 3, backgroundColor: C.accent }} />
          <Text style={{ fontFamily: FONT, fontSize: 13.5, lineHeight: 22, color: C.muted }}>
            {props.sourceHint
              ? "节目信息已就绪：音频仅在本机转写，完成后会自动保存为 Markdown。"
              : "模型正在本机逐段转写，完成后会自动保存为 Markdown。"}
          </Text>
        </View>
      </View>

      {props.busyNotice ? (
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 13.5,
            color: C.amber,
            marginTop: 12,
            textAlign: "right",
          }}
        >
          {props.busyNotice}
        </Text>
      ) : null}

      <View
        style={{
          marginTop: 19,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 20,
        }}
      >
        <Text style={{ flex: 1, fontFamily: FONT, fontSize: 12.5, lineHeight: 20, color: C.faint }}>
          长录音会按停顿自动分段，通常每段约 1–2 分钟。转写期间请保持窗口打开。
        </Text>
        <Button label="取消" onPress={props.onCancel} kind="secondary" testID="cancel-button" />
      </View>
    </View>
  );
}

function EpisodePanel(props: { episode: EpisodeInfo }) {
  return (
    <View
      style={{
        width: 306,
        borderRadius: 22,
        backgroundColor: C.surface,
        borderWidth: 1,
        borderColor: C.border,
        paddingHorizontal: 19,
        paddingVertical: 19,
        gap: 9,
        boxShadow: [{ x: 0, y: 20, blur: 54, spread: -22, color: "#70000000" }],
      }}
    >
      <Text
        style={{
          fontFamily: FONT,
          fontSize: 11,
          fontWeight: "700",
          letterSpacing: 1.8,
          color: C.accent,
        }}
      >
        PODCAST · 节目简介
      </Text>
      <Text
        style={{
          fontFamily: FONT,
          fontSize: 17,
          lineHeight: 26,
          fontWeight: "700",
          color: C.text,
          numberOfLines: 2,
        }}
      >
        {props.episode.title}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 7, flexWrap: "wrap" }}>
        <View
          style={{
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 8,
            backgroundColor: C.accentDim,
            borderWidth: 1,
            borderColor: C.accentBorder,
          }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 11.5, fontWeight: "600", color: C.accent }}>
            {props.episode.podcast || "小宇宙播客"}
          </Text>
        </View>
        {props.episode.datePublished ? (
          <Text style={{ fontFamily: FONT, fontSize: 11.5, color: C.faint }}>
            {props.episode.datePublished.slice(0, 10)}
          </Text>
        ) : null}
      </View>
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingRight: 5, paddingBottom: 4 }}>
        <View selectable>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 13.5,
              lineHeight: 24,
              color: C.textSoft,
              selectionColor: "#245A60",
            }}
          >
            {props.episode.description || "本期节目没有提供简介。"}
          </Text>
        </View>
      </Scroll>
      <View style={{ borderTopWidth: 1, borderTopColor: C.borderSoft, paddingTop: 9, gap: 3 }}>
        <Text style={{ fontFamily: FONT, fontSize: 10.5, fontWeight: "700", letterSpacing: 0.8, color: C.faint }}>
          音频直链
        </Text>
        <View selectable>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 10.5,
              lineHeight: 16,
              color: C.muted,
              selectionColor: "#245A60",
            }}
          >
            {props.episode.audioUrl}
          </Text>
        </View>
      </View>
    </View>
  );
}

function SuccessView(props: {
  fileName: string;
  text: string;
  outputPath: string;
  durationSec: number;
  elapsedSec: number;
  backend: string;
  characters: number;
  episode: EpisodeInfo | null;
  actionMessage: string;
  copyLabel: string;
  onCopy: () => void;
  onReveal: () => void;
  onReset: () => void;
}) {
  const backendLabel = () => {
    if (props.backend === "cuda") return "CUDA 加速";
    if (props.backend === "vulkan") return "Vulkan 加速";
    if (props.backend === "cpu") return "CPU";
    return props.backend;
  };
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "flex-start",
          gap: 20,
          marginTop: 1,
          marginBottom: 16,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
            <View
              style={{
                width: 22,
                height: 22,
                borderRadius: 11,
                backgroundColor: C.accent,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontFamily: FONT, fontSize: 13, fontWeight: "700", color: C.accentInk }}>
                ✓
              </Text>
            </View>
            <Text
              style={{
                fontFamily: FONT,
                fontSize: 29,
                lineHeight: 37,
                fontWeight: "700",
                color: C.text,
              }}
            >
              转写完成
            </Text>
          </View>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 14,
              lineHeight: 22,
              color: C.muted,
              numberOfLines: 1,
            }}
          >
            {props.episode
              ? `${props.episode.podcast || "小宇宙播客"}  ·  ${formatDuration(props.durationSec)}  ·  ${backendLabel()}  ·  用时 ${formatElapsed(props.elapsedSec)}`
              : `${props.fileName}  ·  ${formatDuration(props.durationSec)}  ·  ${backendLabel()}  ·  用时 ${formatElapsed(props.elapsedSec)}`}
          </Text>
        </View>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 13,
            paddingVertical: 8,
            borderRadius: 99,
            backgroundColor: C.surfaceRaised,
            borderWidth: 1,
            borderColor: C.border,
            marginTop: 4,
          }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 12.5, fontWeight: "600", color: C.textSoft }}>
            {`${props.characters} 字`}
          </Text>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 270, flexDirection: "row", gap: 14 }}>
        {props.episode ? <EpisodePanel episode={props.episode} /> : null}
        <View
          style={{
            flex: 1,
            minWidth: 0,
            borderRadius: 22,
            backgroundColor: "#0B1728",
            borderWidth: 1,
            borderColor: C.border,
            overflow: "hidden",
            boxShadow: [{ x: 0, y: 20, blur: 54, spread: -22, color: "#70000000" }],
          }}
        >
          <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: 30, paddingVertical: 26 }}>
            <View selectable>
              <Text
                style={{
                  fontFamily: FONT,
                  fontSize: 18,
                  lineHeight: 33,
                  fontWeight: "400",
                  color: "#E7EEF8",
                  selectionColor: "#245A60",
                }}
              >
                {props.text}
              </Text>
            </View>
          </Scroll>
        </View>
      </View>

      <View
        style={{
          marginTop: 17,
          flexDirection: "row",
          alignItems: "center",
          gap: 13,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 11.5,
              fontWeight: "700",
              letterSpacing: 0.6,
              color: C.accent,
            }}
          >
            已自动保存
          </Text>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 13,
              lineHeight: 20,
              color: C.muted,
              textOverflow: "ellipsis",
              numberOfLines: 1,
            }}
          >
            {props.outputPath}
          </Text>
          {props.actionMessage ? (
            <Text
              accessibilityLiveRegion="polite"
              style={{ fontFamily: FONT, fontSize: 11.5, lineHeight: 17, color: C.amber }}
            >
              {props.actionMessage}
            </Text>
          ) : null}
        </View>
        <Button label="打开所在文件夹" onPress={props.onReveal} kind="secondary" />
        <Button label={props.copyLabel} onPress={props.onCopy} kind="primary" testID="copy-button" />
        <Button label="转写另一个文件" onPress={props.onReset} kind="secondary" />
      </View>
    </View>
  );
}

function ErrorView(props: { fileName: string; message: string; onReset: () => void }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", paddingBottom: 25 }}>
      <View
        style={{
          width: "100%",
          maxWidth: 720,
          borderRadius: 26,
          backgroundColor: C.surface,
          borderWidth: 1,
          borderColor: C.border,
          paddingHorizontal: 40,
          paddingVertical: 38,
          alignItems: "center",
          gap: 15,
          boxShadow: [{ x: 0, y: 22, blur: 56, spread: -22, color: "#77000000" }],
        }}
      >
        <View
          style={{
            width: 68,
            height: 68,
            borderRadius: 24,
            backgroundColor: C.dangerDim,
            borderWidth: 1,
            borderColor: C.dangerBorder,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 3,
          }}
        >
          <Text style={{ fontFamily: FONT, fontSize: 34, fontWeight: "700", color: C.danger }}>!</Text>
        </View>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 30,
            lineHeight: 39,
            fontWeight: "700",
            color: C.text,
          }}
        >
          这次没有转写成功
        </Text>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 14.5,
            lineHeight: 22,
            color: C.muted,
            numberOfLines: 1,
          }}
        >
          {props.fileName}
        </Text>
        <View
          style={{
            width: "100%",
            marginTop: 5,
            paddingHorizontal: 20,
            paddingVertical: 16,
            borderRadius: 14,
            backgroundColor: C.dangerDim,
            borderWidth: 1,
            borderColor: C.dangerBorder,
            alignItems: "center",
          }}
        >
          <Text
            accessibilityLiveRegion="assertive"
            style={{
              fontFamily: FONT,
              fontSize: 15.5,
              lineHeight: 25,
              color: "#FFD0C7",
              textAlign: "center",
            }}
          >
            {props.message}
          </Text>
        </View>
        <Text
          style={{
            fontFamily: FONT,
            fontSize: 13.5,
            lineHeight: 22,
            color: C.faint,
            textAlign: "center",
            marginTop: 2,
          }}
        >
          原文件没有被改动，也没有留下不完整的转写稿。
        </Text>
        <View style={{ marginTop: 6 }}>
          <Button label="再试一次" onPress={props.onReset} kind="primary" />
        </View>
      </View>
    </View>
  );
}

function HistoryView(props: {
  entries: HistoryEntry[];
  selectedId: string;
  selected: HistoryEntry | null;
  copyLabel: string;
  actionMessage: string;
  onSelect: (id: string) => void;
  onBack: () => void;
  onCopy: (text: string) => void;
  onOpenFolder: (path: string) => void;
}) {
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "flex-end",
          justifyContent: "space-between",
          gap: 16,
          marginTop: 2,
          marginBottom: 15,
        }}
      >
        <View style={{ gap: 3 }}>
          <Text
            style={{
              fontFamily: FONT,
              fontSize: 10.5,
              fontWeight: "700",
              letterSpacing: 2,
              color: C.accent,
            }}
          >
            LOCAL HISTORY
          </Text>
          <Text style={{ fontFamily: FONT, fontSize: 30, lineHeight: 39, fontWeight: "700", color: C.text }}>
            转写历史
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ fontFamily: FONT, fontSize: 12.5, color: C.faint }}>
            {`${props.entries.length} 条 · 仅保存在本机`}
          </Text>
          <Button label="返回转写" kind="secondary" onPress={props.onBack} testID="history-back" />
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 0, flexDirection: "row", gap: 14 }}>
        <View
          style={{
            width: 310,
            borderRadius: 22,
            backgroundColor: C.surface,
            borderWidth: 1,
            borderColor: C.border,
            overflow: "hidden",
          }}
        >
          {props.entries.length === 0 ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 28, gap: 8 }}>
              <Text style={{ fontFamily: FONT, fontSize: 17, fontWeight: "600", color: C.textSoft }}>
                还没有转写记录
              </Text>
              <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 21, color: C.muted, textAlign: "center" }}>
                完成一次文件或小宇宙链接转写后，会自动出现在这里。
              </Text>
            </View>
          ) : (
            <Scroll style={{ flex: 1 }} contentStyle={{ padding: 11, gap: 8 }}>
              {props.entries.map((entry) => (
                <View
                  role="button"
                  accessibilityLabel={`历史记录：${entry.title}`}
                  testID={`history-entry-${entry.id}`}
                  onPress={() => props.onSelect(entry.id)}
                  style={{
                    paddingHorizontal: 13,
                    paddingVertical: 12,
                    borderRadius: 14,
                    gap: 5,
                    backgroundColor: props.selectedId === entry.id ? "#143339" : "#0D1A2C",
                    borderWidth: 1,
                    borderColor: props.selectedId === entry.id ? C.accentBorder : C.borderSoft,
                  }}
                  hoverStyle={{ backgroundColor: C.surfaceHover, borderColor: C.accentBorder }}
                  activeStyle={{ opacity: 0.76 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                    <View
                      style={{
                        width: 25,
                        height: 25,
                        borderRadius: 8,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: entry.episode ? C.accentDim : C.surfaceRaised,
                      }}
                    >
                      <Text style={{ fontFamily: FONT, fontSize: entry.episode ? 10.5 : 9.5, fontWeight: "700", color: C.accent }}>
                        {entry.episode ? "播客" : "音频"}
                      </Text>
                    </View>
                    <Text style={{ flex: 1, fontFamily: FONT, fontSize: 11.5, color: C.faint, numberOfLines: 1 }}>
                      {entry.episode?.podcast || formatHistoryDate(entry.createdAt)}
                    </Text>
                  </View>
                  <Text
                    style={{
                      fontFamily: FONT,
                      fontSize: 14.5,
                      lineHeight: 22,
                      fontWeight: "600",
                      color: C.textSoft,
                      numberOfLines: 2,
                    }}
                  >
                    {entry.title}
                  </Text>
                  <Text style={{ fontFamily: FONT, fontSize: 11.5, color: C.faint, numberOfLines: 1 }}>
                    {formatHistoryDate(entry.createdAt)}
                  </Text>
                </View>
              ))}
            </Scroll>
          )}
        </View>

        <View
          style={{
            flex: 1,
            minWidth: 0,
            borderRadius: 22,
            backgroundColor: "#0B1728",
            borderWidth: 1,
            borderColor: C.border,
            overflow: "hidden",
          }}
        >
          {props.selected ? (
            <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: 27, paddingVertical: 24 }}>
              <View selectable>
                <Text
                  style={{
                    fontFamily: FONT,
                    fontSize: 11,
                    fontWeight: "700",
                    letterSpacing: 1.1,
                    color: C.accent,
                  }}
                >
                  {`${props.selected.sourceType === "url" ? "小宇宙播客" : "本地音频"} · ${formatHistoryDate(props.selected.createdAt)}`}
                </Text>
                <Text
                  style={{
                    fontFamily: FONT,
                    fontSize: 24,
                    lineHeight: 35,
                    fontWeight: "700",
                    color: C.text,
                    marginTop: 5,
                  }}
                >
                  {props.selected.title}
                </Text>
                <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 21, color: C.muted, marginTop: 4 }}>
                  {[
                    props.selected.episode?.podcast || "",
                    props.selected.durationSec > 0 ? `时长 ${formatDuration(props.selected.durationSec)}` : "",
                    `${props.selected.characters} 字`,
                    props.selected.backend ? `${props.selected.backend.toUpperCase()} 加速` : "",
                  ].filter((part) => part).join("  ·  ")}
                </Text>
                {props.selected.episode?.description ? (
                  <View
                    style={{
                      marginTop: 15,
                      paddingHorizontal: 16,
                      paddingVertical: 14,
                      borderRadius: 14,
                      backgroundColor: C.surface,
                      borderWidth: 1,
                      borderColor: C.borderSoft,
                      gap: 7,
                    }}
                  >
                    <Text style={{ fontFamily: FONT, fontSize: 11.5, fontWeight: "700", letterSpacing: 0.8, color: C.accent }}>
                      节目简介
                    </Text>
                    <Text style={{ fontFamily: FONT, fontSize: 13.5, lineHeight: 24, color: C.textSoft }}>
                      {props.selected.episode.description}
                    </Text>
                    {props.selected.episode.audioUrl ? (
                      <Text style={{ fontFamily: FONT, fontSize: 10.5, lineHeight: 17, color: C.faint }}>
                        {`音频直链：${props.selected.episode.audioUrl}`}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <View style={{ height: 1, backgroundColor: C.borderSoft, marginVertical: 17 }} />
                <Text style={{ fontFamily: FONT, fontSize: 11.5, fontWeight: "700", letterSpacing: 0.8, color: C.accent, marginBottom: 8 }}>
                  转写全文
                </Text>
                <Text style={{ fontFamily: FONT, fontSize: 17, lineHeight: 32, color: "#E7EEF8", selectionColor: "#245A60" }}>
                  {props.selected.text}
                </Text>
              </View>
            </Scroll>
          ) : (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontFamily: FONT, fontSize: 15, color: C.faint }}>
                选择一条历史记录查看节目简介和转写全文。
              </Text>
            </View>
          )}
        </View>
      </View>

      <View
        style={{
          marginTop: 15,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={{ fontFamily: FONT, fontSize: 11.5, fontWeight: "700", color: C.accent }}>
            历史记录保存在本机
          </Text>
          <Text
            style={{ fontFamily: FONT, fontSize: 12.5, color: C.muted, numberOfLines: 1, textOverflow: "ellipsis" }}
          >
            {props.selected ? props.selected.outputPath : "resources\\engine\\history · 重启应用后仍然保留"}
          </Text>
          {props.actionMessage ? (
            <Text style={{ fontFamily: FONT, fontSize: 11.5, color: C.amber }}>{props.actionMessage}</Text>
          ) : null}
        </View>
        {props.selected ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Button
              label="打开所在文件夹"
              kind="secondary"
              onPress={() => props.onOpenFolder(props.selected?.outputPath || "")}
            />
            <Button
              label={props.copyLabel}
              kind="primary"
              testID="history-copy"
              onPress={() => props.onCopy(props.selected?.text || "")}
            />
          </View>
        ) : null}
      </View>
    </View>
  );
}

export function AppView(props: {
  service: TranscriptionService;
  loadHistory?: () => Promise<HistoryEntry[]>;
}) {
  const phase = signal<Phase>("idle");
  const dragActive = signal(false);
  const notice = signal("");
  const busyNotice = signal("");
  const fileName = signal("");
  const fileSize = signal(0);
  const progress = signal(0);
  const stageLabel = signal("正在准备音频…");
  const completed = signal(0);
  const total = signal(0);
  const elapsedSec = signal(0);
  const etaSec = signal(0);
  const durationSec = signal(0);
  const backend = signal("");
  const resultText = signal("");
  const outputPath = signal("");
  const characters = signal(0);
  const copyLabel = signal("复制全文");
  const errorMessage = signal("");
  const screen = signal<"work" | "history">("work");
  const historyEntries = signal<HistoryEntry[]>([]);
  const historySelectedId = signal("");
  const linkInput = signal("");
  const episodeInfo = signal<EpisodeInfo | null>(null);
  const fileBadge = signal("FILE");
  const sourceHint = signal("");
  const actionMessage = signal("");
  const setPhase = phase.set;
  const setDragActive = dragActive.set;
  const setNotice = notice.set;
  const setBusyNotice = busyNotice.set;
  const setFileName = fileName.set;
  const setFileSize = fileSize.set;
  const setProgress = progress.set;
  const setStageLabel = stageLabel.set;
  const setCompleted = completed.set;
  const setTotal = total.set;
  const setElapsedSec = elapsedSec.set;
  const setEtaSec = etaSec.set;
  const setDurationSec = durationSec.set;
  const setBackend = backend.set;
  const setResultText = resultText.set;
  const setOutputPath = outputPath.set;
  const setCharacters = characters.set;
  const setCopyLabel = copyLabel.set;
  const setErrorMessage = errorMessage.set;

  let activeRun: TranscriptionRun | null = null;
  let runToken = 0;
  const historyLoader = props.loadHistory || loadStoredHistory;

  const clearRunState = () => {
    progress.set(0);
    stageLabel.set("正在准备音频…");
    completed.set(0);
    total.set(0);
    elapsedSec.set(0);
    etaSec.set(0);
    durationSec.set(0);
    backend.set("");
    resultText.set("");
    characters.set(0);
    copyLabel.set("复制全文");
    errorMessage.set("");
    busyNotice.set("");
    episodeInfo.set(null);
    fileBadge.set("FILE");
    sourceHint.set("");
    actionMessage.set("");
  };

  const resetToIdle = (message = "") => {
    runToken++;
    const previous = activeRun;
    activeRun = null;
    if (previous) {
      try {
        previous.cancel();
      } catch {
        // It may already have finished.
      }
    }
    phase.set("idle");
    dragActive.set(false);
    fileName.set("");
    fileSize.set(0);
    outputPath.set("");
    notice.set(message);
    linkInput.set("");
    clearRunState();
  };

  const cancelCurrent = () => {
    runToken++;
    const previous = activeRun;
    activeRun = null;
    if (previous) {
      try {
        previous.cancel();
      } catch {
        // It may already have finished.
      }
    }
    phase.set("idle");
    dragActive.set(false);
    fileName.set("");
    fileSize.set(0);
    outputPath.set("");
    notice.set("已取消，本次没有保存文件。");
    linkInput.set("");
    clearRunState();
  };

  const handleEvent = (token: number, event: TranscriptionEvent) => {
    if (token !== runToken) return;
    if (event.type === "stage") {
      stageLabel.set(event.label);
      if (typeof event.percent === "number") progress.set(event.percent);
      if (typeof event.duration_sec === "number") durationSec.set(event.duration_sec);
      if (typeof event.total === "number" && event.total > 0) total.set(event.total);
    } else if (event.type === "progress") {
      progress.set(event.percent);
      completed.set(event.completed);
      total.set(event.total);
      stageLabel.set(`正在逐段转写 · ${event.completed} / ${event.total} 段`);
      if (typeof event.elapsed_sec === "number") elapsedSec.set(event.elapsed_sec);
      if (typeof event.eta_sec === "number") etaSec.set(event.eta_sec);
    } else if (event.type === "metadata") {
      const info: EpisodeInfo = {
        title: event.title,
        description: event.description,
        audioUrl: event.audioUrl,
        sourceUrl: event.sourceUrl,
        podcast: event.podcast,
        datePublished: event.datePublished,
        timeRequired: event.timeRequired,
      };
      episodeInfo.set(info);
      fileName.set(info.title);
      fileBadge.set("播客");
      sourceHint.set(info.podcast ? `${info.podcast} · 小宇宙播客` : "小宇宙播客");
    } else if (event.type === "download") {
      progress.set(event.percent);
      stageLabel.set(
        event.total_bytes > 0
          ? `正在下载音频 · ${formatBytes(event.received_bytes)} / ${formatBytes(event.total_bytes)}`
          : `正在下载音频 · ${formatBytes(event.received_bytes)}`,
      );
    } else if (event.type === "result") {
      progress.set(100);
      backend.set(event.backend);
      characters.set(event.characters);
      durationSec.set(event.duration_sec);
      elapsedSec.set(event.elapsed_sec);
      etaSec.set(0);
    }
  };

  const refreshHistory = async (preferredId = "") => {
    try {
      const entries = await historyLoader();
      historyEntries.set(entries);
      const wanted = preferredId || historySelectedId();
      if (wanted && entries.some((entry) => entry.id === wanted)) {
        historySelectedId.set(wanted);
      } else {
        historySelectedId.set(entries.length > 0 ? entries[0].id : "");
      }
    } catch (error) {
      console.error("loadHistory failed:", error);
    }
  };

  const completeSuccess = async (token: number, result: TranscriptionResult) => {
    if (token !== runToken) return;
    activeRun = null;
    resultText.set(result.text);
    outputPath.set(result.outputPath);
    characters.set(result.characters);
    durationSec.set(result.durationSec);
    elapsedSec.set(result.elapsedSec);
    backend.set(result.backend);
    if (result.sourceType === "url") {
      if (result.title) fileName.set(result.title);
      fileBadge.set("播客");
    }
    progress.set(100);
    etaSec.set(0);
    copyLabel.set("复制全文");
    actionMessage.set("");
    await refreshHistory(result.historyId || "");
    if (token !== runToken) return;
    phase.set("success");
  };

  const handleRunError = (token: number, error: unknown) => {
    if (token !== runToken) return;
    activeRun = null;
    if (error instanceof TranscriptionServiceError && error.code === "CANCELLED") return;
    let message = "转写过程中出现了意外错误，请再试一次。";
    if (error instanceof TranscriptionServiceError) message = error.message;
    else if (error instanceof Error && error.message) message = error.message;
    errorMessage.set(message);
    phase.set("error");
  };

  const startFile = async (inputPath: string, name: string) => {
    const token = ++runToken;
    const previous = activeRun;
    activeRun = null;
    if (previous) {
      try {
        previous.cancel();
      } catch {
        // Replacing a completed view has no active worker.
      }
    }
    clearRunState();
    notice.set("");
    fileName.set(name);
    const dot = name.lastIndexOf(".");
    fileBadge.set(dot >= 0 ? name.slice(dot + 1).toUpperCase() : "FILE");
    fileSize.set(0);
    outputPath.set("");
    screen.set("work");
    phase.set("working");

    let size = 0;
    try {
      const info = await fs.stat(inputPath);
      if (info.isFile()) size = info.size;
    } catch {
      // The worker gives the definitive, friendly error for vanished inputs.
    }
    if (token !== runToken) return;
    fileSize.set(size);

    let destination = "";
    try {
      // A drop grants reading that exact file in NSH's headless sandbox, not
      // its destination folder. The worker independently refuses overwrites.
      destination = await nextOutputPath(inputPath, async (candidate) => {
        try {
          return await fs.exists(candidate);
        } catch {
          return false;
        }
      });
    } catch (error) {
      if (token !== runToken) return;
      errorMessage.set(error instanceof Error ? error.message : String(error));
      phase.set("error");
      return;
    }
    if (token !== runToken) return;
    outputPath.set(destination);

    try {
      const run = props.service.start(inputPath, destination, (event) => handleEvent(token, event));
      activeRun = run;
      const result: TranscriptionResult = await run.promise;
      await completeSuccess(token, result);
    } catch (error) {
      handleRunError(token, error);
    }
  };

  const startUrl = async (rawUrl: string) => {
    const normalized = normalizeXiaoyuzhouUrl(rawUrl);
    if (!normalized) {
      notice.set("只支持小宇宙单集链接，例如 https://www.xiaoyuzhoufm.com/episode/…");
      return;
    }
    const token = ++runToken;
    const previous = activeRun;
    activeRun = null;
    if (previous) {
      try {
        previous.cancel();
      } catch {
        // Replacing a completed view has no active worker.
      }
    }
    clearRunState();
    notice.set("");
    linkInput.set("");
    episodeInfo.set(null);
    fileName.set("小宇宙单集");
    fileBadge.set("播客");
    sourceHint.set("小宇宙播客 · 正在读取节目信息…");
    fileSize.set(0);
    outputPath.set("");
    screen.set("work");
    phase.set("working");
    try {
      const run = props.service.startUrl(normalized, (event) => handleEvent(token, event));
      activeRun = run;
      const result: TranscriptionResult = await run.promise;
      await completeSuccess(token, result);
    } catch (error) {
      handleRunError(token, error);
    }
  };

  const submitLink = () => {
    const raw = linkInput();
    const normalized = normalizeXiaoyuzhouUrl(raw);
    if (!normalized) {
      notice.set("只支持小宇宙单集链接，例如 https://www.xiaoyuzhoufm.com/episode/…");
      return;
    }
    linkInput.set("");
    void startUrl(normalized);
  };

  const handleDrop = (uris: string[], links: string[]) => {
    dragActive.set(false);
    if (phase() === "working") {
      busyNotice.set("当前任务还在进行，请等它完成或先点取消。");
      return;
    }
    if (uris.length === 0) {
      if (links.length > 0) {
        const episodeUrl = links.map(normalizeXiaoyuzhouUrl).find((value) => value !== null) || "";
        if (episodeUrl) void startUrl(episodeUrl);
        else if (phase() === "idle") notice.set("只支持小宇宙单集链接，例如 https://www.xiaoyuzhoufm.com/episode/…");
      } else if (phase() === "idle") {
        notice.set("请拖入音频/视频文件，或粘贴小宇宙单集链接。");
      }
      return;
    }
    const checked = inspectDroppedUri(uris[0]);
    if (!checked.ok) {
      if (phase() === "idle") notice.set(checked.message);
      return;
    }
    void startFile(checked.path, checked.name);
  };

  const copyAll = async (text: string = resultText()) => {
    try {
      await Clipboard.writeText(text);
      copyLabel.set("已复制");
    } catch (error) {
      console.error("Clipboard.writeText failed:", error);
      copyLabel.set("复制失败，请手动选择");
    }
  };

  const openOutputFolder = async (filePath: string = outputPath()) => {
    try {
      if (!filePath) throw new Error("没有可打开的输出文件");
      await openPath(dirname(filePath));
      actionMessage.set("已打开所在文件夹");
    } catch (error) {
      console.error("openPath failed:", error);
      const message = error instanceof Error ? error.message : String(error);
      actionMessage.set("无法打开文件夹：" + message);
    }
  };

  const toggleHistory = async () => {
    if (screen() === "history") {
      screen.set("work");
      actionMessage.set("");
      copyLabel.set("复制全文");
      return;
    }
    if (phase() === "working") return;
    await refreshHistory();
    actionMessage.set("");
    copyLabel.set("复制全文");
    screen.set("history");
  };

  const selectHistory = (id: string) => {
    historySelectedId.set(id);
    copyLabel.set("复制全文");
    actionMessage.set("");
  };

  const selectedHistory = () =>
    historyEntries().find((entry) => entry.id === historySelectedId()) || null;

  // Load persistent history on mount, including legacy Markdown files from
  // earlier releases that saved into resources/engine/outputs.
  effect(() => {
    void refreshHistory();
  });

  // Explorer can start Wendao with an audio file (or forward one to the
  // running window); consume it as soon as the window is mounted and idle.
  effect(() => {
    const queued = pendingOpenPaths();
    if (queued.length > 0 && phase() !== "working") {
      const nextPath = takePendingOpenPath();
      if (nextPath) void startFile(nextPath, nameFromLocalPath(nextPath));
    }
  });

  return (
    <View
      testID="dropzone"
      accessibilityLabel="闻道本地转写文件拖放区"
      onFileDragEnter={(event) => {
        if (screen() === "work" && phase() !== "working" && (event.uris.length > 0 || event.links.length > 0)) {
          dragActive.set(true);
        }
      }}
      onFileDragLeave={() => dragActive.set(false)}
      onFileDrop={(event) => handleDrop(event.uris, event.links)}
      style={{ flex: 1, backgroundColor: C.bg, overflow: "hidden", position: "relative" }}
    >
      <View
        style={{
          pointerEvents: "none",
          position: "absolute",
          width: 560,
          height: 560,
          borderRadius: 280,
          backgroundColor: "#0C3036",
          opacity: 0.42,
          top: -260,
          right: -170,
        }}
      />
      <View
        style={{
          pointerEvents: "none",
          position: "absolute",
          width: 440,
          height: 440,
          borderRadius: 220,
          backgroundColor: "#15233C",
          opacity: 0.42,
          bottom: -260,
          left: -170,
        }}
      />

      <View
        style={{
          flex: 1,
          paddingHorizontal: 46,
          paddingTop: 29,
          paddingBottom: 25,
        }}
      >
        <Header
          historyCount={historyEntries().length}
          historyActive={screen() === "history"}
          onHistory={() => void toggleHistory()}
        />
        <View style={{ flex: 1, marginTop: 24 }}>
          {screen() === "history" ? (
            <HistoryView
              entries={historyEntries()}
              selectedId={historySelectedId()}
              selected={selectedHistory()}
              copyLabel={copyLabel()}
              actionMessage={actionMessage()}
              onSelect={selectHistory}
              onBack={() => {
                screen.set("work");
                actionMessage.set("");
                copyLabel.set("复制全文");
              }}
              onCopy={(text) => void copyAll(text)}
              onOpenFolder={(filePath) => void openOutputFolder(filePath)}
            />
          ) : phase() === "idle" ? (
            <IdleView
              dragActive={dragActive()}
              notice={notice()}
              linkValue={linkInput()}
              onLinkChange={(value) => linkInput.set(value)}
              onSubmitLink={submitLink}
            />
          ) : phase() === "working" ? (
            <WorkingView
              fileName={fileName()}
              fileSize={fileSize()}
              badge={fileBadge()}
              sourceHint={sourceHint()}
              progress={progress()}
              stageLabel={stageLabel()}
              completed={completed()}
              total={total()}
              elapsedSec={elapsedSec()}
              etaSec={etaSec()}
              busyNotice={busyNotice()}
              onCancel={cancelCurrent}
            />
          ) : phase() === "success" ? (
            <SuccessView
              fileName={fileName()}
              text={resultText()}
              outputPath={outputPath()}
              durationSec={durationSec()}
              elapsedSec={elapsedSec()}
              backend={backend()}
              characters={characters()}
              episode={episodeInfo()}
              actionMessage={actionMessage()}
              copyLabel={copyLabel()}
              onCopy={() => void copyAll()}
              onReveal={() => void openOutputFolder()}
              onReset={() => resetToIdle()}
            />
          ) : (
            <ErrorView
              fileName={fileName()}
              message={errorMessage()}
              onReset={() => resetToIdle()}
            />
          )}
        </View>
      </View>
    </View>
  );
}
