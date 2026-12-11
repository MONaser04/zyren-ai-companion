/**
 * ŽYREN AI Companion v1.0 — Gemini Live API Real-Time Audio Engine (`public/live_audio.js`)
 * Implements official `v1beta` BidiGenerateContent WebSocket protocol for:
 * 1. `gemini-transcribe-live-1` (streaming 16kHz PCM mic -> real-time interim + final text)
 * 2. `gemini-4-live` (bidirectional 16kHz in / 24kHz out PCM voice conversation with
 *    configurable `thinkingLevel` [MINIMAL|LOW|MEDIUM|HIGH], `interactionStatus` tracking,
 *    2,000+ preset voices via `prebuiltVoiceConfig`, barge-in interruption flush, and transcripts!)
 */

(() => {
  "use strict";

  const LIVE_WS_ENDPOINT =
    "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent";

  function bytesToBase64(bytes) {
    const CHUNK = 0x8000;
    let bin = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
    }
    return btoa(bin);
  }

  function base64ToUint8(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /** Downsample Float32 audio from AudioContext rate (44.1/48kHz) to 16kHz 16-bit LE mono PCM. */
  function downsampleTo16kPcm(float32, inputRate) {
    const targetRate = 16000;
    if (inputRate === targetRate) {
      const pcm = new Int16Array(float32.length);
      for (let i = 0; i < float32.length; i++) {
        const s = Math.max(-1, Math.min(1, float32[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      return new Uint8Array(pcm.buffer);
    }
    const ratio = inputRate / targetRate;
    const outLen = Math.max(1, Math.floor(float32.length / ratio));
    const pcm = new Int16Array(outLen);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < outLen) {
      const nextOffset = Math.min(float32.length, Math.round((offsetResult + 1) * ratio));
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffset; i++) {
        accum += float32[i];
        count++;
      }
      const sample = count > 0 ? Math.max(-1, Math.min(1, accum / count)) : 0;
      pcm[offsetResult] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      offsetResult++;
      offsetBuffer = nextOffset;
    }
    return new Uint8Array(pcm.buffer);
  }

  function computeRms(float32) {
    let sum = 0;
    for (let i = 0; i < float32.length; i++) sum += float32[i] * float32[i];
    return Math.sqrt(sum / Math.max(1, float32.length));
  }

  /** Smooth 24kHz PCM playback queue with instant barge-in cancellation. */
  class Pcm24kPlayer {
    constructor(onLevel) {
      this.ctx = null;
      this.nextStart = 0;
      this.sources = new Set();
      this.onLevel = onLevel;
    }

    ensureContext() {
      if (!this.ctx) {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        this.ctx = new AudioCtx({ sampleRate: 24000 });
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    enqueueBase64Pcm(b64) {
      const ctx = this.ensureContext();
      const bytes = base64ToUint8(b64);
      const samples = Math.floor(bytes.byteLength / 2);
      if (samples === 0) return;

      const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      const buffer = ctx.createBuffer(1, samples, 24000);
      const ch = buffer.getChannelData(0);
      let sumSq = 0;
      for (let i = 0; i < samples; i++) {
        const val = view.getInt16(i * 2, true) / 32768;
        ch[i] = val;
        sumSq += val * val;
      }
      if (this.onLevel) this.onLevel(Math.min(1, Math.sqrt(sumSq / samples) * 4));

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);

      const now = ctx.currentTime;
      const startAt = Math.max(now + 0.02, this.nextStart);
      src.start(startAt);
      this.nextStart = startAt + buffer.duration;
      this.sources.add(src);
      src.onended = () => {
        this.sources.delete(src);
        if (this.sources.size === 0 && this.onLevel) this.onLevel(0);
      };
    }

    interrupt() {
      for (const s of this.sources) {
        try {
          s.stop();
        } catch {}
      }
      this.sources.clear();
      if (this.ctx) this.nextStart = this.ctx.currentTime;
      if (this.onLevel) this.onLevel(0);
    }

    close() {
      this.interrupt();
      if (this.ctx) {
        this.ctx.close().catch(() => {});
        this.ctx = null;
      }
    }
  }

  async function openMicStream(onPcmChunk, onLevel) {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const source = ctx.createMediaStreamSource(stream);
    // 4096 frames @ 48kHz ~= 85ms chunks (clean real-time cadence for BidiGenerateContent)
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    let muted = false;
    processor.onaudioprocess = (ev) => {
      if (muted) return;
      const input = ev.inputBuffer.getChannelData(0);
      if (onLevel) onLevel(Math.min(1, computeRms(input) * 5));
      const pcm16 = downsampleTo16kPcm(input, ctx.sampleRate);
      onPcmChunk(pcm16);
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(ctx.destination);

    return {
      setMuted(v) {
        muted = Boolean(v);
        if (muted && onLevel) onLevel(0);
      },
      stop() {
        try {
          processor.disconnect();
          source.disconnect();
          muteGain.disconnect();
        } catch {}
        stream.getTracks().forEach((t) => t.stop());
        ctx.close().catch(() => {});
      },
    };
  }

  function decodeWsPayload(raw) {
    if (typeof raw === "string") return Promise.resolve(JSON.parse(raw));
    if (raw instanceof Blob) return raw.text().then((t) => JSON.parse(t));
    if (raw instanceof ArrayBuffer) {
      return Promise.resolve(JSON.parse(new TextDecoder().decode(raw)));
    }
    return Promise.resolve({});
  }

  /**
   * 1. Real-Time Streaming Transcription (`gemini-transcribe-live-1`)
   * Streams mic audio -> emits live interim & finalized transcripts directly into composer!
   */
  class GeminiTranscribeSession {
    constructor(opts) {
      this.apiKey = opts.apiKey;
      this.model = opts.model || "gemini-transcribe-live-1";
      this.mode = opts.mode || "smart";
      this.onInterim = opts.onInterim || (() => {});
      this.onFinal = opts.onFinal || (() => {});
      this.onStatus = opts.onStatus || (() => {});
      this.onError = opts.onError || (() => {});
      this.ws = null;
      this.mic = null;
      this.ready = false;
    }

    async start() {
      this.onStatus("Connecting to " + this.model + "...");
      const url = `${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(this.apiKey)}`;
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        this.ws.send(
          JSON.stringify({
            setup: {
              model: `models/${this.model}`,
              generationConfig: {
                responseModalities: ["TEXT"],
                speechConfig: { voiceConfig: {} },
              },
              inputAudioTranscription: { mode: this.mode },
            },
          })
        );
      };

      this.ws.onmessage = async (ev) => {
        try {
          const msg = await decodeWsPayload(ev.data);
          if (msg.setupComplete) {
            this.ready = true;
            this.onStatus("Listening live (" + this.model + ")...");
            this.mic = await openMicStream((pcmBytes) => {
              if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.ready) return;
              this.ws.send(
                JSON.stringify({
                  realtimeInput: {
                    audio: {
                      data: bytesToBase64(pcmBytes),
                      mimeType: "audio/pcm;rate=16000",
                    },
                  },
                })
              );
            });
            return;
          }
          const sc = msg.serverContent;
          if (!sc) return;
          if (sc.interimInputTranscription?.text) {
            this.onInterim(sc.interimInputTranscription.text);
          }
          if (sc.inputTranscription?.text) {
            this.onFinal(sc.inputTranscription.text);
          }
        } catch (err) {
          this.onError(err instanceof Error ? err.message : String(err));
        }
      };

      this.ws.onerror = () => {
        this.onError("WebSocket error connecting to " + this.model);
      };

      this.ws.onclose = (ev) => {
        if (this.mic) {
          this.mic.stop();
          this.mic = null;
        }
        if (ev.code !== 1000 && ev.code !== 1005) {
          this.onError(`Transcribe closed (${ev.code}): ${ev.reason || "connection ended"}`);
        }
        this.onStatus("idle");
      };
    }

    stop() {
      if (this.mic) {
        this.mic.stop();
        this.mic = null;
      }
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
        } catch {}
        const wsRef = this.ws;
        window.setTimeout(() => {
          try {
            wsRef.close(1000, "user stopped");
          } catch {}
        }, 450);
      }
      this.ready = false;
    }
  }

  /**
   * 2. Real-Time Bidirectional Voice Companion (`gemini-4-live`)
   * Supports Thinking Levels (MINIMAL/LOW/MEDIUM/HIGH), Preset Voices (2,000+),
   * interactionStatus tracking (IN_PROGRESS vs IDLE), barge-in interruption, and auto-transcripts!
   */
  class Gemini4LiveSession {
    constructor(opts) {
      this.apiKey = opts.apiKey;
      this.model = opts.model || "gemini-4-live";
      this.voiceName = opts.voiceName || "Kore";
      this.thinkingLevel = opts.thinkingLevel || "MINIMAL";
      this.enableWebSearch = Boolean(opts.enableWebSearch);
      this.retriedWithoutTools = false;
      this.systemInstruction = opts.systemInstruction || "";
      this.onStatus = opts.onStatus || (() => {});
      this.onInteractionStatus = opts.onInteractionStatus || (() => {});
      this.onTranscript = opts.onTranscript || (() => {});
      this.onMicLevel = opts.onMicLevel || (() => {});
      this.onSpeakerLevel = opts.onSpeakerLevel || (() => {});
      this.onError = opts.onError || (() => {});
      this.onClose = opts.onClose || (() => {});

      this.ws = null;
      this.mic = null;
      this.camStream = null;
      this.camTimer = null;
      this.camFacing = "environment";
      this.player = new Pcm24kPlayer((lvl) => this.onSpeakerLevel(lvl));
      this.ready = false;
      this.turns = [];
      this.pendingUserText = "";
      this.pendingModelText = "";
    }

    flushTurn(role) {
      if (role === "user" && this.pendingUserText.trim()) {
        this.turns.push({ role: "user", text: this.pendingUserText.trim() });
        this.pendingUserText = "";
      }
      if (role === "assistant" && this.pendingModelText.trim()) {
        this.turns.push({ role: "assistant", text: this.pendingModelText.trim() });
        this.pendingModelText = "";
      }
    }

    async start() {
      this.onStatus("Connecting to gemini-4-live...");
      this.player.ensureContext();

      const url = `${LIVE_WS_ENDPOINT}?key=${encodeURIComponent(this.apiKey)}`;
      this.ws = new WebSocket(url);

      this.ws.onopen = () => {
        const generationConfig = {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: this.voiceName,
              },
            },
          },
        };

        // Only include thinkingConfig when user picks a level (all 4 valid on gemini-4-live)
        if (this.thinkingLevel) {
          generationConfig.thinkingConfig = {
            thinkingLevel: this.thinkingLevel,
          };
        }

        const setup = {
          model: `models/${this.model}`,
          generationConfig,
          inputAudioTranscription: {},
          outputAudioTranscription: {},
        };

        if (this.systemInstruction) {
          setup.systemInstruction = {
            parts: [{ text: this.systemInstruction }],
          };
        }

        if (this.enableWebSearch) {
          setup.tools = [{ googleSearch: {} }];
        }

        this.ws.send(JSON.stringify({ setup }));
      };

      this.ws.onmessage = async (ev) => {
        try {
          const msg = await decodeWsPayload(ev.data);
          if (msg.setupComplete) {
            this.ready = true;
            this.onStatus("Live · Listening");
            this.mic = await openMicStream(
              (pcmBytes) => {
                if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.ready) return;
                this.ws.send(
                  JSON.stringify({
                    realtimeInput: {
                      audio: {
                        data: bytesToBase64(pcmBytes),
                        mimeType: "audio/pcm;rate=16000",
                      },
                    },
                  })
                );
              },
              (lvl) => this.onMicLevel(lvl)
            );
            return;
          }

          if (msg.goAway) {
            this.onStatus("Session refreshing soon (GoAway)...");
          }

          const sc = msg.serverContent;
          if (!sc) return;

          if (sc.interrupted) {
            this.player.interrupt();
            this.flushTurn("assistant");
            this.onStatus("Live · Listening");
          }

          if (sc.interactionStatus) {
            this.onInteractionStatus(sc.interactionStatus);
          }

          if (sc.inputTranscription?.text) {
            this.flushTurn("assistant");
            this.pendingUserText += sc.inputTranscription.text;
            this.onTranscript("user", this.pendingUserText);
          }

          if (sc.outputTranscription?.text) {
            this.flushTurn("user");
            this.pendingModelText += sc.outputTranscription.text;
            this.onTranscript("assistant", this.pendingModelText);
          }

          // Process ALL parts in modelTurn per official Gemini Live API best practices
          if (sc.modelTurn?.parts) {
            for (const part of sc.modelTurn.parts) {
              if (part.inlineData?.data) {
                this.onStatus("Live · Speaking");
                this.player.enqueueBase64Pcm(part.inlineData.data);
              }
            }
          }

          if (sc.turnComplete) {
            this.flushTurn("user");
            this.flushTurn("assistant");
            if (sc.interactionStatus !== "IN_PROGRESS") {
              this.onStatus("Live · Listening");
            }
          }
        } catch (err) {
          this.onError(err instanceof Error ? err.message : String(err));
        }
      };

      this.ws.onerror = () => {
        this.onError("Connection error on gemini-4-live WebSocket.");
      };

      this.ws.onclose = (ev) => {
        // Official Dec 2026 Google AI Studio Free Tier quirk: `googleSearch` tool inside Live API
        // evaluates as 0/0 quota and closes immediately with 1011. Retry cleanly without search tool!
        if (ev.code === 1011 && this.enableWebSearch && !this.retriedWithoutTools) {
          this.retriedWithoutTools = true;
          this.enableWebSearch = false;
          this.cleanup();
          this.onStatus("Reconnecting without Live Search (Free Tier limit)...");
          this.start().catch((err) => {
            this.onError(err instanceof Error ? err.message : String(err));
          });
          return;
        }
        this.cleanup();
        if (ev.code !== 1000 && ev.code !== 1005) {
          this.onError(`Live session closed (${ev.code}): ${ev.reason || "disconnected"}`);
        }
        this.onClose(this.getTranscriptTurns());
      };
    }

    setMuted(muted) {
      if (this.mic) this.mic.setMuted(muted);
    }

    /** Send typed/pasted text directly into the active Gemini 4 Live session while talking! */
    sendText(text) {
      const clean = String(text || "").trim();
      if (!clean || !this.ws || this.ws.readyState !== WebSocket.OPEN || !this.ready) {
        return false;
      }
      this.flushTurn("assistant");
      this.turns.push({ role: "user", text: clean });
      this.ws.send(JSON.stringify({ realtimeInput: { text: clean } }));
      return true;
    }

    getTranscriptTurns() {
      this.flushTurn("user");
      this.flushTurn("assistant");
      return [...this.turns];
    }

    /** Stream live phone/laptop camera frames (1 FPS JPEG) into active gemini-4-live session! */
    async startCamera(videoEl, facingMode) {
      this.stopCamera();
      if (facingMode) this.camFacing = facingMode;
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: this.camFacing },
          width: { ideal: 640 },
          height: { ideal: 480 },
        },
        audio: false,
      });
      this.camStream = stream;
      if (videoEl) {
        videoEl.srcObject = stream;
        await videoEl.play().catch(() => {});
      }

      const canvas = document.createElement("canvas");
      canvas.width = 640;
      canvas.height = 480;
      const ctx = canvas.getContext("2d");

      this.camTimer = window.setInterval(() => {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN || !this.ready || !videoEl) return;
        if (!videoEl.videoWidth || !videoEl.videoHeight) return;
        const w = 640;
        const h = Math.max(1, Math.round((videoEl.videoHeight / videoEl.videoWidth) * w));
        canvas.width = w;
        canvas.height = h;
        ctx.drawImage(videoEl, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
        const b64 = dataUrl.split(",")[1];
        if (!b64) return;
        this.ws.send(
          JSON.stringify({
            realtimeInput: {
              video: {
                data: b64,
                mimeType: "image/jpeg",
              },
            },
          })
        );
      }, 1000);
      return true;
    }

    stopCamera(videoEl) {
      if (this.camTimer) {
        window.clearInterval(this.camTimer);
        this.camTimer = null;
      }
      if (this.camStream) {
        this.camStream.getTracks().forEach((t) => t.stop());
        this.camStream = null;
      }
      if (videoEl) videoEl.srcObject = null;
    }

    async flipCamera(videoEl) {
      this.camFacing = this.camFacing === "environment" ? "user" : "environment";
      if (this.camStream) {
        await this.startCamera(videoEl, this.camFacing);
      }
    }

    cleanup() {
      this.ready = false;
      this.stopCamera();
      if (this.mic) {
        this.mic.stop();
        this.mic = null;
      }
      this.player.close();
    }

    stop() {
      const turns = this.getTranscriptTurns();
      this.cleanup();
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        try {
          this.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
          this.ws.close(1000, "ended by user");
        } catch {}
      }
      this.ws = null;
      return turns;
    }
  }

  window.ZyrenLiveAudio = {
    GeminiTranscribeSession,
    Gemini4LiveSession,
  };
})();
