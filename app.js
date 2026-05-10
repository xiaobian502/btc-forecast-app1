const CONFIG = {
  horizonHours: 4,
  moveThreshold: 0.005,
  defaultDays: 180,
  sources: [
    {
      id: "binance",
      label: "Binance",
      candles: async (days) => fetchBinanceCandles(days)
    },
    {
      id: "okx",
      label: "OKX",
      candles: async (days) => fetchOkxCandles(days)
    }
  ]
};

const state = {
  candles: [],
  source: "",
  selectedDays: CONFIG.defaultDays,
  busy: false
};

const el = {
  refreshButton: document.getElementById("refreshButton"),
  statusBanner: document.getElementById("statusBanner"),
  signalPanel: document.getElementById("signalPanel"),
  signalText: document.getElementById("signalText"),
  signalDetail: document.getElementById("signalDetail"),
  currentPrice: document.getElementById("currentPrice"),
  scoreValue: document.getElementById("scoreValue"),
  sourceValue: document.getElementById("sourceValue"),
  updatedAt: document.getElementById("updatedAt"),
  reasonList: document.getElementById("reasonList"),
  priceChart: document.getElementById("priceChart"),
  daysSelector: document.getElementById("daysSelector"),
  runBacktestButton: document.getElementById("runBacktestButton"),
  btPrecision: document.getElementById("btPrecision"),
  btCoverage: document.getElementById("btCoverage"),
  btSignals: document.getElementById("btSignals"),
  btFlat: document.getElementById("btFlat"),
  btSamples: document.getElementById("btSamples"),
  distUp: document.getElementById("distUp"),
  distDown: document.getElementById("distDown"),
  distFlat: document.getElementById("distFlat"),
  backtestNote: document.getElementById("backtestNote")
};

boot();

function boot() {
  document.querySelectorAll(".tab").forEach((button) => {
    button.addEventListener("click", () => switchTab(button.dataset.tab));
  });
  el.refreshButton.addEventListener("click", () => refreshPrediction());
  el.runBacktestButton.addEventListener("click", () => runBacktest());
  el.daysSelector.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-days]");
    if (!button) return;
    state.selectedDays = Number(button.dataset.days);
    el.daysSelector.querySelectorAll("button").forEach((item) => item.classList.toggle("selected", item === button));
  });

  const cached = readCache();
  if (cached) {
    state.candles = cached.candles;
    state.source = cached.source + " 缓存";
    renderPredictionFromCandles();
  }
  refreshPrediction();
}

async function refreshPrediction() {
  if (state.busy) return;
  state.busy = true;
  showStatus("正在获取行情并更新预测...");
  try {
    const result = await loadCandles(180);
    state.candles = result.candles;
    state.source = result.source;
    writeCache(result);
    renderPredictionFromCandles();
    hideStatus();
  } catch (error) {
    showStatus(`行情获取失败：${error.message}。如果你已添加到主屏幕，可稍后再试，或换网络。`);
  } finally {
    state.busy = false;
  }
}

async function runBacktest() {
  if (state.busy) return;
  state.busy = true;
  showStatus(`正在获取 ${state.selectedDays} 天小时线并回测...`);
  try {
    const result = await loadCandles(state.selectedDays);
    state.candles = result.candles;
    state.source = result.source;
    writeCache(result);
    const report = backtestReport(result.candles);
    renderBacktest(report);
    hideStatus();
  } catch (error) {
    showStatus(`回测失败：${error.message}`);
  } finally {
    state.busy = false;
  }
}

async function loadCandles(days) {
  const errors = [];
  for (const source of CONFIG.sources) {
    try {
      const candles = await source.candles(days);
      if (candles.length < 200) throw new Error(`小时线不足：${candles.length}`);
      return { candles, source: source.label, savedAt: Date.now() };
    } catch (error) {
      errors.push(`${source.label}: ${error.message}`);
    }
  }
  throw new Error(errors.join("；"));
}

async function fetchBinanceCandles(days) {
  const endMs = Date.now();
  let startMs = endMs - days * 24 * 60 * 60 * 1000;
  const out = [];
  while (startMs < endMs) {
    const url = new URL("https://api.binance.com/api/v3/klines");
    url.searchParams.set("symbol", "BTCUSDT");
    url.searchParams.set("interval", "1h");
    url.searchParams.set("startTime", String(startMs));
    url.searchParams.set("endTime", String(endMs));
    url.searchParams.set("limit", "1000");
    const rows = await requestJson(url);
    if (!rows.length) break;
    out.push(...rows.map((row) => ({
      openTime: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      closeTime: Number(row[6])
    })));
    const nextStart = Number(rows[rows.length - 1][0]) + 1;
    if (nextStart <= startMs) break;
    startMs = nextStart;
  }
  return dedupeCandles(out);
}

async function fetchOkxCandles(days) {
  const out = [];
  let after = "";
  const pages = Math.ceil((days * 24) / 100);
  for (let page = 0; page < pages; page += 1) {
    const url = new URL("https://www.okx.com/api/v5/market/history-candles");
    url.searchParams.set("instId", "BTC-USDT");
    url.searchParams.set("bar", "1H");
    url.searchParams.set("limit", "100");
    if (after) url.searchParams.set("after", after);
    const payload = await requestJson(url);
    if (payload.code !== "0") throw new Error(JSON.stringify(payload).slice(0, 220));
    if (!payload.data || !payload.data.length) break;
    out.push(...payload.data.map((row) => ({
      openTime: Number(row[0]),
      open: Number(row[1]),
      high: Number(row[2]),
      low: Number(row[3]),
      close: Number(row[4]),
      volume: Number(row[5]),
      closeTime: Number(row[0]) + 60 * 60 * 1000 - 1
    })));
    after = payload.data[payload.data.length - 1][0];
  }
  return dedupeCandles(out);
}

async function requestJson(url) {
  const res = await fetch(url.toString(), { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function renderPredictionFromCandles() {
  const model = trainRuleModel(state.candles, CONFIG.horizonHours, CONFIG.moveThreshold);
  const prediction = predict(state.candles, model);
  const signalClass = prediction.signal.toLowerCase();
  el.signalPanel.className = `signal-panel ${signalClass}`;
  el.signalText.textContent = signalLabel(prediction.signal);
  el.signalDetail.textContent = prediction.text;
  el.currentPrice.textContent = `${prediction.price.toFixed(2)} USDT`;
  el.scoreValue.textContent = prediction.score.toFixed(3);
  el.sourceValue.textContent = state.source || "--";
  el.updatedAt.textContent = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" });
  renderReasons(prediction.reasons);
  drawChart(state.candles.slice(-96));
}

function renderReasons(reasons) {
  el.reasonList.innerHTML = "";
  reasons.forEach((reason) => {
    const item = document.createElement("div");
    item.className = "reason";
    item.innerHTML = `<span>${reason.name}</span><strong>${reason.value}</strong>`;
    el.reasonList.appendChild(item);
  });
}

function renderBacktest(report) {
  el.btPrecision.textContent = pct(report.metrics.directionPrecision);
  el.btCoverage.textContent = pct(report.metrics.coverage);
  el.btSignals.textContent = String(report.metrics.signalCount);
  el.btFlat.textContent = pct(report.metrics.flatAccuracy);
  el.btSamples.textContent = `${report.metrics.samples} 个测试样本`;
  el.distUp.textContent = pct(report.distribution.up);
  el.distDown.textContent = pct(report.distribution.down);
  el.distFlat.textContent = pct(report.distribution.flat);
  el.backtestNote.textContent = explainBacktest(report.metrics);
}

function backtestReport(candles) {
  const rows = buildFeatures(candles, CONFIG.horizonHours, CONFIG.moveThreshold).filter((row) => row.realized);
  if (rows.length < 300) throw new Error(`回测样本太少：${rows.length}`);
  const split = Math.floor(rows.length * 0.7);
  const trainCandles = candles.slice(0, split + 30);
  const testRows = rows.slice(split);
  const model = trainRuleModel(trainCandles, CONFIG.horizonHours, CONFIG.moveThreshold);
  return {
    metrics: evaluate(testRows, model.upThreshold, model.downThreshold, model.moveThreshold),
    distribution: realizedDistribution(testRows),
    model
  };
}

function buildFeatures(candles, horizonHours, moveThreshold) {
  const closes = candles.map((c) => c.close);
  const highs = candles.map((c) => c.high);
  const lows = candles.map((c) => c.low);
  const volumes = candles.map((c) => c.volume);
  const rows = [];
  for (let i = 30; i < candles.length; i += 1) {
    let futureReturn = null;
    let realized = null;
    if (i + horizonHours < candles.length) {
      futureReturn = closes[i + horizonHours] / closes[i] - 1;
      realized = classifyReturn(futureReturn, moveThreshold);
    }
    const detail = scoreDetail(i, closes, highs, lows, volumes);
    rows.push({ index: i, close: closes[i], futureReturn, realized, score: detail.score, detail });
  }
  return rows;
}

function trainRuleModel(candles, horizonHours, moveThreshold) {
  const rows = buildFeatures(candles, horizonHours, moveThreshold).filter((row) => row.realized);
  if (rows.length < 300) throw new Error("历史样本太少，无法训练模型。");
  const split = Math.floor(rows.length * 0.7);
  const validation = rows.slice(split);
  let best = null;
  for (let n = 20; n <= 250; n += 5) {
    const threshold = n / 100;
    const metrics = evaluate(validation, threshold, -threshold, moveThreshold);
    if (metrics.signalCount < Math.max(20, Math.floor(validation.length * 0.03))) continue;
    const objective = metrics.directionPrecision * 0.75 + Math.min(metrics.coverage, 0.25) * 0.2 + metrics.flatAccuracy * 0.05;
    if (!best || objective > best.objective) best = { objective, threshold, metrics };
  }
  const threshold = best ? best.threshold : 1;
  const metrics = evaluate(validation, threshold, -threshold, moveThreshold);
  return {
    upThreshold: threshold,
    downThreshold: -threshold,
    moveThreshold,
    horizonHours,
    directionPrecision: metrics.directionPrecision,
    coverage: metrics.coverage,
    flatAccuracy: metrics.flatAccuracy
  };
}

function predict(candles, model) {
  const row = buildFeatures(candles, model.horizonHours, model.moveThreshold).slice(-1)[0];
  const reasons = reasonsFromDetail(row.detail);
  if (row.score >= model.upThreshold) {
    return { signal: "UP", text: "预计 4 小时后相对当前价格上涨 0.5% 以上。", score: row.score, price: row.close, reasons };
  }
  if (row.score <= model.downThreshold) {
    return { signal: "DOWN", text: "预计 4 小时后相对当前价格下跌 0.5% 以上。", score: row.score, price: row.close, reasons };
  }
  return { signal: "FLAT", text: "预计 4 小时后在当前价格 ±0.5% 范围内波动。", score: row.score, price: row.close, reasons };
}

function evaluate(rows, upThreshold, downThreshold, moveThreshold) {
  let signalCount = 0;
  let signalCorrect = 0;
  let flatCount = 0;
  let flatCorrect = 0;
  for (const row of rows) {
    const pred = classifyScore(row.score, upThreshold, downThreshold);
    if (pred === "UP" || pred === "DOWN") {
      signalCount += 1;
      if (pred === row.realized) signalCorrect += 1;
    } else {
      flatCount += 1;
      if (Math.abs(row.futureReturn == null ? 0 : row.futureReturn) < moveThreshold) flatCorrect += 1;
    }
  }
  const total = rows.length || 1;
  return {
    directionPrecision: signalCount ? signalCorrect / signalCount : 0,
    coverage: signalCount / total,
    flatAccuracy: flatCount ? flatCorrect / flatCount : 0,
    signalCount,
    samples: rows.length
  };
}

function scoreDetail(i, closes, highs, lows, volumes) {
  const vol = stdReturns(closes, i, 24);
  const mom1 = ret(closes, i, 1);
  const mom4 = ret(closes, i, 4);
  const mom12 = ret(closes, i, 12);
  const mom24 = ret(closes, i, 24);
  const rsiValue = rsi(closes, i, 14);
  const volumeZ = zscore(volumes, i, 24);
  const position = rangePosition(closes[i], highs.slice(i - 24, i + 1), lows.slice(i - 24, i + 1));
  const trend = 0.35 * squash(mom4, vol) + 0.25 * squash(mom12, vol) + 0.15 * squash(mom24, vol);
  const impulse = 0.15 * squash(mom1, vol);
  const rsiComponent = 0.2 * ((rsiValue - 50) / 50);
  const volumeComponent = 0.08 * clamp(volumeZ, -2, 2);
  const rangeComponent = 0.12 * ((position - 0.5) * 2);
  const score = trend + impulse + rsiComponent + volumeComponent + rangeComponent;
  return {
    score: Number.isFinite(score) ? score : 0,
    mom1,
    mom4,
    mom12,
    mom24,
    rsi: rsiValue,
    volumeZ,
    position,
    volatility: vol
  };
}

function reasonsFromDetail(detail) {
  return [
    { name: "4小时动量", value: signedPct(detail.mom4) },
    { name: "12小时动量", value: signedPct(detail.mom12) },
    { name: "24小时趋势", value: signedPct(detail.mom24) },
    { name: "RSI", value: detail.rsi.toFixed(1) },
    { name: "成交量强度", value: `${detail.volumeZ.toFixed(2)}σ` },
    { name: "24小时区间位置", value: pct(detail.position) }
  ];
}

function realizedDistribution(rows) {
  const total = rows.length || 1;
  let up = 0;
  let down = 0;
  let flat = 0;
  for (const row of rows) {
    if (row.realized === "UP") up += 1;
    else if (row.realized === "DOWN") down += 1;
    else flat += 1;
  }
  return { up: up / total, down: down / total, flat: flat / total };
}

function drawChart(candles) {
  const canvas = el.priceChart;
  const ctx = canvas.getContext("2d");
  const width = canvas.width;
  const height = canvas.height;
  ctx.clearRect(0, 0, width, height);
  if (!candles.length) return;
  const closes = candles.map((c) => c.close);
  const min = Math.min(...closes);
  const max = Math.max(...closes);
  const pad = 24;
  ctx.strokeStyle = "#2d363f";
  ctx.lineWidth = 1;
  for (let i = 0; i < 4; i += 1) {
    const y = pad + ((height - pad * 2) * i) / 3;
    ctx.beginPath();
    ctx.moveTo(pad, y);
    ctx.lineTo(width - pad, y);
    ctx.stroke();
  }
  ctx.strokeStyle = closes[closes.length - 1] >= closes[0] ? "#39c980" : "#ff6470";
  ctx.lineWidth = 4;
  ctx.beginPath();
  closes.forEach((price, index) => {
    const x = pad + ((width - pad * 2) * index) / Math.max(1, closes.length - 1);
    const y = height - pad - ((price - min) / Math.max(1, max - min)) * (height - pad * 2);
    if (index === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function classifyScore(value, upThreshold, downThreshold) {
  if (value >= upThreshold) return "UP";
  if (value <= downThreshold) return "DOWN";
  return "FLAT";
}

function classifyReturn(value, threshold) {
  if (value >= threshold) return "UP";
  if (value <= -threshold) return "DOWN";
  return "FLAT";
}

function ret(closes, i, period) {
  return closes[i] / closes[i - period] - 1;
}

function stdReturns(closes, i, period) {
  const vals = [];
  for (let j = i - period + 1; j <= i; j += 1) vals.push(ret(closes, j, 1));
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
  return Math.max(Math.sqrt(variance), 0.0001);
}

function rsi(closes, i, period) {
  let gains = 0;
  let losses = 0;
  for (let j = i - period + 1; j <= i; j += 1) {
    const delta = closes[j] - closes[j - 1];
    if (delta >= 0) gains += delta;
    else losses -= delta;
  }
  if (losses === 0) return 100;
  return 100 - 100 / (1 + gains / losses);
}

function zscore(values, i, period) {
  const window = values.slice(i - period + 1, i + 1);
  const mean = window.reduce((a, b) => a + b, 0) / window.length;
  const variance = window.reduce((a, b) => a + (b - mean) ** 2, 0) / window.length;
  const std = Math.sqrt(variance);
  return std ? (values[i] - mean) / std : 0;
}

function rangePosition(close, highs, lows) {
  const high = Math.max(...highs);
  const low = Math.min(...lows);
  return high === low ? 0.5 : (close - low) / (high - low);
}

function squash(value, vol) {
  return clamp(value / Math.max(vol, 0.0001), -2, 2) / 2;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function dedupeCandles(candles) {
  const map = new Map(candles.map((c) => [c.openTime, c]));
  return [...map.values()].sort((a, b) => a.openTime - b.openTime);
}

function switchTab(tabId) {
  document.querySelectorAll(".view").forEach((view) => view.classList.toggle("active", view.id === tabId));
  document.querySelectorAll(".tab").forEach((button) => button.classList.toggle("active", button.dataset.tab === tabId));
}

function signalLabel(signal) {
  if (signal === "UP") return "看涨";
  if (signal === "DOWN") return "看跌";
  return "区间波动";
}

function explainBacktest(metrics) {
  if (metrics.signalCount < 20) return "信号次数偏少，胜率参考价值有限。建议拉长回测时长。";
  if (metrics.directionPrecision >= 0.6 && metrics.coverage >= 0.08) return "方向胜率和覆盖率都还可以，但仍需结合 Polymarket 赔率和盘口流动性判断。";
  if (metrics.directionPrecision >= 0.55) return "方向胜率略高于随机，但优势不明显，实盘前需要继续观察。";
  return "当前回测没有显示稳定优势，不建议仅凭这套规则交易。";
}

function showStatus(message) {
  el.statusBanner.hidden = false;
  el.statusBanner.textContent = message;
}

function hideStatus() {
  el.statusBanner.hidden = true;
  el.statusBanner.textContent = "";
}

function readCache() {
  try {
    const raw = localStorage.getItem("btcForecastCache");
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCache(value) {
  localStorage.setItem("btcForecastCache", JSON.stringify(value));
}

function pct(value) {
  return `${(value * 100).toFixed(1)}%`;
}

function signedPct(value) {
  const sign = value > 0 ? "+" : "";
  return `${sign}${(value * 100).toFixed(2)}%`;
}
