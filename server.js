'use strict';

const express = require('express');
const youtubedl = require('youtube-dl-exec');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

let ffmpegPath = null;

try {
  ffmpegPath = require('ffmpeg-static');
} catch (error) {
  console.warn(
    'FFmpeg binary was not found. Separate audio/video formats may not merge.'
  );
}

const app = express();

const PORT = Number(process.env.PORT) || 3000;
const MAX_FILE_SIZE = 500 * 1024 * 1024;
const MAX_ACTIVE_DOWNLOADS = 2;
const JOB_TTL_MS = 30 * 60 * 1000;
const DOWNLOAD_DIR = path.join(os.tmpdir(), 'vidgrab-downloads');

// ==========================================
// EXECUTABLE CHECKS
// ==========================================

const APP_VERSION = '4.1.1';
const ANALYSIS_TIMEOUT_MS = 90000;
const YTDLP_PATH = youtubedl.constants.YOUTUBE_DL_PATH;

function probeExecutable(executable, args = ['--version']) {
  const result = spawnSync(executable, args, {
    encoding: 'utf8',
    timeout: 10000,
    maxBuffer: 1024 * 1024,
    windowsHide: true
  });

  const available = !result.error && result.status === 0;
  const output = String(result.stdout || result.stderr || '').trim();

  return {
    path: executable,
    available,
    version: available ? output.split(/\r?\n/)[0] : null,
    error: available
      ? null
      : String(
          (result.error && result.error.message) ||
          output ||
          'Executable failed with exit code ' + result.status
        ).slice(0, 1200)
  };
}

function findExecutable(candidates, args = ['--version']) {
  let last = {
    path: null,
    available: false,
    version: null,
    error: 'Not installed'
  };

  const directories = String(process.env.PATH || '')
    .split(path.delimiter);

  for (const candidate of candidates.filter(Boolean)) {
    const paths =
      path.isAbsolute(candidate) || candidate.includes(path.sep)
        ? [path.resolve(candidate)]
        : directories
            .filter(Boolean)
            .map(directory => path.join(directory, candidate));

    for (const executable of paths) {
      if (!fs.existsSync(executable)) {
        continue;
      }

      last = probeExecutable(executable, args);

      if (last.available) {
        return last;
      }
    }
  }

  return last;
}

function versionAtLeast(version, major, minor = 0) {
  const match = String(version || '').match(
    /(\d+)\.(\d+)\.(\d+)/
  );

  return Boolean(
    match &&
    (
      Number(match[1]) > major ||
      (
        Number(match[1]) === major &&
        Number(match[2]) >= minor
      )
    )
  );
}

const YTDLP_TOOL = probeExecutable(
  YTDLP_PATH,
  ['--ignore-config', '--version']
);

const PYTHON_TOOL = findExecutable(['python3']);

const DENO_TOOL = findExecutable([
  process.env.DENO_BIN,
  path.join(__dirname, 'node_modules', '.bin', 'deno'),
  'deno'
]);

const NODE_TOOL = probeExecutable(process.execPath);

const FFMPEG_TOOL = findExecutable(
  [ffmpegPath, 'ffmpeg'],
  ['-version']
);

ffmpegPath = FFMPEG_TOOL.available
  ? FFMPEG_TOOL.path
  : null;

const DENO_AVAILABLE = DENO_TOOL.available;
const DENO_VERSION = DENO_TOOL.version;

const JS_RUNTIME =
  DENO_AVAILABLE && versionAtLeast(DENO_VERSION, 2, 3)
    ? {
        name: 'deno',
        flag: 'deno:' + DENO_TOOL.path,
        remoteComponents: 'ejs:npm'
      }
    : NODE_TOOL.available &&
      versionAtLeast(NODE_TOOL.version, 22)
      ? {
          name: 'node',
          flag: 'node:' + process.execPath,
          remoteComponents: 'ejs:github'
        }
      : null;

function toolHealth() {
  return {
    appVersion: APP_VERSION,
    nodeVersion: process.version,
    ytdlpAvailable: YTDLP_TOOL.available,
    ytdlpVersion: YTDLP_TOOL.version,
    pythonAvailable: PYTHON_TOOL.available,
    pythonVersion: PYTHON_TOOL.version,
    denoAvailable: DENO_AVAILABLE,
    denoVersion: DENO_VERSION,
    javascriptRuntime: JS_RUNTIME
      ? JS_RUNTIME.name
      : null,
    ffmpegAvailable: FFMPEG_TOOL.available,
    ffmpegVersion: FFMPEG_TOOL.version,
    downloaderReady: Boolean(
      YTDLP_TOOL.available &&
      JS_RUNTIME &&
      FFMPEG_TOOL.available
    )
  };
}

if (
  require.main === module &&
  process.argv.includes('--check-tools')
) {
  console.log(JSON.stringify(toolHealth(), null, 2));

  for (const [name, tool] of Object.entries({
    'yt-dlp': YTDLP_TOOL,
    python3: PYTHON_TOOL,
    deno: DENO_TOOL,
    ffmpeg: FFMPEG_TOOL
  })) {
    if (!tool.available) {
      console.error(name + ': ' + tool.error);
    }
  }

  if (!JS_RUNTIME) {
    console.error(
      'A supported Deno or Node JavaScript runtime is required.'
    );
  }

  process.exit(toolHealth().downloaderReady ? 0 : 1);
}

fs.mkdirSync(DOWNLOAD_DIR, { recursive: true });

// ==========================================
// EXPRESS CONFIGURATION
// ==========================================

app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(express.json({ limit: '10kb' }));

app.use(
  express.static(path.join(__dirname, 'public'), {
    maxAge: '1d',
    etag: true
  })
);

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');

  res.setHeader(
    'Referrer-Policy',
    'strict-origin-when-cross-origin'
  );

  res.setHeader('X-Frame-Options', 'SAMEORIGIN');

  res.setHeader(
    'Permissions-Policy',
    'camera=(), microphone=(), geolocation=()'
  );

  next();
});

// ==========================================
// GOOGLE ADSENSE
// ==========================================

const ADSENSE_CLIENT = 'ca-pub-6600474514823885';
const TOP_AD_SLOT = '2855697695';
const MAIN_AD_SLOT = '6589773621';

app.get('/ads.txt', (req, res) => {
  res.type('text/plain').send(
    'google.com, pub-6600474514823885, DIRECT, f08c47fec0942fa0'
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
    <div class="ad-container" aria-label="Advertisement">
      <ins class="adsbygoogle"
        style="display:block"
        data-ad-client="${ADSENSE_CLIENT}"
        data-ad-slot="${slot}"
        data-ad-format="auto"
        data-full-width-responsive="true"></ins>
    </div>

    <script>
      try {
        (window.adsbygoogle = window.adsbygoogle || []).push({});
      } catch (e) {}
    </script>
  `;
}

// ==========================================
// SUPPORTED PLATFORMS
// ==========================================

const platforms = [
  {
    name: 'YouTube',
    key: 'youtube',
    logo: 'https://cdn.simpleicons.org/youtube/FF0033',
    description: 'Videos and Shorts'
  },
  {
    name: 'Instagram',
    key: 'instagram',
    logo: 'https://cdn.simpleicons.org/instagram/E4405F',
    description: 'Reels and public videos'
  },
  {
    name: 'TikTok',
    key: 'tiktok',
    logo: 'https://cdn.simpleicons.org/tiktok/FFFFFF',
    description: 'Public TikTok videos'
  },
  {
    name: 'Facebook',
    key: 'facebook',
    logo: 'https://cdn.simpleicons.org/facebook/1877F2',
    description: 'Public videos and reels'
  },
  {
    name: 'X',
    key: 'x',
    logo: 'https://cdn.simpleicons.org/x/FFFFFF',
    description: 'Public videos and posts'
  },
  {
    name: 'Vimeo',
    key: 'vimeo',
    logo: 'https://cdn.simpleicons.org/vimeo/1AB7EA',
    description: 'Public videos'
  },
  {
    name: 'Dailymotion',
    key: 'dailymotion',
    logo: 'https://cdn.simpleicons.org/dailymotion/FFFFFF',
    description: 'Public videos'
  },
  {
    name: 'Reddit',
    key: 'reddit',
    logo: 'https://cdn.simpleicons.org/reddit/FF4500',
    description: 'Public videos'
  },
  {
    name: 'Twitch',
    key: 'twitch',
    logo: 'https://cdn.simpleicons.org/twitch/9146FF',
    description: 'Public clips'
  },
  {
    name: 'Pinterest',
    key: 'pinterest',
    logo: 'https://cdn.simpleicons.org/pinterest/BD081C',
    description: 'Public video pins'
  },
  {
    name: 'SoundCloud',
    key: 'soundcloud',
    logo: 'https://cdn.simpleicons.org/soundcloud/FF5500',
    description: 'Public audio tracks'
  },
  {
    name: 'Other websites',
    key: 'other',
    logo: '',
    description: 'Other supported public links'
  }
];

const allowedDomains = [
  'youtube.com',
  'youtu.be',
  'youtube-nocookie.com',
  'instagram.com',
  'facebook.com',
  'fb.watch',
  'tiktok.com',
  'vm.tiktok.com',
  'x.com',
  'twitter.com',
  'vimeo.com',
  'dailymotion.com',
  'reddit.com',
  'redd.it',
  'twitch.tv',
  'pinterest.com',
  'pin.it',
  'soundcloud.com'
];

// ==========================================
// URL VALIDATION
// ==========================================

function validateUrl(value) {
  if (
    typeof value !== 'string' ||
    value.length > 2048
  ) {
    return false;
  }

  try {
    const parsed = new URL(value);

    if (
      !['http:', 'https:'].includes(parsed.protocol)
    ) {
      return false;
    }

    if (parsed.username || parsed.password) {
      return false;
    }

    const hostname = parsed.hostname
      .toLowerCase()
      .replace(/\.$/, '');

    if (
      !hostname ||
      hostname === 'localhost' ||
      hostname.endsWith('.localhost')
    ) {
      return false;
    }

    if (
      hostname === '127.0.0.1' ||
      hostname === '::1' ||
      hostname.startsWith('10.') ||
      hostname.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
    ) {
      return false;
    }

    return allowedDomains.some(domain =>
      hostname === domain ||
      hostname.endsWith('.' + domain)
    );
  } catch {
    return false;
  }
}

function isYouTubeUrl(value) {
  try {
    const host = new URL(value).hostname
      .toLowerCase()
      .replace(/^www\./, '');

    return (
      host === 'youtube.com' ||
      host.endsWith('.youtube.com') ||
      host === 'youtu.be'
    );
  } catch {
    return false;
  }
}

// ==========================================
// API RATE LIMITER
// ==========================================

const rateBuckets = new Map();

function apiRateLimit(req, res, next) {
  const now = Date.now();

  const key =
    req.ip ||
    req.socket.remoteAddress ||
    'unknown';

  const bucket = rateBuckets.get(key) || {
    count: 0,
    resetAt: now + 15 * 60 * 1000
  };

  if (now > bucket.resetAt) {
    bucket.count = 0;
    bucket.resetAt = now + 15 * 60 * 1000;
  }

  bucket.count += 1;
  rateBuckets.set(key, bucket);

  if (bucket.count > 30) {
    return res.status(429).json({
      error: 'Too many requests. Please try again in a few minutes.'
    });
  }

  next();
}

// ==========================================
// YT-DLP OPTIONS
// ==========================================

function formatOptions() {
  const options = {
    ignoreConfig: true,
    noPlaylist: true,
    noProgress: true,
    socketTimeout: 30,
    retries: 2
  };

  if (JS_RUNTIME) {
    options.jsRuntimes = JS_RUNTIME.flag;

    options.remoteComponents =
      JS_RUNTIME.remoteComponents;
  }

  if (ffmpegPath) {
    options.ffmpegLocation = ffmpegPath;
  }

  // Keep yt-dlp's maintained default client selection.
  // Do not suppress warnings.
  return options;
}

function extractorOptions() {
  return {
    ...formatOptions(),
    dumpSingleJson: true,
    skipDownload: true
  };
}

function applicationError(code, message) {
  return Object.assign(
    new Error(message),
    { code }
  );
}

function redactDiagnostics(value) {
  return String(value || '')
    .replace(/\x1b\[[0-9;]*m/g, '')
    .replace(/https?:\/\/[^\s"'<>]+/gi, '[url]')
    .slice(-6000);
}

async function executeDownloader(
  url,
  flags,
  timeout,
  stage
) {
  if (!YTDLP_TOOL.available) {
    throw applicationError(
      'YT_DLP_UNAVAILABLE',
      YTDLP_TOOL.error
    );
  }

  if (isYouTubeUrl(url) && !JS_RUNTIME) {
    throw applicationError(
      'JS_RUNTIME_UNAVAILABLE',
      'No supported JavaScript runtime was found.'
    );
  }

  const startedAt = Date.now();

  try {
    // .exec preserves spawn failures that the wrapper's
    // convenience JSON helper can obscure.
    const result = await youtubedl.exec(
      url,
      flags,
      {
        timeout,
        killSignal: 'SIGKILL',
        windowsHide: true
      }
    );

    const stderr = String(
      result.stderr || ''
    ).trim();

    if (stderr) {
      console.warn(
        'Downloader diagnostics:',
        JSON.stringify({
          stage,
          stderr: redactDiagnostics(stderr)
        })
      );
    }

    return result;
  } catch (error) {
    error.stage = stage;
    error.elapsedMs = Date.now() - startedAt;

    if (
      error.code === 'ETIMEDOUT' ||
      (
        error.elapsedMs >= timeout - 1000 &&
        (
          error.killed ||
          error.signalCode ||
          error.signal
        )
      )
    ) {
      error.timedOut = true;
    }

    throw error;
  }
}

async function readMediaInfo(url) {
  const result = await executeDownloader(
    url,
    extractorOptions(),
    ANALYSIS_TIMEOUT_MS,
    'analyze'
  );

  try {
    const info = JSON.parse(
      String(result.stdout || '')
    );

    if (
      !info ||
      typeof info !== 'object' ||
      Array.isArray(info)
    ) {
      throw new Error(
        'Expected a media information object.'
      );
    }

    return {
      info,
      stderr: String(result.stderr || '')
    };
  } catch (cause) {
    const error = applicationError(
      'INVALID_EXTRACTOR_OUTPUT',
      'The downloader returned invalid JSON.'
    );

    error.stderr = String(result.stderr || '');
    error.cause = cause;

    throw error;
  }
}

// ==========================================
// MEDIA INFORMATION EXTRACTION
// ==========================================

async function extractMediaInfo(url) {
  const { info, stderr } = await readMediaInfo(url);

  const formats = getAvailableFormats(
    info,
    'default'
  );

  if (!formats.length) {
    const error = applicationError(
      'NO_DOWNLOADABLE_FORMATS',
      'The source did not return downloadable formats.'
    );

    error.stderr = stderr;

    throw error;
  }

  return {
    info,
    formats,
    extractorClient: 'default'
  };
}

// ==========================================
// FILE SIZE FORMATTER
// ==========================================

function formatSize(bytes) {
  if (
    !Number.isFinite(Number(bytes)) ||
    Number(bytes) <= 0
  ) {
    return 'Size unavailable';
  }

  const value = Number(bytes);

  if (value < 1024 * 1024) {
    return (value / 1024).toFixed(1) + ' KB';
  }

  if (value < 1024 * 1024 * 1024) {
    return (
      value / (1024 * 1024)
    ).toFixed(1) + ' MB';
  }

  return (
    value / (1024 * 1024 * 1024)
  ).toFixed(2) + ' GB';
}

// ==========================================
// VIDEO QUALITY OPTIONS
// ==========================================

function getAvailableFormats(
  info,
  extractorClient = 'default'
) {
  const formats = Array.isArray(info.formats)
    ? info.formats
    : [];

  const audioFormats = formats.filter(format =>
    format.format_id &&
    format.acodec &&
    format.acodec !== 'none' &&
    (
      !format.vcodec ||
      format.vcodec === 'none'
    ) &&
    !format.has_drm
  );

  audioFormats.sort(
    (a, b) =>
      (b.abr || b.tbr || 0) -
      (a.abr || a.tbr || 0)
  );

  const bestAudio = audioFormats[0];

  const videoFormats = formats.filter(format =>
    format.format_id &&
    format.vcodec &&
    format.vcodec !== 'none' &&
    Number(format.height) > 0 &&
    !format.has_drm
  );

  const byHeight = new Map();

  for (const format of videoFormats) {
    const height = Number(format.height);

    if (!byHeight.has(height)) {
      byHeight.set(height, []);
    }

    byHeight.get(height).push(format);
  }

  const results = [];

  for (const [height, choices] of byHeight.entries()) {
    choices.sort((a, b) => {
      const aMp4 = a.ext === 'mp4' ? 1 : 0;
      const bMp4 = b.ext === 'mp4' ? 1 : 0;

      if (aMp4 !== bMp4) {
        return bMp4 - aMp4;
      }

      return (b.tbr || 0) - (a.tbr || 0);
    });

    const selected = choices[0];

    const hasAudio = Boolean(
      selected.acodec &&
      selected.acodec !== 'none'
    );

    const videoBytes =
      selected.filesize ||
      selected.filesize_approx ||
      0;

    const audioBytes =
      hasAudio || !bestAudio
        ? 0
        : (
            bestAudio.filesize ||
            bestAudio.filesize_approx ||
            0
          );

    const totalBytes =
      videoBytes && (hasAudio || audioBytes)
        ? videoBytes + audioBytes
        : videoBytes;

    let label;

    if (height >= 2160) {
      label = '4K (2160p)';
    } else if (height >= 1440) {
      label = '2K (1440p)';
    } else if (height >= 1080) {
      label = 'Full HD (1080p)';
    } else if (height >= 720) {
      label = 'HD (720p)';
    } else {
      label = height + 'p';
    }

    results.push({
      formatId: String(selected.format_id),
      height,
      label,
      size: totalBytes
        ? formatSize(totalBytes)
        : 'Size estimate unavailable',
      hasAudio,
      audioOnly: false,
      extractorClient
    });
  }

  results.sort(
    (a, b) => b.height - a.height
  );

  if (bestAudio) {
    const audioBytes =
      bestAudio.filesize ||
      bestAudio.filesize_approx ||
      0;

    results.push({
      formatId: String(bestAudio.format_id),
      height: 0,
      label: 'Audio only (MP3)',
      size: audioBytes
        ? formatSize(audioBytes)
        : 'Size estimate unavailable',
      hasAudio: true,
      audioOnly: true,
      extractorClient
    });
  }

  return results;
}

// ==========================================
// ERROR HANDLING
// ==========================================

function errorChain(error) {
  const chain = [];
  const seen = new Set();

  while (
    error &&
    !seen.has(error) &&
    chain.length < 5
  ) {
    seen.add(error);
    chain.push(error);
    error = error.cause;
  }

  return chain;
}

function publicError(error) {
  const chain = errorChain(error);

  const detail = chain
    .map(item => {
      if (String(item.stderr || '').trim()) {
        return String(item.stderr);
      }

      // tinyspawn includes the command in this message.
      // A --socket-timeout argument is not proof of a timeout.
      if (
        item.name === 'ChildProcessError' ||
        item.command
      ) {
        return '';
      }

      return String(item.message || '');
    })
    .join('\n')
    .toLowerCase();

  const codes = new Set(
    chain.map(item => item.code)
  );

  const failure = (
    code,
    message,
    status = 502
  ) => ({
    code,
    message,
    status
  });

  if (
    codes.has('YT_DLP_UNAVAILABLE') ||
    codes.has('ENOENT') ||
    codes.has('EACCES') ||
    /no such option|unrecognized (?:argument|option)|unsupported python|python.*(?:not found|not supported)/.test(detail)
  ) {
    return failure(
      'DOWNLOADER_SETUP',
      'The download service is not configured correctly. Please try again after the site owner updates it.',
      503
    );
  }

  if (
    codes.has('JS_RUNTIME_UNAVAILABLE') ||
    /no supported javascript runtime|(?:js|javascript) runtime.*(?:not found|not supported)|challenge solving failed|nsig extraction failed|signature extraction failed|ejs.*(?:missing|not found|not supported)/.test(detail)
  ) {
    return failure(
      'JAVASCRIPT_SUPPORT',
      'The download service could not process this video. Its media extractor may need an update.',
      503
    );
  }

  if (
    chain.some(item =>
      item.timedOut ||
      item.code === 'ETIMEDOUT'
    ) ||
    /timed out|read timeout|connection timeout|timeout (?:expired|exceeded)/.test(detail)
  ) {
    return failure(
      'SOURCE_TIMEOUT',
      'The source took too long to respond. Please try again shortly.',
      504
    );
  }

  if (
    chain.some(item =>
      item.signalCode ||
      item.signal ||
      item.killed
    )
  ) {
    return failure(
      'PROCESS_INTERRUPTED',
      'The server interrupted this request. Please try again shortly.',
      503
    );
  }

  // Check verification before generic sign-in messages.
  if (
    /sign in to confirm|confirm you(?:'|’)?re not a bot|captcha|not a bot|po.?token|proof of origin/.test(detail)
  ) {
    return failure(
      'SOURCE_VERIFICATION',
      'The source is asking this server for verification, so this video cannot be downloaded right now.'
    );
  }

  if (
    /http error 429|429:|too many requests/.test(detail)
  ) {
    return failure(
      'SOURCE_RATE_LIMIT',
      'The source is limiting requests from this server. Please try again later.',
      503
    );
  }

  if (
    /http error 403|403: forbidden|forbidden/.test(detail)
  ) {
    return failure(
      'SOURCE_FORBIDDEN',
      'The source refused this request from the server. Please try another public video.'
    );
  }

  if (
    /private video|private media|login required|log in|sign in|requires authentication|members.only|age.restricted/.test(detail)
  ) {
    return failure(
      'SIGN_IN_REQUIRED',
      'This media requires sign-in or additional access. VidGrab supports publicly accessible media.'
    );
  }

  // A missing quality does not mean the video was removed.
  if (
    codes.has('SELECTED_FORMAT_UNAVAILABLE') ||
    /requested format.*not available|selected format.*no longer available/.test(detail)
  ) {
    return failure(
      'FORMAT_UNAVAILABLE',
      'The selected quality is no longer available. Analyze the link again and choose another quality.'
    );
  }

  if (
    codes.has('NO_DOWNLOADABLE_FORMATS') ||
    /no (?:video )?formats|did not return downloadable formats|only images are available/.test(detail)
  ) {
    return failure(
      'NO_FORMATS',
      'The source did not provide a downloadable format for this link.'
    );
  }

  if (/unsupported url/.test(detail)) {
    return failure(
      'UNSUPPORTED_URL',
      'This link is not supported. Please check the URL and try again.',
      400
    );
  }

  if (
    /video (?:is )?unavailable|video has been removed|video is not available|not available in your country|geo.restrict|does not exist/.test(detail)
  ) {
    return failure(
      'MEDIA_UNAVAILABLE',
      'This video is unavailable from the source or is restricted in the server\'s region.'
    );
  }

  if (
    codes.has('FFMPEG_UNAVAILABLE') ||
    /ffmpeg.*(?:not found|not installed)|ffprobe.*(?:not found|not installed)/.test(detail)
  ) {
    return failure(
      'MEDIA_PROCESSOR_SETUP',
      'The server could not prepare this media file. Please try again after the site owner updates it.',
      503
    );
  }

  if (
    /postprocessing|conversion failed|error while opening encoder/.test(detail)
  ) {
    return failure(
      'MEDIA_PROCESSING',
      'The audio or video could not be processed. Please try another quality.'
    );
  }

  if (
    /over the size limit|max.filesize|larger than max|no space left|enospc/.test(detail)
  ) {
    return failure(
      'FILE_LIMIT',
      'This file exceeds the server\'s download limit. Please choose a smaller quality.'
    );
  }

  if (codes.has('INVALID_EXTRACTOR_OUTPUT')) {
    return failure(
      'EXTRACTOR_RESPONSE',
      'The download service returned an unexpected response. Please try again shortly.'
    );
  }

  if (
    /eai_again|enotfound|econnreset|connection (?:reset|refused)|name or service not known|temporary failure in name resolution|network is unreachable/.test(detail) ||
    [
      'EAI_AGAIN',
      'ENOTFOUND',
      'ECONNRESET',
      'ECONNREFUSED'
    ].some(code => codes.has(code))
  ) {
    return failure(
      'SOURCE_CONNECTION',
      'The server could not connect to the source. Please try again shortly.'
    );
  }

  return failure(
    'EXTRACTION_FAILED',
    'The source could not provide this media right now. Please try another public link.'
  );
}

function logDownloaderError(
  event,
  error,
  requestId
) {
  const failure = publicError(error);

  console.error(
    event + ':',
    JSON.stringify({
      requestId,
      code: failure.code,
      errors: errorChain(error).map(item => ({
        name: item.name,
        code: item.code,
        stage: item.stage,
        exitCode: item.exitCode,
        signal: item.signalCode || item.signal,
        timedOut: Boolean(item.timedOut),
        elapsedMs: item.elapsedMs,
        message: redactDiagnostics(item.message),
        stderr: redactDiagnostics(item.stderr)
      }))
    })
  );
}

function safeErrorMessage(error) {
  return publicError(error).message;
}

// ==========================================
// DOWNLOAD JOB QUEUE
// ==========================================

const jobs = new Map();
const downloadQueue = [];

let activeDownloads = 0;

function removeJobFiles(job) {
  if (!job || !job.filePath) {
    return;
  }

  fs.promises
    .unlink(job.filePath)
    .catch(() => {});

  job.filePath = null;
}

function processQueue() {
  while (
    activeDownloads < MAX_ACTIVE_DOWNLOADS &&
    downloadQueue.length > 0
  ) {
    const job = downloadQueue.shift();

    if (!job || job.status !== 'queued') {
      continue;
    }

    activeDownloads += 1;
    job.status = 'processing';
    job.message = 'Preparing your file';

    runDownloadJob(job)
      .catch(error => {
        logDownloaderError(
          'Download job failed',
          error,
          job.id
        );

        job.status = 'error';
        job.errorCode = publicError(error).code;

        job.error =
          safeErrorMessage(error) +
          ' Reference: ' +
          job.errorCode +
          '.';
      })
      .finally(() => {
        activeDownloads = Math.max(
          0,
          activeDownloads - 1
        );

        processQueue();
      });
  }
}

// ==========================================
// DOWNLOAD USING SELECTED EXTRACTOR
// ==========================================

async function downloadUsingClient(
  job,
  extractorClient
) {
  const { info } = await readMediaInfo(job.url);

  const formats = Array.isArray(info.formats)
    ? info.formats
    : [];

  let selected = formats.find(format =>
    String(format.format_id) ===
    String(job.formatId)
  );

  if (!selected || selected.has_drm) {
    throw applicationError(
      'SELECTED_FORMAT_UNAVAILABLE',
      'The selected format is no longer available for this source.'
    );
  }

  const audioOnly =
    selected.acodec !== 'none' &&
    (
      !selected.vcodec ||
      selected.vcodec === 'none'
    );

  const videoHasAudio = Boolean(
    selected.acodec &&
    selected.acodec !== 'none'
  );

  const formatSelector =
    audioOnly || videoHasAudio
      ? String(selected.format_id)
      : String(selected.format_id) +
        '+bestaudio/best';

  const outputTemplate = path.join(
    DOWNLOAD_DIR,
    job.id + '.%(ext)s'
  );

  const flags = {
    ...formatOptions(extractorClient),
    noPart: true,
    restrictFilenames: true,
    noOverwrites: true,
    format: formatSelector,
    output: outputTemplate,
    maxFilesize: MAX_FILE_SIZE,
    socketTimeout: 30,
    retries: 2
  };

  if (ffmpegPath) {
    flags.ffmpegLocation = ffmpegPath;
  }

  if (!audioOnly) {
    flags.mergeOutputFormat = 'mp4';
  }

  if (
    (audioOnly || !videoHasAudio) &&
    !ffmpegPath
  ) {
    throw applicationError(
      'FFMPEG_UNAVAILABLE',
      'FFmpeg is not available.'
    );
  }

  if (audioOnly) {
    flags.extractAudio = true;
    flags.audioFormat = 'mp3';
  }

  // Read the final path after merging or conversion.
  flags.print = 'after_move:filepath';
  flags.noSimulate = true;
  flags.quiet = true;

  const result = await executeDownloader(
    job.url,
    flags,
    10 * 60 * 1000,
    'download'
  );

  const outputPath = String(
    result.stdout || ''
  )
    .trim()
    .split(/\r?\n/)
    .pop();

  const filePath = outputPath
    ? path.resolve(outputPath)
    : null;

  if (
    !filePath ||
    path.dirname(filePath) !== DOWNLOAD_DIR ||
    !path.basename(filePath).startsWith(job.id + '.')
  ) {
    throw new Error(
      'Processed media file was not created.'
    );
  }

  return {
    selected,
    audioOnly,
    filePath
  };
}

// ==========================================
// RUN DOWNLOAD JOB
// ==========================================

async function runDownloadJob(job) {
  job.message = 'Checking the selected format';

  const prepared = await downloadUsingClient(
    job,
    'default'
  );

  const filePath = prepared.filePath;
  const filename = path.basename(filePath);
  const stat = await fs.promises.stat(filePath);

  if (!stat.isFile() || stat.size <= 0) {
    throw new Error(
      'The processed file is empty.'
    );
  }

  if (stat.size > MAX_FILE_SIZE) {
    await fs.promises
      .unlink(filePath)
      .catch(() => {});

    throw new Error(
      'File is over the size limit.'
    );
  }

  job.filePath = filePath;
  job.fileSize = stat.size;

  job.fileName =
    'VidGrab-' +
    (
      prepared.audioOnly
        ? 'Audio'
        : String(
            prepared.selected.height ||
            job.height ||
            'Video'
          ) + 'p'
    ) +
    (
      prepared.audioOnly
        ? '.mp3'
        : path.extname(filename).toLowerCase()
    );

  job.status = 'ready';
  job.message = 'Your file is ready';
}

// ==========================================
// AUTOMATIC CLEANUP
// ==========================================

const cleanupTimer = setInterval(() => {
  const cutoff = Date.now() - JOB_TTL_MS;

  for (const [id, job] of jobs.entries()) {
    if (job.createdAt < cutoff) {
      removeJobFiles(job);
      jobs.delete(id);
    }
  }

  for (const [ip, bucket] of rateBuckets.entries()) {
    if (
      bucket.resetAt <
      Date.now() - 60 * 60 * 1000
    ) {
      rateBuckets.delete(ip);
    }
  }
}, 5 * 60 * 1000);

if (typeof cleanupTimer.unref === 'function') {
  cleanupTimer.unref();
}

// ==========================================
// SHARED WEBSITE STYLES
// ==========================================

function baseStyles() {
  return `
    :root {
      color-scheme: dark;
      --bg: #070b16;
      --panel: rgba(13, 19, 36, .84);
      --panel-strong: rgba(13, 19, 36, .94);
      --line: rgba(151, 164, 255, .20);
      --muted: #a8b1c8;
      --purple: #8165ff;
      --cyan: #42d7f4;
      --pink: #da78ff;
    }

    * {
      box-sizing: border-box;
    }

    html {
      min-height: 100%;
      scroll-behavior: smooth;
    }

    body {
      margin: 0;
      min-height: 100vh;
      padding: 22px 18px 42px;
      color: #f7f8ff;
      font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, sans-serif;
      background: #070b16;
      overflow-x: hidden;
      isolation: isolate;
    }

    body::before,
    body::after {
      content: "";
      position: fixed;
      inset: -25%;
      z-index: -2;
      pointer-events: none;
      will-change: transform;
    }

    body::before {
      background:
        radial-gradient(ellipse at 18% 25%, rgba(114, 57, 255, .28), transparent 30%),
        radial-gradient(ellipse at 80% 23%, rgba(16, 187, 220, .19), transparent 32%),
        radial-gradient(ellipse at 52% 86%, rgba(210, 73, 255, .16), transparent 28%),
        linear-gradient(135deg, #080b19, #0a1124 52%, #07101b);
      animation: auroraDrift 24s ease-in-out infinite alternate;
    }

    body::after {
      inset: -35%;
      z-index: -1;
      background:
        conic-gradient(from 130deg at 50% 50%, transparent 0deg, rgba(91, 80, 255, .09) 55deg, transparent 112deg, rgba(0, 211, 232, .08) 180deg, transparent 245deg, rgba(210, 84, 255, .08) 305deg, transparent 360deg);
      filter: blur(58px);
      animation: auroraRotate 42s linear infinite;
    }

    @keyframes auroraDrift {
      0% {
        transform: translate3d(-2%, -1%, 0) scale(1);
      }

      50% {
        transform: translate3d(2%, 2%, 0) scale(1.06);
      }

      100% {
        transform: translate3d(-1%, 3%, 0) scale(1.02);
      }
    }

    @keyframes auroraRotate {
      to {
        transform: rotate(360deg);
      }
    }

    @keyframes pageEnter {
      from {
        opacity: 0;
        transform: translate3d(0, 72px, 0) scale(.985);
        filter: blur(15px);
      }

      to {
        opacity: 1;
        transform: translate3d(0, 0, 0) scale(1);
        filter: blur(0);
      }
    }

    @keyframes fadeUp {
      from {
        opacity: 0;
        transform: translateY(18px);
      }

      to {
        opacity: 1;
        transform: translateY(0);
      }
    }

    @keyframes gradientFlow {
      to {
        background-position: 200% center;
      }
    }

    @keyframes glowPulse {
      0%, 100% {
        box-shadow: 0 0 0 rgba(112, 91, 255, 0);
      }

      50% {
        box-shadow: 0 0 28px rgba(112, 91, 255, .18);
      }
    }

    @keyframes floatOrb {
      0%, 100% {
        transform: translateY(0) rotate(0deg);
      }

      50% {
        transform: translateY(-12px) rotate(5deg);
      }
    }

    @keyframes shimmer {
      from {
        background-position: -180% 0;
      }

      to {
        background-position: 180% 0;
      }
    }

    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }

    @keyframes scan {
      0% {
        transform: translateX(-120%);
      }

      100% {
        transform: translateX(120%);
      }
    }

    #snowCanvas {
      position: fixed;
      inset: 0;
      z-index: 1;
      width: 100%;
      height: 100%;
      pointer-events: none;
      opacity: .78;
    }

    .page-wrap {
      position: relative;
      z-index: 2;
      width: min(1060px, 100%);
      margin: 0 auto;
      animation: pageEnter .72s cubic-bezier(.2,.75,.25,1) both;
      transition: opacity .34s ease, transform .34s ease, filter .34s ease;
    }

    body.is-transitioning .page-wrap {
      opacity: .20;
      transform: translate3d(0, -18px, 0) scale(.975);
      filter: blur(12px);
    }

    #pageTransition {
      position: fixed;
      inset: 0;
      z-index: 100;
      overflow: hidden;
      visibility: hidden;
      pointer-events: none;
      perspective: 1100px;
    }

    #pageTransition.active {
      visibility: visible;
    }

    .transition-sheet {
      position: absolute;
      inset: 0;
      display: flex;
      flex-direction: column;
      padding: clamp(20px, 5vw, 56px);
      overflow: hidden;
      color: #f7f8ff;
      background:
        radial-gradient(ellipse at 18% 18%, rgba(114,57,255,.25), transparent 35%),
        radial-gradient(ellipse at 82% 28%, rgba(16,187,220,.18), transparent 35%),
        linear-gradient(145deg, #080d1b, #10152b 58%, #080d19);
      border-top: 1px solid rgba(177,166,255,.42);
      box-shadow: 0 -22px 85px rgba(0,0,0,.48), 0 -4px 26px rgba(120,99,255,.20);
      transform: translate3d(0, 105%, 0) scale(.985);
      transform-origin: center bottom;
      filter: blur(18px);
      opacity: .94;
      will-change: transform, filter;
    }

    #pageTransition.active .transition-sheet {
      transform: translate3d(0, 0, 0) scale(1);
      filter: blur(0);
      opacity: 1;
      transition: transform .58s cubic-bezier(.19, .82, .24, 1), filter .58s ease, opacity .35s ease;
    }

    .transition-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      width: min(1060px, 100%);
      margin: 0 auto;
    }

    .transition-status {
      color: #aeb9d4;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1.2px;
    }

    .transition-center {
      width: min(620px, 100%);
      margin: auto;
      padding: 25px 0 9vh;
      text-align: center;
      animation: transitionContent .48s .12s both;
    }

    @keyframes transitionContent {
      from {
        opacity: 0;
        transform: translateY(26px);
        filter: blur(8px);
      }

      to {
        opacity: 1;
        transform: translateY(0);
        filter: blur(0);
      }
    }

    .transition-kicker {
      display: inline-flex;
      margin-bottom: 15px;
      padding: 8px 13px;
      border: 1px solid rgba(145,127,255,.42);
      border-radius: 99px;
      background: rgba(105,88,240,.13);
      color: #d3caff;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: .8px;
    }

    .transition-title {
      margin: 0;
      font-size: clamp(32px, 6vw, 56px);
      line-height: 1.05;
      letter-spacing: -2px;
    }

    .transition-title span {
      background: linear-gradient(90deg,#a89bff,#44d4f3,#e39aff);
      color: transparent;
      -webkit-background-clip: text;
      background-clip: text;
    }

    .transition-description {
      margin: 13px auto 25px;
      color: #9eabc5;
      font-size: 13px;
      line-height: 1.7;
    }

    .transition-preview {
      width: min(470px, 100%);
      margin: 0 auto;
      padding: 18px;
      border: 1px solid rgba(147,136,229,.30);
      border-radius: 19px;
      background: rgba(15,20,38,.72);
      box-shadow: 0 22px 65px rgba(0,0,0,.28);
      backdrop-filter: blur(18px);
    }

    .transition-preview-pill {
      width: 118px;
      height: 13px;
      margin: 0 auto 18px;
      border-radius: 30px;
      background: rgba(142,128,255,.28);
    }

    .transition-preview-line {
      height: 10px;
      margin: 10px auto;
      border-radius: 9px;
      background: linear-gradient(90deg,rgba(134,145,190,.08),rgba(166,173,220,.26),rgba(134,145,190,.08));
      background-size: 200% 100%;
      animation: shimmer 1.6s linear infinite;
    }

    .transition-preview-line.wide {
      width: 88%;
      height: 17px;
    }

    .transition-preview-line.medium {
      width: 66%;
    }

    .transition-preview-line.short {
      width: 42%;
    }

    .transition-preview-input {
      height: 42px;
      margin-top: 20px;
      border: 1px solid rgba(135,145,190,.23);
      border-radius: 10px;
      background: rgba(3,7,16,.50);
    }

    .transition-preview-button {
      height: 40px;
      margin-top: 10px;
      border-radius: 10px;
      background: linear-gradient(100deg,rgba(98,87,245,.70),rgba(66,131,245,.70));
    }

    .transition-platforms {
      display: none;
      grid-template-columns: repeat(4,1fr);
      gap: 8px;
      margin-top: 18px;
    }

    #pageTransition[data-destination="home"] .transition-preview-input,
    #pageTransition[data-destination="home"] .transition-preview-button {
      display: none;
    }

    #pageTransition[data-destination="home"] .transition-platforms {
      display: grid;
    }

    .transition-platform-tile {
      height: 44px;
      border: 1px solid rgba(139,149,210,.16);
      border-radius: 9px;
      background: rgba(255,255,255,.04);
    }

    .topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin: 3px 0 22px;
    }

    .brand {
      display: inline-flex;
      align-items: center;
      gap: 10px;
      color: white;
      font-size: 25px;
      line-height: 1;
      font-weight: 900;
      letter-spacing: -.8px;
      text-decoration: none;
    }

    .brand-mark {
      width: 36px;
      height: 36px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(159, 143, 255, .45);
      border-radius: 12px;
      color: #fff;
      font-size: 18px;
      background: linear-gradient(145deg, rgba(129, 94, 255, .35), rgba(44, 207, 241, .18));
      box-shadow: 0 0 22px rgba(116, 94, 255, .16);
      transform: rotate(-5deg);
    }

    .brand span:last-child {
      background: linear-gradient(90deg, #a99cff, #43d0f1, #d58dff, #a99cff);
      background-size: 240% auto;
      color: transparent;
      -webkit-background-clip: text;
      background-clip: text;
      animation: gradientFlow 7s linear infinite;
    }

    .top-actions {
      display: flex;
      align-items: center;
      gap: 9px;
      flex-wrap: wrap;
      justify-content: flex-end;
    }

    .top-link,
    .settings-summary {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 38px;
      gap: 7px;
      padding: 9px 13px;
      border: 1px solid var(--line);
      border-radius: 999px;
      background: rgba(17, 23, 43, .72);
      color: #dce4fa;
      font-size: 12px;
      font-weight: 700;
      text-decoration: none;
      transition: border-color .2s ease, background .2s ease, transform .2s ease;
      backdrop-filter: blur(14px);
    }

    .top-link:hover,
    .settings-summary:hover {
      border-color: rgba(150, 130, 255, .75);
      background: rgba(42, 39, 83, .76);
      transform: translateY(-2px);
    }

    .settings {
      position: relative;
      z-index: 10;
    }

    .settings summary {
      list-style: none;
      cursor: pointer;
    }

    .settings summary::-webkit-details-marker {
      display: none;
    }

    .settings-panel {
      position: absolute;
      top: calc(100% + 10px);
      right: 0;
      width: min(285px, calc(100vw - 34px));
      padding: 16px;
      border: 1px solid rgba(151, 164, 255, .24);
      border-radius: 16px;
      background: rgba(11, 16, 32, .97);
      box-shadow: 0 20px 60px rgba(0, 0, 0, .42);
      backdrop-filter: blur(18px);
      animation: fadeUp .18s ease both;
    }

    .setting-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 14px;
      margin: 11px 0;
      color: #dbe4fa;
      font-size: 13px;
    }

    .setting-row select {
      max-width: 130px;
      padding: 8px 10px;
      border: 1px solid #353957;
      border-radius: 9px;
      background: #141a2d;
      color: #fff;
      outline: none;
    }

    .setting-row input {
      accent-color: #8b70ff;
      width: 18px;
      height: 18px;
    }

    .settings-help {
      margin: 10px 0 0;
      color: #8995b1;
      font-size: 11px;
      line-height: 1.5;
    }

    .hero {
      max-width: 760px;
      margin: 24px auto 28px;
      text-align: center;
      animation: fadeUp .75s .08s ease both;
    }

    .eyebrow {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      margin-bottom: 15px;
      padding: 8px 13px;
      border: 1px solid rgba(146, 128, 255, .42);
      border-radius: 999px;
      color: #d4caff;
      background: rgba(114, 91, 255, .11);
      font-size: 11px;
      font-weight: 800;
      letter-spacing: 1px;
      animation: glowPulse 5s ease infinite;
    }

    .eyebrow-dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: #64e4f0;
      box-shadow: 0 0 12px #64e4f0;
    }

    h1 {
      margin: 0 0 13px;
      font-size: clamp(36px, 6vw, 59px);
      line-height: 1.04;
      letter-spacing: -2.6px;
      font-weight: 850;
    }

    .gradient {
      background: linear-gradient(90deg, #a89bff, #44d4f3, #e39aff, #a89bff);
      background-size: 260% auto;
      color: transparent;
      -webkit-background-clip: text;
      background-clip: text;
      animation: gradientFlow 7s linear infinite;
    }

    .subtitle {
      color: var(--muted);
      font-size: 15px;
      line-height: 1.75;
      margin: 0 auto;
      max-width: 660px;
    }

    .section-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin: 22px 0 13px;
    }

    .section-heading h2 {
      margin: 0;
      font-size: 16px;
      letter-spacing: -.2px;
    }

    .section-heading span {
      color: #8490ad;
      font-size: 11px;
    }

    .platform-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 13px;
    }

    .platform-card {
      min-height: 153px;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 9px;
      padding: 17px 12px;
      position: relative;
      overflow: hidden;
      border: 1px solid rgba(142, 151, 220, .17);
      border-radius: 18px;
      background: linear-gradient(145deg, rgba(24, 31, 56, .82), rgba(11, 17, 32, .88));
      backdrop-filter: blur(14px);
      text-align: center;
      text-decoration: none;
      transition: transform .28s ease, border-color .28s ease, box-shadow .28s ease;
      animation: fadeUp .6s ease both;
    }

    .platform-card:nth-child(2n) {
      animation-delay: .05s;
    }

    .platform-card:nth-child(3n) {
      animation-delay: .10s;
    }

    .platform-card::before {
      content: "";
      position: absolute;
      inset: 0;
      background: linear-gradient(112deg, transparent 28%, rgba(255,255,255,.09) 48%, transparent 68%);
      transform: translateX(-120%);
      transition: transform .65s ease;
    }

    .platform-card:hover::before {
      transform: translateX(120%);
    }

    .platform-card:hover {
      transform: translateY(-7px) scale(1.018);
      border-color: rgba(147, 128, 255, .75);
      box-shadow: 0 16px 36px rgba(0,0,0,.24), 0 0 25px rgba(120,91,255,.15);
    }

    .logo-wrap {
      width: 55px;
      height: 55px;
      display: grid;
      place-items: center;
      border: 1px solid rgba(255,255,255,.10);
      border-radius: 17px;
      background: rgba(255,255,255,.055);
      transition: transform .3s ease, background .3s ease;
    }

    .platform-card:hover .logo-wrap {
      transform: translateY(-3px) rotate(5deg) scale(1.08);
      background: rgba(128, 105, 255, .15);
    }

    .logo-wrap img {
      width: 31px;
      height: 31px;
      object-fit: contain;
    }

    .platform-name {
      color: #f8f9ff;
      font-size: 14px;
      font-weight: 800;
    }

    .platform-desc {
      color: #91a0bc;
      font-size: 11px;
    }

    .trust-note {
      margin: 20px 0 0;
      text-align: center;
      color: #8693ad;
      font-size: 11px;
      line-height: 1.6;
    }

    .downloader {
      width: min(600px, 100%);
      margin: 22px auto 0;
      padding: clamp(23px, 4vw, 36px);
      position: relative;
      overflow: hidden;
      border: 1px solid rgba(147, 136, 229, .30);
      border-radius: 23px;
      background: linear-gradient(145deg, rgba(15, 20, 38, .92), rgba(12, 18, 34, .86));
      box-shadow: 0 26px 70px rgba(0,0,0,.34), inset 0 1px 0 rgba(255,255,255,.035);
      text-align: center;
      backdrop-filter: blur(22px);
      animation: fadeUp .72s ease both, glowPulse 8s 1s ease infinite;
    }

    .downloader::before {
      content: "";
      position: absolute;
      width: 240px;
      height: 240px;
      border-radius: 50%;
      top: -175px;
      right: -100px;
      background: radial-gradient(circle, rgba(89, 210, 239, .16), transparent 68%);
      pointer-events: none;
    }

    .selected-platform {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      margin-bottom: 17px;
      padding: 8px 13px;
      border: 1px solid rgba(135, 126, 220, .32);
      border-radius: 999px;
      background: rgba(27, 32, 57, .75);
      color: #dbe7ff;
      font-size: 11px;
      font-weight: 800;
      letter-spacing: .3px;
    }

    .selected-platform img {
      width: 18px;
      height: 18px;
      object-fit: contain;
    }

    .downloader h1 {
      font-size: clamp(35px, 6vw, 54px);
      margin-bottom: 14px;
    }

    .downloader .subtitle {
      max-width: 470px;
    }

    .input-row {
      display: flex;
      gap: 9px;
      margin-top: 24px;
    }

    .url-input {
      flex: 1;
      min-width: 0;
      min-height: 48px;
      padding: 13px 14px;
      border: 1px solid rgba(126, 137, 190, .34);
      border-radius: 12px;
      outline: none;
      background: rgba(4, 8, 18, .80);
      color: #fff;
      font: inherit;
      font-size: 14px;
      transition: border-color .2s ease, box-shadow .2s ease;
    }

    .url-input:focus {
      border-color: #8e7cff;
      box-shadow: 0 0 0 3px rgba(129, 101, 255, .13), 0 0 22px rgba(129,101,255,.12);
    }

    button {
      font: inherit;
    }

    .paste-btn,
    .primary-btn,
    .secondary-btn {
      border: 0;
      border-radius: 12px;
      color: #fff;
      font-weight: 800;
      transition: transform .2s ease, box-shadow .2s ease, filter .2s ease;
    }

    .paste-btn {
      min-width: 76px;
      padding: 0 15px;
      border: 1px solid rgba(150, 158, 210, .20);
      background: rgba(40, 48, 73, .88);
    }

    .paste-btn:hover,
    .secondary-btn:hover {
      transform: translateY(-2px);
      filter: brightness(1.12);
    }

    .primary-btn {
      width: 100%;
      min-height: 51px;
      margin-top: 12px;
      padding: 14px 18px;
      background: linear-gradient(100deg, #6257f5, #8a55f6 50%, #3d83f5);
      background-size: 220% auto;
      box-shadow: 0 10px 27px rgba(97, 84, 245, .23);
      cursor: pointer;
    }

    .primary-btn:hover {
      transform: translateY(-2px);
      background-position: right center;
      box-shadow: 0 13px 32px rgba(97,84,245,.34), 0 0 22px rgba(48,199,240,.12);
    }

    .primary-btn:disabled,
    .paste-btn:disabled {
      opacity: .55;
      cursor: wait;
      transform: none;
    }

    .status {
      min-height: 22px;
      margin-top: 14px;
      color: #b9c5df;
      font-size: 12px;
      line-height: 1.6;
      overflow-wrap: anywhere;
    }

    .status.error {
      color: #ffaaaa;
    }

    .status.success {
      color: #8df1c4;
    }

    .video-info {
      display: none;
      margin-top: 18px;
      padding: 14px;
      border: 1px solid rgba(105, 213, 235, .20);
      border-radius: 14px;
      background: linear-gradient(110deg, rgba(24, 48, 62, .44), rgba(25, 27, 56, .56));
      text-align: left;
      animation: fadeUp .35s ease both;
    }

    .video-info strong {
      display: block;
      color: #f4f7ff;
      font-size: 13px;
      line-height: 1.5;
      overflow-wrap: anywhere;
    }

    .video-info small {
      display: block;
      color: #a0afc9;
      margin-top: 6px;
      font-size: 11px;
    }

    .quality-section {
      display: none;
      margin-top: 22px;
      text-align: left;
      animation: fadeUp .38s ease both;
    }

    .quality-head-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 12px;
    }

    .quality-heading {
      font-size: 14px;
      font-weight: 850;
    }

    .quality-caption {
      color: #8794ae;
      font-size: 10px;
    }

    .quality-option {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      margin-bottom: 9px;
      padding: 13px;
      border: 1px solid rgba(126, 137, 190, .25);
      border-radius: 12px;
      background: rgba(18, 24, 42, .82);
      cursor: pointer;
      transition: border-color .2s ease, transform .2s ease, background .2s ease, box-shadow .2s ease;
      animation: fadeUp .34s ease both;
    }

    .quality-option:hover {
      transform: translateX(3px);
      border-color: rgba(143, 128, 255, .7);
      background: rgba(32, 39, 68, .92);
    }

    .quality-option.active {
      border-color: #8877ff;
      background: rgba(102, 86, 240, .15);
      box-shadow: inset 0 0 18px rgba(118, 94, 255, .08), 0 0 15px rgba(118,94,255,.08);
    }

    .quality-left {
      display: flex;
      align-items: center;
      gap: 10px;
      min-width: 0;
    }

    .quality-left input {
      flex: none;
      width: 17px;
      height: 17px;
      accent-color: #8c78ff;
    }

    .quality-name {
      color: #f0f3ff;
      font-size: 13px;
      font-weight: 800;
    }

    .quality-size {
      color: #a2aec6;
      font-size: 11px;
      text-align: right;
      white-space: nowrap;
    }

    .helper-note {
      margin-top: 22px;
      padding-top: 16px;
      border-top: 1px solid rgba(126, 137, 190, .20);
      color: #9ba8c1;
      font-size: 11px;
      line-height: 1.7;
    }

    .back-link {
      display: inline-flex;
      margin-top: 19px;
      color: #c3bbff;
      font-size: 12px;
      font-weight: 700;
      text-decoration: none;
      transition: color .2s ease, transform .2s ease;
    }

    .back-link:hover {
      color: #5bd9f0;
      transform: translateX(-3px);
    }

    .workflow {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 8px;
      margin: 25px 0 0;
    }

    .workflow-step {
      padding: 10px 7px;
      border: 1px solid rgba(140, 150, 205, .13);
      border-radius: 12px;
      background: rgba(255,255,255,.025);
      color: #8290ac;
      font-size: 10px;
      font-weight: 700;
    }

    .workflow-step span {
      display: block;
      margin: 0 auto 6px;
      width: 22px;
      height: 22px;
      display: grid;
      place-items: center;
      border-radius: 50%;
      background: rgba(120, 103, 255, .14);
      color: #c4baff;
      font-size: 10px;
    }

    .workflow-step.current {
      border-color: rgba(133, 115, 255, .45);
      color: #d4d0ff;
      background: rgba(106, 86, 240, .08);
    }

    .feature-strip {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 9px;
      margin: 20px auto 0;
    }

    .feature-chip {
      padding: 7px 10px;
      border: 1px solid rgba(140,150,205,.16);
      border-radius: 999px;
      background: rgba(255,255,255,.035);
      color: #9eabc4;
      font-size: 10px;
    }

    .ad-container {
      width: 100%;
      max-width: 728px;
      min-height: 90px;
      margin: 18px auto 24px;
      overflow: hidden;
    }

    .footer {
      margin-top: 34px;
      text-align: center;
      color: #687791;
      font-size: 11px;
      line-height: 1.7;
    }

    .footer a {
      color: #99a9c9;
      text-decoration: none;
    }

    .custom-cursor {
      position: fixed;
      top: 0;
      left: 0;
      z-index: 50;
      width: 22px;
      height: 22px;
      pointer-events: none;
      opacity: 0;
      transform: translate3d(-100px,-100px,0);
      transition: opacity .16s ease, width .16s ease, height .16s ease, border-color .16s ease, background .16s ease;
    }

    .custom-cursor.visible {
      opacity: 1;
    }

    .custom-cursor.ring {
      border: 1.5px solid rgba(176, 160, 255, .95);
      border-radius: 50%;
      box-shadow: 0 0 18px rgba(139, 112, 255, .32), inset 0 0 7px rgba(75, 207, 238, .16);
    }

    .custom-cursor.glow {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: #79e8f5;
      box-shadow: 0 0 10px 4px rgba(85, 216, 243, .36), 0 0 27px 8px rgba(138, 101, 255, .23);
    }

    .custom-cursor.minimal {
      width: 8px;
      height: 8px;
      border-radius: 50%;
      background: #fff;
      box-shadow: 0 0 0 5px rgba(169, 151, 255, .20);
    }

    .custom-cursor.is-hovering.ring {
      width: 34px;
      height: 34px;
      background: rgba(139, 112, 255, .10);
      border-color: #60e1f2;
    }

    .custom-cursor.is-hovering.glow {
      width: 18px;
      height: 18px;
    }

    .custom-cursor.is-hovering.minimal {
      width: 12px;
      height: 12px;
    }

    @media (hover: hover) and (pointer: fine) {
      body[data-cursor="ring"],
      body[data-cursor="ring"] * {
        cursor: none !important;
      }

      body[data-cursor="glow"],
      body[data-cursor="glow"] * {
        cursor: none !important;
      }

      body[data-cursor="minimal"],
      body[data-cursor="minimal"] * {
        cursor: none !important;
      }
    }

    @media (hover: none), (pointer: coarse) {
      .custom-cursor {
        display: none !important;
      }
    }

    @media (max-width: 760px) {
      .platform-grid {
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
    }

    @media (max-width: 520px) {
      body {
        padding: 14px 12px 30px;
      }

      .topbar {
        margin-bottom: 14px;
      }

      .brand {
        font-size: 22px;
      }

      .brand-mark {
        width: 33px;
        height: 33px;
      }

      .top-link,
      .settings-summary {
        min-height: 35px;
        padding: 8px 10px;
        font-size: 11px;
      }

      .hero {
        margin: 17px auto 23px;
      }

      h1 {
        letter-spacing: -1.8px;
      }

      .platform-grid {
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
      }

      .platform-card {
        min-height: 137px;
      }

      .downloader {
        padding: 24px 16px;
        border-radius: 19px;
      }

      .input-row {
        flex-direction: column;
      }

      .paste-btn {
        min-height: 43px;
      }

      .quality-size {
        font-size: 10px;
      }

      .workflow-step {
        font-size: 9px;
      }
    }

    @media (prefers-reduced-motion: reduce) {
      *,
      *::before,
      *::after {
        animation-duration: .01ms !important;
        animation-iteration-count: 1 !important;
        scroll-behavior: auto !important;
        transition-duration: .01ms !important;
      }

      #snowCanvas {
        display: none !important;
      }

      body[data-cursor],
      body[data-cursor] * {
        cursor: auto !important;
      }

      .custom-cursor {
        display: none !important;
      }
    }
  `;
}

// ==========================================
// VISUAL EFFECTS
// ==========================================

function effectsMarkup() {
  return `
    <canvas
      id="snowCanvas"
      aria-hidden="true"
    ></canvas>

    <div
      id="customCursor"
      class="custom-cursor ring"
      aria-hidden="true"
    ></div>

    <div
      id="pageTransition"
      data-destination="download"
      aria-hidden="true"
    >
      <div class="transition-sheet">
        <div class="transition-topbar">
          <div class="brand">
            <span class="brand-mark">V</span>
            <span>VidGrab</span>
          </div>

          <span class="transition-status">
            OPENING YOUR WORKSPACE
          </span>
        </div>

        <div class="transition-center">
          <div
            class="transition-kicker"
            id="transitionKicker"
          >
            PREPARING DOWNLOADER
          </div>

          <h2
            class="transition-title"
            id="transitionTitle"
          >
            Download with<br><span>VidGrab</span>
          </h2>

          <p
            class="transition-description"
            id="transitionDescription"
          >
            Your next page is sliding into place…
          </p>

          <div class="transition-preview">
            <div class="transition-preview-pill"></div>
            <div class="transition-preview-line wide"></div>
            <div class="transition-preview-line medium"></div>
            <div class="transition-preview-input"></div>
            <div class="transition-preview-button"></div>

            <div
              class="transition-platforms"
              aria-hidden="true"
            >
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
              <div class="transition-platform-tile"></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

// ==========================================
// CUSTOMIZATION SETTINGS
// ==========================================

function settingsMarkup() {
  return `
    <details
      class="settings"
      id="effectsSettings"
    >
      <summary class="settings-summary">
        ✦ Effects
      </summary>

      <div class="settings-panel">
        <div class="setting-row">
          <label for="cursorSelect">
            Custom cursor
          </label>

          <select id="cursorSelect">
            <option value="ring">
              Aurora ring
            </option>

            <option value="glow">
              Glow dot
            </option>

            <option value="minimal">
              Minimal dot
            </option>
          </select>
        </div>

        <div class="setting-row">
          <label for="snowToggle">
            Interactive snowfall
          </label>

          <input
            id="snowToggle"
            type="checkbox"
            checked
          >
        </div>

        <p class="settings-help">
          Your choices are saved on this device.
          Touchscreen devices keep their normal touch controls.
        </p>
      </div>
    </details>
  `;
}

// ==========================================
// GLOBAL JAVASCRIPT EFFECTS
// ==========================================

function globalScripts() {
  return `
    (() => {
      const reducedMotion =
        window.matchMedia &&
        window.matchMedia(
          '(prefers-reduced-motion: reduce)'
        ).matches;

      const coarsePointer =
        window.matchMedia &&
        window.matchMedia(
          '(pointer: coarse)'
        ).matches;

      const canvas =
        document.getElementById('snowCanvas');

      const cursor =
        document.getElementById('customCursor');

      const cursorSelect =
        document.getElementById('cursorSelect');

      const snowToggle =
        document.getElementById('snowToggle');

      let cursorMode = 'ring';
      let snowEnabled = !reducedMotion;

      try {
        cursorMode =
          localStorage.getItem('vidgrab-cursor') ||
          'ring';

        const savedSnow =
          localStorage.getItem('vidgrab-snow');

        if (savedSnow !== null) {
          snowEnabled =
            savedSnow === 'on' &&
            !reducedMotion;
        }
      } catch (e) {}

      if (
        !['ring', 'glow', 'minimal'].includes(cursorMode)
      ) {
        cursorMode = 'ring';
      }

      document.body.dataset.cursor = cursorMode;

      if (cursor) {
        cursor.className =
          'custom-cursor ' + cursorMode;
      }

      if (cursorSelect) {
        cursorSelect.value = cursorMode;
      }

      if (snowToggle) {
        snowToggle.checked = snowEnabled;
      }

      if (cursorSelect) {
        cursorSelect.addEventListener(
          'change',
          () => {
            cursorMode = cursorSelect.value;

            document.body.dataset.cursor =
              cursorMode;

            if (cursor) {
              cursor.className =
                'custom-cursor ' + cursorMode;
            }

            try {
              localStorage.setItem(
                'vidgrab-cursor',
                cursorMode
              );
            } catch (e) {}
          }
        );
      }

      if (snowToggle) {
        snowToggle.addEventListener(
          'change',
          () => {
            snowEnabled =
              snowToggle.checked &&
              !reducedMotion;

            try {
              localStorage.setItem(
                'vidgrab-snow',
                snowEnabled ? 'on' : 'off'
              );
            } catch (e) {}

            if (canvas) {
              canvas.style.display =
                snowEnabled ? 'block' : 'none';
            }
          }
        );
      }

      // Custom cursor for desktop devices.
      if (
        !coarsePointer &&
        cursor &&
        !reducedMotion
      ) {
        let pointerX = -100;
        let pointerY = -100;
        let cursorX = -100;
        let cursorY = -100;

        window.addEventListener(
          'pointermove',
          event => {
            pointerX = event.clientX;
            pointerY = event.clientY;

            cursor.classList.add('visible');
          },
          { passive: true }
        );

        window.addEventListener(
          'pointerleave',
          () => {
            cursor.classList.remove('visible');
          }
        );

        document.addEventListener(
          'pointerover',
          event => {
            if (
              event.target &&
              event.target.closest &&
              event.target.closest(
                'a, button, input, select, summary, label, [role="button"]'
              )
            ) {
              cursor.classList.add('is-hovering');
            } else {
              cursor.classList.remove('is-hovering');
            }
          }
        );

        const moveCursor = () => {
          cursorX +=
            (pointerX - cursorX) * .34;

          cursorY +=
            (pointerY - cursorY) * .34;

          cursor.style.transform =
            'translate3d(' +
            (cursorX - 11) + 'px,' +
            (cursorY - 11) + 'px,0)';

          requestAnimationFrame(moveCursor);
        };

        requestAnimationFrame(moveCursor);
      }

      // ======================================
      // INTERACTIVE SNOWFALL
      // ======================================

      if (canvas && !reducedMotion) {
        const context = canvas.getContext(
          '2d',
          { alpha: true }
        );

        if (context) {
          let width = 0;
          let height = 0;
          let flakes = [];

          let pointer = {
            x: -1000,
            y: -1000,
            active: false
          };

          const resize = () => {
            const dpr = Math.min(
              window.devicePixelRatio || 1,
              1.6
            );

            width = window.innerWidth;
            height = window.innerHeight;

            canvas.width =
              Math.floor(width * dpr);

            canvas.height =
              Math.floor(height * dpr);

            context.setTransform(
              dpr,
              0,
              0,
              dpr,
              0,
              0
            );

            const count = Math.min(
              105,
              Math.max(
                28,
                Math.floor(width / 10)
              )
            );

            flakes = Array.from(
              { length: count },
              () => ({
                x: Math.random() * width,
                y: Math.random() * height,
                radius: Math.random() * 2.1 + .65,
                speed: Math.random() * .75 + .35,
                drift: (Math.random() - .5) * .45,
                vx: 0,
                alpha: Math.random() * .48 + .25
              })
            );
          };

          window.addEventListener(
            'resize',
            resize,
            { passive: true }
          );

          resize();

          const moveSnowPointer = event => {
            pointer.x = event.clientX;
            pointer.y = event.clientY;
            pointer.active = true;
          };

          window.addEventListener(
            'pointermove',
            moveSnowPointer,
            { passive: true }
          );

          window.addEventListener(
            'pointerdown',
            moveSnowPointer,
            { passive: true }
          );

          window.addEventListener(
            'pointerleave',
            () => {
              pointer.active = false;
            },
            { passive: true }
          );

          const drawSnow = () => {
            context.clearRect(
              0,
              0,
              width,
              height
            );

            if (snowEnabled) {
              for (const flake of flakes) {
                flake.y += flake.speed;

                flake.x +=
                  flake.drift + flake.vx;

                flake.vx *= .94;

                if (pointer.active) {
                  const dx =
                    flake.x - pointer.x;

                  const dy =
                    flake.y - pointer.y;

                  const distanceSquared =
                    dx * dx + dy * dy;

                  const radius = 82;

                  if (
                    distanceSquared <
                      radius * radius &&
                    distanceSquared > 1
                  ) {
                    const distance =
                      Math.sqrt(distanceSquared);

                    const force =
                      (1 - distance / radius) *
                      .72;

                    flake.vx +=
                      (dx / distance) * force;

                    flake.y +=
                      (dy / distance) *
                      force *
                      .32;
                  }
                }

                if (flake.y > height + 8) {
                  flake.y = -8;
                  flake.x = Math.random() * width;
                }

                if (flake.x < -10) {
                  flake.x = width + 8;
                }

                if (flake.x > width + 10) {
                  flake.x = -8;
                }

                context.beginPath();

                context.fillStyle =
                  'rgba(232, 243, 255,' +
                  flake.alpha +
                  ')';

                context.shadowColor =
                  'rgba(180, 218, 255, .55)';

                context.shadowBlur =
                  flake.radius * 2.4;

                context.arc(
                  flake.x,
                  flake.y,
                  flake.radius,
                  0,
                  Math.PI * 2
                );

                context.fill();
              }

              context.shadowBlur = 0;
            }

            requestAnimationFrame(drawSnow);
          };

          if (!coarsePointer) {
            requestAnimationFrame(drawSnow);
          } else {
            flakes = flakes.slice(0, 34);
            requestAnimationFrame(drawSnow);
          }
        }
      }

      // ======================================
      // FULL-PAGE TRANSITION
      // ======================================

      document.addEventListener(
        'click',
        event => {
          const link =
            event.target &&
            event.target.closest
              ? event.target.closest('a[href]')
              : null;

          if (
            !link ||
            event.defaultPrevented ||
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          ) {
            return;
          }

          if (
            link.target === '_blank' ||
            link.hasAttribute('download')
          ) {
            return;
          }

          let destination;

          try {
            destination = new URL(
              link.href,
              window.location.href
            );
          } catch (e) {
            return;
          }

          if (
            destination.origin !==
            window.location.origin
          ) {
            return;
          }

          if (
            destination.pathname ===
              window.location.pathname &&
            destination.search ===
              window.location.search
          ) {
            return;
          }

          if (
            !['/', '/download'].includes(
              destination.pathname
            )
          ) {
            return;
          }

          if (reducedMotion) {
            return;
          }

          const overlay =
            document.getElementById(
              'pageTransition'
            );

          const title =
            document.getElementById(
              'transitionTitle'
            );

          const kicker =
            document.getElementById(
              'transitionKicker'
            );

          const description =
            document.getElementById(
              'transitionDescription'
            );

          if (
            !overlay ||
            !title ||
            !kicker ||
            !description
          ) {
            return;
          }

          if (destination.pathname === '/') {
            overlay.dataset.destination = 'home';

            kicker.textContent =
              'RETURNING TO VIDGRAB';

            title.innerHTML =
              'Choose your<br><span>platform</span>';

            description.textContent =
              'The platform library is sliding back into view…';
          } else {
            overlay.dataset.destination =
              'download';

            const key = (
              destination.searchParams.get(
                'platform'
              ) || 'other'
            ).toLowerCase();

            const names = {
              youtube: 'YouTube',
              instagram: 'Instagram',
              tiktok: 'TikTok',
              facebook: 'Facebook',
              x: 'X',
              vimeo: 'Vimeo',
              dailymotion: 'Dailymotion',
              reddit: 'Reddit',
              twitch: 'Twitch',
              pinterest: 'Pinterest',
              soundcloud: 'SoundCloud',
              other: 'Other websites'
            };

            const platformName =
              names[key] || 'Media';

            kicker.textContent =
              'PREPARING ' +
              platformName.toUpperCase() +
              ' DOWNLOADER';

            title.innerHTML =
              'Download with<br><span>VidGrab</span>';

            description.textContent =
              'Opening your ' +
              platformName +
              ' workspace…';
          }

          event.preventDefault();

          overlay.classList.add('active');

          document.body.classList.add(
            'is-transitioning'
          );

          window.setTimeout(() => {
            window.location.assign(
              destination.href
            );
          }, 540);
        }
      );
    })();
  `;
}

// ==========================================
// BRAND
// ==========================================

function brandMarkup() {
  return `
    <a
      class="brand"
      href="/"
      aria-label="VidGrab home"
    >
      <span
        class="brand-mark"
        aria-hidden="true"
      >V</span>

      <span>VidGrab</span>
    </a>
  `;
}

// ==========================================
// FOOTER
// ==========================================

function footerMarkup() {
  return `
    <footer class="footer">
      <div>
        VidGrab · Simple public media link tools
      </div>

      <div>
        Only save media you own or have permission to download.
        Source websites may restrict availability.
      </div>
    </footer>
  `;
}

// ==========================================
// HTML PAGE SHELL
// ==========================================

function pageShell({ title, body }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">

  <meta
    name="viewport"
    content="width=device-width, initial-scale=1, viewport-fit=cover"
  >

  <meta
    name="theme-color"
    content="#080d1a"
  >

  <meta
    name="description"
    content="VidGrab helps you analyze public media links and choose available formats."
  >

  <title>${title}</title>

  ${adsScript()}

  <style>
    ${baseStyles()}
  </style>
</head>

<body>
  ${effectsMarkup()}

  <div class="page-wrap">
    ${body}
  </div>

  <script>
    ${globalScripts()}
  </script>
</body>
</html>`;
}

// ==========================================
// MAIN HOMEPAGE
// ==========================================

app.get('/', (req, res) => {
  const cards = platforms.map(
    (platform, index) => `
      <a
        class="platform-card"
        href="/download?platform=${encodeURIComponent(platform.key)}"
        style="animation-delay:${Math.min(index * 35, 300)}ms"
      >
        <span class="logo-wrap">
          ${
            platform.logo
              ? `<img
                  src="${platform.logo}"
                  alt="${platform.name}"
                  loading="lazy"
                  referrerpolicy="no-referrer"
                >`
              : '<span style="font-size:26px;color:#c8bdff">↗</span>'
          }
        </span>

        <span class="platform-name">
          ${platform.name}
        </span>

        <span class="platform-desc">
          ${platform.description}
        </span>
      </a>
    `
  ).join('');

  const body = `
    <header class="topbar">
      ${brandMarkup()}

      <div class="top-actions">
        ${settingsMarkup()}

        <a
          class="top-link"
          href="/download?platform=other"
        >
          Open downloader ↗
        </a>
      </div>
    </header>

    ${adUnit(TOP_AD_SLOT)}

    <main>
      <section class="hero">
        <div class="eyebrow">
          <span class="eyebrow-dot"></span>
          ONE PLACE FOR YOUR PUBLIC MEDIA LINKS
        </div>

        <h1>
          What do you want to<br>
          <span class="gradient">
            download today?
          </span>
        </h1>

        <p class="subtitle">
          Choose a platform, paste a public media link,
          compare available qualities and file sizes,
          then save your selected file.
        </p>

        <div class="feature-strip">
          <span class="feature-chip">
            ✦ Quality choices
          </span>

          <span class="feature-chip">
            ◈ File-size estimates
          </span>

          <span class="feature-chip">
            ❄ Interactive winter effects
          </span>
        </div>
      </section>

      <div class="section-heading">
        <h2>Select a platform</h2>
        <span>Choose one to continue</span>
      </div>

      <section
        class="platform-grid"
        aria-label="Supported platforms"
      >
        ${cards}
      </section>

      <p class="trust-note">
        Availability depends on the source website.
        VidGrab does not bypass private, paid, DRM-protected,
        or sign-in-only content.
      </p>
    </main>

    ${adUnit(MAIN_AD_SLOT)}

    ${footerMarkup()}
  `;

  res.type('html').send(
    pageShell({
      title: 'VidGrab — Public Media Downloader',
      body
    })
  );
});

// ==========================================
// DOWNLOADER PAGE
// ==========================================

app.get('/download', (req, res) => {
  const key = String(
    req.query.platform || 'other'
  ).toLowerCase();

  const selected =
    platforms.find(
      platform => platform.key === key
    ) ||
    platforms[platforms.length - 1];

  const platformLogo = selected.logo
    ? `<img
        src="${selected.logo}"
        alt=""
        referrerpolicy="no-referrer"
      >`
    : '';

  const body = `
    <header class="topbar">
      ${brandMarkup()}

      <div class="top-actions">
        ${settingsMarkup()}

        <a class="top-link" href="/">
          ← All platforms
        </a>
      </div>
    </header>

    ${adUnit(TOP_AD_SLOT)}

    <main class="downloader">
      <div class="selected-platform">
        ${platformLogo}
        ${selected.name.toUpperCase()} DOWNLOADER
      </div>

      <h1>
        Download with<br>
        <span class="gradient">VidGrab</span>
      </h1>

      <p class="subtitle">
        Paste a public media link to see the formats
        and estimated file sizes available from its source.
      </p>

      <div class="input-row">
        <input
          class="url-input"
          type="url"
          id="urlInput"
          placeholder="Paste public video link here..."
          autocomplete="url"
          inputmode="url"
          aria-label="Public media URL"
        >

        <button
          class="paste-btn"
          id="pasteBtn"
          type="button"
        >
          Paste
        </button>
      </div>

      <button
        class="primary-btn"
        id="analyzeBtn"
        type="button"
      >
        Analyze media
        <span aria-hidden="true">→</span>
      </button>

      <div
        class="status"
        id="status"
        aria-live="polite"
        role="status"
      ></div>

      <div
        class="video-info"
        id="videoInfo"
      >
        <strong id="videoTitle"></strong>
        <small id="videoDetails"></small>
      </div>

      <section
        class="quality-section"
        id="qualitySection"
      >
        <div class="quality-head-row">
          <div class="quality-heading">
            Choose your format
          </div>

          <div class="quality-caption">
            Quality · estimated size
          </div>
        </div>

        <div id="qualityList"></div>

        <button
          class="primary-btn"
          id="downloadBtn"
          type="button"
        >
          Prepare selected download ↓
        </button>
      </section>

      <div
        class="workflow"
        aria-label="Download steps"
      >
        <div
          class="workflow-step current"
          id="step1"
        >
          <span>1</span>
          Analyze link
        </div>

        <div
          class="workflow-step"
          id="step2"
        >
          <span>2</span>
          Choose quality
        </div>

        <div
          class="workflow-step"
          id="step3"
        >
          <span>3</span>
          Save file
        </div>
      </div>

      <div class="helper-note">
        File sizes are provided by the source when available;
        some are estimates. Only download media you own or
        have permission to save. Private, sign-in-only,
        paywalled, and DRM-protected media are not supported.
      </div>

      <a class="back-link" href="/">
        ← Choose another platform
      </a>
    </main>

    ${adUnit(MAIN_AD_SLOT)}

    ${footerMarkup()}

    <script>
      (() => {
        const input =
          document.getElementById('urlInput');

        const analyzeBtn =
          document.getElementById('analyzeBtn');

        const downloadBtn =
          document.getElementById('downloadBtn');

        const pasteBtn =
          document.getElementById('pasteBtn');

        const statusBox =
          document.getElementById('status');

        const qualitySection =
          document.getElementById('qualitySection');

        const qualityList =
          document.getElementById('qualityList');

        const videoInfo =
          document.getElementById('videoInfo');

        let availableFormats = [];
        let selectedFormat = null;
        let currentUrl = '';
        let pollingTimer = null;

        function showStatus(message, type = '') {
          statusBox.textContent = message;
          statusBox.className = 'status ' + type;
        }

        function setStep(active) {
          [1, 2, 3].forEach(number => {
            const element =
              document.getElementById(
                'step' + number
              );

            if (element) {
              element.classList.toggle(
                'current',
                number <= active
              );
            }
          });
        }

        function clearResults() {
          availableFormats = [];
          selectedFormat = null;

          qualityList.replaceChildren();

          qualitySection.style.display =
            'none';

          videoInfo.style.display =
            'none';

          setStep(1);
        }

        pasteBtn.addEventListener(
          'click',
          async () => {
            try {
              if (
                navigator.clipboard &&
                window.isSecureContext
              ) {
                input.value =
                  await navigator.clipboard.readText();

                input.focus();
              } else {
                input.focus();
                input.select();

                showStatus(
                  'Use Ctrl+V (or Paste) to add your link.',
                  ''
                );
              }
            } catch (error) {
              input.focus();

              showStatus(
                'Clipboard access was blocked. Paste your link directly into the box.',
                ''
              );
            }
          }
        );

        input.addEventListener(
          'keydown',
          event => {
            if (event.key === 'Enter') {
              analyzeBtn.click();
            }
          }
        );

        function renderFormats(formats) {
          qualityList.replaceChildren();

          formats.forEach((format, index) => {
            const label =
              document.createElement('label');

            label.className =
              'quality-option';

            label.style.animationDelay =
              Math.min(index * 45, 270) +
              'ms';

            const left =
              document.createElement('span');

            left.className =
              'quality-left';

            const radio =
              document.createElement('input');

            radio.type = 'radio';
            radio.name = 'quality';
            radio.value = format.formatId;
            radio.checked = index === 0;

            const name =
              document.createElement('span');

            name.className =
              'quality-name';

            name.textContent =
              format.label;

            left.append(radio, name);

            const size =
              document.createElement('span');

            size.className =
              'quality-size';

            size.textContent =
              format.size ||
              'Size unavailable';

            label.append(left, size);

            radio.addEventListener(
              'change',
              () => {
                selectedFormat = format;

                document.querySelectorAll(
                  '.quality-option'
                ).forEach(option => {
                  option.classList.remove(
                    'active'
                  );
                });

                label.classList.add('active');
              }
            );

            if (index === 0) {
              selectedFormat = format;
              label.classList.add('active');
            }

            qualityList.appendChild(label);
          });
        }

        // ====================================
        // ANALYZE MEDIA
        // ====================================

        analyzeBtn.addEventListener(
          'click',
          async () => {
            const url = input.value.trim();

            if (!url) {
              showStatus(
                'Please paste a link first.',
                'error'
              );

              input.focus();
              return;
            }

            if (pollingTimer) {
              clearInterval(pollingTimer);
              pollingTimer = null;
            }

            currentUrl = url;

            clearResults();

            analyzeBtn.disabled = true;

            analyzeBtn.textContent =
              'Analyzing link…';

            showStatus(
              'Checking the source and finding available qualities…'
            );

            try {
              const response = await fetch(
                '/api/info',
                {
                  method: 'POST',
                  headers: {
                    'Content-Type':
                      'application/json'
                  },
                  body: JSON.stringify({ url })
                }
              );

              const data =
                await response.json();

              if (!response.ok) {
                throw new Error(
                  (
                    data.error ||
                    'Could not analyze this link.'
                  ) +
                  (
                    data.code
                      ? ' Reference: ' +
                        data.code +
                        '.'
                      : ''
                  )
                );
              }

              availableFormats =
                Array.isArray(data.formats)
                  ? data.formats
                  : [];

              if (!availableFormats.length) {
                throw new Error(
                  'No downloadable formats were found for this public link.'
                );
              }

              document.getElementById(
                'videoTitle'
              ).textContent =
                data.title ||
                'Media found';

              const details = [];

              if (data.uploader) {
                details.push(data.uploader);
              }

              if (
                Number.isFinite(data.duration) &&
                data.duration > 0
              ) {
                const minutes =
                  Math.floor(
                    data.duration / 60
                  );

                const seconds =
                  Math.floor(
                    data.duration % 60
                  );

                details.push(
                  'Duration: ' +
                  minutes +
                  'm ' +
                  seconds +
                  's'
                );
              }

              if (!details.length) {
                details.push(
                  'Available public formats found'
                );
              }

              document.getElementById(
                'videoDetails'
              ).textContent =
                details.join(' · ');

              videoInfo.style.display =
                'block';

              renderFormats(
                availableFormats
              );

              qualitySection.style.display =
                'block';

              setStep(2);

              showStatus(
                'Media analyzed. Select a quality and estimated file size below.',
                'success'
              );
            } catch (error) {
              showStatus(
                error.message ||
                'Analysis failed. Please try another public link.',
                'error'
              );
            } finally {
              analyzeBtn.disabled = false;

              analyzeBtn.innerHTML =
                'Analyze media <span aria-hidden="true">→</span>';
            }
          }
        );

        // ====================================
        // CHECK DOWNLOAD PROGRESS
        // ====================================

        async function pollDownload(jobId) {
          try {
            const response = await fetch(
              '/api/download-status/' +
              encodeURIComponent(jobId),
              { cache: 'no-store' }
            );

            const data =
              await response.json();

            if (!response.ok) {
              throw new Error(
                data.error ||
                'Could not check download status.'
              );
            }

            if (data.status === 'ready') {
              clearInterval(pollingTimer);
              pollingTimer = null;

              showStatus(
                'Your file is ready. Starting the download…',
                'success'
              );

              setStep(3);

              const anchor =
                document.createElement('a');

              anchor.href =
                '/api/download-file/' +
                encodeURIComponent(jobId);

              anchor.style.display =
                'none';

              document.body.appendChild(
                anchor
              );

              anchor.click();
              anchor.remove();

              downloadBtn.disabled =
                false;

              downloadBtn.textContent =
                'Prepare selected download ↓';

              return;
            }

            if (data.status === 'error') {
              clearInterval(pollingTimer);
              pollingTimer = null;

              throw new Error(
                data.error ||
                'The source could not prepare this file.'
              );
            }

            showStatus(
              data.message ||
              'Preparing your file. This can take a little while for large videos…'
            );
          } catch (error) {
            if (pollingTimer) {
              clearInterval(pollingTimer);
              pollingTimer = null;
            }

            showStatus(
              error.message ||
              'Download preparation failed.',
              'error'
            );

            downloadBtn.disabled = false;

            downloadBtn.textContent =
              'Try download again';
          }
        }

        // ====================================
        // START DOWNLOAD
        // ====================================

        downloadBtn.addEventListener(
          'click',
          async () => {
            if (
              !selectedFormat ||
              !currentUrl
            ) {
              showStatus(
                'Analyze a link and select a quality first.',
                'error'
              );

              return;
            }

            if (pollingTimer) {
              clearInterval(pollingTimer);
              pollingTimer = null;
            }

            downloadBtn.disabled = true;

            downloadBtn.textContent =
              'Preparing…';

            setStep(3);

            showStatus(
              'Adding your download to the queue…'
            );

            try {
              const response = await fetch(
                '/api/download',
                {
                  method: 'POST',

                  headers: {
                    'Content-Type':
                      'application/json'
                  },

                  body: JSON.stringify({
                    url: currentUrl,
                    formatId:
                      selectedFormat.formatId,
                    extractorClient:
                      selectedFormat.extractorClient ||
                      'default',
                    height:
                      selectedFormat.height ||
                      0,
                    audioOnly:
                      Boolean(
                        selectedFormat.audioOnly
                      )
                  })
                }
              );

              const data =
                await response.json();

              if (!response.ok) {
                throw new Error(
                  data.error ||
                  'Could not start the download.'
                );
              }

              showStatus(
                'Your download is queued. Preparing the selected quality…'
              );

              pollingTimer = setInterval(
                () => pollDownload(
                  data.jobId
                ),
                1800
              );

              await pollDownload(
                data.jobId
              );
            } catch (error) {
              showStatus(
                error.message ||
                'Could not start the download.',
                'error'
              );

              downloadBtn.disabled =
                false;

              downloadBtn.textContent =
                'Prepare selected download ↓';

              setStep(2);
            }
          }
        );
      })();
    </script>
  `;

  res.type('html').send(
    pageShell({
      title:
        selected.name +
        ' Downloader — VidGrab',
      body
    })
  );
});

// ==========================================
// MEDIA ANALYSIS API
// ==========================================

app.post(
  '/api/info',
  apiRateLimit,
  async (req, res) => {
    const { url } = req.body || {};

    const requestId = crypto
      .randomBytes(6)
      .toString('hex');

    res.setHeader(
      'X-Request-Id',
      requestId
    );

    res.setHeader(
      'Cache-Control',
      'no-store'
    );

    if (!validateUrl(url)) {
      return res.status(400).json({
        error:
          'Please enter a supported public media URL.'
      });
    }

    try {
      const result =
        await extractMediaInfo(url);

      const info = result.info;
      const formats = result.formats;

      return res.json({
        title:
          info.title ||
          'Media found',

        uploader:
          info.uploader ||
          info.channel ||
          null,

        duration:
          Number.isFinite(
            Number(info.duration)
          )
            ? Number(info.duration)
            : null,

        extractorClient:
          result.extractorClient,

        formats
      });
    } catch (error) {
      const failure = publicError(error);

      logDownloaderError(
        'Media analysis error',
        error,
        requestId
      );

      return res
        .status(failure.status)
        .json({
          error: failure.message,
          code: failure.code,
          requestId
        });
    }
  }
);

// ==========================================
// START DOWNLOAD JOB
// ==========================================

app.post(
  '/api/download',
  apiRateLimit,
  (req, res) => {
    const {
      url,
      formatId
    } = req.body || {};

    const extractorClient = 'default';

    if (!validateUrl(url)) {
      return res.status(400).json({
        error:
          'Please enter a supported public media URL.'
      });
    }

    if (
      typeof formatId !== 'string' ||
      !/^[a-zA-Z0-9_.-]{1,80}$/.test(formatId)
    ) {
      return res.status(400).json({
        error:
          'Invalid quality selection. Please analyze the link again.'
      });
    }

    const id = crypto
      .randomBytes(18)
      .toString('hex');

    const job = {
      id,
      url,
      formatId,
      extractorClient,

      height:
        Number.isFinite(
          Number(req.body.height)
        )
          ? Math.max(
              0,
              Math.min(
                4320,
                Number(req.body.height)
              )
            )
          : 0,

      audioOnly:
        req.body.audioOnly === true,

      status: 'queued',

      message:
        'Waiting for an available download slot',

      error: null,
      filePath: null,
      fileName: null,
      fileSize: null,
      downloadStarted: false,
      createdAt: Date.now()
    };

    jobs.set(id, job);
    downloadQueue.push(job);

    processQueue();

    return res.status(202).json({
      jobId: id,
      status: job.status
    });
  }
);

// ==========================================
// DOWNLOAD STATUS
// ==========================================

app.get(
  '/api/download-status/:id',
  (req, res) => {
    const job = jobs.get(req.params.id);

    if (!job) {
      return res.status(404).json({
        error:
          'This download has expired. Please start again.'
      });
    }

    return res.json({
      status: job.status,
      message: job.message,
      error: job.error,
      fileSize: job.fileSize
        ? formatSize(job.fileSize)
        : null
    });
  }
);

// ==========================================
// SEND FINISHED FILE
// ==========================================

app.get(
  '/api/download-file/:id',
  async (req, res) => {
    const job = jobs.get(req.params.id);

    if (!job) {
      return res.status(404).send(
        'This download has expired. Please start again.'
      );
    }

    if (
      job.status !== 'ready' ||
      !job.filePath
    ) {
      return res.status(409).send(
        'This file is not ready yet. Please return to VidGrab and wait for preparation to finish.'
      );
    }

    if (job.downloadStarted) {
      return res.status(409).send(
        'This download link has already been used. Start a new download if needed.'
      );
    }

    job.downloadStarted = true;

    res.setHeader(
      'Cache-Control',
      'no-store'
    );

    res.setHeader(
      'Content-Length',
      String(job.fileSize)
    );

    res.download(
      job.filePath,
      job.fileName || 'VidGrab-download',
      async error => {
        if (error) {
          console.error(
            'File delivery error:',
            error.message
          );

          job.downloadStarted = false;
          return;
        }

        removeJobFiles(job);
        jobs.delete(job.id);
      }
    );
  }
);

// ==========================================
// HEALTH CHECK
// ==========================================

app.get('/api/health', (req, res) => {
  const health = toolHealth();

  res.setHeader(
    'Cache-Control',
    'no-store'
  );

  res.status(
    health.downloaderReady ? 200 : 503
  ).json({
    status:
      health.downloaderReady
        ? 'OK'
        : 'DEGRADED',

    service: 'VidGrab',
    downloader: 'yt-dlp',

    ...health,

    queuedDownloads: downloadQueue.length,
    activeDownloads,

    youtubeNote:
      'These checks verify installed tools. Individual videos can still be restricted or unavailable at their source.'
  });
});

// ==========================================
// GLOBAL ERROR HANDLER
// ==========================================

app.use((error, req, res, next) => {
  console.error(
    'Server error:',
    error && (
      error.stack ||
      error.message ||
      error
    )
  );

  if (res.headersSent) {
    return next(error);
  }

  res.status(500).json({
    error:
      'An unexpected server error occurred. Please try again.'
  });
});

// ==========================================
// START SERVER
// ==========================================

if (require.main === module) {
  app.listen(
    PORT,
    '0.0.0.0',
    () => {
      console.log(
        'VidGrab running on port ' + PORT
      );

      console.log(
        'Downloader tools:',
        JSON.stringify(toolHealth())
      );

      if (!YTDLP_TOOL.available) {
        console.error(
          'yt-dlp startup check failed:',
          YTDLP_TOOL.error
        );
      }

      if (!JS_RUNTIME) {
        console.error(
          'No supported JavaScript runtime was found.'
        );
      }

      if (!FFMPEG_TOOL.available) {
        console.error(
          'FFmpeg startup check failed:',
          FFMPEG_TOOL.error
        );
      }
    }
  );
}

module.exports = {
  app,
  publicError,
  extractMediaInfo,
  getAvailableFormats,
  toolHealth
};
