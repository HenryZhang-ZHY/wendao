import { Clipboard, effect, Scroll, signal, Text, View, type ScrollRef } from "nsh";
import { openPath } from "nsh/desktop";
import fs from "fs/promises";
import { dirname } from "path";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Progress, ProgressLabel, ProgressValue } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Copy, FolderOpen, Lightbulb } from "@/lib/ui/icons";
import { colors } from "@/lib/ui/theme";

import {
  formatBytes,
  formatDuration,
  formatElapsed,
  inspectDroppedUri,
  nextOutputPath,
} from "./core";
import {
  DeepSeekSettings,
  DeepSeekSettingsService,
  EnrichmentInfo,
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

const FONT = '"Segoe UI Variable Text", "Microsoft YaHei UI", "Segoe UI", sans-serif';
const MONO = '"Cascadia Mono", Consolas, monospace';
const PHASE = { idle: "idle", working: "working", success: "success", error: "error" } as const;
type Phase = (typeof PHASE)[keyof typeof PHASE];
type Screen = "work" | "history";

const EMPTY_SETTINGS: DeepSeekSettings = {
  configured: false,
  enabled: true,
  model: "deepseek-flash",
  keyHint: "",
};

function WaveBars(props: { color: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, height: 22 }}>
      {[8, 14, 22, 13, 17].map((height) => (
        <View style={{ width: 3, height, borderRadius: 2, backgroundColor: props.color }} />
      ))}
    </View>
  );
}

function BrandMark(props: { size: number }) {
  return (
    <View
      style={{
        width: props.size,
        height: props.size,
        borderRadius: 10,
        backgroundColor: colors.primary,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <WaveBars color={colors.primaryForeground} />
    </View>
  );
}

function backendLabel(backend: string): string {
  if (backend === "cuda") return "CUDA 加速";
  if (backend === "vulkan") return "Vulkan 加速";
  if (backend === "cpu") return "CPU";
  return backend;
}

function Sidebar(props: {
  screen: Screen;
  working: boolean;
  historyCount: number;
  settings: DeepSeekSettings;
  onWork: () => void;
  onHistory: () => void;
  onSettings: () => void;
}) {
  const aiLabel = () => {
    if (props.settings.configured && props.settings.enabled) return "DeepSeek 已开启";
    if (props.settings.configured) return "DeepSeek 已关闭";
    return "配置 DeepSeek";
  };
  return (
    <View
      style={{
        width: 204,
        backgroundColor: colors.background,
        borderRightWidth: 1,
        borderRightColor: colors.border,
        paddingHorizontal: 14,
        paddingTop: 22,
        paddingBottom: 18,
        gap: 22,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 6 }}>
        <BrandMark size={38} />
        <View style={{ gap: 1 }}>
          <Text style={{ fontFamily: FONT, fontSize: 20, lineHeight: 25, fontWeight: "600", color: colors.foreground }}>
            闻道
          </Text>
          <Text style={{ fontFamily: MONO, fontSize: 10, lineHeight: 14, letterSpacing: 1.5, color: colors.mutedForeground }}>
            WENDAO
          </Text>
        </View>
      </View>

      <View style={{ gap: 4 }}>
        <Button
          variant={props.screen === "work" ? "secondary" : "ghost"}
          size="lg"
          testID="nav-transcribe"
          onPress={props.onWork}
          style={{ width: "100%", justifyContent: "flex-start", height: 36 }}
        >
          转写
        </Button>
        <Button
          variant={props.screen === "history" ? "secondary" : "ghost"}
          size="lg"
          testID="history-button"
          disabled={props.working}
          onPress={props.onHistory}
          style={{ width: "100%", justifyContent: "flex-start", height: 36 }}
        >
          {props.historyCount > 0 ? `历史记录 · ${props.historyCount}` : "历史记录"}
        </Button>
      </View>

      <View style={{ flex: 1 }} />

      <View style={{ gap: 10 }}>
        <Separator />
        <Button
          variant="outline"
          size="lg"
          icon={Lightbulb}
          testID="settings-button"
          onPress={props.onSettings}
          style={{ width: "100%", height: 34, justifyContent: "flex-start" }}
        >
          {aiLabel()}
        </Button>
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
    <View style={{ flex: 1, gap: 16, paddingTop: 4 }}>
      <Text style={{ fontFamily: FONT, fontSize: 28, lineHeight: 36, fontWeight: "600", color: colors.foreground }}>
        转写
      </Text>

      <View style={{ gap: 7 }}>
        <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 19, fontWeight: "500", color: colors.foreground }}>
          小宇宙单集链接
        </Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input
              testID="link-input"
              value={props.linkValue}
              onValueChange={(value) => props.onLinkChange(value)}
              onSubmit={() => props.onSubmitLink()}
              submitBehavior="submit"
              placeholder="https://www.xiaoyuzhoufm.com/episode/…"
              style={{ height: 36 }}
            />
          </View>
          <Button size="lg" testID="link-submit" onPress={props.onSubmitLink} style={{ height: 36, paddingHorizontal: 16 }}>
            转写链接
          </Button>
        </View>
      </View>

      {props.notice ? (
        <Alert variant={props.notice.startsWith("已取消") || props.notice.startsWith("请拖入") ? "default" : "destructive"}>
          <AlertTitle>{props.notice}</AlertTitle>
        </Alert>
      ) : null}

      <Card
        testID="drop-card"
        accessibilityLabel="音频或视频拖放区"
        style={{
          flex: 1,
          minHeight: 270,
          borderStyle: "dashed",
          borderWidth: 1,
          borderColor: props.dragActive ? colors.primary : colors.border,
          backgroundColor: props.dragActive ? colors.muted : colors.card,
        }}
      >
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 16, padding: 24 }}>
          <BrandMark size={62} />
          <Text style={{ fontFamily: FONT, fontSize: 20, lineHeight: 28, fontWeight: "600", color: colors.foreground }}>
            把音频或视频拖到这里
          </Text>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            {formats.map((format) => (
              <Badge tone="neutral" variant="outline" size="sm">
                {format}
              </Badge>
            ))}
          </View>
        </View>
      </Card>
    </View>
  );
}

function WorkingView(props: {
  fileName: string;
  badge: string;
  episode: EpisodeInfo | null;
  progress: number;
  stageLabel: string;
  completed: number;
  total: number;
  elapsedSec: number;
  etaSec: number;
  busyNotice: string;
  enrichment: EnrichmentInfo | null;
  liveText: string;
  autoFollow: boolean;
  onToggleFollow: () => void;
  onStreamRef: (node: ScrollRef | null) => void;
  onCancel: () => void;
}) {
  const percent = () => Math.max(0, Math.min(100, Math.round(props.progress)));
  const meta = () => {
    const parts: string[] = [];
    if (props.total > 0 && props.completed > 0) parts.push(`已完成 ${props.completed} / ${props.total} 段`);
    if (props.elapsedSec > 0) parts.push(`已用时 ${formatElapsed(props.elapsedSec)}`);
    if (props.completed > 0 && props.completed < props.total) parts.push(`预计剩余 ${formatElapsed(props.etaSec)}`);
    return parts;
  };
  return (
    <View style={{ flex: 1, gap: 14, paddingTop: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <View style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View
            style={{
              width: 42,
              height: 42,
              borderRadius: 8,
              backgroundColor: colors.muted,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontFamily: FONT, fontSize: 11, fontWeight: "600", color: colors.foreground }}>{props.badge}</Text>
          </View>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={{ fontFamily: FONT, fontSize: 18, lineHeight: 25, fontWeight: "600", color: colors.foreground, numberOfLines: 1 }}>
              {props.fileName}
            </Text>
            {props.episode?.podcast ? (
              <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 18, color: colors.mutedForeground, numberOfLines: 1 }}>
                {props.episode.podcast}
              </Text>
            ) : null}
          </View>
        </View>
        <Button variant="outline" size="lg" onPress={props.onCancel}>
          取消
        </Button>
      </View>

      {props.busyNotice ? (
        <Alert>
          <AlertTitle>{props.busyNotice}</AlertTitle>
        </Alert>
      ) : null}

      <View style={{ flex: 1, minHeight: 320, flexDirection: "row", gap: 12 }}>
        <Card style={{ width: 236, flexShrink: 0, overflow: "hidden" }}>
          <Scroll style={{ flex: 1 }} contentStyle={{ padding: 18, gap: 15 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Spinner size="sm" tint={colors.primary} />
              <Text style={{ flex: 1, fontFamily: FONT, fontSize: 15, lineHeight: 22, fontWeight: "600", color: colors.foreground }}>
                {props.stageLabel}
              </Text>
            </View>
            <Text style={{ fontFamily: FONT, fontSize: 44, lineHeight: 50, fontWeight: "600", color: colors.foreground }}>
              {`${percent()}%`}
            </Text>
            <Progress value={props.progress} height={8} accessibilityLabel="转写进度" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {meta().map((text) => (
                <Badge tone="neutral" variant="outline" size="sm">
                  {text}
                </Badge>
              ))}
            </View>
            {props.enrichment?.status === "applied" ? (
              <View style={{ gap: 6 }}>
                <Separator />
                <Badge tone="success" style={{ alignSelf: "flex-start" }}>
                  {`DeepSeek · ${props.enrichment.vocabulary?.length || 0} 个术语`}
                </Badge>
                {props.enrichment.prompt ? (
                  <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 20, color: colors.cardForeground, numberOfLines: 4 }}>
                    {props.enrichment.prompt}
                  </Text>
                ) : null}
              </View>
            ) : props.enrichment?.status === "failed" ? (
              <Alert>
                <AlertTitle>DeepSeek 未生效</AlertTitle>
                <AlertDescription>{props.enrichment.message}</AlertDescription>
              </Alert>
            ) : null}
          </Scroll>
        </Card>

        <Card style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              paddingHorizontal: 18,
              paddingVertical: 11,
            }}
          >
            <Badge tone="primary">实时转写</Badge>
            <View style={{ flex: 1 }} />
            {props.liveText ? (
              <Button
                variant={props.autoFollow ? "ghost" : "outline"}
                size="sm"
                testID="follow-toggle"
                onPress={props.onToggleFollow}
              >
                {props.autoFollow ? "暂停跟随" : "继续跟随"}
              </Button>
            ) : null}
          </View>
          <Separator />
          <Scroll
            ref={props.onStreamRef}
            style={{ flex: 1 }}
            contentStyle={{ paddingHorizontal: 20, paddingVertical: 18 }}
          >
            {props.liveText ? (
              <View selectable>
                <Text
                  accessibilityLiveRegion="polite"
                  style={{ fontFamily: FONT, fontSize: 17, lineHeight: 31, color: colors.cardForeground }}
                >
                  {props.liveText}
                </Text>
              </View>
            ) : (
              <View style={{ flexGrow: 1, alignItems: "center", justifyContent: "center", gap: 12 }}>
                <Spinner size="md" tint={colors.mutedForeground} />
                <Text style={{ fontFamily: FONT, fontSize: 15, color: colors.mutedForeground }}>
                  等待第一段转写…
                </Text>
              </View>
            )}
          </Scroll>
        </Card>
      </View>
    </View>
  );
}

function EpisodePanel(props: { episode: EpisodeInfo; enrichment: EnrichmentInfo | null }) {
  return (
    <Card style={{ width: 264, flexShrink: 0, overflow: "hidden" }}>
      <View style={{ flex: 1, gap: 10, padding: 18 }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <Badge tone="neutral" variant="outline">
            {props.episode.podcast || "小宇宙播客"}
          </Badge>
          {props.episode.datePublished ? (
            <Text style={{ fontFamily: FONT, fontSize: 12, color: colors.mutedForeground }}>
              {props.episode.datePublished.slice(0, 10)}
            </Text>
          ) : null}
        </View>
        <Separator />
        <Scroll style={{ flex: 1 }} contentStyle={{ paddingRight: 4, paddingBottom: 4 }}>
          <View selectable>
            <Text style={{ fontFamily: FONT, fontSize: 13.5, lineHeight: 24, color: colors.cardForeground }}>
              {props.episode.description || "本期节目没有提供简介。"}
            </Text>
          </View>
        </Scroll>
        {props.enrichment?.status === "applied" ? (
          <View style={{ gap: 7 }}>
            <Separator />
            <Badge tone="success" style={{ alignSelf: "flex-start" }}>
              {`DeepSeek 已启用 · ${props.enrichment.vocabulary?.length || 0} 个术语`}
            </Badge>
            {props.enrichment.vocabulary?.length ? (
              <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 20, color: colors.cardForeground, numberOfLines: 3 }}>
                {props.enrichment.vocabulary.join("、")}
              </Text>
            ) : null}
            {props.enrichment.prompt ? (
              <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 20, color: colors.cardForeground, numberOfLines: 3 }}>
                {props.enrichment.prompt}
              </Text>
            ) : null}
          </View>
        ) : null}
        <Separator />
        <View style={{ gap: 3 }}>
          <Text style={{ fontFamily: FONT, fontSize: 11.5, fontWeight: "500", color: colors.mutedForeground }}>
            音频直链
          </Text>
          <View selectable>
            <Text style={{ fontFamily: MONO, fontSize: 10, lineHeight: 16, color: colors.mutedForeground }}>
              {props.episode.audioUrl}
            </Text>
          </View>
        </View>
      </View>
    </Card>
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
  enrichment: EnrichmentInfo | null;
  actionMessage: string;
  copyLabel: string;
  onCopy: () => void;
  onReveal: () => void;
  onReset: () => void;
}) {
  return (
    <View style={{ flex: 1, gap: 14, paddingTop: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 16 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 7 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Badge tone="success">转写完成</Badge>
            <Badge tone="neutral" variant="outline">
              {backendLabel(props.backend)}
            </Badge>
          </View>
          <Text style={{ fontFamily: FONT, fontSize: 24, lineHeight: 31, fontWeight: "600", color: colors.foreground, numberOfLines: 2 }}>
            {props.episode ? props.episode.title : props.fileName}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Button variant="secondary" icon={FolderOpen} onPress={props.onReveal}>
            打开所在文件夹
          </Button>
          <Button icon={Copy} testID="copy-button" onPress={props.onCopy}>
            {props.copyLabel}
          </Button>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 270, flexDirection: "row", gap: 12 }}>
        {props.episode ? <EpisodePanel episode={props.episode} enrichment={props.enrichment} /> : null}
        <Card style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: 24, paddingVertical: 22 }}>
            <View selectable>
              <Text style={{ fontFamily: FONT, fontSize: 17, lineHeight: 32, color: colors.cardForeground }}>
                {props.text}
              </Text>
            </View>
          </Scroll>
        </Card>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <Badge tone="neutral">
          {formatDuration(props.durationSec)}
        </Badge>
        <Badge tone="neutral">
          {`${props.characters} 字`}
        </Badge>
        <Badge tone="neutral">
          {`用时 ${formatElapsed(props.elapsedSec)}`}
        </Badge>
      </View>

      <View style={{ gap: 7 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 18, fontWeight: "500", color: colors.success }}>
              {props.actionMessage || "已自动保存"}
            </Text>
            <Text
              style={{
                fontFamily: MONO,
                fontSize: 11.5,
                lineHeight: 17,
                color: colors.mutedForeground,
                numberOfLines: 1,
                textOverflow: "ellipsis",
              }}
            >
              {props.outputPath}
            </Text>
          </View>
          <Button variant="ghost" onPress={props.onReset}>
            转写另一个文件
          </Button>
        </View>
      </View>
    </View>
  );
}

function ErrorView(props: { fileName: string; message: string; onReset: () => void }) {
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
      <Card style={{ width: "100%", maxWidth: 640 }}>
        <View style={{ alignItems: "center", gap: 16, paddingHorizontal: 18, paddingVertical: 20 }}>
          <Badge tone="destructive">转写失败</Badge>
          <Text style={{ fontFamily: FONT, fontSize: 24, lineHeight: 32, fontWeight: "600", color: colors.foreground }}>
            这次没有转写成功
          </Text>
          {props.fileName ? (
            <Text style={{ fontFamily: FONT, fontSize: 14, color: colors.mutedForeground }}>
              {props.fileName}
            </Text>
          ) : null}
          <Alert variant="destructive">
            <AlertTitle>{props.message}</AlertTitle>
          </Alert>
          <Button size="lg" onPress={props.onReset}>
            再试一次
          </Button>
        </View>
      </Card>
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
    <View style={{ flex: 1, gap: 15, paddingTop: 4 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ fontFamily: FONT, fontSize: 28, lineHeight: 36, fontWeight: "600", color: colors.foreground }}>
            转写历史
          </Text>
          <Badge tone="neutral" variant="outline">
            {`${props.entries.length} 条`}
          </Badge>
        </View>
        <Button variant="ghost" testID="history-back" onPress={props.onBack}>
          返回转写
        </Button>
      </View>

      <View style={{ flex: 1, minHeight: 0, flexDirection: "row", gap: 12 }}>
        <Card style={{ width: 284, flexShrink: 0, overflow: "hidden" }}>
          {props.entries.length === 0 ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 }}>
              <Text style={{ fontFamily: FONT, fontSize: 17, fontWeight: "600", color: colors.foreground }}>
                还没有转写记录
              </Text>
              <Text style={{ fontFamily: FONT, fontSize: 13, lineHeight: 21, color: colors.mutedForeground, textAlign: "center" }}>
                完成一次转写后会自动出现在这里。
              </Text>
            </View>
          ) : (
            <Scroll style={{ flex: 1 }} contentStyle={{ padding: 10, gap: 8 }}>
              {props.entries.map((entry) => (
                <View
                  role="button"
                  accessibilityLabel={`历史记录：${entry.title}`}
                  testID={`history-entry-${entry.id}`}
                  onPress={() => props.onSelect(entry.id)}
                  style={{
                    paddingHorizontal: 13,
                    paddingVertical: 12,
                    borderRadius: 8,
                    gap: 5,
                    backgroundColor: props.selectedId === entry.id ? colors.muted : colors.card,
                    borderWidth: 1,
                    borderColor: props.selectedId === entry.id ? colors.ring : colors.border,
                  }}
                  hoverStyle={{ backgroundColor: colors.accent }}
                  activeStyle={{ opacity: 0.76 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                    <Badge tone="neutral" variant="outline" size="sm">
                      {entry.episode ? "播客" : "音频"}
                    </Badge>
                    <Text style={{ flex: 1, fontFamily: FONT, fontSize: 12, color: colors.mutedForeground, numberOfLines: 1 }}>
                      {entry.episode?.podcast || formatHistoryDate(entry.createdAt)}
                    </Text>
                  </View>
                  <Text style={{ fontFamily: FONT, fontSize: 14.5, lineHeight: 22, fontWeight: "500", color: colors.foreground, numberOfLines: 2 }}>
                    {entry.title}
                  </Text>
                  <Text style={{ fontFamily: FONT, fontSize: 11.5, color: colors.mutedForeground, numberOfLines: 1 }}>
                    {formatHistoryDate(entry.createdAt)}
                  </Text>
                </View>
              ))}
            </Scroll>
          )}
        </Card>

        <Card style={{ flex: 1, minWidth: 0, overflow: "hidden" }}>
          {props.selected ? (
            <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: 26, paddingVertical: 22 }}>
              <View selectable>
                <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                  <Badge tone="neutral" variant="outline">
                    {props.selected.episode ? "小宇宙播客" : "本地音频"}
                  </Badge>
                  <Text style={{ fontFamily: FONT, fontSize: 12.5, color: colors.mutedForeground }}>
                    {formatHistoryDate(props.selected.createdAt)}
                  </Text>
                </View>
                <Text style={{ fontFamily: FONT, fontSize: 24, lineHeight: 34, fontWeight: "600", color: colors.foreground, marginTop: 8 }}>
                  {props.selected.title}
                </Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7, marginTop: 10 }}>
                  {props.selected.episode?.podcast ? (
                    <Badge tone="neutral" variant="outline">
                      {props.selected.episode.podcast}
                    </Badge>
                  ) : null}
                  {props.selected.durationSec > 0 ? (
                    <Badge tone="neutral" variant="outline">
                      {formatDuration(props.selected.durationSec)}
                    </Badge>
                  ) : null}
                  <Badge tone="neutral" variant="outline">
                    {`${props.selected.characters} 字`}
                  </Badge>
                  {props.selected.backend ? (
                    <Badge tone="neutral" variant="outline">
                      {backendLabel(props.selected.backend)}
                    </Badge>
                  ) : null}
                </View>
                {props.selected.episode?.description ? (
                  <View style={{ marginTop: 16, gap: 8 }}>
                    <Separator />
                    <Text style={{ fontFamily: FONT, fontSize: 13, fontWeight: "600", color: colors.foreground }}>
                      节目简介
                    </Text>
                    <Text style={{ fontFamily: FONT, fontSize: 13.5, lineHeight: 24, color: colors.cardForeground }}>
                      {props.selected.episode.description}
                    </Text>
                    {props.selected.episode.audioUrl ? (
                      <View selectable>
                        <Text style={{ fontFamily: MONO, fontSize: 10.5, lineHeight: 17, color: colors.mutedForeground }}>
                          {`音频直链：${props.selected.episode.audioUrl}`}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : null}
                {props.selected.enrichment?.status === "applied" ? (
                  <View style={{ marginTop: 14, padding: 13, borderRadius: 8, backgroundColor: colors.muted, gap: 7 }}>
                    <Badge tone="success" style={{ alignSelf: "flex-start" }}>
                      {`DeepSeek 已启用 · ${props.selected.enrichment.vocabulary?.length || 0} 个术语`}
                    </Badge>
                    {props.selected.enrichment.vocabulary?.length ? (
                      <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 21, color: colors.cardForeground }}>
                        {props.selected.enrichment.vocabulary.join("、")}
                      </Text>
                    ) : null}
                    {props.selected.enrichment.prompt ? (
                      <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 21, color: colors.cardForeground }}>
                        {props.selected.enrichment.prompt}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <View style={{ marginTop: 16 }}>
                  <Separator />
                  <Text style={{ fontFamily: FONT, fontSize: 13, fontWeight: "600", color: colors.foreground, marginTop: 14 }}>
                    转写全文
                  </Text>
                </View>
                <Text style={{ fontFamily: FONT, fontSize: 17, lineHeight: 32, color: colors.cardForeground, marginTop: 7 }}>
                  {props.selected.text}
                </Text>
              </View>
            </Scroll>
          ) : (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ fontFamily: FONT, fontSize: 15, color: colors.mutedForeground }}>
                选择一条记录查看转写全文。
              </Text>
            </View>
          )}
        </Card>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
          <Text style={{ fontFamily: FONT, fontSize: 12, color: colors.mutedForeground, numberOfLines: 1, textOverflow: "ellipsis" }}>
            {props.selected ? props.selected.outputPath : "历史记录保存在本机"}
          </Text>
          {props.actionMessage ? (
            <Text style={{ fontFamily: FONT, fontSize: 12, color: colors.success }}>{props.actionMessage}</Text>
          ) : null}
        </View>
        {props.selected ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Button variant="secondary" icon={FolderOpen} onPress={() => props.onOpenFolder(props.selected?.outputPath || "")}>
              打开所在文件夹
            </Button>
            <Button icon={Copy} testID="history-copy" onPress={() => props.onCopy(props.selected?.text || "")}>
              {props.copyLabel}
            </Button>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function DeepSeekDialog(props: {
  open: boolean;
  settings: DeepSeekSettings;
  apiKey: string;
  model: string;
  enabled: boolean;
  error: string;
  onOpenChange: (open: boolean) => void;
  onApiKeyChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onEnabledChange: (value: boolean) => void;
  onSave: () => void | Promise<void>;
  onClear: () => void | Promise<void>;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogContent width={460} testID="deepseek-dialog">
        <DialogHeader>
          <DialogTitle>DeepSeek 辅助</DialogTitle>
          <DialogDescription>根据节目简介生成供 Qwen 使用的术语表与背景提示。</DialogDescription>
        </DialogHeader>
        <View style={{ gap: 18 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={{ fontFamily: FONT, fontSize: 14, fontWeight: "500", color: colors.foreground }}>
                启用智能提示
              </Text>
            </View>
            <Switch
              testID="deepseek-enabled"
              checked={props.enabled}
              onCheckedChange={(checked) => props.onEnabledChange(checked)}
            />
          </View>

          <Field>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <FieldLabel>DeepSeek API Key</FieldLabel>
              {props.settings.configured ? (
                <Badge tone="success" variant="outline">{`已保存 ${props.settings.keyHint}`}</Badge>
              ) : (
                <Badge tone="neutral" variant="outline">未配置</Badge>
              )}
            </View>
            <PasswordInput
              testID="deepseek-key-input"
              value={props.apiKey}
              onValueChange={(value) => props.onApiKeyChange(value)}
              placeholder={props.settings.configured ? "留空保持不变" : "sk-…"}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </Field>

          <Field>
            <FieldLabel>模型</FieldLabel>
            <Input
              testID="deepseek-model-input"
              value={props.model}
              onValueChange={(value) => props.onModelChange(value)}
              placeholder="deepseek-flash"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </Field>

          <Text style={{ fontFamily: FONT, fontSize: 12.5, lineHeight: 19, color: colors.mutedForeground }}>
            Key 由 Windows DPAPI 加密后仅保存在本机，不会写入转写历史。
          </Text>

          {props.error || props.settings.error ? (
            <Alert variant="destructive">
              <AlertTitle>{props.error || props.settings.error}</AlertTitle>
            </Alert>
          ) : null}
        </View>
        <DialogFooter>
          <Button
            variant="secondary"
            testID="deepseek-clear"
            disabled={!props.settings.configured}
            onPress={() => props.onClear()}
          >
            清除配置
          </Button>
          <View style={{ flex: 1 }} />
          <Button variant="ghost" onPress={() => props.onOpenChange(false)}>
            取消
          </Button>
          <Button testID="deepseek-save" onPress={() => props.onSave()}>
            保存
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function AppView(props: {
  service: TranscriptionService;
  settingsService: DeepSeekSettingsService;
  loadHistory?: () => Promise<HistoryEntry[]>;
}) {
  const phase = signal<Phase>("idle");
  const dragActive = signal(false);
  const notice = signal("");
  const busyNotice = signal("");
  const fileName = signal("");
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
  const screen = signal<Screen>("work");
  const historyEntries = signal<HistoryEntry[]>([]);
  const historySelectedId = signal("");
  const linkInput = signal("");
  const episodeInfo = signal<EpisodeInfo | null>(null);
  const fileBadge = signal("FILE");
  const enrichment = signal<EnrichmentInfo | null>(null);
  const liveText = signal("");
  const autoFollow = signal(true);
  const actionMessage = signal("");
  const settings = signal<DeepSeekSettings>({ ...EMPTY_SETTINGS });
  const settingsOpen = signal(false);
  const apiKeyDraft = signal("");
  const modelDraft = signal("deepseek-flash");
  const enabledDraft = signal(true);
  const settingsError = signal("");

  let activeRun: TranscriptionRun | null = null;
  let runToken = 0;
  let streamScroll: ScrollRef | null = null;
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
    enrichment.set(null);
    liveText.set("");
    autoFollow.set(true);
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
    } else if (event.type === "download") {
      progress.set(event.percent);
      stageLabel.set(
        event.total_bytes > 0
          ? `正在下载音频 · ${formatBytes(event.received_bytes)} / ${formatBytes(event.total_bytes)}`
          : `正在下载音频 · ${formatBytes(event.received_bytes)}`,
      );
    } else if (event.type === "enrichment") {
      const { type: _type, ...info } = event;
      enrichment.set(info);
    } else if (event.type === "partial") {
      const paragraph = event.text.trim();
      if (paragraph) {
        const previous = liveText();
        liveText.set(previous ? `${previous}\n\n${paragraph}` : paragraph);
        if (autoFollow()) {
          setTimeout(() => streamScroll?.scrollToEnd({ animated: false }), 0);
        }
      }
    } else if (event.type === "result") {
      progress.set(100);
      backend.set(event.backend);
      characters.set(event.characters);
      durationSec.set(event.duration_sec);
      elapsedSec.set(event.elapsed_sec);
      etaSec.set(0);
      if (event.enrichment !== undefined) enrichment.set(event.enrichment);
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

  const refreshSettings = async () => {
    try {
      const loaded = await props.settingsService.read();
      settings.set(loaded);
    } catch (error) {
      console.error("load settings failed:", error);
      settings.set({ ...EMPTY_SETTINGS, error: error instanceof Error ? error.message : String(error) });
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
    if (result.enrichment !== undefined) enrichment.set(result.enrichment);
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
    outputPath.set("");
    screen.set("work");
    phase.set("working");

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

  const toggleFollow = () => {
    const next = !autoFollow();
    autoFollow.set(next);
    if (next) {
      setTimeout(() => streamScroll?.scrollToEnd({ animated: false }), 0);
    }
  };

  const captureStreamScroll = (node: ScrollRef | null) => {
    streamScroll = node;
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

  const showWork = () => {
    screen.set("work");
    actionMessage.set("");
    copyLabel.set("复制全文");
  };

  const toggleHistory = async () => {
    if (screen() === "history") {
      showWork();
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

  const openSettings = () => {
    const current = settings();
    apiKeyDraft.set("");
    modelDraft.set(current.model || "deepseek-flash");
    enabledDraft.set(current.enabled);
    settingsError.set("");
    settingsOpen.set(true);
    void refreshSettings();
  };

  const closeSettings = (open: boolean) => {
    settingsOpen.set(open);
    if (!open) {
      apiKeyDraft.set("");
      settingsError.set("");
    }
  };

  const saveSettings = async () => {
    settingsError.set("");
    const key = apiKeyDraft().trim();
    if (enabledDraft() && !settings().configured && !key) {
      settingsError.set("请输入 DeepSeek API Key。");
      return;
    }
    try {
      const updated = await props.settingsService.save({
        apiKey: key,
        model: modelDraft().trim() || "deepseek-flash",
        enabled: enabledDraft(),
      });
      settings.set(updated);
      apiKeyDraft.set("");
      settingsOpen.set(false);
    } catch (error) {
      settingsError.set(error instanceof Error ? error.message : String(error));
    }
  };

  const clearSettings = async () => {
    settingsError.set("");
    try {
      const updated = await props.settingsService.clear();
      settings.set(updated);
      apiKeyDraft.set("");
    } catch (error) {
      settingsError.set(error instanceof Error ? error.message : String(error));
    }
  };

  // Load persistent history and the local BYOK status on mount.
  effect(() => {
    void refreshHistory();
    void refreshSettings();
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
      style={{ flex: 1, flexDirection: "row", backgroundColor: colors.background, overflow: "hidden" }}
    >
      <Sidebar
        screen={screen()}
        working={phase() === "working"}
        historyCount={historyEntries().length}
        settings={settings()}
        onWork={showWork}
        onHistory={() => void toggleHistory()}
        onSettings={openSettings}
      />

      <View style={{ flex: 1, minWidth: 0, paddingHorizontal: 28, paddingTop: 22, paddingBottom: 20 }}>
        {screen() === "history" ? (
          <HistoryView
            entries={historyEntries()}
            selectedId={historySelectedId()}
            selected={selectedHistory()}
            copyLabel={copyLabel()}
            actionMessage={actionMessage()}
            onSelect={selectHistory}
            onBack={showWork}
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
            badge={fileBadge()}
            episode={episodeInfo()}
            progress={progress()}
            stageLabel={stageLabel()}
            completed={completed()}
            total={total()}
            elapsedSec={elapsedSec()}
            etaSec={etaSec()}
            busyNotice={busyNotice()}
            enrichment={enrichment()}
            liveText={liveText()}
            autoFollow={autoFollow()}
            onToggleFollow={toggleFollow}
            onStreamRef={captureStreamScroll}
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
            enrichment={enrichment()}
            actionMessage={actionMessage()}
            copyLabel={copyLabel()}
            onCopy={() => void copyAll()}
            onReveal={() => void openOutputFolder()}
            onReset={() => resetToIdle()}
          />
        ) : (
          <ErrorView fileName={fileName()} message={errorMessage()} onReset={() => resetToIdle()} />
        )}
      </View>

      <DeepSeekDialog
        open={settingsOpen()}
        settings={settings()}
        apiKey={apiKeyDraft()}
        model={modelDraft()}
        enabled={enabledDraft()}
        error={settingsError()}
        onOpenChange={closeSettings}
        onApiKeyChange={(value) => apiKeyDraft.set(value)}
        onModelChange={(value) => modelDraft.set(value)}
        onEnabledChange={(value) => enabledDraft.set(value)}
        onSave={saveSettings}
        onClear={clearSettings}
      />
    </View>
  );
}
