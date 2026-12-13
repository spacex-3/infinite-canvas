"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, LoaderCircle } from "lucide-react";
import { Button } from "antd";

import { ModelPicker } from "@/components/model-picker";
import { defaultConfig, isModelAvailableForCapability, useConfigStore, useEffectiveConfig, type AiConfig } from "@/stores/use-config-store";
import { CreditSymbol, requestCreditCost, shouldShowRequestCreditCost } from "@/constant/credits";
import { canvasThemes } from "@/lib/canvas-theme";
import { isMiniMaxH3VideoModel, normalizeMiniMaxH3Resolution } from "@/lib/minimax-h3-video";
import { isSeedance25Model, isSeedanceVideoModel, normalizeSeedanceResolution } from "@/lib/seedance-video";
import { useThemeStore } from "@/stores/use-theme-store";
import { CanvasImageSettingsPopover } from "./canvas-image-settings-popover";
import { CanvasPromptLibrary } from "./canvas-prompt-library";
import { CanvasAudioSettingsPopover, type CanvasAudioSettingKey } from "./canvas-audio-settings-popover";
import { CanvasResourceMentionTextarea } from "./canvas-resource-mention-textarea";
import { CanvasVideoSettingsPopover } from "./canvas-video-settings-popover";
import { CanvasNodeType, type CanvasGenerationMode, type CanvasNodeData } from "../types";
import { hasSeedanceFrameMention } from "../utils/canvas-resource-mention-format";
import type { CanvasResourceReference } from "../utils/canvas-resource-references";

export type CanvasNodeGenerationMode = CanvasGenerationMode;

const DEFAULT_PANEL_WIDTH = 580;
const MIN_PANEL_WIDTH = 360;
const MAX_PANEL_WIDTH = 960;
const DEFAULT_TEXTAREA_HEIGHT = 112;
const MIN_TEXTAREA_HEIGHT = 96;
const MAX_TEXTAREA_HEIGHT = 640;

type CanvasNodePromptPanelProps = {
    node: CanvasNodeData;
    isRunning: boolean;
    onPromptChange: (nodeId: string, prompt: string) => void;
    onConfigChange: (nodeId: string, patch: Partial<CanvasNodeData["metadata"]>) => void;
    onGenerate: (nodeId: string, mode: CanvasNodeGenerationMode, prompt: string) => void;
    mentionReferences?: CanvasResourceReference[];
    onImageSettingsOpenChange?: (open: boolean) => void;
};

export function CanvasNodePromptPanel({ node, isRunning, onPromptChange, onConfigChange, onGenerate, mentionReferences = [], onImageSettingsOpenChange }: CanvasNodePromptPanelProps) {
    const globalConfig = useEffectiveConfig();
    const modelCosts = useConfigStore((state) => state.publicSettings?.modelChannel.modelCosts);
    const openConfigDialog = useConfigStore((state) => state.openConfigDialog);
    const theme = canvasThemes[useThemeStore((state) => state.theme)];
    const mode = defaultMode(node.type);
    const config = buildNodeConfig(globalConfig, node, mode);
    const hasTextContent = node.type === CanvasNodeType.Text && Boolean(node.metadata?.content?.trim());
    const hasImageContent = node.type === CanvasNodeType.Image && Boolean(node.metadata?.content);
    const isEditingExistingContent = hasTextContent || hasImageContent;
    const [prompt, setPrompt] = useState(initialPromptValue(node));
    const [panelWidth, setPanelWidth] = useState(DEFAULT_PANEL_WIDTH);
    const [textareaHeight, setTextareaHeight] = useState(DEFAULT_TEXTAREA_HEIGHT);
    const resizeRef = useRef({
        active: false,
        startX: 0,
        startY: 0,
        startWidth: DEFAULT_PANEL_WIDTH,
        startHeight: DEFAULT_TEXTAREA_HEIGHT,
    });
    const credits = requestCreditCost({ channelMode: config.channelMode, modelCosts, model: config.model, count: mode === "image" ? config.count : 1 });

    useEffect(() => {
        setPrompt(initialPromptValue(node));
    }, [isEditingExistingContent, node.id]);

    useEffect(() => {
        const onMove = (event: MouseEvent) => {
            if (!resizeRef.current.active) return;
            const dx = event.clientX - resizeRef.current.startX;
            const dy = event.clientY - resizeRef.current.startY;
            // Panel is centered under the node, so horizontal growth is symmetric:
            // dragging the right edge by dx should change width by ~2*dx.
            setPanelWidth(clamp(resizeRef.current.startWidth + dx * 2, MIN_PANEL_WIDTH, MAX_PANEL_WIDTH));
            setTextareaHeight(clamp(resizeRef.current.startHeight + dy, MIN_TEXTAREA_HEIGHT, MAX_TEXTAREA_HEIGHT));
        };
        const onUp = () => {
            if (!resizeRef.current.active) return;
            resizeRef.current.active = false;
            document.body.style.cursor = "";
            document.body.style.userSelect = "";
        };
        document.addEventListener("mousemove", onMove);
        document.addEventListener("mouseup", onUp);
        return () => {
            document.removeEventListener("mousemove", onMove);
            document.removeEventListener("mouseup", onUp);
        };
    }, []);

    const updatePrompt = (value: string) => {
        setPrompt(value);
        if (!isEditingExistingContent) onPromptChange(node.id, value);
    };

    const submit = () => {
        const text = prompt.trim();
        if (!text || isRunning) return;
        onGenerate(node.id, mode, text);
    };

    const startResize = (event: React.MouseEvent) => {
        event.preventDefault();
        event.stopPropagation();
        resizeRef.current = {
            active: true,
            startX: event.clientX,
            startY: event.clientY,
            startWidth: panelWidth,
            startHeight: textareaHeight,
        };
        document.body.style.cursor = "nwse-resize";
        document.body.style.userSelect = "none";
    };

    return (
        <div
            className="relative rounded-2xl border p-3 shadow-2xl backdrop-blur"
            style={{ width: panelWidth, maxWidth: "calc(100vw - 24px)", background: theme.toolbar.panel, borderColor: theme.toolbar.border, color: theme.node.text }}
            onMouseDown={(event) => event.stopPropagation()}
            onPointerDown={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
        >
            <CanvasResourceMentionTextarea
                value={prompt}
                references={mentionReferences}
                seedanceModel={mode === "video" && (isSeedanceVideoModel(config.model) || isMiniMaxH3VideoModel(config.model)) ? config.model : undefined}
                onChange={updatePrompt}
                className="thin-scrollbar w-full resize-none overflow-y-auto rounded-xl border px-3 py-2 text-sm leading-5 outline-none"
                style={{ height: textareaHeight, minHeight: MIN_TEXTAREA_HEIGHT, background: theme.node.fill, borderColor: theme.node.stroke, color: theme.node.text }}
                placeholder={promptPlaceholder(mode, hasImageContent, hasTextContent)}
            />

            <div className="mt-2 flex min-w-0 items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                    <CanvasPromptLibrary onSelect={updatePrompt} />
                    {mode === "image" ? (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="image" onMissingConfig={() => openConfigDialog(true)} />
                            <CanvasImageSettingsPopover
                                config={config}
                                model={config.model}
                                placement="topLeft"
                                buttonClassName="!h-10 !max-w-[260px] !justify-start !rounded-full !px-3"
                                onConfigChange={(key, value) => onConfigChange(node.id, key === "count" ? { count: Number(value) || 1 } : { [key]: value })}
                                onModelChange={(model) => onConfigChange(node.id, { model })}
                                onMissingConfig={() => openConfigDialog(true)}
                                onOpenChange={onImageSettingsOpenChange}
                            />
                        </>
                    ) : mode === "video" ? (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, videoModelPatch(config, model))} capability="video" onMissingConfig={() => openConfigDialog(true)} />
                            <CanvasVideoSettingsPopover config={config} forceAdaptiveRatio={isSeedance25Model(config.model) && hasSeedanceFrameMention(prompt)} followFirstFrameRatio={isSeedanceVideoModel(config.model) && !isSeedance25Model(config.model) && hasSeedanceFrameMention(prompt)} buttonClassName="!h-10 !max-w-[230px] !justify-start !rounded-full !px-3" onConfigChange={(key, value) => onConfigChange(node.id, videoConfigPatch(key, value))} />
                        </>
                    ) : mode === "audio" ? (
                        <>
                            <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="audio" onMissingConfig={() => openConfigDialog(true)} />
                            <CanvasAudioSettingsPopover config={config} buttonClassName="!h-10 !max-w-[170px] !justify-start !rounded-full !px-3" onConfigChange={(key, value) => onConfigChange(node.id, audioConfigPatch(key, value))} />
                        </>
                    ) : (
                        <ModelPicker config={config} value={config.model} onChange={(model) => onConfigChange(node.id, { model })} capability="text" onMissingConfig={() => openConfigDialog(true)} />
                    )}
                </div>
                <Button
                    type="primary"
                    className="!h-10 !min-w-16 shrink-0 !rounded-full !px-3"
                    disabled={isRunning || !prompt.trim()}
                    onClick={submit}
                    aria-label="生成"
                >
                    <span className="flex items-center gap-1.5">
                        {shouldShowRequestCreditCost(config.channelMode) ? (
                            <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
                                <CreditSymbol />
                                {credits.toLocaleString()}
                            </span>
                        ) : null}
                        {isRunning ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
                    </span>
                </Button>
            </div>

            <button
                type="button"
                aria-label="调整输入框大小"
                className="absolute bottom-1 right-1 h-4 w-4 cursor-nwse-resize rounded-sm opacity-70 hover:opacity-100"
                style={{
                    background: `linear-gradient(135deg, transparent 0 46%, ${theme.node.stroke} 46% 54%, transparent 54% 62%, ${theme.node.stroke} 62% 70%, transparent 70%)`,
                }}
                onMouseDown={startResize}
            />
        </div>
    );
}

function clamp(value: number, min: number, max: number) {
    return Math.min(max, Math.max(min, value));
}

function defaultMode(type: CanvasNodeData["type"]): CanvasNodeGenerationMode {
    return type === CanvasNodeType.Text ? "text" : type === CanvasNodeType.Video ? "video" : type === CanvasNodeType.Audio ? "audio" : "image";
}

function initialPromptValue(node: CanvasNodeData) {
    return node.metadata?.composerContent ?? node.metadata?.prompt ?? "";
}

function buildNodeConfig(globalConfig: AiConfig, node: CanvasNodeData, mode: CanvasNodeGenerationMode): AiConfig {
    const defaultModel = mode === "image" ? globalConfig.imageModel : mode === "video" ? globalConfig.videoModel : mode === "audio" ? globalConfig.audioModel : globalConfig.textModel;
    const savedModel = node.metadata?.model;
    return {
        ...globalConfig,
        model: savedModel && isModelAvailableForCapability(globalConfig, savedModel, mode) ? savedModel : defaultModel || (mode === "audio" ? defaultConfig.audioModel : globalConfig.model || defaultConfig.model),
        quality: node.metadata?.quality || globalConfig.quality || defaultConfig.quality,
        imageOutputFormat: node.metadata?.imageOutputFormat || globalConfig.imageOutputFormat || defaultConfig.imageOutputFormat,
        imageBackground: node.metadata?.imageBackground || globalConfig.imageBackground || defaultConfig.imageBackground,
        imageGifFrameCount: node.metadata?.imageGifFrameCount || globalConfig.imageGifFrameCount || defaultConfig.imageGifFrameCount,
        imageGifFrameDurationMs: node.metadata?.imageGifFrameDurationMs || globalConfig.imageGifFrameDurationMs || defaultConfig.imageGifFrameDurationMs,
        size: mode === "image" ? node.metadata?.size || globalConfig.size || defaultConfig.size : globalConfig.size,
        videoSize: mode === "video" ? node.metadata?.videoSize || (node.type === CanvasNodeType.Video ? node.metadata?.size : undefined) || globalConfig.videoSize || defaultConfig.videoSize : globalConfig.videoSize,
        videoSeconds: node.metadata?.seconds || globalConfig.videoSeconds || defaultConfig.videoSeconds,
        vquality: node.metadata?.vquality || globalConfig.vquality || defaultConfig.vquality,
        videoGenerateAudio: node.metadata?.generateAudio || globalConfig.videoGenerateAudio || defaultConfig.videoGenerateAudio,
        videoWatermark: node.metadata?.watermark || globalConfig.videoWatermark || defaultConfig.videoWatermark,
        audioVoice: node.metadata?.audioVoice || globalConfig.audioVoice || defaultConfig.audioVoice,
        audioFormat: node.metadata?.audioFormat || globalConfig.audioFormat || defaultConfig.audioFormat,
        audioSpeed: node.metadata?.audioSpeed || globalConfig.audioSpeed || defaultConfig.audioSpeed,
        audioInstructions: node.metadata?.audioInstructions || globalConfig.audioInstructions || defaultConfig.audioInstructions,
        count: String(node.metadata?.count || (mode === "image" ? globalConfig.canvasImageCount || globalConfig.count : globalConfig.count) || defaultConfig.count),
    };
}

function promptPlaceholder(mode: CanvasNodeGenerationMode, hasImageContent: boolean, hasTextContent: boolean) {
    if (mode === "video") return "描述要生成的视频内容";
    if (mode === "audio") return "描述要生成的音频内容";
    if (mode === "image") return hasImageContent ? "请输入你想要把这张图修改成什么" : "描述要生成的图片内容";
    return hasTextContent ? "请输入你想要将本段文本修改成什么" : "请输入你想要生成的文本内容";
}

function videoConfigPatch(key: keyof AiConfig, value: string) {
    if (key === "videoSize") return { videoSize: value };
    if (key === "videoSeconds") return { seconds: value };
    if (key === "videoGenerateAudio") return { generateAudio: value };
    if (key === "videoWatermark") return { watermark: value };
    return { [key]: value };
}

function videoModelPatch(config: AiConfig, model: string) {
    if (isMiniMaxH3VideoModel(model)) return { model, vquality: normalizeMiniMaxH3Resolution(config.vquality) };
    return isSeedanceVideoModel(model) ? { model, vquality: normalizeSeedanceResolution(config.vquality, model) } : { model };
}

function audioConfigPatch(key: CanvasAudioSettingKey, value: string) {
    if (key === "audioVoice") return { audioVoice: value };
    if (key === "audioFormat") return { audioFormat: value };
    if (key === "audioSpeed") return { audioSpeed: value };
    return { audioInstructions: value };
}
