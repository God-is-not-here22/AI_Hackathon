const API_BASE = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000'

async function httpJson(path, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(text || `HTTP ${res.status}`)
  }
  return await res.json()
}

export async function transcribe({ text, audioBlob }) {
  const fd = new FormData()
  if (text) fd.append('text', text)
  if (audioBlob) {
    const t = (audioBlob.type || '').toLowerCase()
    const ext =
      t.includes('webm') ? 'webm' : t.includes('ogg') ? 'ogg' : t.includes('mp4') ? 'mp4' : 'wav'
    fd.append('audio', audioBlob, `audio.${ext}`)
  }

  const res = await fetch(`${API_BASE}/transcribe`, { method: 'POST', body: fd })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(t || `HTTP ${res.status}`)
  }
  return await res.json()
}

export async function normalize(raw_text) {
  return await httpJson('/normalize', { raw_text })
}

export async function extractTags(clean_text) {
  return await httpJson('/extract_tags', { clean_text })
}

export async function needImage(tags) {
  return await httpJson('/need_image', { tags })
}

export async function analyzeEye(file) {
  const fd = new FormData()
  fd.append('image', file)
  const res = await fetch(`${API_BASE}/analyze_eye`, { method: 'POST', body: fd })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(t || `HTTP ${res.status}`)
  }
  return await res.json()
}

export async function analyzeSkin(file) {
  const fd = new FormData()
  fd.append('image', file)
  const res = await fetch(`${API_BASE}/analyze_skin`, { method: 'POST', body: fd })
  if (!res.ok) {
    const t = await res.text()
    throw new Error(t || `HTTP ${res.status}`)
  }
  return await res.json()
}

export async function scoreUrgency(payload) {
  return await httpJson('/score', payload)
}

