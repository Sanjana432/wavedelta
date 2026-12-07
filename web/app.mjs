const byId = (id) => document.getElementById(id);
const form = byId('controls');
const button = byId('compare');
const status = byId('status');
const source = byId('source');
const results = byId('results');
const worker = new Worker('/worker.mjs', { type: 'module' });
let sequence = 0;
let downloadable;

const integer = new Intl.NumberFormat('en-US');
const milliseconds = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const b = (amount) => integer.format(amount) + ' B';

function draw(points) {
  const canvas = byId('plot');
  const context = canvas.getContext('2d');
  if (!context) return;
  const { width, height } = canvas;
  const min = Math.min(...points.map((point) => point.min));
  const max = Math.max(...points.map((point) => point.max));
  const margin = 4;
  const chartWidth = width - margin * 2;
  const chartHeight = height - margin * 2;
  const y = (value) => max === min ? height / 2 : height - margin - (value - min) / (max - min) * chartHeight;
  context.clearRect(0, 0, width, height);
  context.strokeStyle = '#27434a';
  context.lineWidth = 1;
  for (const fraction of [.25, .5, .75]) {
    const row = margin + chartHeight * fraction;
    context.beginPath();
    context.moveTo(margin, row);
    context.lineTo(width - margin, row);
    context.stroke();
  }
  context.strokeStyle = '#72e6cf';
  context.lineWidth = 2;
  context.beginPath();
  points.forEach((point, index) => {
    const x = margin + (index + .5) * chartWidth / points.length;
    context.moveTo(x, y(point.max) - 1);
    context.lineTo(x, y(point.min) + 1);
  });
  context.stroke();
  byId('chart-desc').textContent = 'Minimum ' + integer.format(min) + ' · maximum ' + integer.format(max) + ' · min/max envelope across the sample order.';
}

function submit() {
  const file = source.files[0];
  button.disabled = true;
  results.hidden = true;
  downloadable = undefined;
  status.textContent = 'Encoding and checking every reading…';
  status.dataset.error = 'false';
  worker.postMessage({
    id: ++sequence, profile: byId('profile').value, count: +byId('count').value,
    seed: +byId('seed').value, chunk: +byId('chunk').value, file,
  });
}

function error(message) {
  status.textContent = message;
  status.dataset.error = 'true';
  button.disabled = false;
}

worker.addEventListener('message', ({ data }) => {
  if (data.id !== sequence) return;
  if (data.error) return error(data.error);
  const { stats, rawBytes, frameBytes, encodeMs, decodeMs, points, frame } = data;
  const percent = Math.abs((rawBytes - frameBytes) / rawBytes * 100).toFixed(1);
  byId('context').textContent = integer.format(stats.count) + ' readings · up to ' + stats.chunkSize + ' per chunk';
  byId('raw').textContent = b(rawBytes);
  byId('stored').textContent = b(frameBytes);
  for (const [name, value] of [['raw-meter', rawBytes], ['stored-meter', frameBytes]]) {
    const meter = byId(name);
    meter.max = Math.max(rawBytes, frameBytes);
    meter.value = value;
  }
  byId('change').textContent = rawBytes === frameBytes ? '0%' : percent + '% ' + (frameBytes < rawBytes ? 'smaller' : 'larger');
  byId('change').dataset.expanded = String(frameBytes > rawBytes);
  byId('modes').textContent = stats.raw + ' raw · ' + stats.delta + ' delta · ' + stats.secondOrder + ' delta-of-delta';
  byId('largest').textContent = 'Largest stored chunk: ' + b(stats.maxStored) + ' including metadata.';
  byId('timing').textContent = milliseconds.format(encodeMs) + ' ms encode · ' + milliseconds.format(decodeMs) + ' ms decode.';
  downloadable = frame;
  results.hidden = false;
  draw(points);
  status.textContent = 'Every decoded reading matches its input.';
  button.disabled = false;
});

worker.addEventListener('error', () => error('The local worker could not load. Check that the codec was built.'));
form.addEventListener('submit', (event) => { event.preventDefault(); submit(); });
function updateSource() {
  const custom = source.files.length > 0;
  for (const id of ['profile', 'count', 'seed']) byId(id).disabled = custom;
  byId('sample-reset').hidden = !custom;
  form.requestSubmit();
}
source.addEventListener('change', updateSource);
byId('sample-reset').addEventListener('click', () => {
  source.value = '';
  updateSource();
  byId('profile').focus();
});
byId('export').addEventListener('click', () => {
  if (!downloadable) return;
  const url = URL.createObjectURL(new Blob([downloadable], { type: 'application/octet-stream' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'telemetry.wvd';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
submit();
