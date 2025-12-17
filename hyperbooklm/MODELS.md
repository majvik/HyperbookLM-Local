# 🤖 DeepSeek R1 Model Management

## 🎯 Automatic Adaptation

**The system automatically adapts to any model!**

Just specify the model in `.env.local` - the system will:
- Detect model size (1.5b, 7b, 14b, etc.)
- Select optimal parameters (chunk size, max_tokens, concurrency)
- Configure processing for maximum performance

**Works with DeepSeek R1 models:**
- `deepseek-r1:1.5b`
- `deepseek-r1:7b` (DEFAULT)
- `deepseek-r1:14b`
- `deepseek-r1:32b`
- And others!

## 📊 Model Sizes

| Model | Size | Speed | Quality | Recommendation |
|-------|------|-------|---------|----------------|
| `deepseek-r1:1.5b` | **~2 GB** | ⚡⚡⚡ Fast | ⭐⭐ Basic | M1/M2 8GB RAM |
| `deepseek-r1:7b` | **~8 GB** | ⚡⚡ Medium | ⭐⭐⭐⭐ Excellent | M1/M2 16GB+ RAM |
| `deepseek-r1:14b` | **~14 GB** | ⚡ Slow | ⭐⭐⭐⭐⭐ Outstanding | M1 Pro/Max 32GB+ |

---

## 💻 System Requirements (CPU & GPU)

### Apple Silicon (M1/M2/M3)

**Important:** On M1 Macs, CPU and GPU usage will be **at maximum capacity** during processing.

#### M1/M2 Base (8GB RAM)
- **CPU:** 4 performance cores + 4 efficiency cores
- **GPU:** 7-8 core GPU
- **Recommended:** `deepseek-r1:1.5b` only
- **Performance:** 
  - CPU usage: **80-100%** during processing
  - GPU usage: **70-90%** (Metal acceleration via Ollama)
  - Processing time: 20-40 seconds per LLM call
- **Limitations:**
  - ⚠️ System may become unresponsive during heavy processing
  - ⚠️ Close other applications before running large tasks
  - ⚠️ 7b model will cause significant slowdowns

#### M1/M2 Pro (16GB+ RAM)
- **CPU:** 6-8 performance cores + 2 efficiency cores
- **GPU:** 14-16 core GPU
- **Recommended:** `deepseek-r1:7b` (DEFAULT)
- **Performance:**
  - CPU usage: **70-90%** during processing
  - GPU usage: **60-80%**
  - Processing time: 15-35 seconds per LLM call
- **Limitations:**
  - ⚠️ Still near maximum capacity
  - ⚠️ May experience heat and fan noise
  - ✅ Can handle 7b model reasonably well

#### M1/M2 Max/Ultra (32GB+ RAM)
- **CPU:** 8-10 performance cores + 2 efficiency cores
- **GPU:** 24-32 core GPU
- **Recommended:** `deepseek-r1:14b` or `deepseek-r1:7b`
- **Performance:**
  - CPU usage: **60-80%** during processing
  - GPU usage: **50-70%**
  - Processing time: 10-30 seconds per LLM call
- **Limitations:**
  - ✅ Better headroom for multitasking
  - ✅ Can handle larger models more comfortably

### Intel Macs / Windows / Linux

#### Minimum Requirements
- **CPU:** 4+ cores (Intel i5 / AMD Ryzen 5 or better)
- **GPU:** Optional (CUDA for NVIDIA, ROCm for AMD)
- **RAM:** 8GB minimum, 16GB+ recommended
- **Performance:**
  - Without GPU: CPU-only processing (slower)
  - With GPU: Significant speedup if supported by Ollama

#### Recommended
- **CPU:** 8+ cores (Intel i7/i9 / AMD Ryzen 7/9)
- **GPU:** NVIDIA GPU with CUDA support (for faster inference)
- **RAM:** 16GB+ (32GB for 14b models)

### Performance Expectations

| Model | M1 8GB | M1 16GB | M1 Pro 32GB | Intel/AMD (CPU only) | Intel/AMD (with GPU) |
|-------|--------|---------|-------------|---------------------|---------------------|
| **1.5b** | 20-40s | 15-30s | 10-20s | 30-60s | 10-20s |
| **7b** | ⚠️ Not recommended | 20-45s | 15-35s | 60-120s | 15-35s |
| **14b** | ❌ Not supported | ⚠️ Slow | 25-45s | 120-240s | 25-45s |

### Monitoring Resource Usage

**On macOS:**
```bash
# Monitor CPU/GPU usage
top -o cpu  # CPU usage
sudo powermetrics --samplers gpu_power -i 1000  # GPU usage
```

**Activity Monitor:**
- Check "CPU" tab for processor usage
- Check "Energy" tab for overall system load
- Ollama process should show high CPU usage during inference

### Optimization Tips

1. **Close unnecessary applications** before processing large documents
2. **Use smaller models** (1.5b) if system becomes unresponsive
3. **Process during low-activity periods** to avoid conflicts
4. **Monitor temperature** - M1 Macs may throttle if too hot
5. **Consider external cooling** for extended processing sessions

### Known Limitations on M1

- ⚠️ **CPU/GPU at maximum:** This is normal and expected
- ⚠️ **System slowdown:** Other apps may feel slower during processing
- ⚠️ **Heat generation:** Mac may get warm, fans will spin up
- ⚠️ **Battery drain:** Processing is power-intensive
- ✅ **This is expected behavior** - LLM inference is computationally intensive

---

## 🔄 Switching Models

**The system automatically adapts - just change the model!**

1. **Pull the desired model:**
```bash
ollama pull deepseek-r1:7b
# or any other model
ollama pull deepseek-r1:14b
```

2. **Update `.env.local`:**
```bash
OPENAI_MODEL=deepseek-r1:7b
```

3. **Restart the server:**
```bash
# Ctrl+C to stop
npm run dev
```

**That's it!** The system automatically:
- Detects model size (7b)
- Selects optimal parameters
- Configures processing

**No manual configuration needed!** 🎉

---

## 🧹 Freeing Up Space

### List Installed Models
```bash
ollama list
```

### Remove Unused Model
```bash
# Remove 1.5b (if using 7b)
ollama rm deepseek-r1:1.5b

# Remove 7b (if using 14b)
ollama rm deepseek-r1:7b

# Remove 14b
ollama rm deepseek-r1:14b
```

### Check Storage Usage
```bash
du -sh ~/.ollama
```

---

## 💡 Recommendations

### For M1 Mac with 8GB RAM
```bash
# Use only 1.5b model
OPENAI_MODEL=deepseek-r1:1.5b
```
- ✅ Fast performance
- ✅ No freezing
- ⚠️ Less detailed results

### For M1 Mac with 16GB+ RAM (RECOMMENDED)
```bash
# Use 7b model (DEFAULT)
OPENAI_MODEL=deepseek-r1:7b
```
- ✅ Excellent quality for JSON output
- ✅ Superior reasoning
- ✅ Better format following
- ⚠️ Slower processing

### For M1 Pro/Max with 32GB+ RAM
```bash
# Use 14b model
OPENAI_MODEL=deepseek-r1:14b
```
- ✅ Maximum quality
- ✅ Best reasoning capabilities
- ⚠️ Long processing time

---

## 🔧 Advanced Configuration

### Different Models for Different Tasks

In `.env.local` you can specify:

```bash
# Main model (for all tasks by default)
OPENAI_MODEL=deepseek-r1:7b

# Model for summary (optional override)
OPENAI_SUMMARY_MODEL=deepseek-r1:7b

# You can use larger model for specific tasks if needed
# OPENAI_MODEL=deepseek-r1:14b
```

**Selection priority:**
1. Specialized variable (`OPENAI_SUMMARY_MODEL`)
2. Main model (`OPENAI_MODEL`)
3. Default model (`deepseek-r1:7b`)

---

## 📈 Why DeepSeek R1?

**DeepSeek R1 was chosen because:**
- ✅ **Better structured output:** Follows JSON format instructions more reliably than Qwen
- ✅ **Superior reasoning:** R1 model has chain-of-thought capabilities
- ✅ **Format compliance:** Much better at generating mindmaps and slides in correct format
- ✅ **Same hardware requirements:** Similar resource usage to Qwen 2.5

**Previous issue with Qwen:**
- ❌ Often ignored JSON format instructions
- ❌ Returned plain text instead of JSON
- ❌ Required complex parsing workarounds

**With DeepSeek R1:**
- ✅ Reliably generates valid JSON
- ✅ Follows structure requirements
- ✅ Better quality outputs

---

## ❓ FAQ

**Q: Can I use multiple models simultaneously?**  
A: Yes, but they will take up disk space. Ollama only loads the active model into memory.

**Q: How do I know which model is currently being used?**  
A: Check the `OPENAI_MODEL` value in `.env.local` or see console logs when generating outputs.

**Q: Model was deleted but space wasn't freed?**  
A: Ollama may cache models. Try:
```bash
ollama list  # Check what was deleted
du -sh ~/.ollama  # Check size
```

**Q: Can I restore a deleted model?**  
A: Yes, just pull it again:
```bash
ollama pull deepseek-r1:7b
```

**Q: Can I still use Qwen models?**  
A: Yes! Just set `OPENAI_MODEL=qwen2.5:7b-instruct` in `.env.local`. The app works with any Ollama-compatible model.

---

## 🎯 Summary

- **Current default:** `deepseek-r1:7b` (~8 GB)
- **Best for:** Structured output (JSON, mindmaps, slides)
- **Server:** ✅ http://localhost:3000
- **Ready for testing:** ✅

To switch models:
```bash
ollama pull deepseek-r1:14b
# Change OPENAI_MODEL in .env.local
# Restart dev server
```
