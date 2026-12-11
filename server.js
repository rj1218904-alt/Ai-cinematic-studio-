import express from 'express';

const app = express();
app.use(express.json({ limit: '15mb' }));

const API_BASE = 'https://apihub.agnes-ai.com';
const MODEL = 'agnes-video-2.5-flash';
const apiKey = process.env.AGNES_API_KEY;

app.get('/health', (_req, res) => res.json({ ok: true, service: 'AI Cinematic Studio API' }));

app.post('/api/generate', async (req, res) => {
  if (!apiKey) return res.status(503).json({ message: 'Server owner has not configured AGNES_API_KEY yet.' });
  const { prompt, style = 'Cinematic', duration_seconds = 8, aspect_ratio = '9:16', image_data_url } = req.body || {};
  if (typeof prompt !== 'string' || !prompt.trim()) return res.status(400).json({ message: 'A video prompt is required.' });
  const seconds = Number(duration_seconds);
  if (!Number.isInteger(seconds) || seconds < 4 || seconds > 12) return res.status(400).json({ message: 'Duration must be between 4 and 12 seconds.' });
  if (!['9:16', '16:9', '1:1'].includes(aspect_ratio)) return res.status(400).json({ message: 'Unsupported aspect ratio.' });

  const styleGuide = {
    Realistic: 'Photorealistic live-action look, natural human movement, realistic lighting and textures.',
    Anime: 'High-quality original Japanese anime aesthetic, expressive animation, detailed backgrounds, fluid motion.',
    Cinematic: 'Premium cinematic film look, dramatic composition, controlled camera movement, atmospheric lighting.'
  }[style] || 'Premium cinematic film look.';
  const finalPrompt = `${prompt.trim()}\nVisual direction: ${styleGuide}\nAvoid flicker, warped anatomy, extra limbs, abrupt cuts, text and watermarks.`;
  const body = {
    model: MODEL,
    prompt: finalPrompt,
    mode: image_data_url ? 'reference' : 'text',
    seconds: String(seconds),
    size: '720P',
    aspect_ratio,
    n: 1
  };
  if (image_data_url) {
    if (typeof image_data_url !== 'string' || !image_data_url.startsWith('data:image/')) return res.status(400).json({ message: 'Reference image must be a valid image data URL.' });
    body.images = [image_data_url];
  }

  try {
    const upstream = await fetch(`${API_BASE}/v1/videos`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) {
      const message = data.message || data.error?.message || `Video provider returned HTTP ${upstream.status}`;
      return res.status(upstream.status === 429 ? 429 : upstream.status).json({ message, provider_status: upstream.status });
    }
    const videoId = data.video_id || data.id || data.task_id;
    if (!videoId) return res.status(502).json({ message: 'Provider did not return a video job ID.', provider_response: data });
    return res.json({ job_id: String(videoId), status: data.status || 'processing' });
  } catch (error) {
    return res.status(502).json({ message: `Could not reach video provider: ${error.message}` });
  }
});

app.get('/api/jobs/:jobId', async (req, res) => {
  if (!apiKey) return res.status(503).json({ message: 'Server owner has not configured AGNES_API_KEY yet.' });
  try {
    const url = new URL(`${API_BASE}/agnesapi`);
    url.searchParams.set('video_id', req.params.jobId);
    url.searchParams.set('model_name', MODEL);
    const upstream = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}` } });
    const data = await upstream.json().catch(() => ({}));
    if (!upstream.ok) return res.status(upstream.status).json({ message: data.message || `Provider returned HTTP ${upstream.status}` });
    const state = String(data.status || '').toLowerCase();
    if (state === 'completed' && data.url) return res.json({ status: 'completed', progress: 100, video_url: data.url });
    if (state === 'failed') return res.json({ status: 'failed', message: data.message || data.error || 'Video generation failed.' });
    return res.json({ status: state || 'processing', progress: data.progress ?? null });
  } catch (error) {
    return res.status(502).json({ message: `Could not check video job: ${error.message}` });
  }
});

const port = Number(process.env.PORT || 8080);
app.listen(port, '0.0.0.0', () => console.log(`AI Cinematic Studio API listening on ${port}`));
