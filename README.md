# Soniox Speech-to-Text Progressive Web App (PWA)

A responsive, high-performance Progressive Web App (PWA) for real-time speech-to-text transcription and live translation powered by the official [Soniox Web SDK (`@soniox/client`)](https://soniox.com/docs/stt/SDKs/web-sdk). Built using **vanilla JavaScript**, **HTML5**, **CSS3**, and **Bootstrap 5.3**, delivered via CDN.

Optimized to look and perform across **cell phones (iOS & Android)**, **iPads / Tablets**, and **PC desktop browsers**.

🌐 **Live app:** [https://warrenkc.github.io/Soniox-PWA/](https://warrenkc.github.io/Soniox-PWA/)

---

## 🌟 Key Features

### 🎙️ 1. Real-Time Transcription
- **Instant streaming transcription** with provisional word preview (interim tokens) and final text stabilization.
- **Speaker Diarization**: Organizes dialogue by speaker (`Speaker 1`, `Speaker 2`, etc.) with color badges.
- **Dynamic Language Identification** and **Automatic Endpoint Detection**.
- **Microphone, system audio, or both** (system audio needs desktop Chrome or Edge).

### 🌐 2. Live Translation (One-Way)
- Live translation into any supported language, next to the original speech. Speech already in the target language is shown in both panes.
- Side-by-side view on desktop/iPad and stacked layout on phones.
- **Rotate text** turns the original pane around for someone sitting opposite you.

### 🛟 3. Your Words Are Kept
- Finishing a conversation saves it to **History** on this device (the latest 50).
- A conversation in progress is saved every few seconds and recovered into History if the tab closes or crashes.
- Short connection drops reconnect automatically; other errors pause the session and keep the text.
- Discarding or deleting a conversation can be undone for a few seconds.

### 📱 4. Cross-Platform PWA & Mobile Polish
- **Installable** from Settings on Android, Chrome and Edge, with "Add to Home Screen" instructions on iOS.
- **Screen Wake Lock** keeps the screen on while listening.
- **Safe Area Insets** for the iPhone notch and home indicator.
- **Keyboard shortcuts**: <kbd>Space</kbd> starts, pauses and resumes; <kbd>Esc</kbd> pauses.
- **Adjustable text size**.

### 📤 5. Copy & Export
- **Copy** the original or the translation, or a single block with the button beside it.
- **Text (`.txt`)**: Original and translation in separate sections, with speaker labels.
- **Subtitles (`.srt`)**: Timed subtitles of the original speech (Soniox gives no timing for translations).
- **JSON (`.json`)**: Full token data with confidence scores and timestamps.

---

## 🚀 Quick Start

### 1. Run Locally
You can run the included lightweight Node.js server:

```bash
# Start the local server
npm start
# OR
node server.js
```

Then open your browser at:
```
http://localhost:3000
```

> **Note on Mobile & Microphone Access**: Web browsers require either `http://localhost` or `https://` to permit microphone access (`getUserMedia`). If testing on your phone or iPad over local Wi-Fi, run an HTTPS tunnel (e.g. `ngrok http 3000` or `cloudflared`) or test directly on localhost.

### 2. Enter your Soniox API Key
1. Click the **Gear (⚙️) icon** in the top-right corner to open Settings.
2. Enter your Soniox API Key (obtain one from [console.soniox.com](https://console.soniox.com)).
3. Click **Save Settings**. The key is stored locally in your browser's `localStorage`.

### 3. Start Transcribing
- Click or tap **Start Listening** (or press <kbd>Space</kbd> on desktop).
- Speak into your microphone.
- Watch your words stream in real-time!

---

## 📦 Project Structure

```
Soniox-PWA/
├── index.html            # Main PWA application markup with Bootstrap 5
├── css/
│   └── styles.css        # Responsive layouts and glass/gem styling
├── js/
│   ├── app.js            # Session states, settings, history, exports, events
│   ├── soniox-service.js # Runs a transcription through the Soniox SDK
│   ├── audio-capture.js  # Microphone / system audio capture and its error messages
│   ├── transcript.js     # Tokens to text, display blocks and export files (no DOM)
│   ├── languages.js      # Supported languages and language hint parsing
│   ├── storage.js        # Settings, history and draft in localStorage
│   ├── ui-manager.js     # Transcript panes, timer, toasts, text size, clipboard
│   └── pwa-install.js    # Service worker, install button, offline notice
├── test/                 # Unit tests (npm test, Node 22.7+)
├── sw.js                 # Service worker for offline app shell caching
├── manifest.webmanifest  # PWA manifest for installability
├── icons/                # App icons (SVG vector & PNG: 512x512, 192x192, 180x180, 32x32)
├── generate-icons.js     # Node.js script that generated the PNG and SVG icons
├── server.js             # Lightweight local HTTP server with correct MIME types
└── package.json          # Node package definition
```

---

## 🛠️ Technology Stack & CDN Usage

- **Soniox Web SDK (`@soniox/client`)**, pinned to an exact version and loaded in `js/soniox-service.js`. It sends the API key in the WebSocket handshake (`soniox-api-key` subprotocol), as Soniox requires from January 15, 2027:
  ```js
  const { SonioxClient } = await import('https://unpkg.com/@soniox/client@2.6.0/dist/index.mjs');
  ```
- **Bootstrap 5.3.3**:
  `https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/css/bootstrap.min.css`
  `https://cdn.jsdelivr.net/npm/bootstrap@5.3.3/dist/js/bootstrap.bundle.min.js`
- **Bootstrap Icons 1.11.3**:
  `https://cdn.jsdelivr.net/npm/bootstrap-icons@1.11.3/font/bootstrap-icons.min.css`
- **Web APIs**: Web Audio API (mixing microphone and system audio), Screen Wake Lock API, MediaStream API (`getUserMedia`), Service Worker API, Web App Manifest.
