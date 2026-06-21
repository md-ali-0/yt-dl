const express = require("express");
const cors = require("cors");
const youtubedl = require("youtube-dl-exec");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

app.post("/api/info", async (req, res) => {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: "URL is required" });

    try {
        const info = await youtubedl(url, {
            dumpSingleJson: true,
            noWarnings: true,
            noCallHome: true,
            noCheckCertificate: true,
            preferFreeFormats: true,
            youtubeSkipDashManifest: true,
            flatPlaylist: true,
        });

        // Handle playlist
        if (info._type === "playlist") {
            res.json({
                type: "playlist",
                title: info.title,
                entries: info.entries.map((e) => ({
                    title: e.title,
                    url: e.original_url || e.webpage_url || e.url,
                    id: e.id,
                })),
            });
        } else {
            // Handle single video
            res.json({
                type: "video",
                title: info.title,
                thumbnail: info.thumbnail,
                formats: info.formats
                    .filter((f) => f.url && f.ext !== "mhtml")
                    .map((f) => ({
                        format_id: f.format_id,
                        ext: f.ext,
                        resolution:
                            f.resolution ||
                            (f.width ? `${f.width}x${f.height}` : "audio only"),
                        filesize: f.filesize,
                        url: f.url,
                    }))
                    .sort((a, b) => (b.filesize || 0) - (a.filesize || 0)),
            });
        }
    } catch (error) {
        console.error(error);
        res.status(500).json({
            error: "Failed to fetch video info. Ensure the URL is valid and accessible.",
        });
    }
});

app.get("/api/download", (req, res) => {
    const { url, format, ext, title } = req.query;
    if (!url) return res.status(400).send("URL is required");

    const fileExtension = ext || (format === 'bestaudio' ? 'm4a' : 'mp4');
    
    // Sanitize title to remove invalid characters for file systems
    let fileName = "downloaded_video";
    if (title) {
        fileName = title.replace(/[<>:"/\\|?*\x00-\x1F]/g, '').trim();
    }
    
    // Use filename*=UTF-8 format for proper Unicode support in browsers
    res.header('Content-Disposition', `attachment; filename="video.${fileExtension}"; filename*=UTF-8''${encodeURIComponent(fileName)}.${fileExtension}`);
    
    const options = {
        f: format || "best",
        o: "-", // Output to stdout
    };

    const subprocess = youtubedl.exec(url, options, {
        stdio: ["ignore", "pipe", "ignore"],
    });

    subprocess.stdout.pipe(res);

    subprocess.on("error", (err) => {
        console.error("Download error:", err);
        if (!res.headersSent) {
            res.status(500).send("Download failed");
        }
    });
});

const PORT = process.env.PORT || 8000;
app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});

module.exports = app;
