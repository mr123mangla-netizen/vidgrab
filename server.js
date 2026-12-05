const express = require("express");
const youtubedl = require("youtube-dl-exec");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json({ limit: "10kb" }));

// ==========================================
// GOOGLE ADSENSE VERIFICATION
// ==========================================

app.get("/ads.txt", (req, res) => {
  res.setHeader("Content-Type", "text/plain");
  res.status(200).send(
    "google.com, pub-6600474514823885, DIRECT, f08c47fec0942fa0"
  );
});

// ==========================================
// FRONTEND WEBSITE
// ==========================================

app.get("/", (req, res) => {
  res.send(`
    <!DOCTYPE html>
    <html lang="en">
    <head>
      <meta charset="UTF-8">
      <meta name="viewport" content="width=device-width, initial-scale=1.0">

      <title>VidGrab - Free Media Downloader</title>

      <!-- GOOGLE ADSENSE SCRIPT -->
      <script async
        src="https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-6600474514823885"
        crossorigin="anonymous"></script>

      <style>
        :root {
          --bg-black: #050507;
          --bg-elevated: #0b0c10;
          --card: #101218;
          --input-bg: #07080b;
          --text: #f8fafc;
          --muted: #94a3b8;
          --border: #222632;
          --border-focus: #6366f1;
          --primary: #4f46e5;
          --primary-hover: #4338ca;
          --success: #16a34a;
          --success-hover: #15803d;
          --danger: #fca5a5;
          --danger-bg: rgba(220, 38, 38, 0.14);
          --danger-border: rgba(248, 113, 113, 0.35);
        }

        * {
          box-sizing: border-box;
        }

        body {
          font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Arial, sans-serif;
          color: var(--text);
          margin: 0;
          padding: 24px 16px 40px;
          min-height: 100vh;
          background: radial-gradient(circle at top, #141726 0%, var(--bg-black) 55%);
        }

        .page-wrap {
          max-width: 760px;
          margin: 0 auto;
        }

        .container {
          background: var(--card);
          padding: 36px 32px;
          border-radius: 16px;
          border: 1px solid var(--border);
          box-shadow: 0 20px 45px rgba(0, 0, 0, 0.65);
          max-width: 480px;
          margin: 0 auto;
          text-align: center;
        }

        .pill {
          display: inline-block;
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.04em;
          text-transform: uppercase;
          color: #a5b4fc;
          background: rgba(79, 70, 229, 0.16);
          border: 1px solid rgba(129, 140, 248, 0.3);
          padding: 5px 12px;
          border-radius: 999px;
          margin-bottom: 12px;
        }

        h1 {
          color: var(--text);
          font-size: 30px;
          line-height: 1.2;
          margin: 0 0 8px;
          letter-spacing: -0.02em;
        }

        .subtitle {
          color: var(--muted);
          font-size: 14px;
          line-height: 1.5;
          margin: 0 0 24px;
        }

        .input-row {
          display: flex;
          gap: 8px;
          margin-bottom: 12px;
        }

        input[type="text"] {
          flex: 1;
          min-width: 0;
          padding: 12px 14px;
          border: 1px solid var(--border);
          border-radius: 10px;
          font-size: 14px;
          color: var(--text);
          background: var(--input-bg);
          transition: border-color 0.15s, box-shadow 0.15s, background 0.15s;
        }

        input[type="text"]::placeholder {
          color: #64748b;
        }

        input[type="text"]:focus {
          outline: none;
          background: #0a0c12;
          border-color: var(--border-focus);
          box-shadow: 0 0 0 3px rgba(99, 102, 241, 0.22);
        }

        .paste-btn {
          padding: 0 14px;
          border-radius: 10px;
          border: 1px solid var(--border);
          background: #171a24;
          color: #e2e8f0;
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          white-space: nowrap;
          transition: background 0.15s, border-color 0.15s;
        }

        .paste-btn:hover {
          background: #222634;
          border-color: #383e52;
        }

        .grab-btn {
          width: 100%;
          padding: 13px 18px;
          background: var(--primary);
          color: #ffffff;
          border: none;
          border-radius: 10px;
          font-size: 15px;
          font-weight: 700;
          cursor: pointer;
          transition: background 0.15s, transform 0.1s, opacity 0.15s;
          box-shadow: 0 8px 20px rgba(79, 70, 229, 0.35);
        }

        .grab-btn:hover:not(:disabled) {
          background: var(--primary-hover);
        }

        .grab-btn:active:not(:disabled) {
          transform: translateY(1px);
        }

        .grab-btn:disabled {
          opacity: 0.65;
          cursor: not-allowed;
        }

        #result {
          margin-top: 20px;
          font-size: 14px;
          line-height: 1.5;
          word-break: break-word;
        }

        .loading {
          display: inline-flex;
          align-items: center;
          gap: 8px;
          color: var(--muted);
          font-weight: 500;
        }

        .spinner {
          width: 16px;
          height: 16px;
          border: 2px solid #282d3d;
          border-top-color: #818cf8;
          border-radius: 50%;
          animation: spin 0.75s linear infinite;
        }

        @keyframes spin {
          to { transform: rotate(360deg); }
        }

        .download-btn {
          display: inline-block;
          padding: 11px 22px;
          background: var(--success);
          color: #ffffff !important;
          text-decoration: none;
          border-radius: 10px;
          font-weight: 700;
          font-size: 14px;
          box-shadow: 0 6px 16px rgba(22, 163, 74, 0.3);
          transition: background 0.15s, transform 0.1s;
        }

        .download-btn:hover {
          background: var(--success-hover);
          transform: translateY(-1px);
        }

        .error-box {
          color: var(--danger);
          background: var(--danger-bg);
          border: 1px solid var(--danger-border);
          padding: 10px 14px;
          border-radius: 10px;
          font-weight: 600;
          display: inline-block;
        }

        .helper-note {
          margin-top: 18px;
          padding-top: 16px;
          border-top: 1px solid var(--border);
          font-size: 12px;
          color: var(--muted);
        }

        /* ADSENSE AD CONTAINERS */

        .ad-container {
          width: 100%;
          max-width: 728px;
          margin: 18px auto 24px;
          min-height: 90px;
        }

        .adsbygoogle {
          display: block;
          width: 100%;
        }

        .footer {
          text-align: center;
          margin-top: 28px;
          font-size: 12px;
          color: var(--muted);
        }

        @media (max-width: 480px) {
          body {
            padding: 16px 10px 32px;
          }

          .container {
            padding: 24px 18px;
            border-radius: 14px;
          }

          h1 {
            font-size: 26px;
          }

          .input-row {
            flex-direction: column;
          }

          .paste-btn {
            padding: 9px 12px;
          }
        }
      </style>
    </head>

    <body>
      <div class="page-wrap">

        <!-- AD UNIT 1: TOP BANNER -->
        <div class="ad-container">
          <ins class="adsbygoogle"
               style="display:block"
               data-ad-client="ca-pub-6600474514823885"
               data-ad-slot="2855697695"
               data-ad-format="auto"
               data-full-width-responsive="true"></ins>
        </div>

        <script>
          (adsbygoogle = window.adsbygoogle || []).push({});
        </script>

        <!-- MAIN DOWNLOADER -->
        <main class="container">
          <div class="pill">Free Media Tool</div>
          <h1>VidGrab</h1>
          <p class="subtitle">Download video and media instantly</p>

          <div class="input-row">
            <input
              type="text"
              id="urlInput"
              placeholder="Paste video link here..."
              autocomplete="off"
            >
            <button type="button" class="paste-btn" onclick="pasteLink()">Paste</button>
          </div>

          <button type="button" class="grab-btn" id="grabBtn" onclick="startDownload()">
            Grab Link
          </button>

          <div id="result" aria-live="polite"></div>

          <div class="helper-note">
            Only download media you have permission to save.
          </div>
        </main>

        <!-- AD UNIT 2: MAIN AD -->
        <div class="ad-container">
          <ins class="adsbygoogle"
               style="display:block"
               data-ad-client="ca-pub-6600474514823885"
               data-ad-slot="6589773621"
               data-ad-format="auto"
               data-full-width-responsive="true"></ins>
        </div>

        <script>
          (adsbygoogle = window.adsbygoogle || []).push({});
        </script>

        <footer class="footer">
          VidGrab &middot; Fast &amp; Simple Media Link Extractor
        </footer>

      </div>

      <!-- DOWNLOADER JAVASCRIPT -->
      <script>
        async function pasteLink() {
          const input = document.getElementById("urlInput");
          try {
            const text = await navigator.clipboard.readText();
            if (text) {
              input.value = text.trim();
              input.focus();
            }
          } catch {
            input.focus();
          }
        }

        async function startDownload() {
          const url = document.getElementById("urlInput").value.trim();
          const resultDiv = document.getElementById("result");
          const grabBtn = document.getElementById("grabBtn");

          if (!url) {
            resultDiv.innerHTML = '<div class="error-box">Please paste a link first!</div>';
            document.getElementById("urlInput").focus();
            return;
          }

          grabBtn.disabled = true;
          resultDiv.innerHTML = '<div class="loading"><span class="spinner"></span>Processing link...</div>';

          try {
            const res = await fetch("/api/download", {
              method: "POST",
              headers: {
                "Content-Type": "application/json"
              },
              body: JSON.stringify({ url })
            });

            const data = await res.json();

            if (res.ok && data.downloadUrl) {
              const link = document.createElement("a");
              link.href = data.downloadUrl;
              link.target = "_blank";
              link.rel = "noopener noreferrer";
              link.className = "download-btn";
              link.textContent = "Download File Now";

              resultDiv.replaceChildren(link);
            } else {
              const box = document.createElement("div");
              box.className = "error-box";
              box.textContent = "Error: " + (data.error || "Failed to process.");
              resultDiv.replaceChildren(box);
            }
          } catch (err) {
            const box = document.createElement("div");
            box.className = "error-box";
            box.textContent = "Error connecting to server.";
            resultDiv.replaceChildren(box);
          } finally {
            grabBtn.disabled = false;
          }
        }

        document.getElementById("urlInput").addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            startDownload();
          }
        });
      </script>

    </body>
    </html>
  `);
});

// ==========================================
// HEALTH CHECK
// ==========================================

app.get("/api/health", (req, res) => {
  res.json({ status: "OK" });
});

// ==========================================
// URL VALIDATION
// ==========================================

function validateUrl(value) {
  try {
    const parsed = new URL(value);

    if (!["http:", "https:"].includes(parsed.protocol)) {
      return false;
    }

    const host = parsed.hostname.toLowerCase();

    if (
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host.startsWith("10.") ||
      host.startsWith("192.168.")
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function pickBestUrl(info) {
  if (info && info.url) {
    return info.url;
  }

  const formats = Array.isArray(info && info.formats)
    ? info.formats.filter((f) => f && f.url)
    : [];

  if (!formats.length) {
    return null;
  }

  const progressiveMp4 = formats.find(
    (f) =>
      f.ext === "mp4" &&
      f.vcodec &&
      f.vcodec !== "none" &&
      f.acodec &&
      f.acodec !== "none"
  );

  if (progressiveMp4) {
    return progressiveMp4.url;
  }

  return formats[formats.length - 1].url;
}

// ==========================================
// VIDEO INFORMATION / DOWNLOAD ENDPOINT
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
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      extractorArgs: "youtube:player_client=android,web"
    });

    const videoUrl = pickBestUrl(output);

    if (!videoUrl) {
      return res.status(500).json({
        error: "Could not extract direct stream URL."
      });
    }

    res.json({
      downloadUrl: videoUrl
    });
  } catch (error) {
    console.error("Downloader error:", error.message);

    res.status(500).json({
      error: "Could not process this link. Try another video or platform."
    });
  }
});

// ==========================================
// START SERVER
// ==========================================

app.listen(PORT, "0.0.0.0", () => {
  console.log(`VidGrab running on port ${PORT}`);
});
