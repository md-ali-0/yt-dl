document.addEventListener('DOMContentLoaded', () => {
    const urlInput = document.getElementById('url-input');
    const fetchBtn = document.getElementById('fetch-btn');
    const loading = document.getElementById('loading');
    const errorMessage = document.getElementById('error-message');
    const resultSection = document.getElementById('result-section');

    // Single Video
    const singleVideoInfo = document.getElementById('single-video-info');
    const videoTitle = document.getElementById('video-title');
    const videoThumbnail = document.getElementById('video-thumbnail');
    const videoMeta = document.getElementById('video-meta');
    const formatFilter = document.getElementById('format-filter');
    const formatsContainer = document.getElementById('formats-container');
    const downloadBestBtn = document.getElementById('download-best-btn');
    const downloadProgress = document.getElementById('download-progress');
    const dlProgressBar = document.getElementById('dl-progress-bar');
    const dlLabel = document.getElementById('dl-label');
    const dlMeta = document.getElementById('dl-meta');

    let currentVideoFormats = [];
    let currentVideoUrl = '';
    let currentVideoTitle = '';
    let downloading = false;

    // Playlist
    const playlistInfo = document.getElementById('playlist-info');
    const playlistTitle = document.getElementById('playlist-title');
    const playlistCount = document.getElementById('playlist-count');
    const playlistContainer = document.getElementById('playlist-container');

    // Batch Controls
    const selectAllCheckbox = document.getElementById('select-all');
    const batchFormatSelect = document.getElementById('batch-format-select');
    const batchDownloadBtn = document.getElementById('batch-download-btn');
    const selectedCountText = document.getElementById('selected-count');

    // History
    const historySection = document.getElementById('history-section');
    const historyContainer = document.getElementById('history-container');
    const clearHistoryBtn = document.getElementById('clear-history-btn');

    // Queue Modal
    const queueModal = document.getElementById('queue-modal');
    const queueStatus = document.getElementById('queue-status');
    const queueProgressBar = document.getElementById('queue-progress-bar');
    const queueDetails = document.getElementById('queue-details');
    const queueItemBar = document.getElementById('queue-item-bar');
    const queueItemDetails = document.getElementById('queue-item-details');

    let currentPlaylistEntries = [];

    loadHistory();

    // ------------------------------------------------------------------
    // Small helpers
    // ------------------------------------------------------------------
    function escapeHtml(s) {
        return String(s).replace(/[&<>"']/g, (c) => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[c]));
    }

    function sanitizeTitle(name) {
        return String(name || '')
            .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function formatDuration(seconds) {
        if (!seconds || seconds <= 0) return '';
        const s = Math.floor(seconds % 60);
        const m = Math.floor((seconds / 60) % 60);
        const h = Math.floor(seconds / 3600);
        const pad = (n) => String(n).padStart(2, '0');
        return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
    }

    function formatCount(value) {
        if (!value) return '';
        if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
        if (value >= 1e3) return `${(value / 1e3).toFixed(1)}K`;
        return String(value);
    }

    function formatSpeed(bps) {
        const kb = bps / 1024;
        if (kb < 1) return '0 KB/s';
        if (kb < 1024) return `${kb.toFixed(1)} KB/s`;
        return `${(kb / 1024).toFixed(2)} MB/s`;
    }

    function updateSelectedCount() {
        const selected = document.querySelectorAll('.playlist-checkbox:checked').length;
        selectedCountText.textContent = `${selected} selected`;
        selectAllCheckbox.checked = selected > 0 && selected === currentPlaylistEntries.length;
    }

    function formatBytes(bytes, decimals = 2) {
        if (!+bytes) return '0 Bytes';
        const k = 1024;
        const dm = decimals < 0 ? 0 : decimals;
        const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return `${parseFloat((bytes / Math.pow(k, i)).toFixed(dm))} ${sizes[i]}`;
    }

    function showError(msg) {
        errorMessage.textContent = msg;
        errorMessage.classList.remove('hidden');
        loading.classList.add('hidden');
        resultSection.classList.add('hidden');
    }

    function hideError() {
        errorMessage.classList.add('hidden');
    }
// ------------------------------------------------------------------
    // Download engine: fetch + stream into a Blob for real progress
    // ------------------------------------------------------------------
    // Files larger than this are streamed straight to the browser instead of
    // being buffered into memory (browser memory protection).
    const LARGE_FILE_BYTES = 300 * 1024 * 1024;

    function buildDownloadUrl(url, format, ext, title, expectedSize) {
        let u = `/api/download?url=${encodeURIComponent(url)}&format=${encodeURIComponent(format)}&ext=${encodeURIComponent(ext)}&title=${encodeURIComponent(title)}`;
        if (expectedSize && expectedSize > 0) u += `&size=${Math.round(expectedSize)}`;
        return u;
    }

    async function streamDownload(url, expectedSize, onProgress) {
        const res = await fetch(url);
        if (!res.ok) {
            let msg = 'Download failed';
            try { msg = await res.text(); } catch { /* ignore */ }
            throw new Error(msg);
        }

        const headerLen = Number(res.headers.get('Content-Length'));
        const total = headerLen > 0 ? headerLen : (expectedSize || 0);
        const reader = res.body.getReader();
        const chunks = [];
        let received = 0;
        const startTime = Date.now();

        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            if (value && value.length) {
                chunks.push(value);
                received += value.length;
            }
            if (onProgress) {
                const elapsed = (Date.now() - startTime) / 1000.0;
                const speed = elapsed > 0 ? received / elapsed : 0;
                onProgress({
                    received,
                    total,
                    speed,
                    percent: total > 0 ? (received / total * 100) : -1,
                    eta: total > 0 && speed > 0 ? (total - received) / speed : 0,
                });
            }
        }

        const type = res.headers.get('Content-Type') || 'application/octet-stream';
        return { blob: new Blob(chunks, { type }), received };
    }

    function triggerBlobDownload(blob, filename) {
        const objectUrl = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = objectUrl;
        a.download = filename;
        a.style.display = 'none';
        document.body.appendChild(a);
        a.click();
        setTimeout(() => {
            document.body.removeChild(a);
            URL.revokeObjectURL(objectUrl);
        }, 4000);
    }

    async function downloadViaServer({ url, format, ext, title, expectedSize = 0, onProgress }) {
        const dlUrl = buildDownloadUrl(url, format, ext, title, expectedSize);
        if (expectedSize > LARGE_FILE_BYTES) {
            const a = document.createElement('a');
            a.href = dlUrl;
            a.target = '_blank';
            a.download = '';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => document.body.removeChild(a), 1000);
            return { streamedDirect: true };
        }
        return streamDownload(dlUrl, expectedSize, onProgress);
    }

    function showDownloadProgress() {
        downloadProgress.classList.remove('hidden');
    }

    function hideDownloadProgress() {
        downloadProgress.classList.add('hidden');
        dlProgressBar.style.width = '0%';
        dlProgressBar.textContent = '';
        dlMeta.textContent = '';
    }

    function updateDownloadProgress(p) {
        showDownloadProgress();
        const val = p.percent >= 0 ? Math.max(0, Math.min(100, p.percent)) : 0;
        dlProgressBar.style.width = `${val}%`;
        dlProgressBar.textContent = p.percent >= 0 ? `${Math.round(val)}%` : '';
        let msg = formatSpeed(p.speed);
        if (p.percent >= 0 && p.total > 0) msg += ` · ${formatBytes(p.received)} / ${formatBytes(p.total)}`;
        if (p.percent >= 0 && p.eta > 0 && isFinite(p.eta)) msg += ` · ETA ${formatDuration(p.eta)}`;
        dlMeta.textContent = msg;
    }

    function updateQueueItemProgress(p, done, total) {
        const val = p.percent >= 0 ? Math.max(0, Math.min(100, p.percent)) : 0;
        queueItemBar.style.width = `${val}%`;
        let msg = `${formatBytes(p.received)} @ ${formatSpeed(p.speed)}`;
        if (p.percent >= 0) msg += ` · ${Math.round(val)}%`;
        if (p.percent >= 0 && p.eta > 0 && isFinite(p.eta)) msg += ` · ETA ${formatDuration(p.eta)}`;
        queueItemDetails.textContent = msg;
        const overall = ((done + (val / 100)) / total) * 100;
        queueProgressBar.style.width = `${Math.max(0, Math.min(100, overall))}%`;
    }

    function renderMeta(data) {
        const parts = [];
        if (data.duration) parts.push(`<span class="meta-chip"><i class="fa-solid fa-clock"></i> ${formatDuration(data.duration)}</span>`);
        if (data.uploader) parts.push(`<span class="meta-chip"><i class="fa-solid fa-user"></i> ${escapeHtml(data.uploader)}</span>`);
        if (data.view_count) parts.push(`<span class="meta-chip"><i class="fa-solid fa-eye"></i> ${formatCount(data.view_count)} views</span>`);
        if (data.upload_date) parts.push(`<span class="meta-chip"><i class="fa-solid fa-calendar"></i> ${data.upload_date}</span>`);
        videoMeta.innerHTML = parts.join('');
    }
fetchBtn.addEventListener('click', async () => {
        const url = urlInput.value.trim();
        if (!url) return showError('Please enter a valid URL.');

        hideError();
        loading.classList.remove('hidden');
        resultSection.classList.add('hidden');
        singleVideoInfo.classList.add('hidden');
        playlistInfo.classList.add('hidden');
        hideDownloadProgress();

        try {
            const response = await fetch('/api/info', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ url })
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(data.error || 'Failed to fetch details');
            }

            loading.classList.add('hidden');
            resultSection.classList.remove('hidden');

            if (data.type === 'playlist') {
                playlistInfo.classList.remove('hidden');
                playlistTitle.textContent = data.title;
                playlistCount.textContent = `${data.entries.length} videos found`;
                currentPlaylistEntries = data.entries;

                playlistContainer.innerHTML = '';
                selectAllCheckbox.checked = false;
                updateSelectedCount();

                data.entries.forEach((entry, index) => {
                    const item = document.createElement('div');
                    item.className = 'playlist-item';

                    const checkWrapper = document.createElement('label');
                    checkWrapper.className = 'custom-checkbox';
                    const checkbox = document.createElement('input');
                    checkbox.type = 'checkbox';
                    checkbox.className = 'playlist-checkbox';
                    checkbox.dataset.url = entry.url;
                    checkbox.dataset.title = entry.title;
                    checkbox.dataset.index = index;
                    checkbox.addEventListener('change', () => {
                        if (checkbox.checked) item.classList.add('selected');
                        else item.classList.remove('selected');
                        updateSelectedCount();
                    });

                    const checkmark = document.createElement('span');
                    checkmark.className = 'checkmark';
                    checkWrapper.appendChild(checkbox);
                    checkWrapper.appendChild(checkmark);

                    const thumb = document.createElement('img');
                    thumb.className = 'playlist-item-thumb';
                    thumb.loading = 'lazy';
                    thumb.src = entry.thumbnail || (entry.id ? `https://img.youtube.com/vi/${entry.id}/mqdefault.jpg` : 'https://via.placeholder.com/80x45?text=Video');
                    thumb.onerror = () => { thumb.src = 'https://via.placeholder.com/80x45?text=Video'; };

                    const infoDiv = document.createElement('div');
                    infoDiv.className = 'playlist-item-info';
                    const titleEl = document.createElement('div');
                    titleEl.className = 'playlist-item-title';
                    titleEl.textContent = `${index + 1}. ${entry.title}`;
                    titleEl.title = entry.title;
                    infoDiv.appendChild(titleEl);
                    if (entry.duration) {
                        const durEl = document.createElement('span');
                        durEl.className = 'playlist-item-duration';
                        durEl.innerHTML = `<i class="fa-solid fa-clock"></i> ${formatDuration(entry.duration)}`;
                        infoDiv.appendChild(durEl);
                    }

                    const downloadBtn = document.createElement('a');
downloadBtn.className = 'download-btn';
                    downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i>';
                    downloadBtn.title = 'Download best quality (MP4)';
                    downloadBtn.href = `/api/download?url=${encodeURIComponent(entry.url)}&format=best[ext=mp4]/best&ext=mp4&title=${encodeURIComponent(entry.title)}`;
                    downloadBtn.target = '_blank';

                    downloadBtn.addEventListener('click', async (e) => {
                        e.preventDefault();
                        if (downloading) return;
                        downloading = true;
                        downloadBtn.style.opacity = '0.6';
                        saveToHistory(entry.title, entry.url, entry.thumbnail || 'https://via.placeholder.com/60x34?text=No+Thumb');
                        try {
                            const out = await downloadViaServer({
                                url: entry.url,
                                format: 'best[ext=mp4]/best', ext: 'mp4', title: entry.title,
                                expectedSize: 0, onProgress: updateDownloadProgress
                            });
                            if (!out.streamedDirect) {
                                triggerBlobDownload(out.blob, `${sanitizeTitle(entry.title) || 'video'}.mp4`);
                                dlLabel.textContent = 'Download complete';
                                setTimeout(hideDownloadProgress, 2500);
                            }
                        } catch (err) {
                            showError(`Download failed: ${err.message}`);
                            hideDownloadProgress();
                        } finally {
                            downloading = false;
                            downloadBtn.style.opacity = '1';
                        }
                    });

                    item.appendChild(checkWrapper);
                    item.appendChild(thumb);
                    item.appendChild(infoDiv);
                    item.appendChild(downloadBtn);
                    playlistContainer.appendChild(item);
                });

            } else {
singleVideoInfo.classList.remove('hidden');
                videoTitle.textContent = data.title;
                videoThumbnail.src = data.thumbnail || 'https://via.placeholder.com/300x200?text=No+Thumbnail';
                currentVideoFormats = data.formats;
                currentVideoUrl = url;
                currentVideoTitle = data.title;
                formatFilter.value = 'all'; // reset filter
                renderMeta(data);
                renderFormats('all');
            }

        } catch (err) {
            showError(err.message);
        }
    });
function renderFormats(filter) {
        formatsContainer.innerHTML = '';

        let formats = currentVideoFormats;

        if (filter === 'mp4') {
            formats = formats.filter(f => f.ext === 'mp4');
        } else if (filter === 'audio') {
            formats = formats.filter(f => f.resolution === 'audio only' || f.ext === 'm4a' || f.ext === 'mp3');
        } else if (filter === 'video') {
            formats = formats.filter(f => f.resolution !== 'audio only' && f.ext !== 'm4a' && f.ext !== 'mp3');
        }

        if (formats.length === 0) {
            formatsContainer.innerHTML = '<p>No formats found for this filter.</p>';
            return;
        }

        formats.slice(0, 30).forEach(f => {
            const item = document.createElement('div');
            item.className = 'format-item';

            const info = document.createElement('div');
            info.className = 'format-info';

            const resBadge = document.createElement('span');
            resBadge.className = 'format-badge';
            resBadge.textContent = f.resolution;

            const extBadge = document.createElement('span');
            extBadge.className = 'format-badge';
            extBadge.textContent = f.ext.toUpperCase();

            const sizeBadge = document.createElement('span');
            sizeBadge.className = 'format-badge';
            sizeBadge.textContent = f.filesize ? formatBytes(f.filesize) : 'Unknown Size';

            info.appendChild(resBadge);
            info.appendChild(extBadge);
            info.appendChild(sizeBadge);
            if (f.fps) {
                const fpsBadge = document.createElement('span');
                fpsBadge.className = 'format-badge';
                fpsBadge.textContent = `${f.fps}fps`;
                info.appendChild(fpsBadge);
            }

            const downloadBtn = document.createElement('a');
            downloadBtn.className = 'download-btn';
            downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i>';
            downloadBtn.title = 'Download via Server (Proxied)';
            downloadBtn.href = `/api/download?url=${encodeURIComponent(currentVideoUrl)}&format=${f.format_id}&ext=${f.ext}&title=${encodeURIComponent(currentVideoTitle)}`;
            downloadBtn.target = '_blank';

            downloadBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                if (downloading) return;
                downloading = true;
                downloadBtn.style.opacity = '0.6';
                saveToHistory(currentVideoTitle, currentVideoUrl, videoThumbnail.src);
                try {
                    const out = await downloadViaServer({
                        url: currentVideoUrl, format: f.format_id, ext: f.ext,
                        title: currentVideoTitle, expectedSize: f.filesize || 0,
                        onProgress: updateDownloadProgress
                    });
                    if (!out.streamedDirect) {
                        triggerBlobDownload(out.blob, `${sanitizeTitle(currentVideoTitle) || 'video'}.${f.ext}`);
                        dlLabel.textContent = 'Download complete';
                        setTimeout(hideDownloadProgress, 2500);
                    }
                } catch (err) {
                    showError(`Download failed: ${err.message}`);
                    hideDownloadProgress();
                } finally {
                    downloading = false;
                    downloadBtn.style.opacity = '1';
                }
            });

            item.appendChild(info);
            item.appendChild(downloadBtn);
            formatsContainer.appendChild(item);
        });
    }

    formatFilter.addEventListener('change', (e) => {
        renderFormats(e.target.value);
    });

    // Best-quality quick download (single video)
    downloadBestBtn.addEventListener('click', async () => {
        if (!currentVideoUrl || downloading) return;
        downloading = true;
        downloadBestBtn.disabled = true;
        saveToHistory(currentVideoTitle, currentVideoUrl, videoThumbnail.src);
        try {
            const out = await downloadViaServer({
                url: currentVideoUrl, format: 'best[ext=mp4]/best', ext: 'mp4',
                title: currentVideoTitle, expectedSize: 0, onProgress: updateDownloadProgress
            });
            if (!out.streamedDirect) {
                triggerBlobDownload(out.blob, `${sanitizeTitle(currentVideoTitle) || 'video'}.mp4`);
                dlLabel.textContent = 'Download complete';
                setTimeout(hideDownloadProgress, 2500);
            }
        } catch (err) {
            showError(`Download failed: ${err.message}`);
            hideDownloadProgress();
        } finally {
            downloading = false;
            downloadBestBtn.disabled = false;
        }
    });
// Select All functionality
    selectAllCheckbox.addEventListener('change', (e) => {
        const checkboxes = document.querySelectorAll('.playlist-checkbox');
        checkboxes.forEach(cb => {
            cb.checked = e.target.checked;
            const item = cb.closest('.playlist-item');
            if (e.target.checked) item.classList.add('selected');
            else item.classList.remove('selected');
        });
        updateSelectedCount();
    });

    // Batch download: real server-sequential queue with live progress
    batchDownloadBtn.addEventListener('click', async () => {
        const selected = Array.from(document.querySelectorAll('.playlist-checkbox:checked'));
        if (selected.length === 0) {
            alert('Please select at least one video to download.');
            return;
        }

        const fmt = batchFormatSelect.value;
        const ext = fmt === 'bestaudio' ? 'm4a' : 'mp4';
        const total = selected.length;
        let done = 0;
        let failed = 0;

        queueModal.classList.remove('hidden');
        queueProgressBar.style.width = '0%';
        queueItemBar.style.width = '0%';
        queueItemDetails.textContent = '';
        queueStatus.textContent = `Preparing to download ${total} item(s)...`;

        for (const cb of selected) {
            const url = cb.dataset.url;
            const title = cb.dataset.title || 'video';
            queueDetails.textContent = `${done + 1}. ${title}`;
            queueStatus.textContent = `Downloading ${done + 1} of ${total}`;
            queueItemBar.style.width = '0%';
            queueItemDetails.textContent = 'Connecting...';
            try {
                const out = await downloadViaServer({
                    url, format: fmt, ext, title,
                    expectedSize: 0,
                    onProgress: (p) => updateQueueItemProgress(p, done, total)
                });
                if (!out.streamedDirect) {
                    triggerBlobDownload(out.blob, `${sanitizeTitle(title) || 'video'}.${ext}`);
                }
                saveToHistory(title, url, document.getElementById('video-thumbnail').src || 'https://via.placeholder.com/60x34');
            } catch (err) {
                failed++;
                queueItemDetails.textContent = `Skipped: ${err.message}`;
            }
            done++;
        }

        queueProgressBar.style.width = '100%';
        queueItemBar.style.width = '100%';
        queueStatus.textContent = failed ? `Finished with ${failed} failed of ${total}` : `All ${total} downloads complete!`;
        queueItemDetails.textContent = '';
        setTimeout(() => {
            queueModal.classList.add('hidden');
            queueProgressBar.style.width = '0%';
            queueItemBar.style.width = '0%';
        }, 2500);
    });

    // --- History Logic ---
    function saveToHistory(title, url, thumb) {
        let history = JSON.parse(localStorage.getItem('ytdl_history') || '[]');
        history = history.filter(item => item.url !== url);
        history.unshift({
            title: String(title),
            url: String(url),
            thumb: String(thumb),
            timestamp: new Date().toLocaleString()
        });
        if (history.length > 20) history.pop();
        localStorage.setItem('ytdl_history', JSON.stringify(history));
        loadHistory();
    }

    function loadHistory() {
        const history = JSON.parse(localStorage.getItem('ytdl_history') || '[]');
        if (history.length === 0) {
            historySection.classList.add('hidden');
            return;
        }
        historySection.classList.remove('hidden');
        historyContainer.innerHTML = '';
        history.forEach(item => {
            const div = document.createElement('div');
            div.className = 'history-item';
            div.innerHTML = `
                <img src="${escapeHtml(item.thumb)}" class="history-thumb" alt="thumb">
                <div class="history-title" title="${escapeHtml(item.title)}">
                    <div>${escapeHtml(item.title)}</div>
                    <div class="history-time">${escapeHtml(item.timestamp)}</div>
                </div>
                <a href="${escapeHtml(item.url)}" target="_blank" class="btn small-btn outline-btn" title="Open original link">
                    <i class="fa-solid fa-arrow-up-right-from-square"></i>
                </a>
            `;
            historyContainer.appendChild(div);
        });
    }

    clearHistoryBtn.addEventListener('click', () => {
        if (confirm("Clear download history?")) {
            localStorage.removeItem('ytdl_history');
            loadHistory();
        }
    });

    // Allow pressing Enter in the URL box
    urlInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            fetchBtn.click();
        }
    });
});