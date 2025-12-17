"use client";

import { useState } from "react";
import { Navbar } from "@/components/Navbar";
import { SourcesPanel } from "@/components/SourcesPanel";
import { ChatInterface } from "@/components/ChatInterface";
import { OutputsPanel } from "@/components/OutputsPanel";
import { Source, Message } from "@/lib/types";
import { useToast } from "@/hooks/use-toast";
import { detectLanguageFromSources } from "@/lib/language";

export default function Home() {
  const { toast } = useToast();
  
  // State
  const [sources, setSources] = useState<Source[]>([]);
  const [messages, setMessages] = useState<Message[]>([]);
  const [summary, setSummary] = useState<string | null>(null);
  const [slides, setSlides] = useState<any[]>([]);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [mindmapData, setMindmapData] = useState<any>(null);
  
  // Loading States
  const [isScraping, setIsScraping] = useState(false);
  const [isChatting, setIsChatting] = useState(false);
  const [streamingContent, setStreamingContent] = useState("");
  const [isGeneratingAudio, setIsGeneratingAudio] = useState(false);
  const [isGeneratingSlides, setIsGeneratingSlides] = useState(false);
  const [isGeneratingMindmap, setIsGeneratingMindmap] = useState(false);

  // Handlers
  const generateSummary = async (currentSources: Source[]) => {
    const context = currentSources
      .filter((s) => s.status === "success")
      .map((s) => `Title: ${s.title}\nContent: ${s.text?.slice(0, 2000)}`)
      .join("\n\n");

    if (!context) return;

    try {
      setSummary("Generating summary...");
      const res = await fetch("/api/summary", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ context }),
      });
      
      if (!res.ok) {
        let errorMessage = "Failed to generate summary";
        try {
          const data = await res.json();
          errorMessage = data.error || errorMessage;
        } catch {
          errorMessage = `Server error: ${res.status} ${res.statusText}`;
        }
        throw new Error(errorMessage);
      }
      
      const data = await res.json();
      
      if (data.summary) {
        setSummary(data.summary);
      } else {
        throw new Error("No summary returned from API");
      }
    } catch (e) {
      console.error("Summary generation failed", e);
      setSummary("Failed to generate summary.");
      const errorMessage = e instanceof Error 
        ? (e.message.includes("fetch") || e.message.includes("network") || e.message.includes("Connection"))
          ? "Connection error. Make sure Ollama is running (ollama serve)"
          : e.message
        : "Unknown error";
      toast({
        title: "Failed to generate summary",
        description: errorMessage,
        variant: "destructive"
      });
    }
  };

  const handleAddUrl = async (url: string) => {
    setIsScraping(true);
    const tempId = `source-${Date.now()}`;
    // Add optimistic source
    const newSource: Source = { 
        id: tempId, 
        url, 
        status: "loading", 
        addedAt: Date.now() 
    };
    
    setSources(prev => [...prev, newSource]);

    try {
      const res = await fetch("/api/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      
      const data = await res.json();
      
      if (!res.ok) throw new Error(data.error || "Failed to scrape");

      const updatedSource = { 
            ...newSource,
            status: "success" as const, 
            title: data.title, 
            content: data.content,
            text: data.text 
      };

      setSources(prev => prev.map(s => s.id === tempId ? updatedSource : s));

      toast({ title: "Source added successfully" });

    } catch (error) {
      console.error(error);
      const errorMessage = error instanceof Error ? error.message : "Failed to load";
      // Provide user-friendly error messages
      let userFriendlyError = "Failed to load";
      if (errorMessage.includes("captcha")) {
        userFriendlyError = "This site requires captcha verification (not supported on free plan)";
      } else if (errorMessage.includes("proxy")) {
        userFriendlyError = "Proxy feature not available on free plan. Please upgrade to use proxies.";
      } else if (errorMessage.includes("Failed to scrape")) {
        userFriendlyError = "Unable to scrape this URL. Please check if the URL is accessible.";
      } else {
        userFriendlyError = errorMessage;
      }
      
      setSources(prev => prev.map(s => 
        s.id === tempId ? { ...s, status: "error", error: userFriendlyError } : s
      ));
      toast({ 
        title: "Failed to add source", 
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive" 
      });
    } finally {
      setIsScraping(false);
    }
  };

  const handleAddFile = async (file: File) => {
    setIsScraping(true);
    const tempId = `file-${Date.now()}`;
    
    // Add optimistic source
    const newSource: Source = {
      id: tempId,
      url: file.name, // Use filename as identifier
      title: file.name,
      status: "loading",
      addedAt: Date.now(),
    };
    
    setSources(prev => [...prev, newSource]);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await fetch("/api/upload", {
        method: "POST",
        body: formData,
      });

      const data = await res.json();

      if (!res.ok) {
        // Provide user-friendly error messages
        let errorMessage = data.error || "Failed to upload PDF";
        
        if (errorMessage.includes("No text could be extracted")) {
          errorMessage = "⚠️ This PDF contains only images or is scanned.\n\n" +
                        "Solutions:\n" +
                        "1. Use a text-based PDF (where you can select text)\n" +
                        "2. Convert with OCR: Preview (Mac) → Export → Save with OCR\n" +
                        "3. Use online OCR: adobe.com/acrobat/online/pdf-to-text\n" +
                        "4. Copy text manually and save as .txt file";
        }
        
        throw new Error(errorMessage);
      }

      const updatedSource = {
        ...newSource,
        status: "success" as const,
        title: data.title || file.name,
        text: data.text,
        content: data.content,
      };

      setSources(prev => prev.map(s => s.id === tempId ? updatedSource : s));

      toast({ title: "PDF added successfully" });

    } catch (error) {
      console.error(error);
      setSources(prev => prev.map(s =>
        s.id === tempId ? { ...s, status: "error", error: "Failed to process PDF" } : s
      ));
      toast({
        title: "Failed to add PDF",
        description: error instanceof Error ? error.message : "Unknown error",
        variant: "destructive",
      });
    } finally {
      setIsScraping(false);
    }
  };

  const handleRemoveSource = (id: string) => {
    setSources(prev => prev.filter(s => s.id !== id));
  };

  const handleAnalyzeSources = () => {
    generateSummary(sources);
    handleGenerateMindmap();
    handleGenerateSlides();
  };

  const handleSendMessage = async (content: string) => {
    const newMessage: Message = {
      id: `msg-${Date.now()}`,
      role: "user",
      content,
      timestamp: Date.now(),
    };
    
    setMessages(prev => [...prev, newMessage]);
    setIsChatting(true);
    setStreamingContent("");

    try {
      // Build context from sources - include ALL sources with more content for better RAG
      const context = sources
        .filter(s => s.status === "success")
        .map((s, idx) => `[Source ${idx + 1}] Title: ${s.title || s.url}\nURL: ${s.url}\nContent: ${(s.text || s.content || "").slice(0, 8000)}`) // Increased for better context
        .join("\n\n---\n\n");

      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [...messages, newMessage].map(m => ({ role: m.role, content: m.content })),
          context
        }),
      });

      if (!response.ok || !response.body) throw new Error("Chat failed");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let fullResponse = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value);
        fullResponse += text;
        setStreamingContent(prev => prev + text);
      }

      setMessages(prev => [...prev, {
        id: `msg-ai-${Date.now()}`,
        role: "assistant",
        content: fullResponse,
        timestamp: Date.now(),
      }]);
      setStreamingContent("");

    } catch (error) {
      console.error(error);
      toast({ title: "Chat failed", variant: "destructive" });
    } finally {
      setIsChatting(false);
    }
  };

  const handleGenerateAudio = async (language: string = "en") => {
    if (!summary && messages.length === 0 && sources.length === 0) {
        toast({ title: "Nothing to generate audio from", description: "Add sources or chat first." });
        return;
    }
    
    // Auto-detect language from sources if not explicitly set
    let detectedLanguage = language;
    if (language === "en" && sources.length > 0) {
      detectedLanguage = detectLanguageFromSources(sources);
    }
    
    setIsGeneratingAudio(true);
    try {
        // Use Qwen to generate audio script from sources or existing content
        const res = await fetch("/api/audio", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
              text: summary || messages[messages.length - 1]?.content,
              sources: sources.filter(s => s.status === "success"),
              language: detectedLanguage
            }),
        });

        if (!res.ok) {
        const data = await res.json().catch(() => ({}));
          throw new Error(data.error || "Audio generation failed");
        }

        // Check if response is audio file (WAV) or JSON script
        const contentType = res.headers.get("content-type");

        if (contentType?.includes("audio/wav") || contentType?.includes("audio/")) {
          // Piper TTS returned audio file
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        setAudioUrl(url);
          toast({ title: "Audio generated with Piper TTS" });
        } else {
          // Fallback to Web Speech API
          const data = await res.json();
          const script = data.script || data.text || "No content available.";
          
          if ('speechSynthesis' in window) {
            // Store script for playback
            const audioData = {
              script: script,
              timestamp: Date.now()
            };
            // Store in sessionStorage for audio player
            sessionStorage.setItem('audioScript', JSON.stringify(audioData));
            sessionStorage.setItem('audioLanguage', data.language || detectedLanguage);
            // Encode script to base64 with proper Unicode support
            const base64Script = btoa(unescape(encodeURIComponent(script)));
            setAudioUrl(`data:text/plain;base64,${base64Script}`); // Use data URL as identifier
            toast({ title: "Audio script generated", description: "Click play to hear it" });
          } else {
            throw new Error("Browser does not support speech synthesis");
          }
        }
    } catch (error) {
        console.error(error);
        toast({ 
            title: "Audio generation failed", 
            description: error instanceof Error ? error.message : "Unknown error",
            variant: "destructive" 
        });
    } finally {
        setIsGeneratingAudio(false);
    }
  };

  const handleGenerateSlides = async () => {
    if (sources.filter(s => s.status === "success").length === 0) {
        toast({ title: "No sources available", description: "Add sources to generate slides." });
        return;
    }

    setIsGeneratingSlides(true);
    toast({ 
      title: "Generating slides...", 
      description: "Processing with DeepSeek R1." 
    });
    try {
        const res = await fetch("/api/gemini/slides-simple", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
                notebookId: "nb-1", 
                sources: sources 
            }),
        });

        if (!res.ok) {
          let errorMessage = "Failed to generate slides";
          try {
            const data = await res.json();
            errorMessage = data.error || errorMessage;
          } catch {
            errorMessage = `Server error: ${res.status} ${res.statusText}`;
          }
          throw new Error(errorMessage);
        }

        const data = await res.json();
        setSlides(data.slides);
        toast({ 
          title: "Slides generated!", 
          description: data.meta ? `${data.meta.slidesGenerated} slides in ${data.meta.processingTimeSeconds}s` : undefined
        });
    } catch (error) {
        console.error(error);
        const errorMessage = error instanceof Error 
          ? (error.message.includes("fetch") || error.message.includes("network") || error.message.includes("Connection"))
            ? "Connection error. Make sure Ollama is running (ollama serve)"
            : error.message
          : "Unknown error";
        toast({ 
          title: "Failed to generate slides", 
          description: errorMessage,
          variant: "destructive" 
        });
    } finally {
        setIsGeneratingSlides(false);
    }
  };

  const handleGenerateMindmap = async () => {
    if (sources.filter(s => s.status === "success").length === 0) {
        toast({ title: "No sources available", description: "Add sources to generate mindmap." });
        return;
    }

    setIsGeneratingMindmap(true);
    toast({ 
      title: "Generating mindmap...", 
      description: "Processing with DeepSeek R1." 
    });
    try {
        const res = await fetch("/api/gpt/mindmap-simple", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ 
                notebookId: "nb-1", 
                sources: sources 
            }),
        });

        if (!res.ok) {
          let errorMessage = "Failed to generate mindmap";
          try {
            const data = await res.json();
            errorMessage = data.error || errorMessage;
          } catch {
            errorMessage = `Server error: ${res.status} ${res.statusText}`;
          }
          throw new Error(errorMessage);
        }

        const data = await res.json();
        setMindmapData(data.root);
        toast({ 
          title: "Mindmap generated!", 
          description: data.meta ? `Generated in ${data.meta.processingTimeSeconds}s` : undefined
        });
    } catch (error) {
        console.error(error);
        const errorMessage = error instanceof Error 
          ? (error.message.includes("fetch") || error.message.includes("network") || error.message.includes("Connection"))
            ? "Connection error. Make sure Ollama is running (ollama serve)"
            : error.message
          : "Unknown error";
        toast({ 
          title: "Failed to generate mindmap", 
          description: errorMessage,
          variant: "destructive" 
        });
    } finally {
        setIsGeneratingMindmap(false);
    }
  };

  // Mobile tab state
  const [mobileTab, setMobileTab] = useState<"sources" | "chat" | "outputs">("sources");

  return (
    <div className="flex flex-col h-screen bg-white text-black font-sans overflow-hidden">
      <Navbar />
      
      {/* Mobile Tab Navigation */}
      <div className="lg:hidden flex border-b border-gray-200 bg-gray-50">
        <button
          onClick={() => setMobileTab("sources")}
          className={`flex-1 py-3 text-sm font-medium transition-colors ${
            mobileTab === "sources" ? "bg-white border-b-2 border-black" : "text-gray-500"
          }`}
        >
          Sources {sources.length > 0 && `(${sources.length})`}
        </button>
        <button
          onClick={() => setMobileTab("chat")}
          className={`flex-1 py-3 text-sm font-medium transition-colors ${
            mobileTab === "chat" ? "bg-white border-b-2 border-black" : "text-gray-500"
          }`}
        >
          Chat
        </button>
        <button
          onClick={() => setMobileTab("outputs")}
          className={`flex-1 py-3 text-sm font-medium transition-colors ${
            mobileTab === "outputs" ? "bg-white border-b-2 border-black" : "text-gray-500"
          }`}
        >
          Outputs
        </button>
      </div>

      {/* Desktop: 3-column layout, Mobile: Single column based on active tab */}
      <div className="flex-1 grid lg:grid-cols-12 gap-0 overflow-hidden">
        {/* Left: Sources */}
        <div className={`${mobileTab === "sources" ? "block" : "hidden"} lg:block lg:col-span-3 border-r border-gray-200 h-full overflow-hidden`}>
          <SourcesPanel 
            sources={sources}
            onAddUrl={handleAddUrl}
            onAddFile={handleAddFile}
            onRemoveSource={handleRemoveSource}
            onAnalyze={handleAnalyzeSources}
            isLoading={isScraping}
          />
        </div>

        {/* Middle: Chat */}
        <div className={`${mobileTab === "chat" ? "block" : "hidden"} lg:block lg:col-span-5 border-r border-gray-200 h-full overflow-hidden`}>
          <ChatInterface 
            messages={messages}
            streamingContent={streamingContent}
            isLoading={isChatting}
            onSendMessage={handleSendMessage}
            hasSource={sources.length > 0}
          />
        </div>

        {/* Right: Outputs */}
        <div className={`${mobileTab === "outputs" ? "block" : "hidden"} lg:block lg:col-span-4 h-full overflow-hidden bg-white`}>
          <div className="h-full overflow-y-auto">
            <OutputsPanel 
                summary={summary}
                slides={slides}
                audioUrl={audioUrl}
                mindmapData={mindmapData}
                isGeneratingAudio={isGeneratingAudio}
                isGeneratingSlides={isGeneratingSlides}
                isGeneratingMindmap={isGeneratingMindmap}
                onGenerateAudio={handleGenerateAudio}
                onGenerateSlides={handleGenerateSlides}
                onGenerateMindmap={handleGenerateMindmap}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
