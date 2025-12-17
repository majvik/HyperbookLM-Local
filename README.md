**Built with [Hyperbrowser](https://hyperbrowser.ai)**

# HyperbookLM

A powerful research assistant built with Next.js 15, React 19, and Hyperbrowser. It allows users to aggregate diverse sources (Web URLs, PDFs) and gain deep insights through interactive AI tools.


## Features

- **Multi-Source Ingestion**: 
  - **Scrape Web URLs**: Instantly extract content from any website using **Hyperbrowser**.
  - **PDF Uploads**: Parse and analyze PDF documents client-side.
- **Deep Research Analysis**:
  - **AI Research Summary**: Generates comprehensive summaries with key insights 
  - **Interactive Mindmap**: Visualizes relationships between concepts using React Flow.
  - **Audio Overview**: Generates a podcast-style audio summary using DeepSeek R1 and Piper TTS/Web Speech API.
  - **Presentation Slides**: Auto-generates slide decks from your sources 
- **Interactive Chat**: Ask questions about your sources with streaming AI responses


## Tech Stack

- **Framework**: Next.js 15 (App Router)
- **UI Library**: React 19, Tailwind CSS, shadcn/ui, Framer Motion
- **Web Scraping**: [Hyperbrowser SDK](https://hyperbrowser.ai)
- **AI Models**: 
  - **DeepSeek R1 (via Ollama)**: Local LLM for Chat, Summary, Mindmap, Slides, and Audio script generation
  - **Text-to-Speech**: Browser Web Speech API (built-in, no setup required)
- **Visualization**: React Flow (Mindmaps)
- **PDF Processing**: `unpdf`

## Getting Started

### Prerequisites

You'll need API keys for the following services:

1. **Hyperbrowser** - [Get API Key](https://hyperbrowser.ai) (Required for web scraping)

### Installation

1. **Clone the repository**:
   ```bash
   git clone https://github.com/yourusername/hyperbooklm.git
   cd hyperbooklm
   ```

2. **Install dependencies**:
   ```bash
   yarn
   # or
   npm install
   ```

3. **Set up environment variables**:
   Create a `.env.local` file in the root directory:
   ```bash
   cp .env.local.example .env.local
   ```

   Add your keys:
   ```env
   # Hyperbrowser API Key
   HYPERBROWSER_API_KEY=your_hyperbrowser_key

   # Local DeepSeek R1 via Ollama (uses deepseek-r1:7b by default)
   OPENAI_API_KEY=local
   OPENAI_BASE_URL=http://127.0.0.1:11434/v1
   # Default: deepseek-r1:7b (optimal for structured output, ~8GB RAM)
   # Uncomment below to override with different model:
   # OPENAI_MODEL=deepseek-r1:1.5b          # Lightweight (~2GB RAM)
   # OPENAI_MODEL=deepseek-r1:14b           # High quality (~14GB RAM)
   # OPENAI_MODEL=deepseek-r1:32b           # Maximum quality (~32GB RAM)
   ```

4. **Set up Ollama and DeepSeek R1 (for local LLM)**:
   
   Install Ollama:
   ```bash
   # macOS
   brew install ollama
   
   # Linux
   curl -fsSL https://ollama.com/install.sh | sh
   
   # Windows - download from https://ollama.com/download
   ```
   
   Start Ollama service:
   ```bash
   ollama serve
   ```
   
   Download DeepSeek R1 models (in a new terminal):
   ```bash
   # 7B model - DEFAULT, recommended for structured JSON output
   # Excellent for mindmaps & slides, requires ~8GB RAM
   ollama pull deepseek-r1:7b
   
   # 14B model - OPTIONAL, for maximum quality
   # Superior quality, requires ~14GB RAM, best for complex documents
   # ollama pull deepseek-r1:14b
   
   # 1.5B model - OPTIONAL, for limited resources
   # Fast, lightweight, requires ~2GB RAM, may miss some details
   # ollama pull deepseek-r1:1.5b
   
   # 32B model - OPTIONAL, for high-end systems only
   # Best quality, requires ~32GB RAM
   # ollama pull deepseek-r1:32b
   ```
   
   Verify installation:
   ```bash
   ollama list
   ```

#### Managing Ollama Models

**List all installed models:**
```bash
ollama list
```

**Download/Add a new model:**
```bash
# Download specific DeepSeek R1 models
ollama pull deepseek-r1:1.5b
ollama pull deepseek-r1:7b
ollama pull deepseek-r1:14b
ollama pull deepseek-r1:32b

# List all available DeepSeek models
ollama list | grep deepseek
```

**Remove/Delete a model:**
```bash
# Remove a specific model to free up disk space
ollama rm deepseek-r1:14b
ollama rm deepseek-r1:32b

# Remove all models (use with caution!)
ollama list | awk '{print $1}' | xargs -I {} ollama rm {}
```

**Test a model before using it:**
```bash
# Test if a model works correctly
ollama run deepseek-r1:7b "Hello, how are you?"

# Test a larger model
ollama run deepseek-r1:14b "Explain quantum computing"
```

**Select which model to use:**

The app uses models based on your `.env.local` configuration:

1. **Default (no configuration needed):**
   - Uses `deepseek-r1:7b` automatically
   - Optimal for most use cases (especially structured JSON output)
   - No `.env.local` changes required

2. **Use a lightweight model (for limited resources):**
   ```env
   OPENAI_MODEL=deepseek-r1:1.5b
   ```

3. **Use a high-quality model (for complex documents):**
   ```env
   OPENAI_MODEL=deepseek-r1:14b
   ```

4. **Use different models for different tasks:**
   ```env
   OPENAI_MODEL=deepseek-r1:7b              # Default for most tasks
   OPENAI_SUMMARY_MODEL=deepseek-r1:7b      # For summaries
   OPENAI_MODEL=deepseek-r1:14b             # For complex analysis
   ```

**Free up disk space:**
```bash
# Check disk usage of models
ollama list

# Remove unused models
ollama rm deepseek-r1:1.5b   # If using 7b as default
ollama rm deepseek-r1:32b    # If you don't need it
ollama rm deepseek-r1:14b    # If not using high-quality mode
```

## Document Processing

HyperBookLM uses **single-stage processing** with DeepSeek R1 models via Ollama for comprehensive document analysis. The system prioritizes **quality and structured output**:

### Multi-Stage Processing Architecture

#### Mindmap Generation (4-Stage Pipeline)
1. **Topic Extraction** - Extracts all topics from document chunks in parallel
2. **Hierarchical Organization** - Organizes topics into logical categories
3. **Detail Enrichment** - Enriches each category with specific details from sources
4. **Final Unification** - Merges into comprehensive mindmap (up to 4 levels deep)

#### Slides Generation (3-Stage Pipeline)
1. **Key Points Extraction** - Extracts important points from all chunks
2. **Topic Organization** - Groups points into logical slide topics
3. **Slide Creation** - Creates professional slides with formatted bullets (8-15 slides)

#### Other Features
- **Summary Generation**: Comprehensive summaries with key points
- **Chat Interface**: Ask questions about your documents with context-aware responses
- **Audio Generation**: Convert documents to audio scripts with TTS support (Piper or Web Speech API)

### Processing Time (Single-Stage with deepseek-r1:7b)

The system uses **optimized single-stage processing** for better JSON structure quality:

- **Small documents** (< 10K words): 1-3 minutes
- **Medium documents** (10-50K words): 3-7 minutes  
- **Large documents** (> 50K words): 7-15 minutes

**Why multi-stage?**
- ✅ Processes ALL content without losing information
- ✅ Better reasoning through task decomposition
- ✅ More reliable JSON generation
- ✅ Comprehensive results worth the wait

Processing time depends on:
- Document size and complexity
- Your hardware (M1 Mac: ~20-30s per LLM call)
- Number of chunks created (larger docs = more chunks = more calls)

**Progress tracking**: Check your browser console for detailed stage-by-stage progress logs.

### Configuration

**Automatic Model Adaptation** 🎯

The system **automatically adapts** to any model size! Just set your model in `.env.local`:

```env
OPENAI_MODEL=deepseek-r1:1.5b   # Works automatically
# or
OPENAI_MODEL=deepseek-r1:7b     # Works automatically (DEFAULT)
# or
OPENAI_MODEL=deepseek-r1:14b    # Works automatically
# or any other model (32b, etc.)
```

**How it works:**
- System detects model size from name (e.g., "3b" → 3, "7b" → 7)
- Automatically adjusts:
  - **Chunk sizes** (smaller for small models, larger for big ones)
  - **Max tokens** (conservative for small models, aggressive for large ones)
  - **Concurrency** (sequential for small models, parallel for large ones)
- **No manual configuration needed!**

**Recommended Models:**

| Model | RAM Needed | Speed | Quality | Best For |
|-------|-----------|-------|---------|----------|
| `deepseek-r1:1.5b` | 2-3 GB | ⚡⚡⚡ Fast | ⭐⭐ Good | M1/M2 8GB |
| `deepseek-r1:7b` | 7-8 GB | ⚡⚡ Medium | ⭐⭐⭐⭐ Excellent | M1/M2 16GB+ |
| `deepseek-r1:14b` | 13-14 GB | ⚡ Slow | ⭐⭐⭐⭐⭐ Outstanding | M1 Pro/Max 32GB+ |

**If System Becomes Unresponsive:**
- Use a smaller model (1.5b instead of 7b)
- Close other applications during processing
- Restart Ollama if needed: `pkill ollama && ollama serve`
- For 8GB Macs under heavy load, consider `deepseek-r1:1.5b` (lower quality but faster)

### Monitoring Progress

Multi-stage processing provides detailed console logs:

```
[Mindmap] Multi-Stage Processing Started
[Stage 1/4] Extracting topics from all chunks...
[Stage 1/4] Created 5 semantic chunks
[Stage 1/4] ✓ Extracted 47 unique topics
[Stage 1/4] Time elapsed: 125.3s

[Stage 2/4] Organizing topics into hierarchical structure...
[Stage 2/4] ✓ Created 8 main categories
[Stage 2/4] Time elapsed: 152.7s
...
```

Open your browser's **Developer Console** (F12) to watch progress in real-time.

### Troubleshooting

If processing fails or produces incomplete results:

1. **Check Ollama is running**: `ollama serve`
2. **Verify model is pulled**: `ollama pull deepseek-r1:7b`
3. **Check system resources**: Ensure sufficient RAM (8GB+ recommended)
4. **Review console logs**: Check terminal for detailed error messages
5. **Try smaller model**: If system is struggling, use `deepseek-r1:1.5b`

#### PDF Files with Images

**Important:** The system currently supports **text-based PDFs only**. 

**If you get "No text could be extracted" error:**
- Your PDF contains only images or is a scanned document
- The system cannot extract text from images (no OCR support yet)

**Solutions:**
1. **Use text-based PDFs** - PDFs with selectable text
2. **Convert scanned PDFs** using OCR software:
   - macOS: Preview → File → Export as PDF (with OCR)
   - Online: [Adobe Acrobat Online](https://www.adobe.com/acrobat/online/pdf-to-text.html)
   - Desktop: Adobe Acrobat, ABBYY FineReader
3. **Copy-paste text** manually into a `.txt` file and upload that

**How to check if your PDF is text-based:**
- Open PDF in a viewer
- Try to select text with your cursor
- If you can select and copy text → ✅ text-based PDF (will work)
- If you can't select text → ❌ image-based/scanned PDF (won't work)

5. **Run the development server**:
   ```bash
   yarn dev
   ```

6. **Open your browser**:
   Navigate to [http://localhost:3000](http://localhost:3000)

### Model Recommendations

**✅ DEFAULT: The app uses `deepseek-r1:7b` - optimal for structured JSON output and reasoning.**

- **deepseek-r1:7b** (DEFAULT - Recommended): 
  - Excellent for structured output (JSON, mindmaps, slides)
  - Requires ~8GB RAM
  - Better reasoning capabilities than Qwen
  - Superior at following format instructions
  - Used by default across all features

- **deepseek-r1:14b** (OPTIONAL - High Quality):
  - Superior quality, requires ~14GB RAM
  - Use for complex documents requiring maximum accuracy
  - Recommended if you have 16GB+ RAM
  - Set in `.env.local`: `OPENAI_MODEL=deepseek-r1:14b`

- **deepseek-r1:1.5b** (OPTIONAL - Lightweight):
  - Fast, lightweight, requires ~2GB RAM
  - Use if system resources are limited
  - May miss some details in complex documents
  - Set in `.env.local`: `OPENAI_MODEL=deepseek-r1:1.5b`

- **deepseek-r1:32b** (OPTIONAL - Maximum Quality):
  - Best quality, requires ~32GB RAM
  - Only for high-end workstations
  - Set in `.env.local`: `OPENAI_MODEL=deepseek-r1:32b`

**If your system is freezing, switch to a smaller model or ensure you have sufficient RAM.**

### Audio Generation

Audio generation uses **DeepSeek R1 for script creation** and supports two TTS options:

1. **DeepSeek R1 generates the audio script** from your sources (via Ollama)
2. **Text-to-Speech**: 
   - **Piper TTS** (recommended, higher quality) - requires setup
   - **Web Speech API** (fallback, no setup) - browser built-in

#### Option 1: Piper TTS (Recommended)

For higher quality audio, install and configure Piper TTS:

1. **Install Piper TTS**:
   ```bash
   # macOS
   brew install piper-tts
   
   # Linux
   # Download from https://github.com/rhasspy/piper/releases
   # Or build from source: https://github.com/rhasspy/piper
   
   # Windows
   # Download from https://github.com/rhasspy/piper/releases
   ```

2. **Download a voice model**:
   ```bash
   # Download from https://huggingface.co/rhasspy/piper-voices
   # Example: en_US-lessac-medium
   mkdir -p ~/.local/share/piper/voices
   # Extract model to ~/.local/share/piper/voices/en_US-lessac-medium/
   ```

3. **Configure in `.env.local`**:
   ```env
   USE_PIPER_TTS=true
   PIPER_PATH=piper  # or full path to piper binary
   PIPER_MODEL=en_US-lessac-medium  # English voice model name
   PIPER_MODEL_RU=ru_RU-denis-medium  # Russian voice model name (optional)
   PIPER_MODEL_PATH=~/.local/share/piper/voices  # path to models directory
   ```
   
   **Note**: You can select the language (English/Russian) in the Audio Overview UI. The app will automatically use the appropriate Piper model or Web Speech API language.

4. **Test Piper**:
   ```bash
   echo "Hello, world!" | piper --model ~/.local/share/piper/voices/en_US-lessac-medium/en_US-lessac-medium.onnx --output_file test.wav
   ```

#### Option 2: Web Speech API (Fallback)

If Piper is not configured, the app automatically falls back to browser Web Speech API. No setup required, but quality may be lower.

**Note**: We use DeepSeek R1 for script generation, and Piper TTS or Web Speech API for text-to-speech.

## Growth Use-Cases

This project demonstrates how to build high-value growth tools using Hyperbrowser:

- **Content Repurposing**: Scrape blog posts and auto-generate LinkedIn carousels (Slides) or podcasts (Audio).
- **Competitor Analysis**: Ingest competitor landing pages to generate SWOT analysis mindmaps.
- **Research Automation**: aggregate whitepapers (PDFs) and documentation (URLs) into a single queryable knowledge base.

## Project Structure

```
hyperbooklm/
├── app/
│   ├── api/                # Next.js API Routes (Server-side)
│   │   ├── audio/          # Piper TTS / Web Speech API integration
│   │   ├── chat/           # DeepSeek R1 Chat integration
│   │   ├── gemini/slides/  # DeepSeek R1 Slides generation
│   │   ├── gpt/mindmap/    # DeepSeek R1 Mindmap generation
│   │   ├── scrape/         # Hyperbrowser Scraping
│   │   ├── summary/        # Research Summary generation
│   │   └── upload/         # PDF/TXT File processing
│   ├── page.tsx            # Main application logic
│   └── globals.css         # Global styles
├── components/
│   ├── ChatInterface.tsx   # Chat UI
│   ├── MindMap.tsx         # React Flow visualization
│   ├── Navbar.tsx          # Navigation & Branding
│   ├── OutputsPanel.tsx    # Right-side results panel
│   └── SourcesPanel.tsx    # Left-side source management
└── lib/
    ├── api/                # API clients
    └── types.ts            # TypeScript interfaces
```

## License

MIT

---

**Follow [@hyperbrowser](https://x.com/hyperbrowser) for updates.**
