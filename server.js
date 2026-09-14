const express = require("express");
const cors = require("cors");
const youtubedl = require("youtube-dl-exec");
const path = require("path");
const fs = require("fs");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const MIME_TYPES = {
  mp4: "video/mp4",
  webm: "video/webm",
  mkv: "video/x-matroska",
  mov: "video/quicktime",
  avi: "video/x-msvideo",
  m4a: "audio/mp4",
  mp3: "audio/mpeg",
  aac: "audio/aac",
  opus: "audio/ogg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  flac: "audio/flac",
};

const VIDEO_EXTENSIONS = ["mp4", "webm", "mkv", "mov", "avi", "flv", "ts", "3gp"];
const AUDIO_EXTENSIONS = ["m4a", "mp3", "aac", "opus", "ogg", "wav", "flac"];

// Remove characters that are invalid in file names / could be used for path
// traversal, then collapse whitespace and keep the name reasonably short.
function sanitizeFilename(name, fallback = "downloaded_video") {
  const cleaned = String(name || "")
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 180);
  return cleaned.length > 0 ? cleaned : fallback;
}

// Only allow http(s) URLs to avoid SSRF / local-file access through the tool.
function isValidUrl(url) {
  if (!url || typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

// Pick a sensible file extension based on what the user actually asked for.
function resolveExtension(format, ext) {
  const e = String(ext || "").toLowerCase();
  if (e && (MIME_TYPES[e] || VIDEO_EXTENSIONS.includes(e))) return e;
  if (e === "mhtml") return "m4a";
  const requestedAudio =
    /bestaudio/.test(format) ||
    /audio only/.test(format) ||
    AUDIO_EXTENSIONS.includes(e);
  return requestedAudio ? "m4a" : "mp4";
}

// Which yt-dlp player client to use for YouTube. The "android" client returns
// single-file (combined audio+video) formats that can be streamed straight to
// the client and avoids the HTTP 403 media errors that frequently break the
// default clients. Wired into every yt-dlp call so the format list shown by
// /api/info always matches what /api/download can actually fetch.
const YOUTUBE_EXTRACTOR_ARGS = "youtube:player_client=android";

app.get("/api/health", async (req, res) => {
  const binaryPath = youtubedl.constants.YOUTUBE_DL_PATH;
  let version = null;
  try {
    if (fs.existsSync(binaryPath)) {
      const cp = require("child_process");
      const sub = await cp.execFile(binaryPath, ["--version"]);
      let out = "";
      for await (const chunk of sub.stdout) out += chunk;
      version = out.trim() || null;
    }
  } catch {
    version = null;
  }
  res.json({ ok: true, engine: "yt-dlp", version, binary: binaryPath });
});
// ---------------------------------------------------------------------------
// Fetch video / playlist metadata
// ---------------------------------------------------------------------------

app.post("/api/info", async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: "URL is required" });
  if (!isValidUrl(url))
    return res.status(400).json({ error: "Please provide a valid http(s) URL." });

  try {
    const info = await youtubedl(url, {
      dumpSingleJson: true,
      noWarnings: true,
      noCheckCertificate: true,
      preferFreeFormats: true,
      flatPlaylist: true,
      extractorArgs: YOUTUBE_EXTRACTOR_ARGS,
    });

    // ---- Playlist -----------------------------------------------------
    if (info._type === "playlist" || (Array.isArray(info.entries) && info.entries.length)) {
      const entries = (info.entries || [])
        .filter((e) => e && e.url)
        .map((e) => ({
          title: e.title,
          url: e.original_url || e.webpage_url || e.url,
          id: e.id,
          duration: e.duration,
          thumbnail: e.thumb || e.thumbnail,
        }));
      return res.json({
        type: "playlist",
        title: info.title,
        description: info.description,
        uploader: info.uploader || info.channel,
        count: entries.length,
        entries,
      });
    }

    // ---- Single video -------------------------------------------------
    const formats = (info.formats || [])
      .filter((f) => f && f.url && f.ext !== "mhtml")
      .map((f) => ({
        format_id: f.format_id,
        ext: f.ext,
        resolution:
          f.resolution || (f.height ? `${f.width || "?"}x${f.height}` : "audio only"),
        width: f.width,
        height: f.height,
        fps: f.fps,
        vcodec: f.vcodec,
        acodec: f.acodec,
        note: f.format_note || f.format,
        filesize: f.filesize || f.filesize_approx,
        url: f.url,
      }))
      .sort(
        (a, b) =>
          (Number(b.height) || 0) - (Number(a.height) || 0) ||
          (b.filesize || 0) - (a.filesize || 0)
      );

    return res.json({
      type: "video",
      title: info.title,
      thumbnail: info.thumbnail,
      description: info.description,
      duration: info.duration,
      uploader: info.uploader || info.channel || info.uploader_id,
      upload_date: info.upload_date,
      view_count: info.view_count,
      like_count: info.like_count,
      webpage_url: info.webpage_url || info.original_url,
      formats,
    });
  } catch (error) {
    console.error("Info error:", error.stderr || error.message);
    res.status(500).json({
      error:
        "Failed to fetch video info. Ensure the URL is valid and accessible.",
      detail: error.stderr ? String(error.stderr).slice(0, 500) : undefined,
    });
  }
});
// ---------------------------------------------------------------------------
// Stream a single download back to the client
// ---------------------------------------------------------------------------

app.get("/api/download", (req, res) => {
  const { url, format, ext, title, size } = req.query;
  if (!url) return res.status(400).send("URL is required");
  if (!isValidUrl(url)) return res.status(400).send("A valid http(s) URL is required.");

  const fmt = String(format || "best");
  const fileExtension = resolveExtension(fmt, ext);
  const fullName = `${sanitizeFilename(title)}.${fileExtension}`;

  res.header("Content-Type", MIME_TYPES[fileExtension] || "application/octet-stream");
  res.header(
    "Content-Disposition",
    `attachment; filename="video.${fileExtension}"; filename*=UTF-8''${encodeURIComponent(fullName)}`
  );
  res.header("Cache-Control", "no-store");
  if (/^\d+$/.test(String(size || ""))) res.header("X-Estimated-Size", size);

  const options = {
    f: fmt,
    o: "-", // stream to stdout
    noWarnings: true,
    noCheckCertificate: true,
    extractorArgs: YOUTUBE_EXTRACTOR_ARGS,
  };

  // Real MP3 conversion through ffmpeg when the user asks for audio in MP3.
  if (ext === "mp3" && /bestaudio|audio/.test(fmt)) {
    options.f = "bestaudio/best";
    options.extractAudio = true;
    options.audioFormat = "mp3";
  }

  const subprocess = youtubedl.exec(url, options, {
    stdio: ["ignore", "pipe", "pipe"],
  });

  // Keep an eye on stderr for progress / useful error messages.
  subprocess.stderr.on("data", (chunk) => {
    try {
      const text = chunk.toString();
      const progress = text.match(/\[download\]\s+([\d.]+)%/);
      if (progress) console.log(`[${fileExtension}] download ${progress[1]}%`);
    } catch {
      /* ignore non-text chunks */
    }
  });

  subprocess.stdout.pipe(res);

  subprocess.on("error", (err) => {
    console.error("Download error:", err.stderr || err.message);
    if (!res.headersSent) {
      res
        .status(500)
        .send(
          "Download failed. The video may be restricted, or the requested format is unavailable."
        );
    }
  });

  // Surface a clean error if yt-dlp fails before headers were sent.
  subprocess.on("exit", (code) => {
    if (code !== 0 && !res.headersSent) {
      res.status(500).send("Download failed while processing the video.");
    }
  });
});

const PORT = process.env.PORT || process.env.port || 8000;
app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});

// Keep the bundled yt-dlp binary fresh in the background. YouTube frequently
// changes its anti-bot signature scheme and outdated binaries start failing
// with "HTTP Error 403: Forbidden" / zero-byte downloads, so try to update on
// every start. Runs non-blocking and never crashes the server on failure
// (e.g. offline, read-only install, serverless).
(async () => {
  try {
    const proc = youtubedl.update();
    let report = "";
    for await (const chunk of proc.stdout) report += chunk;
    report = String(report).replace(/\s+/g, " ").trim();
    if (report) console.log("[yt-dlp] " + report);
  } catch (error) {
    console.log("[yt-dlp] update check skipped:", error.message);
  }
})();

module.exports = app;