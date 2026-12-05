
const express = require("express");
const youtubedl = require("youtube-dl-exec");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "10kb" }));

// ==========================================
// STATIC FILES (YOUR LOGO)
// ==========================================

app.use(express.static("public"));

// ==========================================
// GOOGLE ADSENSE
// ==========================================

app.get("/ads.txt", (req, res) => {
  res.type("text/plain").send(
    "google.com, pub-6600474514823885, DIRECT, f08c47fec0942fa0"
  );
});

const ADSENSE_CLIENT = "ca-pub-6600474514823885";
const TOP_AD_SLOT = "2855697695";
const MAIN_AD_SLOT = "6589773621";

// ==========================================
// SUPPORTED PLATFORMS
// ==========================================

const platforms = [
  {
    name: "YouTube",
    key: "youtube",
    logo: "https://cdn.simpleicons.org/youtube/FF0033",
    description: "Videos and Shorts"
  },
  {
    name: "Instagram",
    key: "instagram",
    logo: "https://cdn.simpleicons.org/instagram/E4405F",
    description: "Reels and videos"
  },
  {
    name: "TikTok",
    key: "tiktok",
    logo: "https://cdn.simpleicons.org/tiktok/FFFFFF",
    description: "TikTok videos"
  },
  {
    name: "Facebook",
    key: "facebook",
    logo: "https://cdn.simpleicons.org/facebook/1877F2",
    description: "Videos and reels"
  },
  {
    name: "X",
    key: "x",
    logo: "https://cdn.simpleicons.org/x/FFFFFF",
    description: "Posts and videos"
  },
  {
    name: "Vimeo",
    key: "vimeo",
    logo: "https://cdn.simpleicons.org/vimeo/1AB7EA",
    description: "Vimeo videos"
  },
  {
    name: "Dailymotion",
    key: "dailymotion",
    logo: "https://cdn.simpleicons.org/dailymotion/FFFFFF",
    description: "Public videos"
  },
  {
    name: "Reddit",
    key: "reddit",
    logo: "https://cdn.simpleicons.org/reddit/FF4500",
    description: "Reddit videos"
  },
  {
    name: "Twitch",
    key: "twitch",
    logo: "https://cdn.simpleicons.org/twitch/9146FF",
    description: "Clips and videos"
  },
  {
    name: "Pinterest",
    key: "pinterest",
    logo: "https://cdn.simpleicons.org/pinterest/BD081C",
    description: "Video pins"
  },
  {
    name: "SoundCloud",
    key: "soundcloud",
    logo: "https://cdn.simpleicons.org/soundcloud/FF5500",
    description: "Audio tracks"
  },
  {
    name: "Other websites",
    key: "other",
    logo: "",
    description: "Supported media links"
  }
];

// ==========================================
// ADSENSE FUNCTIONS
// ==========================================

function adsScript() {
  return `
    <script async
    src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}"
    crossorigin="anonymous"></script>`;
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
    </script>`;
}

// ==========================================
// WEBSITE DESIGN
// ==========================================

function baseStyles() {
  return `
    :root {
      --bg: #07080d;
      --panel: #10131c;
      --panel2: #151927;
      --text: #f8fafc;
      --muted: #94a3b8;
      --border: #252b3b;
      --primary: #6257f5;
    }

    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      min-height: 100vh;
      padding: 22px 16px 40px;
      color: var(--text);
      font-family: Inter, Arial, sans-serif;

      background:
        radial-gradient(
          ellipse at 50% 0%,
          rgba(50,70,210,.22),
          transparent 48%
        ),
        radial-gradient(
          ellipse at 0% 55%,
          rgba(190,20,255,.12),
          transparent 38%
        ),
        radial-gradient(
          ellipse at 100% 65%,
          rgba(0,220,255,.12),
          transparent 38%
        ),
        var(--bg);

      position: relative;
      isolation: isolate;
    }

    /* LOGO WATERMARK */

    body::before {
      content: "";
      position: fixed;
      inset: 0;
      z-index: -1;
      pointer-events: none;

      background-image: url("/vidgrab-logo.webp");
      background-repeat: no-repeat;
      background-position: center 48%;
      background-size: min(72vw, 680px) auto;

      opacity: .10;

      filter: drop-shadow(
        0 0 35px rgba(91,74,255,.35)
      );
    }

    a {
      color: inherit;
    }

    .page-wrap {
      max-width: 1040px;
      margin: 0 auto;
    }

    /* NAVIGATION */

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      margin: 4px 0 44px;
    }

    .brand {
      color: white;
      text-decoration: none;
      font-size: 25px;
      font-weight: 850;
      letter-spacing: -1.2px;

      display: inline-flex;
      align-items: center;
      gap: 10px;
    }

    .brand span {
      color: #8278ff;
    }

    .brand-logo {
      width: 38px;
      height: 38px;
      object-fit: contain;
      border-radius: 50%;

      filter: drop-shadow(
        0 0 10px rgba(90,75,255,.45)
      );
    }

    .top-link {
      color: #cbd5e1;
      text-decoration: none;
      font-size: 13px;
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 9px 15px;
      background: rgba(255,255,255,.03);
    }

    /* HOMEPAGE */

    .hero {
      text-align: center;
      max-width: 720px;
      margin: 0 auto 34px;
    }

    .eyebrow {
      display: inline-block;
      color: #b9b4ff;
      background: rgba(98,87,245,.13);
      border: 1px solid rgba(129,120,255,.3);
      border-radius: 999px;
      padding: 7px 13px;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.2px;
      text-transform: uppercase;
      margin-bottom: 17px;
    }

    h1 {
      font-size: clamp(34px,6vw,56px);
      line-height: 1.05;
      letter-spacing: -2px;
      margin: 0 0 14px;
    }

    .gradient {
      background: linear-gradient(
        90deg,
        #a5a0ff,
        #65d6ff
      );

      -webkit-background-clip: text;
      background-clip: text;
      color: transparent;
    }

    .subtitle {
      color: var(--muted);
      font-size: 15px;
      line-height: 1.7;
      margin: 0 auto;
    }

    .section-title {
      font-size: 17px;
      margin: 0 0 16px;
    }

    /* PLATFORM CARDS */

    .platform-grid {
      display: grid;
      grid-template-columns: repeat(4,minmax(0,1fr));
      gap: 14px;
    }

    .platform-card {
      min-height: 158px;

      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 12px;

      padding: 20px 12px;

      border: 1px solid var(--border);
      border-radius: 17px;

      background: linear-gradient(
        145deg,
        rgba(24,29,45,.96),
        rgba(13,16,25,.96)
      );

      text-decoration: none;

      transition:
        transform .18s,
        border-color .18s,
        background .18s,
        box-shadow .18s;
    }

    .platform-card:hover {
      transform: translateY(-5px);
      border-color: #7168ff;
      background: #191e31;

      box-shadow:
        0 0 15px rgba(98,87,245,.25),
        0 0 30px rgba(0,200,255,.08);
    }

    .logo-wrap {
      width: 62px;
      height: 62px;

      display: grid;
      place-items: center;

      border-radius: 18px;
      background: rgba(255,255,255,.07);
      border: 1px solid rgba(255,255,255,.08);
    }

    .logo-wrap img {
      width: 34px;
      height: 34px;
      object-fit: contain;
    }

    .logo-fallback {
      font-size: 25px;
      font-weight: 800;
      color: #b9b4ff;
    }

    .platform-name {
      font-weight: 750;
      font-size: 14px;
    }

    .platform-desc {
      color: var(--muted);
      font-size: 11px;
      text-align: center;
    }

    .note {
      text-align: center;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.6;
      margin: 24px auto 0;
      max-width: 650px;
    }

    /* ADS AND FOOTER */

    .ad-container {
      width: 100%;
      max-width: 728px;
      min-height: 90px;
      margin: 18px auto 30px;
    }

    .adsbygoogle {
      display: block;
      width: 100%;
    }

    .footer {
      text-align: center;
      color: #64748b;
      font-size: 12px;
      margin-top: 42px;
    }

    /* DOWNLOADER PAGE */

    .downloader {
      max-width: 510px;
      margin: 0 auto;
      padding: 34px 30px;

      border: 1px solid var(--border);
      border-radius: 20px;

      background: rgba(16,19,28,.96);

      box-shadow:
        0 22px 60px rgba(0,0,0,.38),
        0 0 25px rgba(98,87,245,.08);

      text-align: center;
    }

    .selected-platform {
      display: inline-flex;
      align-items: center;
      gap: 9px;
      margin-bottom: 17px;
      padding: 8px 12px;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--panel2);
      color: #dbeafe;
      font-size: 12px;
      font-weight: 700;
    }

    .selected-platform img {
      width: 19px;
      height: 19px;
      object-fit: contain;
    }

    .input-row {
      display: flex;
      gap: 8px;
      margin-top: 24px;
    }

    input[type="text"] {
      flex: 1;
      min-width: 0;
      padding: 14px;

      border: 1px solid var(--border);
      border-radius: 11px;

      color: white;
      background: #090c13;
      font-size: 14px;
      outline: none;
    }

    input[type="text"]:focus {
      border-color: #7168ff;
      box-shadow: 0 0 0 3px rgba(98,87,245,.17);
    }

    input::placeholder {
      color: #64748b;
    }

    button {
      font: inherit;
      cursor: pointer;
    }

    .paste-btn {
      padding: 0 15px;
      border: 1px solid var(--border);
      border-radius: 11px;
      background: #202538;
      color: #e2e8f0;
      font-size: 13px;
      font-weight: 700;
    }

    .grab-btn {
      width: 100%;
      margin-top: 12px;
      padding: 14px;

      border: 0;
      border-radius: 11px;

      background: var(--primary);
      color: white;
      font-weight: 800;
      font-size: 15px;

      box-shadow: 0 8px 22px rgba(98,87,245,.25);
    }

    .grab-btn:hover {
      background: #5146df;

      box-shadow:
        0 0 20px rgba(98,87,245,.35);
    }

    .grab-btn:disabled {
      opacity: .6;
      cursor: wait;
    }

    #result {
      margin-top: 20px;
      font-size: 14px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .download-btn {
      display: inline-block;
      padding: 12px 20px;
      border-radius: 10px;
      background: #16a34a;
      color: white;
      font-weight: 800;
      text-decoration: none;
    }

    .error-box {
      display: inline-block;
      padding: 11px 14px;
      border-radius: 10px;
      color: #fecaca;
      background: rgba(220,38,38,.14);
      border: 1px solid rgba(248,113,113,.3);
    }

    .helper-note {
      border-top: 1px solid var(--border);
      margin-top: 22px;
      padding-top: 16px;
      color: var(--muted);
      font-size: 12px;
      line-height: 1.6;
    }

    .back-link {
      display: inline-block;
      margin-top: 20px;
      color: #b9b4ff;
      font-size: 13px;
      text-decoration: none;
    }

    /* MOBILE RESPONSIVE */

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
        opacity: .07;
      }

      .topbar {
        margin-bottom: 34px;
      }

      .platform-grid {
        grid-template-columns: repeat(2,minmax(0,1fr));
        gap: 10px;
      }

      .platform-card {
        min-height: 142px;
      }

      .downloader {
        padding: 27px 18px;
      }

      .input-row {
        flex-direction: column;
      }

      .paste-btn {
        padding: 12px;
      }

      h1 {
        letter-spacing: -1.3px;
      }
    }
  `;
}

// ==========================================
// PAGE 1: PLATFORM SELECTION HOMEPAGE
// ==========================================

app.get("/", (req, res) => {

  const cards = platforms.map((p) => `
    <a class="platform-card"
       href="/download?platform=${encodeURIComponent(p.key)}"
       aria-label="Choose ${p.name}">

      <span class="logo-wrap">

        ${p.logo
          ? `<img
              src="${p.logo}"
              alt="${p.name} logo"
              loading="lazy"
              onerror="this.style.display='none';
              this.nextElementSibling.style.display='block'">

             <span class="logo-fallback" style="display:none">
               ${p.name.charAt(0)}
             </span>`

          : `<span class="logo-fallback">↗</span>`}

      </span>

      <span class="platform-name">
        ${p.name}
      </span>

      <span class="platform-desc">
        ${p.description}
      </span>

    </a>
  `).join("");

  res.send(`<!DOCTYPE html>
<html lang="en">

<head>

  <meta charset="UTF-8">

  <meta name="viewport"
        content="width=device-width, initial-scale=1.0">

  <meta name="description"
        content="Choose a platform and use VidGrab to process supported public video links.">

  <title>VidGrab - Choose a Platform</title>

  ${adsScript()}

  <style>
    ${baseStyles()}
  </style>

</head>

<body>

  <div class="page-wrap">

    <header class="topbar">

      <a class="brand" href="/">
        <img
          class="brand-logo"
          src="/vidgrab-logo.webp"
          alt="VidGrab logo">

        <span>VidGrab</span>
      </a>

      <a class="top-link"
         href="/download?platform=other">
        Open downloader ↗
      </a>

    </header>

    ${adUnit(TOP_AD_SLOT)}

    <main>

      <section class="hero">

        <div class="eyebrow">
          One place for your media links
        </div>

        <h1>
          What do you want to
          <span class="gradient">download?</span>
        </h1>

        <p class="subtitle">
          Choose a platform below to open the VidGrab downloader.
          Paste the public video link and we'll try to find an
          available media file.
        </p>

      </section>

      <h2 class="section-title">
        Select a platform
      </h2>

      <section class="platform-grid"
               aria-label="Video platforms">

        ${cards}

      </section>

      <p class="note">
        Platform support depends on the source website and its
        restrictions. Only save videos or media that you own
        or have permission to download.
      </p>

    </main>

    ${adUnit(MAIN_AD_SLOT)}

    <footer class="footer">
      © ${new Date().getFullYear()} VidGrab ·
      Fast &amp; Simple Media Link Extractor
    </footer>

  </div>

</body>
</html>`);
});

// ==========================================
// PAGE 2: DOWNLOADER
// ==========================================

app.get("/download", (req, res) => {

  const key = String(
    req.query.platform || "other"
  ).toLowerCase();

  const selected =
    platforms.find((p) => p.key === key) ||
    platforms[platforms.length - 1];

  res.send(`<!DOCTYPE html>
<html lang="en">

<head>

  <meta charset="UTF-8">

  <meta name="viewport"
        content="width=device-width, initial-scale=1.0">

  <title>${selected.name} Downloader - VidGrab</title>

  ${adsScript()}

  <style>
    ${baseStyles()}
  </style>

</head>

<body>

  <div class="page-wrap">

    <header class="topbar">

      <a class="brand" href="/">
        <img
          class="brand-logo"
          src="/vidgrab-logo.webp"
          alt="VidGrab logo">

        <span>VidGrab</span>
      </a>

      <a class="top-link" href="/">
        ← All platforms
      </a>

    </header>

    ${adUnit(TOP_AD_SLOT)}

    <main class="downloader">

      <div class="selected-platform">

        ${selected.logo
          ? `<img src="${selected.logo}" alt="">`
          : ""}

        <span>
          ${selected.name === "Other websites"
            ? "GENERAL DOWNLOADER"
            : selected.name.toUpperCase() + " DOWNLOADER"}
        </span>

      </div>

      <h1>
        Download with
        <span class="gradient">VidGrab</span>
      </h1>

      <p class="subtitle">
        Paste the video link below to check whether it can be processed.
      </p>

      <div class="input-row">

        <input
          type="text"
          id="urlInput"
          placeholder="Paste video link here..."
          autocomplete="off"
          inputmode="url"
        >

        <button
          type="button"
          class="paste-btn"
          id="pasteBtn">

          Paste

        </button>

      </div>

      <button
        type="button"
        class="grab-btn"
        id="grabBtn">

        Grab Link

      </button>

      <div id="result" aria-live="polite"></div>

      <div class="helper-note">

        Only download media you own or have permission to save.
        Some platforms may block downloads or require login,
        and not every link is supported.

      </div>

      <a class="back-link" href="/">
        ← Choose another platform
      </a>

    </main>

    ${adUnit(MAIN_AD_SLOT)}

    <footer class="footer">
      VidGrab · Fast &amp; Simple Media Link Extractor
    </footer>

  </div>

  <script>

    const input =
      document.getElementById("urlInput");

    const resultDiv =
      document.getElementById("result");

    const grabBtn =
      document.getElementById("grabBtn");

    // PASTE BUTTON

    document.getElementById("pasteBtn")
      .addEventListener("click", async () => {

        try {

          const copied =
            await navigator.clipboard.readText();

          if (copied) {
            input.value = copied.trim();
          }

          input.focus();

        } catch {

          input.focus();

          resultDiv.textContent =
            "Clipboard access is unavailable. Paste your link into the box.";

        }

      });

    // DOWNLOAD FUNCTION

    async function startDownload() {

      const url = input.value.trim();

      if (!url) {

        resultDiv.textContent =
          "Please paste a link first.";

        input.focus();

        return;

      }

      grabBtn.disabled = true;

      resultDiv.textContent =
        "Processing link...";

      try {

        const response = await fetch("/api/download", {

          method: "POST",

          headers: {
            "Content-Type": "application/json"
          },

          body: JSON.stringify({ url })

        });

        const data = await response.json();

        if (response.ok && data.downloadUrl) {

          resultDiv.replaceChildren();

          const link =
            document.createElement("a");

          link.href = data.downloadUrl;
          link.target = "_blank";
          link.rel = "noopener noreferrer";
          link.className = "download-btn";
          link.textContent = "Download File";

          resultDiv.appendChild(link);

        } else {

          const error =
            document.createElement("div");

          error.className = "error-box";

          error.textContent =
            data.error ||
            "This link could not be processed.";

          resultDiv.replaceChildren(error);

        }

      } catch {

        resultDiv.textContent =
          "Could not connect to the server. Please try again.";

      } finally {

        grabBtn.disabled = false;

      }

    }

    grabBtn.addEventListener(
      "click",
      startDownload
    );

    input.addEventListener("keydown", (event) => {

      if (event.key === "Enter") {
        startDownload();
      }

    });

  </script>

</body>
</html>`);
});

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {

  res.json({
    status: "OK"
  });

});

// ==========================================
// URL VALIDATION
// ==========================================

function validateUrl(value) {

  try {

    const parsed = new URL(value);

    if (
      !["http:", "https:"].includes(parsed.protocol)
    ) {
      return false;
    }

    const host =
      parsed.hostname.toLowerCase();

    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.") ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }

    return true;

  } catch {

    return false;

  }

}

// ==========================================
// FIND BEST VIDEO URL
// ==========================================

function pickBestUrl(info) {

  if (info && info.url) {
    return info.url;
  }

  const formats =
    Array.isArray(info && info.formats)
      ? info.formats.filter(
          (format) => format && format.url
        )
      : [];

  if (!formats.length) {
    return null;
  }

  const progressiveMp4 = formats.find(
    (format) =>
      format.ext === "mp4" &&
      format.vcodec &&
      format.vcodec !== "none" &&
      format.acodec &&
      format.acodec !== "none"
  );

  return progressiveMp4
    ? progressiveMp4.url
    : formats[formats.length - 1].url;

}

// ==========================================
// VIDEO DOWNLOAD API
// ==========================================

app.post("/api/download", async (req, res) => {

  const { url } = req.body || {};

  if (!url || !validateUrl(url)) {

    return res.status(400).json({
      error: "Invalid video URL."
    });

  }

  try {

    const output = await youtubedl(url, {

      dumpSingleJson: true,
      noPlaylist: true,
      noWarnings: true,
      skipDownload: true,

      userAgent:
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0.0.0 Safari/537.36",

      extractorArgs:
        "youtube:player_client=android,web"

    });

    const videoUrl =
      pickBestUrl(output);

    if (!videoUrl) {

      return res.status(500).json({
        error:
          "Could not find a downloadable media stream for this link."
      });

    }

    return res.json({
      downloadUrl: videoUrl
    });

  } catch (error) {

    console.error(
      "Downloader error:",
      error.message
    );

    return res.status(500).json({
      error:
        "Could not process this link. The platform may block access, require login, or may not be supported."
    });

  }

});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, "0.0.0.0", () => {

  console.log(
    `VidGrab running on port ${PORT}`
  );

});
