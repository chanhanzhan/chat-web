"use client";

import { ChangeEvent, useEffect, useMemo, useState, useRef, useCallback, memo } from "react";
import {
  Settings2,
  Image as ImageIcon,
  Send,
  Download,
  Loader2,
  ChevronDown,
  Check,
  X,
  Sparkles,
  Zap,
  Maximize2,
  Plus,
  History,
  Trash2,
  Copy
} from "lucide-react";
import { cn } from "@/lib/utils";

// --- Types ---

type ImageResponse = {
  markdown: string;
  raw: string | null;
};

type ChatPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string } };

type HistoryItem = {
  id: string;
  timestamp: number;
  prompt: string;
  model: string;
  inputImages: string[];
  result: ImageResponse | null;
};

// --- Helpers ---

function extractDataUrlFromMarkdown(md: string): string | null {
  // Try to match markdown image format: ![](data:image/...)
  const markdownMatch = md.match(/!\[[^\]]*\]\((data:image\/[^)]+)\)/i);
  if (markdownMatch) return markdownMatch[1];

  // Try to match plain data URL
  const plainMatch = md.match(/(data:image\/[^,]+;base64,[A-Za-z0-9+/=]+)/i);
  if (plainMatch) return plainMatch[1];

  return null;
}

function normalizeApiBase(input: string): string {
  let s = input.trim();
  s = s.replace(/\/+$/, "");
  if (s.toLowerCase().endsWith("/v1")) {
    s = s.slice(0, -3);
  }
  return s;
}

// --- Components ---

const GlassCard = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <div className={cn(
    "relative overflow-hidden rounded-2xl border border-white/20 bg-white/60 shadow-xl backdrop-blur-xl transition-all duration-300 dark:border-white/5 dark:bg-black/40",
    className
  )}>
    {children}
  </div>
);

const InputLabel = ({ children, icon: Icon }: { children: React.ReactNode; icon?: React.ElementType }) => (
  <span className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
    {Icon && <Icon className="h-3 w-3" />}
    {children}
  </span>
);

// --- Main Page ---

export default function Home() {
  // State
  const [apiBase, setApiBase] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState("gpt-image-1");
  const [modelList, setModelList] = useState<string[]>([]);
  const [showSettings, setShowSettings] = useState(false);
  const [uploadName, setUploadName] = useState<string | null>(null);
  const [imageBase64List, setImageBase64List] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ImageResponse | null>(null);
  const [isSidebarOpen, setSidebarOpen] = useState(true);
  const [showModelDropdown, setShowModelDropdown] = useState(false);
  const [modelSearch, setModelSearch] = useState("");
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  // Refs
  const abortControllerRef = useRef<AbortController | null>(null);

  // Load history from localStorage
  useEffect(() => {
    const savedBase = localStorage.getItem("openai_api_base");
    const savedKey = localStorage.getItem("openai_api_key");
    const savedModel = localStorage.getItem("openai_api_model");
    const savedHistory = localStorage.getItem("image_gen_history");

    if (savedBase) setApiBase(savedBase);
    if (savedKey) setApiKey(savedKey);
    if (savedModel) setModel(savedModel);

    try {
      const saved = localStorage.getItem("image_gen_history");
      if (saved) {
        setHistory(JSON.parse(saved));
      }
    } catch (e) {
      console.error("Failed to load history", e);
    }
  }, []);

  // Save history to localStorage whenever it changes
  useEffect(() => {
    const saveToStorage = (data: HistoryItem[]) => {
      try {
        // Create a lightweight version of history for storage
        // exclude large base64 strings
        const storageData = data.map(item => ({
          ...item,
          inputImages: [], // Don't save input images
          result: item.result ? {
            // Aggressively clean up markdown to avoid saving base64 images
            markdown: "", // We don't need markdown for history display, only prompt matters
            // Don't save raw base64 image
            raw: ''
          } : null
        }));

        localStorage.setItem("image_gen_history", JSON.stringify(storageData));
      } catch (e) {
        console.error("Failed to save history", e);
      }
    };

    if (history.length > 0) {
      // Limit to 20 items (since we are not saving images now, we can save more items)
      const limitedHistory = history.slice(0, 20);
      saveToStorage(limitedHistory);
    }
  }, [history]);


  const canSubmit = useMemo(() => {
    return !!prompt && !!apiBase && !!apiKey && !!model;
  }, [prompt, apiBase, apiKey, model]);

  const filteredModels = useMemo(() => {
    if (!modelSearch) return modelList;
    const search = modelSearch.toLowerCase();
    return modelList.filter(m => m.toLowerCase().includes(search));
  }, [modelList, modelSearch]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = () => {
      if (showModelDropdown) {
        setShowModelDropdown(false);
        setModelSearch("");
      }
    };

    if (showModelDropdown) {
      document.addEventListener('click', handleClickOutside);
      return () => document.removeEventListener('click', handleClickOutside);
    }
  }, [showModelDropdown]);

  // Handlers
  const handleFile = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    setUploadName(files.map((f) => f.name).join(", "));
    Promise.all(
      files.map(
        (file) =>
          new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve((reader.result as string) ?? "");
            reader.readAsDataURL(file);
          })
      )
    ).then((list) => setImageBase64List(list));
  };

  const clearFile = () => {
    setUploadName(null);
    setImageBase64List([]);
  };

  const handlePaste = async (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;

    const imageFiles: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const item = items[i];
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile();
        if (file) {
          imageFiles.push(file);
        }
      }
    }

    if (imageFiles.length > 0) {
      e.preventDefault(); // Prevent pasting image data as text

      const existingCount = imageBase64List.length;
      const newImages = await Promise.all(
        imageFiles.map(
          (file) =>
            new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve((reader.result as string) ?? "");
              reader.readAsDataURL(file);
            })
        )
      );

      setImageBase64List([...imageBase64List, ...newImages]);

      const fileNames = imageFiles.map(f => f.name || '粘贴的图片').join(', ');
      setUploadName(
        existingCount > 0
          ? `${existingCount + imageFiles.length} 张图片`
          : fileNames
      );
    }
  };

  const fetchModels = async () => {
    setError(null);
    setLoadingModels(true);
    try {
      const base = normalizeApiBase(apiBase);
      setApiBase(base);
      localStorage.setItem("openai_api_base", base);
      localStorage.setItem("openai_api_key", apiKey);

      const res = await fetch(`${base}/v1/models`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });

      if (!res.ok) throw new Error("获取模型失败");
      const data = await res.json();
      const ids = data?.data?.map((item: { id?: string }) => item.id).filter(Boolean) ?? [];
      setModelList(ids);
    } catch (err) {
      setError(err instanceof Error ? err.message : "获取失败");
    } finally {
      setLoadingModels(false);
    }
  };

  const handleSubmit = async () => {
    if (abortControllerRef.current) abortControllerRef.current.abort();
    abortControllerRef.current = new AbortController();

    setError(null);
    setResult(null);
    setLoading(true);

    // Auto-close sidebar on mobile when generating to show result
    if (window.innerWidth < 1024) {
      setSidebarOpen(false);
    }

    try {
      const base = normalizeApiBase(apiBase);
      setApiBase(base);
      localStorage.setItem("openai_api_base", base);
      localStorage.setItem("openai_api_key", apiKey);
      localStorage.setItem("openai_api_model", model);

      const contentParts: ChatPart[] = [];
      if (prompt) contentParts.push({ type: "text", text: prompt });
      imageBase64List.forEach((url) => {
        contentParts.push({ type: "image_url", image_url: { url } });
      });

      const body = {
        model,
        messages: [{ role: "user", content: contentParts }],
        stream: true,
      };

      const res = await fetch(`${base}/v1/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify(body),
        signal: abortControllerRef.current.signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(await res.text() || `请求失败: ${res.status}`);
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let md = "";
      let updateScheduled = false;

      // Batch updates using requestAnimationFrame
      const scheduleUpdate = () => {
        if (!updateScheduled) {
          updateScheduled = true;
          requestAnimationFrame(() => {
            setResult({ markdown: md, raw: extractDataUrlFromMarkdown(md) });
            updateScheduled = false;
          });
        }
      };

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        // Keep the last incomplete line in buffer
        buffer = lines.pop() || "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data:")) continue;

          const payload = trimmed.slice(5).trim();
          if (payload === "[DONE]") break;

          try {
            const json = JSON.parse(payload);
            const content = json?.choices?.[0]?.delta?.content;

            if (content) {
              if (typeof content === "string") {
                md += content;
              } else if (Array.isArray(content)) {
                // Handle multimodal response parts if implementation varies
                content.forEach((part: any) => {
                  if (part.type === "text") md += part.text || "";
                  if (part.type === "image_url") md += `![](${part.image_url?.url || ""})`;
                });
              }
              scheduleUpdate();
            }
          } catch {
            // Ignore parse errors
          }
        }
      }

      // Final update
      const finalResult = { markdown: md, raw: extractDataUrlFromMarkdown(md) };
      setResult(finalResult);

      // Save to history
      const historyItem: HistoryItem = {
        id: Date.now().toString(),
        timestamp: Date.now(),
        prompt,
        model,
        inputImages: imageBase64List,
        result: finalResult,
      };
      setHistory(prev => [historyItem, ...prev]);

    } catch (err: unknown) {
      if ((err as Error).name === 'AbortError') return;
      setError((err as Error).message || "未知错误");
    } finally {
      setLoading(false);
      abortControllerRef.current = null;
    }
  };

  // Optimize regex call
  const extractedRaw = (md: string) => extractDataUrlFromMarkdown(md);

  const handleDownload = () => {
    if (!result?.raw) return;
    const a = document.createElement("a");
    a.href = result.raw;
    a.download = `generated-${Date.now()}.png`;
    a.click();
  };

  const loadFromHistory = useCallback((item: HistoryItem) => {
    setPrompt(item.prompt);
    setModel(item.model);
    setImageBase64List(item.inputImages);
    setUploadName(item.inputImages.length > 0 ? `${item.inputImages.length} 张图片` : null);
    setResult(item.result);
    setShowHistory(false);
    setSidebarOpen(false); // Close sidebar on mobile after loading
  }, []);

  const deleteHistoryItem = useCallback((id: string) => {
    setHistory(prev => prev.filter(item => item.id !== id));
  }, []);

  const clearHistory = useCallback(() => {
    if (confirm('确定要清空所有历史记录吗？')) {
      setHistory([]);
      localStorage.removeItem("image_gen_history");
    }
  }, []);

  const copyPrompt = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
  }, []);

  return (
    <div className="flex min-h-screen w-full flex-col bg-slate-50 text-slate-900 lg:flex-row lg:h-screen lg:overflow-hidden dark:bg-slate-950 dark:text-slate-100 font-sans selection:bg-indigo-500/30">

      {/* Mobile Header */}
      <div className="flex shrink-0 items-center justify-between border-b border-slate-200 bg-white p-4 lg:hidden dark:border-slate-800 dark:bg-slate-900 safe-top sticky top-0 z-30">
        <div className="flex items-center gap-2 font-bold text-indigo-600 dark:text-indigo-400">
          <Sparkles className="h-5 w-5" />
          <span>AI 绘图</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setShowHistory(!showHistory)}
            className="relative rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <History className="h-5 w-5" />
            {history.length > 0 && (
              <span className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-indigo-500 text-[10px] font-bold text-white">
                {history.length > 9 ? '9+' : history.length}
              </span>
            )}
          </button>
          <button
            onClick={() => setSidebarOpen(!isSidebarOpen)}
            className={cn(
              "rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors",
              isSidebarOpen && "bg-slate-100 dark:bg-slate-800 text-indigo-600"
            )}
          >
            <Settings2 className="h-5 w-5" />
          </button>
        </div>
      </div>


      {/* Sidebar Controls (Inputs) */}
      <aside
        className={cn(
          "bg-white dark:bg-slate-900 border-b border-slate-200 lg:border-b-0 lg:border-r transition-all duration-300 ease-in-out overflow-hidden flex-shrink-0",
          // Mobile: stacked, controlled by height/display
          isSidebarOpen ? "h-auto border-b" : "h-0 border-b-0 lg:h-full lg:w-0 lg:border-r-0",
          // Desktop: fixed width or 0
          "lg:static lg:h-full",
          isSidebarOpen ? "lg:w-[480px]" : "lg:w-0"
        )}
      >
        <div className="flex h-full flex-col overflow-y-auto p-4 lg:p-6 custom-scrollbar safe-bottom">

          <header className="hidden items-center justify-between gap-2 lg:flex">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white shadow-lg shadow-indigo-500/30">
                <Sparkles className="h-4 w-4" />
              </div>
              <h1 className="text-xl font-bold tracking-tight">AI 绘图助手</h1>
            </div>

            <button
              onClick={() => setShowHistory(!showHistory)}
              className="relative rounded-md p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
              title="查看历史记录"
            >
              <History className="h-5 w-5 text-slate-600 dark:text-slate-400" />
              {history.length > 0 && (
                <span className="absolute right-0 top-0 flex h-4 w-4 items-center justify-center rounded-full bg-indigo-500 text-[10px] font-bold text-white">
                  {history.length > 9 ? '9+' : history.length}
                </span>
              )}
            </button>
          </header>

          {/* Config Section */}
          <section className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/50 p-3 lg:p-4 dark:border-slate-800 dark:bg-slate-900/50">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <Settings2 className="h-4 w-4" /> 配置选项
              </h2>
              <button
                onClick={() => setShowSettings(!showSettings)}
                className="text-xs font-medium text-indigo-500 hover:text-indigo-600"
              >
                {showSettings ? "收起" : "展开"}
              </button>
            </div>

            {showSettings && (
              <div className="grid gap-3 animate-in slide-in-from-top-2 fade-in duration-300">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-500">API 地址</label>
                  <input
                    value={apiBase}
                    onChange={(e) => setApiBase(e.target.value)}
                    placeholder="https://api.openai.com"
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-500">API 密钥</label>
                  <input
                    value={apiKey}
                    type="password"
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder="sk-..."
                    className="w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>
            )}

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">模型</label>
              <div className="relative" onClick={(e) => e.stopPropagation()}>
                <input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  onFocus={() => modelList.length > 0 && setShowModelDropdown(true)}
                  className="w-full rounded-md border border-slate-200 bg-white pl-3 pr-20 py-2 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                  placeholder="输入或选择模型"
                />
                <div className="absolute right-1 top-1 flex gap-1">
                  {modelList.length > 0 && (
                    <button
                      onClick={() => setShowModelDropdown(!showModelDropdown)}
                      className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800"
                      title="选择模型"
                    >
                      <ChevronDown className={cn("h-4 w-4 transition-transform", showModelDropdown && "rotate-180")} />
                    </button>
                  )}
                  <button
                    onClick={fetchModels}
                    disabled={loadingModels || !apiKey}
                    className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 disabled:opacity-50 dark:hover:bg-slate-800"
                    title="获取模型列表"
                  >
                    {loadingModels ? <Loader2 className="h-4 w-4 animate-spin" /> : <Settings2 className="h-4 w-4" />}
                  </button>
                </div>

                {/* Model Dropdown */}
                {showModelDropdown && modelList.length > 0 && (
                  <div
                    className="absolute z-20 mt-1 w-full rounded-lg border border-slate-200 bg-white shadow-xl dark:border-slate-700 dark:bg-slate-900 max-h-60 overflow-auto"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="sticky top-0 bg-white dark:bg-slate-900 p-2 border-b border-slate-200 dark:border-slate-700">
                      <input
                        type="text"
                        placeholder="搜索模型..."
                        value={modelSearch}
                        onChange={(e) => setModelSearch(e.target.value)}
                        className="w-full rounded px-2 py-1 text-xs border border-slate-200 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-950"
                        autoFocus
                      />
                    </div>
                    <div className="p-1">
                      {filteredModels.length > 0 ? (
                        filteredModels.map((m) => (
                          <button
                            key={m}
                            onClick={() => {
                              setModel(m);
                              setShowModelDropdown(false);
                              setModelSearch("");
                            }}
                            className={cn(
                              "w-full text-left px-3 py-2 rounded text-xs transition-colors",
                              model === m
                                ? "bg-indigo-50 text-indigo-700 font-medium dark:bg-indigo-900/30 dark:text-indigo-300"
                                : "hover:bg-slate-50 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            )}
                          >
                            {m}
                          </button>
                        ))
                      ) : (
                        <div className="px-3 py-4 text-center text-xs text-slate-400">
                          未找到匹配的模型
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
              {modelList.length > 0 && (
                <p className="text-[10px] text-slate-400">
                  共 {modelList.length} 个模型可用
                </p>
              )}
            </div>
          </section>

          {/* Prompt Section */}
          <section className="flex flex-1 flex-col gap-4">
            <div className="space-y-2">
              <InputLabel icon={Sparkles}>提示词</InputLabel>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onPaste={handlePaste}
                placeholder={"例如：一座充满赛博朋克风格的未来城市，霓虹灯光，飞车，超写实，8k分辨率...\n\n💡 提示：可以直接粘贴图片！"}
                className="h-40 w-full resize-none rounded-xl border border-slate-200 bg-white p-4 text-sm leading-relaxed shadow-sm outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
                spellCheck={false}
              />
            </div>

            <div className="space-y-2">
              <InputLabel icon={ImageIcon}>参考图</InputLabel>
              <div className="group relative flex min-h-[80px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-200 bg-slate-50 transition hover:border-indigo-400 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/50 dark:hover:border-indigo-600">
                <input
                  type="file"
                  multiple
                  accept="image/*"
                  className="absolute inset-0 cursor-pointer opacity-0"
                  onChange={handleFile}
                />
                {imageBase64List.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2 p-3">
                    {imageBase64List.map((img, idx) => (
                      <div key={idx} className="group/thumb relative h-16 w-16 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={img} alt={`预览 ${idx + 1}`} className="h-full w-full object-cover" />
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const newList = imageBase64List.filter((_, i) => i !== idx);
                            setImageBase64List(newList);
                            if (newList.length === 0) {
                              setUploadName(null);
                            } else {
                              setUploadName(`${newList.length} 张图片`);
                            }
                          }}
                          className="absolute inset-0 flex items-center justify-center bg-black/60 opacity-0 transition-opacity group-hover/thumb:opacity-100"
                        >
                          <X className="h-4 w-4 text-white" />
                        </button>
                      </div>
                    ))}
                    <div className="flex flex-col items-center gap-1 px-3 text-slate-500">
                      <Plus className="h-5 w-5" />
                      <span className="text-[10px]">添加更多</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-1 text-slate-400">
                    <Plus className="h-6 w-6" />
                    <span className="text-xs">点击、拖拽或粘贴图片</span>
                  </div>
                )}
              </div>
            </div>

            <button
              onClick={handleSubmit}
              disabled={!canSubmit || loading}
              className="mt-auto flex h-14 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 text-sm font-bold text-white shadow-lg shadow-indigo-500/30 transition hover:-translate-y-0.5 hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:shadow-none"
            >
              {loading ? (
                <>
                  <Loader2 className="h-5 w-5 animate-spin" /> 生成中...
                </>
              ) : (
                <>
                  <Zap className="h-5 w-5 fill-current" /> 开始生成
                </>
              )}
            </button>

            {error && (
              <div className="rounded-lg bg-red-50 p-3 text-xs text-red-600 dark:bg-red-900/20 dark:text-red-400">
                {error}
              </div>
            )}
          </section>
        </div>
      </aside>

      {/* Main Preview Area */}
      <main className="relative flex flex-1 flex-col items-center justify-center overflow-hidden bg-slate-100 p-4 lg:p-10 dark:bg-black">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-indigo-500/5 via-transparent to-transparent pointer-events-none" />

        {/* Desktop Sidebar Toggle */}
        <button
          onClick={() => setSidebarOpen(!isSidebarOpen)}
          className={cn(
            "absolute left-4 top-4 z-20 rounded-lg p-2 shadow-sm backdrop-blur transition-all hidden lg:block",
            isSidebarOpen
              ? "bg-transparent hover:bg-slate-200/50 dark:hover:bg-slate-800/50 text-slate-400 opacity-0 hover:opacity-100" // Subtle when open
              : "bg-white/80 hover:bg-white dark:bg-slate-900/80 dark:hover:bg-slate-900 text-indigo-600 shadow-md" // Prominent when closed
          )}
          title={isSidebarOpen ? "收起配置" : "展开配置"}
        >
          {isSidebarOpen ? <X className="h-5 w-5" /> : <Settings2 className="h-5 w-5" />}
        </button>

        {loading && !result && (
          <div className="flex flex-col items-center gap-4 animate-in fade-in zoom-in duration-500">
            <div className="relative h-16 w-16">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-indigo-400 opacity-20"></span>
              <span className="relative inline-flex h-16 w-16 items-center justify-center rounded-full bg-indigo-500 shadow-xl shadow-indigo-500/40">
                <Sparkles className="h-8 w-8 text-white animate-pulse" />
              </span>
            </div>
            <p className="text-sm font-medium text-slate-500 dark:text-slate-400 animate-pulse">正在构思...</p>
          </div>
        )}

        {!result && !loading && (
          <div className="flex flex-col items-center gap-4 text-center text-slate-400 dark:text-slate-600">
            <Maximize2 className="h-16 w-16 opacity-20" />
            <p className="text-sm">您的杰作将在此呈现。</p>
          </div>
        )}

        {result && (
          <div className="relative flex h-full w-full flex-col items-center justify-center gap-6 animate-in zoom-in-95 duration-500">

            <GlassCard className="relative flex h-auto max-h-[90vh] w-auto max-w-[95vw] flex-col items-center justify-center p-1 lg:p-2">
              {result.raw ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={result.raw}
                  alt="生成结果"
                  className={cn(
                    "max-h-[85vh] w-auto max-w-full rounded-xl object-contain shadow-sm bg-black/5 dark:bg-white/5",
                    loading ? "opacity-90 blur-sm transition-all" : "opacity-100 blur-0"
                  )}
                  onError={(e) => {
                    console.error("图片加载失败", e);
                  }}
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center gap-4 rounded-xl bg-slate-100 p-4 dark:bg-slate-900">
                  {loading ? (
                    <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
                  ) : (
                    <>
                      <div className="text-center">
                        <p className="text-sm font-medium text-slate-600 dark:text-slate-400">
                          {result.markdown ? "处理中..." : "无内容"}
                        </p>
                        {result.markdown && (
                          <p className="mt-2 text-xs text-slate-500">
                            已接收 {result.markdown.length} 字符
                          </p>
                        )}
                      </div>
                      {result.markdown && (
                        <details className="w-full max-h-40 overflow-auto">
                          <summary className="cursor-pointer text-xs text-slate-500 hover:text-slate-700">
                            查看原始内容 (调试)
                          </summary>
                          <pre className="mt-2 whitespace-pre-wrap break-all text-[10px] text-slate-600 dark:text-slate-400">
                            {result.markdown.substring(0, 500)}
                            {result.markdown.length > 500 && "..."}
                          </pre>
                        </details>
                      )}
                    </>
                  )}
                </div>
              )}

              <div className="absolute right-4 top-4 flex gap-2">
                {result.raw && (
                  <button
                    onClick={handleDownload}
                    className="flex h-9 w-9 items-center justify-center rounded-full bg-white/90 text-slate-700 shadow-md backdrop-blur transition hover:bg-white hover:text-indigo-600 dark:bg-black/50 dark:text-white dark:hover:bg-black/70"
                    title="下载"
                  >
                    <Download className="h-4 w-4" />
                  </button>
                )}
              </div>
            </GlassCard>

            {loading && result.raw && (
              <div className="absolute bottom-10 rounded-full bg-black/50 px-4 py-2 text-xs font-medium text-white backdrop-blur">
                加载中...
              </div>
            )}

          </div>
        )}
      </main>

      {/* History Panel */}
      {showHistory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4" onClick={() => setShowHistory(false)}>
          <div
            className="relative flex h-full max-h-[80vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-slate-700">
              <div className="flex items-center gap-2">
                <History className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h2 className="text-lg font-semibold">生成历史</h2>
                <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-xs font-medium text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                  {history.length} 条
                </span>
              </div>
              <div className="flex items-center gap-2">
                {history.length > 0 && (
                  <button
                    onClick={clearHistory}
                    className="rounded-lg px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/20"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
                <button
                  onClick={() => setShowHistory(false)}
                  className="rounded-lg p-2 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            {/* History List */}
            <div className="flex-1 overflow-y-auto p-4">
              {history.length === 0 ? (
                <div className="flex h-full flex-col items-center justify-center gap-2 text-slate-400">
                  <History className="h-12 w-12 opacity-20" />
                  <p className="text-sm">暂无历史记录</p>
                </div>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {history.map((item) => (
                    <div
                      key={item.id}
                      className="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-50 transition-all hover:shadow-md dark:border-slate-700 dark:bg-slate-800/50"
                    >
                      <div className="flex h-full flex-col justify-between p-4 bg-gradient-to-br from-white to-slate-50 dark:from-slate-800 dark:to-slate-900/50">
                        <div className="space-y-3">
                          <div className="flex items-center gap-2 text-indigo-600 dark:text-indigo-400 opacity-75">
                            <Sparkles className="h-4 w-4" />
                            <span className="text-xs font-medium">
                              {new Date(item.timestamp).toLocaleString('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>

                          <p className="line-clamp-4 text-sm font-medium text-slate-700 dark:text-slate-300 leading-relaxed">
                            {item.prompt}
                          </p>
                        </div>

                        <div className="flex items-center justify-end gap-2 mt-4 pt-3 border-t border-slate-100 dark:border-slate-700/50">
                          <button
                            onClick={() => copyPrompt(item.prompt)}
                            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-700 transition"
                            title="复制"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => loadFromHistory(item)}
                            className="rounded px-3 py-1.5 bg-indigo-50 text-xs font-semibold text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-900/30 dark:text-indigo-300 dark:hover:bg-indigo-900/50 transition"
                          >
                            加载
                          </button>
                          <button
                            onClick={() => deleteHistoryItem(item.id)}
                            className="rounded p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-500 dark:hover:bg-red-900/20 transition"
                            title="删除"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

              )}
            </div>
          </div>
        </div>
      )}


    </div>
  );
}

