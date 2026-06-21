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
    const formatFilter = document.getElementById('format-filter');
    const formatsContainer = document.getElementById('formats-container');
    
    let currentVideoFormats = [];
    let currentVideoUrl = '';
    let currentVideoTitle = '';
    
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

    // Load History on startup
    loadHistory();

    let currentPlaylistEntries = [];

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

    fetchBtn.addEventListener('click', async () => {
        const url = urlInput.value.trim();
        if (!url) return showError('Please enter a valid URL.');

        hideError();
        loading.classList.remove('hidden');
        resultSection.classList.add('hidden');
        singleVideoInfo.classList.add('hidden');
        playlistInfo.classList.add('hidden');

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
                    
                    // Checkbox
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
                    
                    // Thumbnail
                    const thumb = document.createElement('img');
                    thumb.className = 'playlist-item-thumb';
                    // Try to use YouTube thumbnail if ID exists, else placeholder
                    thumb.src = entry.id ? `https://img.youtube.com/vi/${entry.id}/mqdefault.jpg` : 'https://via.placeholder.com/80x45?text=Video';
                    thumb.onerror = () => { thumb.src = 'https://via.placeholder.com/80x45?text=Video'; };

                    // Info
                    const infoDiv = document.createElement('div');
                    infoDiv.className = 'playlist-item-info';
                    const title = document.createElement('div');
                    title.className = 'playlist-item-title';
                    title.textContent = `${index + 1}. ${entry.title}`;
                    title.title = entry.title;
                    infoDiv.appendChild(title);
                    
                    // Single download button
                    const downloadBtn = document.createElement('a');
                    downloadBtn.className = 'download-btn';
                    downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i>';
                    downloadBtn.title = 'Download this video (Best format)';
                    downloadBtn.href = `/api/download?url=${encodeURIComponent(entry.url)}&format=best&title=${encodeURIComponent(entry.title)}`;
                    downloadBtn.target = '_blank';
                    
                    downloadBtn.addEventListener('click', () => {
                        saveToHistory(entry.title, entry.url, entry.thumbnail || 'https://via.placeholder.com/60x34?text=No+Thumb');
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

            const downloadBtn = document.createElement('a');
            downloadBtn.className = 'download-btn';
            downloadBtn.innerHTML = '<i class="fa-solid fa-download"></i>';
            downloadBtn.title = 'Download via Server (Proxied)';
            downloadBtn.href = `/api/download?url=${encodeURIComponent(currentVideoUrl)}&format=${f.format_id}&ext=${f.ext}&title=${encodeURIComponent(currentVideoTitle)}`;
            downloadBtn.target = '_blank';

            downloadBtn.addEventListener('click', () => {
                saveToHistory(currentVideoTitle, currentVideoUrl, videoThumbnail.src);
            });

            item.appendChild(info);
            item.appendChild(downloadBtn);
            formatsContainer.appendChild(item);
        });
    }

    formatFilter.addEventListener('change', (e) => {
        renderFormats(e.target.value);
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

    // Batch Download functionality with Queue UI
    batchDownloadBtn.addEventListener('click', async () => {
        const selectedCheckboxes = Array.from(document.querySelectorAll('.playlist-checkbox:checked'));
        if (selectedCheckboxes.length === 0) {
            alert('Please select at least one video to download.');
            return;
        }

        const formatPref = batchFormatSelect.value;
        const extPref = formatPref === 'bestaudio' ? 'm4a' : 'mp4';
        
        // Show Queue Modal
        queueModal.classList.remove('hidden');
        const total = selectedCheckboxes.length;
        
        for (let i = 0; i < total; i++) {
            const cb = selectedCheckboxes[i];
            const url = cb.dataset.url;
            const title = cb.dataset.title || 'video';
            const downloadUrl = `/api/download?url=${encodeURIComponent(url)}&format=${formatPref}&ext=${extPref}&title=${encodeURIComponent(title)}`;
            
            // Update UI
            queueStatus.textContent = `Downloading ${i + 1} of ${total}...`;
            queueProgressBar.style.width = `${((i + 1) / total) * 100}%`;
            queueDetails.textContent = title;
            
            // Save to history (assume playlist uses first thumbnail or generic)
            saveToHistory(title, url, document.getElementById('video-thumbnail').src || 'https://via.placeholder.com/60x34');
            
            // Trigger download
            const a = document.createElement('a');
            a.href = downloadUrl;
            a.target = '_blank';
            a.download = ''; 
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            
            // Wait 1.5 seconds between downloads to prevent browser blocking
            if (i < total - 1) {
                await new Promise(resolve => setTimeout(resolve, 1500));
            }
        }
        
        // Hide modal after completion
        queueStatus.textContent = "All downloads triggered!";
        setTimeout(() => {
            queueModal.classList.add('hidden');
            queueProgressBar.style.width = '0%';
        }, 1500);
    });

    // --- History Logic ---
    function saveToHistory(title, url, thumb) {
        let history = JSON.parse(localStorage.getItem('ytdl_history') || '[]');
        
        // Remove if already exists to move to top
        history = history.filter(item => item.url !== url);
        
        history.unshift({
            title: title,
            url: url,
            thumb: thumb,
            timestamp: new Date().toLocaleString()
        });
        
        // Keep only last 20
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
                <img src="${item.thumb}" class="history-thumb" alt="thumb">
                <div class="history-title" title="${item.title}">
                    <div>${item.title}</div>
                    <div class="history-time">${item.timestamp}</div>
                </div>
                <a href="${item.url}" target="_blank" class="btn small-btn outline-btn" title="Open original link">
                    <i class="fa-solid fa-arrow-up-right-from-square"></i>
                </a>
            `;
            historyContainer.appendChild(div);
        });
    }

    clearHistoryBtn.addEventListener('click', () => {
        if(confirm("Clear download history?")) {
            localStorage.removeItem('ytdl_history');
            loadHistory();
        }
    });

    // Allow pressing enter
    urlInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            fetchBtn.click();
        }
    });
});
