/**
 * ŽYREN AI Companion — Zero-Dependency Universal Client-Side Attachment Processor (`public/attachments.js`)
 * Runs 100% in the browser (`0ms` Cloudflare Worker CPU!) and supports:
 * 1. Images (PNG/JPG/WebP/GIF/HEIC) with smart mobile auto-resize
 * 2. Video & Audio (inlineData <= 7MB, or direct browser upload to Gemini Files API up to 2GB!)
 * 3. PDFs (native base64 for Gemini/Anthropic + browser text fallback for text-only LLMs)
 * 4. Office Documents (.docx, .xlsx, .pptx) via native browser `DecompressionStream("deflate-raw")` + XML parser
 * 5. Source Code, Markdown, CSV, JSON, Logs, Configs (UTF-8 smart window)
 * 6. Binary Executables & Libraries (.dll, .exe, .sys, .so, .dylib, .wasm, .bin) via safe static PE/ELF/WASM
 *    header, section, import/export table, SHA-256, and printable ASCII/UTF-16 string extraction!
 */

(() => {
  "use strict";

  const INLINE_MEDIA_MAX_BYTES = 7 * 1024 * 1024;
  const TEXT_MAX_CHARS = 48000;

  const TEXT_EXTENSIONS = new Set([
    "txt", "md", "markdown", "csv", "tsv", "json", "jsonl", "yaml", "yml", "toml", "xml",
    "html", "htm", "css", "scss", "js", "mjs", "cjs", "ts", "tsx", "jsx", "py", "rb", "php",
    "java", "kt", "swift", "go", "rs", "c", "h", "cpp", "hpp", "cc", "cs", "sql", "sh", "bash",
    "ps1", "bat", "cmd", "dockerfile", "makefile", "gradle", "ini", "cfg", "conf", "env", "log",
    "tex", "bib", "r", "lua", "dart", "zig", "vue", "svelte", "graphql", "proto", "svg",
  ]);

  const BINARY_EXTENSIONS = new Set([
    "dll", "exe", "sys", "ocx", "cpl", "scr", "so", "dylib", "a", "lib", "o", "obj",
    "wasm", "bin", "elf", "class", "pyc", "pyd", "dex", "ipa", "msi",
  ]);

  function getExt(name) {
    const idx = String(name || "").lastIndexOf(".");
    return idx >= 0 ? name.slice(idx + 1).toLowerCase() : "";
  }

  function formatBytes(n) {
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function bytesToBase64(bytes) {
    const CHUNK = 0x8000;
    let bin = "";
    for (let i = 0; i < bytes.length; i += CHUNK) {
      bin += String.fromCharCode(...bytes.subarray(i, Math.min(i + CHUNK, bytes.length)));
    }
    return btoa(bin);
  }

  async function sha256Hex(buffer) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }

  /** Compress/resize oversized mobile photos on an offscreen canvas for fast uploads. */
  async function processImageFile(file) {
    const previewUrl = URL.createObjectURL(file);
    if (file.size <= 2.2 * 1024 * 1024 && file.type && file.type !== "image/heic") {
      const buf = await file.arrayBuffer();
      return {
        name: file.name,
        mimeType: file.type || "image/png",
        size: file.size,
        kind: "image",
        base64: bytesToBase64(new Uint8Array(buf)),
        previewUrl,
        badge: "IMG",
      };
    }

    try {
      const bmp = await createImageBitmap(file);
      const maxDim = 1920;
      const scale = Math.min(1, maxDim / Math.max(bmp.width, bmp.height));
      const w = Math.max(1, Math.round(bmp.width * scale));
      const h = Math.max(1, Math.round(bmp.height * scale));
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bmp, 0, 0, w, h);
      bmp.close();

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.88)
      );
      if (blob) {
        const buf = await blob.arrayBuffer();
        return {
          name: file.name,
          mimeType: "image/jpeg",
          size: blob.size,
          kind: "image",
          base64: bytesToBase64(new Uint8Array(buf)),
          previewUrl,
          badge: "IMG",
        };
      }
    } catch {
      // Fallback to raw bytes
    }

    const rawBuf = await file.arrayBuffer();
    return {
      name: file.name,
      mimeType: file.type || "image/jpeg",
      size: file.size,
      kind: "image",
      base64: bytesToBase64(new Uint8Array(rawBuf)),
      previewUrl,
      badge: "IMG",
    };
  }

  /** Direct browser upload to Google Gemini Files API (up to 2GB; 0 bytes through Cloudflare Worker!). */
  async function uploadToGeminiFilesApi(file, mimeType, apiKey, onProgress) {
    if (onProgress) onProgress(`Uploading ${file.name} to Gemini Files API...`);
    const initResp = await fetch(
      `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: {
          "X-Goog-Upload-Protocol": "resumable",
          "X-Goog-Upload-Command": "start",
          "X-Goog-Upload-Header-Content-Length": String(file.size),
          "X-Goog-Upload-Header-Content-Type": mimeType,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ file: { display_name: file.name } }),
      }
    );
    if (!initResp.ok) {
      throw new Error(`Gemini Files upload init HTTP ${initResp.status}`);
    }
    const uploadUrl = initResp.headers.get("X-Goog-Upload-URL");
    if (!uploadUrl) {
      throw new Error("Gemini Files API did not return an upload URL.");
    }

    const putResp = await fetch(uploadUrl, {
      method: "POST",
      headers: {
        "Content-Length": String(file.size),
        "X-Goog-Upload-Offset": "0",
        "X-Goog-Upload-Command": "upload, finalize",
      },
      body: file,
    });
    if (!putResp.ok) {
      throw new Error(`Gemini Files upload finalize HTTP ${putResp.status}`);
    }
    const data = await putResp.json();
    const fileObj = data.file || data;
    const uri = fileObj.uri;
    const name = fileObj.name;
    if (!uri) throw new Error("Gemini Files API returned no file URI.");

    // Poll briefly if video is still PROCESSING
    if (fileObj.state === "PROCESSING" && name) {
      for (let i = 0; i < 20; i++) {
        if (onProgress) onProgress(`Processing media on Gemini (${i + 1})...`);
        await new Promise((r) => setTimeout(r, 1500));
        const stResp = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${name}?key=${encodeURIComponent(apiKey)}`
        );
        if (!stResp.ok) break;
        const st = await stResp.json();
        if (st.state === "ACTIVE") break;
        if (st.state === "FAILED") throw new Error("Gemini media processing failed.");
      }
    }
    return uri;
  }

  /* =====================================================================
     PURE BROWSER ZIP READER (DecompressionStream("deflate-raw")) FOR OOXML
     ===================================================================== */
  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("DecompressionStream unavailable in this browser.");
    }
    const ds = new DecompressionStream("deflate-raw");
    const writer = ds.writable.getWriter();
    writer.write(compressedBytes);
    writer.close();
    const reader = ds.readable.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out;
  }

  function listZipEntries(buffer) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    // Find End of Central Directory (EOCD) signature 0x06054b50 from tail
    let eocdOffset = -1;
    const searchStart = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= searchStart; i--) {
      if (view.getUint32(i, true) === 0x06054b50) {
        eocdOffset = i;
        break;
      }
    }
    if (eocdOffset < 0) return [];

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);
    const entries = [];
    const dec = new TextDecoder("utf-8", { fatal: false });
    let pos = cdOffset;

    for (let i = 0; i < totalEntries && pos + 46 <= bytes.length; i++) {
      if (view.getUint32(pos, true) !== 0x02014b50) break;
      const method = view.getUint16(pos + 10, true);
      const compSize = view.getUint32(pos + 20, true);
      const uncompSize = view.getUint32(pos + 24, true);
      const nameLen = view.getUint16(pos + 28, true);
      const extraLen = view.getUint16(pos + 30, true);
      const commentLen = view.getUint16(pos + 32, true);
      const localOffset = view.getUint32(pos + 42, true);
      const name = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      entries.push({ name, method, compSize, uncompSize, localOffset });
      pos += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function readZipEntryText(buffer, entry) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const off = entry.localOffset;
    if (off + 30 > bytes.length || view.getUint32(off, true) !== 0x04034b50) return "";
    const nameLen = view.getUint16(off + 26, true);
    const extraLen = view.getUint16(off + 28, true);
    const dataStart = off + 30 + nameLen + extraLen;
    const rawSlice = bytes.subarray(dataStart, dataStart + entry.compSize);

    let inflated;
    if (entry.method === 0) {
      inflated = rawSlice;
    } else if (entry.method === 8) {
      inflated = await inflateRaw(rawSlice);
    } else {
      return "";
    }
    return new TextDecoder("utf-8", { fatal: false }).decode(inflated);
  }

  function extractXmlTextByTag(xml, tagRegex) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "application/xml");
    const all = doc.getElementsByTagName("*");
    const out = [];
    for (let i = 0; i < all.length; i++) {
      const node = all[i];
      if (tagRegex.test(node.localName || node.tagName)) {
        const txt = (node.textContent || "").trim();
        if (txt) out.push(txt);
      }
    }
    return out;
  }

  async function extractDocxText(buffer) {
    const entries = listZipEntries(buffer);
    const docEntry = entries.find((e) => e.name === "word/document.xml");
    if (!docEntry) return "";
    const xml = await readZipEntryText(buffer, docEntry);
    const parser = new DOMParser();
    const doc = parser.parseFromString(xml, "application/xml");
    const paragraphs = [];
    const pNodes = doc.getElementsByTagName("*");
    for (let i = 0; i < pNodes.length; i++) {
      const n = pNodes[i];
      if ((n.localName || n.tagName) === "p") {
        const txt = (n.textContent || "").replace(/\s+/g, " ").trim();
        if (txt) paragraphs.push(txt);
      }
    }
    return paragraphs.join("\n").slice(0, TEXT_MAX_CHARS);
  }

  async function extractXlsxText(buffer) {
    const entries = listZipEntries(buffer);
    const ssEntry = entries.find((e) => e.name === "xl/sharedStrings.xml");
    const shared = [];
    if (ssEntry) {
      const ssXml = await readZipEntryText(buffer, ssEntry);
      const doc = new DOMParser().parseFromString(ssXml, "application/xml");
      const all = doc.getElementsByTagName("*");
      for (let i = 0; i < all.length; i++) {
        if ((all[i].localName || all[i].tagName) === "si") {
          shared.push((all[i].textContent || "").replace(/\s+/g, " ").trim());
        }
      }
    }

    const sheets = entries
      .filter((e) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const out = [];
    for (const sheet of sheets.slice(0, 8)) {
      const xml = await readZipEntryText(buffer, sheet);
      const doc = new DOMParser().parseFromString(xml, "application/xml");
      out.push(`### ${sheet.name.split("/").pop()}`);
      const all = doc.getElementsByTagName("*");
      let rowCount = 0;
      for (let i = 0; i < all.length && rowCount < 250; i++) {
        const elNode = all[i];
        if ((elNode.localName || elNode.tagName) !== "row") continue;
        const cells = [];
        for (let j = 0; j < elNode.children.length; j++) {
          const c = elNode.children[j];
          const t = c.getAttribute("t") || "";
          let val = "";
          for (let k = 0; k < c.children.length; k++) {
            const child = c.children[k];
            const lname = child.localName || child.tagName;
            if (lname === "v" || lname === "is") {
              val = (child.textContent || "").trim();
            }
          }
          if (t === "s" && val !== "") {
            val = shared[Number.parseInt(val, 10)] ?? val;
          }
          cells.push(val.replace(/\|/g, "/"));
        }
        if (cells.some(Boolean)) {
          out.push(`| ${cells.join(" | ")} |`);
          rowCount++;
        }
      }
      out.push("");
    }
    return out.join("\n").slice(0, TEXT_MAX_CHARS);
  }

  async function extractPptxText(buffer) {
    const entries = listZipEntries(buffer);
    const slides = entries
      .filter((e) => /^ppt\/slides\/slide\d+\.xml$/i.test(e.name))
      .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    const out = [];
    for (let idx = 0; idx < slides.length && idx < 40; idx++) {
      const xml = await readZipEntryText(buffer, slides[idx]);
      const lines = extractXmlTextByTag(xml, /^t$/);
      if (lines.length > 0) {
        out.push(`--- Slide ${idx + 1} ---\n${lines.join(" ")}`);
      }
    }
    return out.join("\n\n").slice(0, TEXT_MAX_CHARS);
  }

  /** Lightweight fallback text extractor for PDFs when sent to text-only LLMs (NIM/Groq/Workers AI). */
  function extractPdfTextFallback(buffer) {
    const bytes = new Uint8Array(buffer.slice(0, Math.min(buffer.byteLength, 2 * 1024 * 1024)));
    const latin1 = new TextDecoder("latin1").decode(bytes);
    const runs = [];
    const literalRx = /\(([^()\\]{3,160})\)/g;
    let m;
    while ((m = literalRx.exec(latin1)) !== null && runs.length < 400) {
      const clean = m[1].replace(/[^\x20-\x7E]/g, " ").replace(/\s+/g, " ").trim();
      if (clean.length >= 4 && /[A-Za-z0-9]/.test(clean)) runs.push(clean);
    }
    if (runs.length === 0) {
      return "[PDF attached. Note: compressed/scanned PDF streams require Google Gemini or Anthropic Claude for native visual PDF reading.]";
    }
    return runs.join(" ").slice(0, 18000);
  }

  /* =====================================================================
     SAFE STATIC BINARY / DLL / EXE / ELF / WASM INSPECTOR (0ms Worker CPU!)
     ===================================================================== */
  function readAsciiZ(bytes, offset, maxLen = 128) {
    let s = "";
    for (let i = offset; i < bytes.length && i < offset + maxLen; i++) {
      const b = bytes[i];
      if (b === 0) break;
      if (b < 32 || b > 126) return "";
      s += String.fromCharCode(b);
    }
    return s;
  }

  function rvaToOffset(rva, sections) {
    for (const s of sections) {
      const span = Math.max(s.virtualSize, s.rawSize);
      if (rva >= s.virtualAddress && rva < s.virtualAddress + span) {
        return s.rawPtr + (rva - s.virtualAddress);
      }
    }
    return -1;
  }

  function parsePeSummary(buffer) {
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    if (bytes.length < 64 || view.getUint16(0, true) !== 0x5a4d) return null;
    const peOff = view.getUint32(0x3c, true);
    if (peOff + 24 > bytes.length || view.getUint32(peOff, true) !== 0x00004550) return null;

    const machineMap = {
      0x8664: "x64 (AMD64)",
      0x014c: "x86 (i386)",
      0xaa64: "ARM64",
      0x01c4: "ARMv7",
    };
    const machine = view.getUint16(peOff + 4, true);
    const numSections = view.getUint16(peOff + 6, true);
    const timestamp = view.getUint32(peOff + 8, true);
    const optHeaderSize = view.getUint16(peOff + 20, true);
    const chars = view.getUint16(peOff + 22, true);

    const optOff = peOff + 24;
    const optMagic = optOff + 2 <= bytes.length ? view.getUint16(optOff, true) : 0;
    const isPePlus = optMagic === 0x20b;
    const format = isPePlus ? "PE32+ (64-bit Windows)" : "PE32 (32-bit Windows)";
    const kind = (chars & 0x2000) ? "DLL (Dynamic-Link Library)" : "EXE (Executable)";
    const secTableOff = optOff + optHeaderSize;

    const sections = [];
    for (let i = 0; i < Math.min(numSections, 32); i++) {
      const off = secTableOff + i * 40;
      if (off + 40 > bytes.length) break;
      const name = readAsciiZ(bytes, off, 8) || `sec_${i}`;
      const virtualSize = view.getUint32(off + 8, true);
      const virtualAddress = view.getUint32(off + 12, true);
      const rawSize = view.getUint32(off + 16, true);
      const rawPtr = view.getUint32(off + 20, true);
      sections.push({ name, virtualSize, virtualAddress, rawSize, rawPtr });
    }

    const dataDirOff = optOff + (isPePlus ? 112 : 96);
    const exports = [];
    const imports = [];
    let exportDllName = "";

    // Export Directory (DataDirectory[0])
    if (dataDirOff + 16 <= bytes.length) {
      const expRva = view.getUint32(dataDirOff, true);
      if (expRva > 0) {
        const expOff = rvaToOffset(expRva, sections);
        if (expOff >= 0 && expOff + 40 <= bytes.length) {
          const dllNameRva = view.getUint32(expOff + 12, true);
          const dllNameOff = rvaToOffset(dllNameRva, sections);
          if (dllNameOff >= 0) exportDllName = readAsciiZ(bytes, dllNameOff, 96);
          const numNames = Math.min(60, view.getUint32(expOff + 24, true));
          const namesRva = view.getUint32(expOff + 32, true);
          const namesOff = rvaToOffset(namesRva, sections);
          if (namesOff >= 0) {
            for (let i = 0; i < numNames && namesOff + i * 4 + 4 <= bytes.length; i++) {
              const fnRva = view.getUint32(namesOff + i * 4, true);
              const fnOff = rvaToOffset(fnRva, sections);
              if (fnOff >= 0) {
                const fn = readAsciiZ(bytes, fnOff, 96);
                if (fn) exports.push(fn);
              }
            }
          }
        }
      }

      // Import Directory (DataDirectory[1])
      const impRva = view.getUint32(dataDirOff + 8, true);
      if (impRva > 0) {
        const impOff = rvaToOffset(impRva, sections);
        if (impOff >= 0) {
          for (let i = 0; i < 40 && impOff + i * 20 + 20 <= bytes.length; i++) {
            const nameRva = view.getUint32(impOff + i * 20 + 12, true);
            if (nameRva === 0) break;
            const nOff = rvaToOffset(nameRva, sections);
            if (nOff >= 0) {
              const dll = readAsciiZ(bytes, nOff, 96);
              if (dll && !imports.includes(dll)) imports.push(dll);
            }
          }
        }
      }
    }

    const lines = [
      `Format: ${format} · ${kind}`,
      `Architecture: ${machineMap[machine] || `0x${machine.toString(16)}`}`,
      `Build Timestamp (UTC): ${timestamp > 0 ? new Date(timestamp * 1000).toISOString() : "N/A"}`,
      `Sections (${sections.length}): ${sections.map((s) => `${s.name}(v:${formatBytes(s.virtualSize)},raw:${formatBytes(s.rawSize)})`).join(", ")}`,
    ];
    if (exportDllName) lines.push(`Internal Export Name: ${exportDllName}`);
    if (imports.length > 0) lines.push(`Imported DLLs (${imports.length}): ${imports.join(", ")}`);
    if (exports.length > 0) lines.push(`Exported Symbols (first ${exports.length}): ${exports.join(", ")}`);
    return lines.join("\n");
  }

  function extractPrintableStrings(buffer, maxStrings = 120) {
    const scanLen = Math.min(buffer.byteLength, 1024 * 1024);
    const bytes = new Uint8Array(buffer, 0, scanLen);
    const seen = new Set();
    const out = [];
    let cur = "";

    for (let i = 0; i < bytes.length && out.length < maxStrings; i++) {
      const b = bytes[i];
      if (b >= 32 && b <= 126) {
        cur += String.fromCharCode(b);
      } else {
        if (cur.length >= 6 && cur.length <= 120 && /[A-Za-z]{3,}/.test(cur)) {
          const t = cur.trim();
          if (t.length >= 6 && !seen.has(t)) {
            seen.add(t);
            out.push(t);
          }
        }
        cur = "";
      }
    }
    return out;
  }

  async function inspectBinaryFile(file) {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const hash = await sha256Hex(buffer);
    const lines = [
      `Static Binary Inspection (Client-Side, Non-Executed)`,
      `Filename: ${file.name}`,
      `Size: ${formatBytes(file.size)} (${file.size} bytes)`,
      `SHA-256: ${hash}`,
    ];

    const pe = parsePeSummary(buffer);
    if (pe) {
      lines.push(pe);
    } else if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) {
      const bits = bytes[4] === 2 ? "64-bit" : "32-bit";
      const endian = bytes[5] === 1 ? "Little-Endian" : "Big-Endian";
      lines.push(`Format: ELF (${bits}, ${endian})`);
    } else if (bytes.length >= 4 && bytes[0] === 0x00 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d) {
      const ver = new DataView(buffer).getUint32(4, true);
      lines.push(`Format: WebAssembly (WASM v${ver})`);
    } else {
      const magicHex = Array.from(bytes.slice(0, 16))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
      lines.push(`Magic Header (first 16 bytes): ${magicHex}`);
    }

    const strings = extractPrintableStrings(buffer, 100);
    if (strings.length > 0) {
      lines.push(`\nExtracted Printable Strings (sample of ${strings.length}):\n${strings.join("\n")}`);
    }

    return {
      name: file.name,
      mimeType: file.type || "application/octet-stream",
      size: file.size,
      kind: "binary",
      extractedText: lines.join("\n").slice(0, TEXT_MAX_CHARS),
      badge: getExt(file.name).toUpperCase() || "BIN",
    };
  }

  /** Universal entry point: classify and prepare ANY file cleanly in the browser. */
  async function processAttachmentFile(file, opts = {}) {
    const ext = getExt(file.name);
    const mime = (file.type || "").toLowerCase();

    // 1. Images
    if (mime.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "gif", "heic"].includes(ext)) {
      return processImageFile(file);
    }

    // 2. Video & Audio
    const isVideo = mime.startsWith("video/") || ["mp4", "webm", "mov", "avi", "mkv", "mpeg", "mpg", "3gp"].includes(ext);
    const isAudio = mime.startsWith("audio/") || ["mp3", "wav", "ogg", "aac", "flac", "m4a", "aiff"].includes(ext);
    if (isVideo || isAudio) {
      const kind = isVideo ? "video" : "audio";
      const finalMime =
        mime ||
        (isVideo
          ? ext === "mov" ? "video/quicktime" : ext === "webm" ? "video/webm" : "video/mp4"
          : ext === "wav" ? "audio/wav" : ext === "ogg" ? "audio/ogg" : "audio/mpeg");

      if (file.size <= INLINE_MEDIA_MAX_BYTES) {
        const buf = await file.arrayBuffer();
        return {
          name: file.name,
          mimeType: finalMime,
          size: file.size,
          kind,
          base64: bytesToBase64(new Uint8Array(buf)),
          badge: isVideo ? "VID" : "AUD",
        };
      }

      if (opts.geminiApiKey) {
        const fileUri = await uploadToGeminiFilesApi(file, finalMime, opts.geminiApiKey, opts.onProgress);
        return {
          name: file.name,
          mimeType: finalMime,
          size: file.size,
          kind,
          fileUri,
          badge: isVideo ? "VID·URI" : "AUD·URI",
        };
      }

      return {
        name: file.name,
        mimeType: finalMime,
        size: file.size,
        kind,
        extractedText: `[${kind.toUpperCase()} file "${file.name}" (${formatBytes(file.size)}) exceeds 7 MB inline limit. Add a Google Gemini API key in Models & Keys to stream large video/audio files up to 2 GB via Gemini Files API.]`,
        badge: isVideo ? "VID" : "AUD",
      };
    }

    // 3. PDF
    if (mime === "application/pdf" || ext === "pdf") {
      const buf = await file.arrayBuffer();
      const textFallback = extractPdfTextFallback(buf);
      if (file.size <= INLINE_MEDIA_MAX_BYTES) {
        return {
          name: file.name,
          mimeType: "application/pdf",
          size: file.size,
          kind: "pdf",
          base64: bytesToBase64(new Uint8Array(buf)),
          extractedText: textFallback,
          badge: "PDF",
        };
      }
      if (opts.geminiApiKey) {
        const fileUri = await uploadToGeminiFilesApi(file, "application/pdf", opts.geminiApiKey, opts.onProgress);
        return {
          name: file.name,
          mimeType: "application/pdf",
          size: file.size,
          kind: "pdf",
          fileUri,
          extractedText: textFallback,
          badge: "PDF·URI",
        };
      }
      return {
        name: file.name,
        mimeType: "application/pdf",
        size: file.size,
        kind: "pdf",
        extractedText: textFallback,
        badge: "PDF",
      };
    }

    // 4. Office Open XML (.docx, .xlsx, .pptx)
    if (ext === "docx" || ext === "xlsx" || ext === "pptx") {
      const buf = await file.arrayBuffer();
      let extracted = "";
      try {
        if (ext === "docx") extracted = await extractDocxText(buf);
        else if (ext === "xlsx") extracted = await extractXlsxText(buf);
        else if (ext === "pptx") extracted = await extractPptxText(buf);
      } catch (err) {
        extracted = `[Failed to parse ${ext.toUpperCase()} archive: ${err instanceof Error ? err.message : String(err)}]`;
      }
      return {
        name: file.name,
        mimeType: mime || "application/octet-stream",
        size: file.size,
        kind: "office",
        extractedText: extracted || `[Empty ${ext.toUpperCase()} document]`,
        badge: ext.toUpperCase(),
      };
    }

    // 5. ZIP / JAR / APK / EPUB archives
    if (["zip", "jar", "apk", "epub"].includes(ext)) {
      const buf = await file.arrayBuffer();
      const entries = listZipEntries(buf);
      const listing = entries
        .slice(0, 120)
        .map((e) => `- ${e.name} (${formatBytes(e.uncompSize)})`)
        .join("\n");
      return {
        name: file.name,
        mimeType: mime || "application/zip",
        size: file.size,
        kind: "office",
        extractedText: `Archive "${file.name}" (${formatBytes(file.size)}, ${entries.length} entries):\n${listing}`,
        badge: ext.toUpperCase(),
      };
    }

    // 6. Binary executables & DLLs
    if (BINARY_EXTENSIONS.has(ext)) {
      return inspectBinaryFile(file);
    }

    // 7. Plain text / code / CSV / JSON / Logs
    if (mime.startsWith("text/") || TEXT_EXTENSIONS.has(ext) || file.size <= 512 * 1024) {
      const buf = await file.arrayBuffer();
      const probe = new Uint8Array(buf, 0, Math.min(buf.byteLength, 2048));
      let nulls = 0;
      for (let i = 0; i < probe.length; i++) if (probe[i] === 0) nulls++;
      if (nulls > 4 && !TEXT_EXTENSIONS.has(ext)) {
        return inspectBinaryFile(file);
      }
      let txt = new TextDecoder("utf-8", { fatal: false }).decode(buf);
      if (txt.length > TEXT_MAX_CHARS) {
        const half = Math.floor(TEXT_MAX_CHARS / 2);
        txt = `${txt.slice(0, half)}\n\n... [truncated ${txt.length - TEXT_MAX_CHARS} chars] ...\n\n${txt.slice(-half)}`;
      }
      return {
        name: file.name,
        mimeType: mime || "text/plain",
        size: file.size,
        kind: "text",
        extractedText: txt,
        badge: (ext || "TXT").toUpperCase().slice(0, 5),
      };
    }

    // 8. Fallback for any unknown large binary file
    return inspectBinaryFile(file);
  }

  window.ZyrenAttachments = {
    processAttachmentFile,
    formatBytes,
  };
})();
