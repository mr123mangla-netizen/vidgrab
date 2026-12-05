
const express = require("express");
const youtubedl = require("youtube-dl-exec");
const fs = require("fs");
const path = require("path");
const os = require("os");
const crypto = require("crypto");

const app = express();
const PORT = process.env.PORT || 3000;

// Make the Deno runtime available to yt-dlp.
process.env.PATH =
  path.join(__dirname, "node_modules", ".bin") +
  path.delimiter +
  process.env.PATH;

const FFMPEG_PATH = require("ffmpeg-static");

const DOWNLOAD_DIR = path.join(os.tmpdir(), "vidgrab-downloads");

fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

app.use(express.json({ limit: "10kb" }));
app.use(express.static(path.join(__dirname, "public")));

// ==========================================
// ADSENSE
// ==========================================

const ADSENSE_CLIENT = "ca-pub-6600474514823885";
const TOP_AD_SLOT = "2855697695";
const MAIN_AD_SLOT = "6589773621";

app.get("/ads.txt", (req, res) => {
  res.type("text/plain").send(
    "google.com, pub-6600474514823885, DIRECT, f08c47fec0942fa0"
  );
});

function adsScript() {
  return `
    <script async
      src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}"
      crossorigin="anonymous"></script>
  `;
}

function adUnit(slot) {
  return `
    <div class="ad-container">
      <ins class="adsbygoogle"
        style="display:block"
        data-ad-client="${ADSENSE_CLIENT}"
        data-ad-slot="${slot}"
        data-ad-format="auto"
        data-full-width-responsive="true"></ins>
    </div>
    <script>
      (adsbygoogle = window.adsbygoogle || []).push({});
    </script>
  `;
}

// ==========================================
// PLATFORMS
// ==========================================

const platforms = [
  { name: "YouTube", key: "youtube", logo: "https://cdn.simpleicons.org/youtube/FF0033", description: "Videos and Shorts" },
  { name: "Instagram", key: "instagram", logo: "https://cdn.simpleicons.org/instagram/E4405F", description: "Reels and videos" },
  { name: "TikTok", key: "tiktok", logo: "https://cdn.simpleicons.org/tiktok/FFFFFF", description: "TikTok videos" },
  { name: "Facebook", key: "facebook", logo: "https://cdn.simpleicons.org/facebook/1877F2", description: "Videos and reels" },
  { name: "X", key: "x", logo: "https://cdn.simpleicons.org/x/FFFFFF", description: "Posts and videos" },
  { name: "Vimeo", key: "vimeo", logo: "https://cdn.simpleicons.org/vimeo/1AB7EA", description: "Public videos" },
  { name: "Dailymotion", key: "dailymotion", logo: "https://cdn.simpleicons.org/dailymotion/FFFFFF", description: "Public videos" },
  { name: "Reddit", key: "reddit", logo: "https://cdn.simpleicons.org/reddit/FF4500", description: "Public videos" },
  { name: "Twitch", key: "twitch", logo: "https://cdn.simpleicons.org/twitch/9146FF", description: "Public clips" },
  { name: "Pinterest", key: "pinterest", logo: "https://cdn.simpleicons.org/pinterest/BD081C", description: "Video pins" },
  { name: "SoundCloud", key: "soundcloud", logo: "https://cdn.simpleicons.org/soundcloud/FF5500", description: "Audio tracks" },
  { name: "Other websites", key: "other", logo: "", description: "Supported public links" }
];

// ==========================================
// ALLOWED PUBLIC VIDEO DOMAINS
// ==========================================

const allowedDomains = [
  "youtube.com",
  "youtu.be",
  "youtube-nocookie.com",
  "instagram.com",
  "facebook.com",
  "fb.watch",
  "tiktok.com",
  "vm.tiktok.com",
  "x.com",
  "twitter.com",
  "vimeo.com",
  "dailymotion.com",
  "reddit.com",
  "redd.it",
  "twitch.tv",
  "pinterest.com",
  "pin.it",
  "soundcloud.com"
];

function validateUrl(value) {
  try {
    const parsed = new URL(value);

    if (!["http:", "https:"].includes(parsed.protocol)) {
      return false;
    }

    const hostname = parsed.hostname.toLowerCase();

    if (
      hostname === "localhost" ||
      hostname.endsWith(".localhost") ||
      hostname === "127.0.0.1" ||
      hostname === "::1" ||
      hostname.startsWith("10.") ||
      hostname.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
    ) {
      return false;
    }

    return allowedDomains.some(
      domain =>
        hostname === domain ||
        hostname.endsWith("." + domain)
    );

  } catch {
    return false;
  }
}

// ==========================================
// YT-DLP OPTIONS
// ==========================================

function extractorOptions() {
  return {
    dumpSingleJson: true,
    noPlaylist: true,
    noWarnings: true,
    noCheckCertificates: false,

    // Enable YouTube JavaScript challenge support.
    jsRuntimes: "deno",
    remoteComponents: ["ejs:npm"],

    socketTimeout: 30,
    retries: 2
  };
}

// ==========================================
// FILE SIZE FORMATTER
// ==========================================

function formatSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "Size unavailable";
  }

  if (bytes < 1024 * 1024) {
    return (bytes / 1024).toFixed(1) + " KB";
  }

  if (bytes < 1024 * 1024 * 1024) {
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  return (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB";
}

// ==========================================
// GET ACTUAL VIDEO FORMATS
// ==========================================

function getAvailableFormats(info) {
  const formats = Array.isArray(info.formats)
    ? info.formats
    : [];

  const audioFormats = formats.filter(format =>
    format.acodec &&
    format.acodec !== "none" &&
    (!format.vcodec || format.vcodec === "none")
  );

  const bestAudio = audioFormats.sort(
    (a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0)
  )[0];

  const videos = formats.filter(format =>
    format.vcodec &&
    format.vcodec !== "none" &&
    format.height &&
    format.format_id
  );

  const groups = new Map();

  for (const format of videos) {
    const height = format.height;

    if (!groups.has(height)) {
      groups.set(height, []);
    }

    groups.get(height).push(format);
  }

  const results = [];

  for (const [height, options] of groups) {
    options.sort((a, b) => {
      const aMp4 = a.ext === "mp4" ? 1 : 0;
      const bMp4 = b.ext === "mp4" ? 1 : 0;

      if (aMp4 !== bMp4) {
        return bMp4 - aMp4;
      }

      return (b.tbr || 0) - (a.tbr || 0);
    });

    const selected = options[0];

    const hasAudio =
      selected.acodec &&
      selected.acodec !== "none";

    const videoSize =
      selected.filesize ||
      selected.filesize_approx ||
      0;

    const audioSize = hasAudio
      ? 0
      : bestAudio
        ? bestAudio.filesize || bestAudio.filesize_approx || 0
        : 0;

    const totalSize =
      videoSize && (hasAudio || audioSize)
        ? videoSize + audioSize
        : videoSize;

    results.push({
      formatId: selected.format_id,
      height,
      label: height >= 2160
        ? "4K (2160p)"
        : height >= 1440
          ? "2K (1440p)"
          : height >= 1080
            ? "Full HD (1080p)"
            : height >= 720
              ? "HD (720p)"
              : height + "p",

      size: totalSize
        ? formatSize(totalSize)
        : "Size unavailable",

      sizeBytes: totalSize || null,

      extension: selected.ext || "video",

      hasAudio
    });
  }

  results.sort((a, b) => b.height - a.height);

  // Audio-only option
  if (bestAudio) {
    const audioSize =
      bestAudio.filesize ||
      bestAudio.filesize_approx ||
      null;

    results.push({
      formatId: bestAudio.format_id,
      height: 0,
      label: "Audio only",
      size: audioSize
        ? formatSize(audioSize)
        : "Size unavailable",
      sizeBytes: audioSize,
      extension: bestAudio.ext || "audio",
      hasAudio: true,
      audioOnly: true
    });
  }

  return results;
}

// ==========================================
// BASE WEBSITE STYLES
// ==========================================

function baseStyles() {
  return `
    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      min-height: 100vh;
      padding: 22px 16px 40px;
      color: #f8fafc;
      font-family: Inter, Arial, sans-serif;
      background:
        radial-gradient(ellipse at 50% 0%,
          rgba(50,70,210,.24), transparent 48%),
        radial-gradient(ellipse at 0% 55%,
          rgba(190,20,255,.13), transparent 38%),
        radial-gradient(ellipse at 100% 65%,
          rgba(0,220,255,.13), transparent 38%),
        #07080d;
      position: relative;
      isolation: isolate;
    }

    body::before {
      content: "";
      position: fixed;
      inset: 0;
      z-index: -1;
      pointer-events: none;
      background-image: url("/vidgrab-logo.webp");
      background-repeat: no-repeat;
      background-position: center 48%;
      background-size: min(72vw,680px) auto;
      opacity: .09;
    }

    .page-wrap {
      max-width: 1040px;
      margin: auto;
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 4px 0 38px;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 10px;
      color: white;
      font-size: 25px;
      font-weight: 850;
      text-decoration: none;
    }

    .brand span {
      color: #8278ff;
    }

    .brand-logo {
      width: 40px;
      height: 40px;
      object-fit: contain;
    }

    .top-link {
      padding: 9px 14px;
      border: 1px solid #252b3b;
      border-radius: 30px;
      text-decoration: none;
      color: #cbd5e1;
      font-size: 13px;
      background: #10131c;
    }

    .hero {
      text-align: center;
      max-width: 720px;
      margin: 0 auto 35px;
    }

    .eyebrow {
      display: inline-block;
      color: #b9b4ff;
      background: rgba(98,87,245,.13);
      border: 1px solid rgba(129,120,255,.3);
      border-radius: 30px;
      padding: 8px 14px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1px;
      margin-bottom: 16px;
    }

    h1 {
      font-size: clamp(34px,6vw,55px);
      line-height: 1.08;
      letter-spacing: -2px;
      margin: 0 0 14px;
    }

    .gradient {
      background: linear-gradient(90deg,#a5a0ff,#65d6ff);
      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }

    .subtitle {
      color: #94a3b8;
      font-size: 15px;
      line-height: 1.7;
    }

    .platform-grid {
      display: grid;
      grid-template-columns: repeat(4,minmax(0,1fr));
      gap: 14px;
    }

    .platform-card {
      min-height: 150px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 10px;
      padding: 18px;
      border: 1px solid #252b3b;
      border-radius: 17px;
      background: rgba(17,21,33,.94);
      text-decoration: none;
      transition: .2s;
    }

    .platform-card:hover {
      transform: translateY(-5px);
      border-color: #7168ff;
      box-shadow: 0 0 22px rgba(98,87,245,.25);
    }

    .logo-wrap {
      width: 58px;
      height: 58px;
      display: grid;
      place-items: center;
      border-radius: 17px;
      background: rgba(255,255,255,.07);
    }

    .logo-wrap img {
      width: 34px;
      height: 34px;
      object-fit: contain;
    }

    .platform-name {
      font-weight: 750;
      font-size: 14px;
    }

    .platform-desc {
      color: #94a3b8;
      font-size: 11px;
    }

    .downloader {
      max-width: 540px;
      margin: auto;
      padding: 34px 30px;
      border: 1px solid #252b3b;
      border-radius: 20px;
      background: rgba(16,19,28,.97);
      box-shadow: 0 22px 60px rgba(0,0,0,.38);
      text-align: center;
    }

    .selected-platform {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      padding: 8px 13px;
      margin-bottom: 18px;
      border-radius: 30px;
      background: #151927;
      border: 1px solid #252b3b;
      color: #dbeafe;
      font-size: 12px;
      font-weight: 700;
    }

    .selected-platform img {
      width: 19px;
      height: 19px;
    }

    .input-row {
      display: flex;
      gap: 9px;
      margin-top: 24px;
    }

    input {
      flex: 1;
      min-width: 0;
      padding: 14px;
      border: 1px solid #252b3b;
      border-radius: 11px;
      background: #090c13;
      color: white;
      outline: none;
      font-size: 14px;
    }

    input:focus {
      border-color: #7168ff;
    }

    button {
      cursor: pointer;
      font: inherit;
    }

    .paste-btn {
      padding: 0 15px;
      border: 1px solid #252b3b;
      border-radius: 11px;
      background: #202538;
      color: white;
      font-weight: 700;
    }

    .primary-btn {
      width: 100%;
      margin-top: 12px;
      padding: 15px;
      border: none;
      border-radius: 11px;
      background: #6257f5;
      color: white;
      font-size: 15px;
      font-weight: 800;
      box-shadow: 0 8px 22px rgba(98,87,245,.25);
    }

    .primary-btn:hover {
      background: #5146df;
    }

    button:disabled {
      opacity: .55;
      cursor: wait;
    }

    .quality-section {
      display: none;
      margin-top: 24px;
      text-align: left;
    }

    .quality-heading {
      font-size: 15px;
      font-weight: 800;
      margin-bottom: 12px;
    }

    .quality-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 13px;
      margin-bottom: 9px;
      border: 1px solid #252b3b;
      border-radius: 11px;
      background: #111522;
      cursor: pointer;
      transition: .2s;
    }

    .quality-option:hover {
      border-color: #7168ff;
      background: #191e31;
    }

    .quality-option.active {
      border-color: #7168ff;
      background: rgba(98,87,245,.14);
    }

    .quality-left {
      display: flex;
      align-items: center;
      gap: 10px;
    }

    .quality-left input {
      flex: none;
      width: 17px;
      height: 17px;
      accent-color: #7168ff;
    }

    .quality-name {
      font-size: 13px;
      font-weight: 750;
    }

    .quality-size {
      color: #94a3b8;
      font-size: 12px;
      text-align: right;
    }

    .video-info {
      display: none;
      padding: 13px;
      margin-top: 18px;
      border: 1px solid #252b3b;
      border-radius: 11px;
      background: #111522;
      text-align: left;
      overflow-wrap: anywhere;
    }

    .video-info strong {
      font-size: 13px;
    }

    .video-info small {
      display: block;
      color: #94a3b8;
      margin-top: 6px;
    }

    .status {
      margin-top: 16px;
      font-size: 13px;
      line-height: 1.6;
      overflow-wrap: anywhere;
    }

    .error {
      color: #fca5a5;
    }

    .success {
      color: #86efac;
    }

    .helper-note {
      border-top: 1px solid #252b3b;
      margin-top: 23px;
      padding-top: 16px;
      color: #94a3b8;
      font-size: 12px;
      line-height: 1.6;
    }

    .back-link {
      display: inline-block;
      margin-top: 19px;
      color: #b9b4ff;
      font-size: 13px;
      text-decoration: none;
    }

    .ad-container {
      max-width: 728px;
      width: 100%;
      min-height: 90px;
      margin: 20px auto 30px;
    }

    .footer {
      margin-top: 40px;
      text-align: center;
      color: #64748b;
      font-size: 12px;
    }

    @media(max-width:720px) {
      .platform-grid {
        grid-template-columns: repeat(3,minmax(0,1fr));
      }
    }

    @media(max-width:480px) {
      body {
        padding: 15px 12px 30px;
      }

      body::before {
        background-size: 95vw auto;
        opacity: .06;
      }

      .platform-grid {
        grid-template-columns: repeat(2,minmax(0,1fr));
        gap: 10px;
      }

      .downloader {
        padding: 25px 17px;
      }

      .input-row {
        flex-direction: column;
      }

      .paste-btn {
        padding: 12px;
      }
    }
  `;
}

// ==========================================
// HOMEPAGE
// ==========================================

app.get("/", (req, res) => {
  const cards = platforms.map(p => `
    <a class="platform-card"
       href="/download?platform=${encodeURIComponent(p.key)}">

      <span class="logo-wrap">
        ${p.logo
          ? `<img src="${p.logo}" alt="${p.name}" loading="lazy">`
          : `<span style="font-size:25px">↗</span>`
        }
      </span>

      <span class="platform-name">${p.name}</span>
      <span class="platform-desc">${p.description}</span>

    </a>
  `).join("");

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>VidGrab - Choose a Platform</title>
  ${adsScript()}
  <style>${baseStyles()}</style>
</head>

<body>
<div class="page-wrap">

  <header class="topbar">
    <a class="brand" href="/">
      <img class="brand-logo" src="/vidgrab-logo.webp" alt="">
      <span>VidGrab</span>
    </a>

    <a class="top-link" href="/download?platform=other">
      Open downloader ↗
    </a>
  </header>

  ${adUnit(TOP_AD_SLOT)}

  <main>
    <section class="hero">
      <div class="eyebrow">ONE PLACE FOR YOUR MEDIA LINKS</div>

      <h1>
        What do you want to
        <span class="gradient">download?</span>
      </h1>

      <p class="subtitle">
        Select your platform, paste a public video link,
        choose your preferred quality and download.
      </p>
    </section>

    <h3>Select a platform</h3>

    <section class="platform-grid">
      ${cards}
    </section>

    <p class="subtitle" style="text-align:center;margin-top:25px;font-size:12px">
      Only download media you own or have permission to save.
      Availability depends on the source website.
    </p>
  </main>

  ${adUnit(MAIN_AD_SLOT)}

  <footer class="footer">
    © ${new Date().getFullYear()} VidGrab
  </footer>

</div>
</body>
</html>`);
});

// ==========================================
// DOWNLOADER PAGE
// ==========================================

app.get("/download", (req, res) => {
  const key = String(req.query.platform || "other").toLowerCase();

  const selected =
    platforms.find(p => p.key === key) ||
    platforms[platforms.length - 1];

  res.send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${selected.name} Downloader - VidGrab</title>
  ${adsScript()}
  <style>${baseStyles()}</style>
</head>

<body>
<div class="page-wrap">

  <header class="topbar">
    <a class="brand" href="/">
      <img class="brand-logo" src="/vidgrab-logo.webp" alt="">
      <span>VidGrab</span>
    </a>

    <a class="top-link" href="/">← All platforms</a>
  </header>

  ${adUnit(TOP_AD_SLOT)}

  <main class="downloader">

    <div class="selected-platform">
      ${selected.logo
        ? `<img src="${selected.logo}" alt="">`
        : ""}
      ${selected.name.toUpperCase()} DOWNLOADER
    </div>

    <h1>
      Download with
      <span class="gradient">VidGrab</span>
    </h1>

    <p class="subtitle">
      Paste your video link to find available qualities and file sizes.
    </p>

    <div class="input-row">
      <input
        type="text"
        id="urlInput"
        placeholder="Paste video link here..."
        autocomplete="off">

      <button class="paste-btn" id="pasteBtn">
        Paste
      </button>
    </div>

    <button class="primary-btn" id="analyzeBtn">
      Analyze Video
    </button>

    <div class="status" id="status" aria-live="polite"></div>

    <div class="video-info" id="videoInfo">
      <strong id="videoTitle"></strong>
      <small id="videoDuration"></small>
    </div>

    <section class="quality-section" id="qualitySection">

      <div class="quality-heading">
        Select video quality
      </div>

      <div id="qualityList"></div>

      <button class="primary-btn" id="downloadBtn">
        Download Selected Quality
      </button>

    </section>

    <div class="helper-note">
      File sizes are based on source format information when available.
      Some sizes are estimates. Only download videos you own or
      have permission to save.
    </div>

    <a class="back-link" href="/">
      ← Choose another platform
    </a>

  </main>

  ${adUnit(MAIN_AD_SLOT)}

  <footer class="footer">
    VidGrab · Fast & Simple Media Link Extractor
  </footer>

</div>

<script>
const input = document.getElementById("urlInput");
const analyzeBtn = document.getElementById("analyzeBtn");
const downloadBtn = document.getElementById("downloadBtn");
const statusBox = document.getElementById("status");
const qualitySection = document.getElementById("qualitySection");
const qualityList = document.getElementById("qualityList");
const videoInfo = document.getElementById("videoInfo");

let availableFormats = [];
let selectedFormat = null;
let currentUrl = "";

function showStatus(message, type = "") {
  statusBox.textContent = message;
  statusBox.className = "status " + type;
}

document.getElementById("pasteBtn").addEventListener(
  "click",
  async () => {
    try {
      input.value = await navigator.clipboard.readText();
    } catch {
      showStatus("Please paste your link into the input box.");
    }
  }
);

analyzeBtn.addEventListener("click", async () => {
  const url = input.value.trim();

  if (!url) {
    showStatus("Please enter a video link.", "error");
    return;
  }

  currentUrl = url;
  availableFormats = [];
  selectedFormat = null;

  qualitySection.style.display = "none";
  videoInfo.style.display = "none";

  analyzeBtn.disabled = true;
  analyzeBtn.textContent = "Analyzing...";

  showStatus("Analyzing video and retrieving available formats...");

  try {
    const response = await fetch("/api/info", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ url })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Could not analyze video.");
    }

    availableFormats = data.formats || [];

    if (!availableFormats.length) {
      throw new Error("No downloadable formats were found.");
    }

    document.getElementById("videoTitle").textContent =
      data.title || "Video found";

    document.getElementById("videoDuration").textContent =
      data.duration
        ? "Duration: " + Math.floor(data.duration / 60) +
          " min " + (data.duration % 60) + " sec"
        : "Duration unavailable";

    videoInfo.style.display = "block";
    qualityList.replaceChildren();

    availableFormats.forEach((format, index) => {
      const label = document.createElement("label");
      label.className = "quality-option";

      const left = document.createElement("span");
      left.className = "quality-left";

      const radio = document.createElement("input");
      radio.type = "radio";
      radio.name = "quality";
      radio.value = format.formatId;
      radio.checked = index === 0;

      const name = document.createElement("span");
      name.className = "quality-name";
      name.textContent = format.label;

      const size = document.createElement("span");
      size.className = "quality-size";
      size.textContent = format.size;

      left.append(radio, name);
      label.append(left, size);

      radio.addEventListener("change", () => {
        selectedFormat = format;
        document.querySelectorAll(".quality-option")
          .forEach(el => el.classList.remove("active"));
        label.classList.add("active");
      });

      if (index === 0) {
        selectedFormat = format;
        label.classList.add("active");
      }

      qualityList.appendChild(label);
    });

    qualitySection.style.display = "block";

    showStatus(
      "Video analyzed successfully. Choose your quality below.",
      "success"
    );

  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    analyzeBtn.disabled = false;
    analyzeBtn.textContent = "Analyze Video";
  }
});

downloadBtn.addEventListener("click", async () => {
  if (!selectedFormat || !currentUrl) {
    showStatus("Please analyze a video and select a quality.", "error");
    return;
  }

  downloadBtn.disabled = true;
  downloadBtn.textContent = "Preparing download...";

  showStatus("Processing your selected video quality...");

  try {
    const response = await fetch("/api/download", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        url: currentUrl,
        formatId: selectedFormat.formatId
      })
    });

    if (!response.ok) {
      const data = await response.json();
      throw new Error(data.error || "Download failed.");
    }

    const blob = await response.blob();

    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = objectUrl;
    link.download =
      "VidGrab-" +
      (selectedFormat.audioOnly ? "Audio" : selectedFormat.height + "p") +
      "." +
      (selectedFormat.audioOnly ? "mp3" : "mp4");

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);

    showStatus("Your file is ready!", "success");

  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    downloadBtn.disabled = false;
    downloadBtn.textContent = "Download Selected Quality";
  }
});
</script>

</body>
</html>`);
});

// ==========================================
// VIDEO INFORMATION API
// ==========================================

app.post("/api/info", async (req, res) => {
  const { url } = req.body || {};

  if (!url || !validateUrl(url)) {
    return res.status(400).json({
      error: "Invalid or unsupported public video URL."
    });
  }

  try {
    const info = await youtubedl(
      url,
      extractorOptions(),
      { timeout: 120000 }
    );

    const formats = getAvailableFormats(info);

    if (!formats.length) {
      return res.status(404).json({
        error: "No available video formats were found."
      });
    }

    return res.json({
      title: info.title || "Video",
      duration: info.duration || null,
      formats
    });

  } catch (error) {
    console.error("Video analysis error:", error.stderr || error.message);

    return res.status(500).json({
      error: "Video analysis failed. Check that the video is public and accessible. The server logs contain the technical error."
    });
  }
});

// ==========================================
// DOWNLOAD SELECTED QUALITY
// ==========================================

app.post("/api/download", async (req, res) => {
  const { url, formatId } = req.body || {};

  if (!url || !validateUrl(url)) {
    return res.status(400).json({
      error: "Invalid or unsupported public video URL."
    });
  }

  if (
    !formatId ||
    !/^[a-zA-Z0-9_.-]+$/.test(String(formatId))
  ) {
    return res.status(400).json({
      error: "Invalid format selection."
    });
  }

  const token = crypto.randomBytes(12).toString("hex");

  try {
    // Re-check the format against the source.
    const info = await youtubedl(
      url,
      extractorOptions(),
      { timeout: 120000 }
    );

    const formats = Array.isArray(info.formats)
      ? info.formats
      : [];

    const selected = formats.find(
      format => String(format.format_id) === String(formatId)
    );

    if (!selected) {
      return res.status(400).json({
        error: "The selected quality is no longer available. Analyze the video again."
      });
    }

    const audioOnly =
      selected.acodec !== "none" &&
      (!selected.vcodec || selected.vcodec === "none");

    const videoHasAudio =
      selected.acodec &&
      selected.acodec !== "none";

    let formatSelector;

    if (audioOnly || videoHasAudio) {
      formatSelector = String(formatId);
    } else {
      formatSelector = String(formatId) + "+bestaudio/best";
    }

    const outputTemplate = path.join(
      DOWNLOAD_DIR,
      token + ".%(ext)s"
    );

    const flags = {
      noPlaylist: true,
      noWarnings: true,
      noPart: true,
      restrictFilenames: true,

      format: formatSelector,

      output: outputTemplate,

      ffmpegLocation: FFMPEG_PATH,

      mergeOutputFormat: "mp4",

      jsRuntimes: "deno",
      remoteComponents: ["ejs:npm"],

      socketTimeout: 30,
      retries: 2
    };

    if (audioOnly) {
      flags.extractAudio = true;
      flags.audioFormat = "mp3";
    }

    await youtubedl(
      url,
      flags,
      { timeout: 600000 }
    );

    const files = await fs.promises.readdir(DOWNLOAD_DIR);

    const filename = files.find(file =>
      file.startsWith(token + ".")
    );

    if (!filename) {
      throw new Error("The processed file could not be found.");
    }

    const filePath = path.join(DOWNLOAD_DIR, filename);

    const stat = await fs.promises.stat(filePath);

    // Limit individual files to 500 MB.
    if (stat.size > 500 * 1024 * 1024) {
      await fs.promises.unlink(filePath);

      return res.status(413).json({
        error: "This file is larger than the 500 MB download limit."
      });
    }

    const extension = path.extname(filename).toLowerCase();

    const safeExtension =
      audioOnly ? ".mp3" : extension;

    res.download(
      filePath,
      "VidGrab-" + token + safeExtension,
      async error => {
        try {
          await fs.promises.unlink(filePath);
        } catch {}

        if (error) {
          console.error("File delivery error:", error.message);
        }
      }
    );

  } catch (error) {
    console.error("Download error:", error.stderr || error.message);

    return res.status(500).json({
      error: "Download failed. The selected format may be unavailable, or the source website may have restricted access."
    });
  }
});

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
  res.json({
    status: "OK",
    service: "VidGrab"
  });
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, "0.0.0.0", () => {
  console.log("VidGrab running on port " + PORT);
});
