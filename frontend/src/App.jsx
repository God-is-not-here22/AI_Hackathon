import './App.css'
import { useMemo, useRef, useState } from 'react'
import { supabase, supabaseConfigured } from './lib/supabase'
import {
  analyzeEye,
  analyzeSkin,
  extractTags,
  needImage,
  normalize,
  scoreUrgency,
  transcribe,
} from './lib/api'

function AppHeader({ step, stepLabel, onReset }) {
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <div className="app-title">
          <strong>MVP Health Workflow</strong>
          <span>{stepLabel}</span>
        </div>
        <div className="stepper" aria-label="Workflow steps">
          <div className={`chip ${step === 0 ? 'active' : ''}`}>0</div>
          <div className={`chip ${step === 1 ? 'active' : ''}`}>1</div>
          <div className={`chip ${step === 5 ? 'active' : ''}`}>5</div>
          <div className={`chip ${step === 6 ? 'active' : ''}`}>6</div>
          <div className={`chip ${step === 8 ? 'active' : ''}`}>8</div>
          {step !== 0 ? (
            <button className="link" onClick={onReset}>
              Start over
            </button>
          ) : null}
        </div>
      </div>
    </header>
  )
}

function App() {
  const [step, setStep] = useState(() =>
    localStorage.getItem('session_id') ? 1 : 0
  ) // 0, 1, 5, 6, 8 (workflow screens)

  // Step 0
  const [language, setLanguage] = useState('English')
  const [district, setDistrict] = useState('')
  const [latitude, setLatitude] = useState(null)
  const [longitude, setLongitude] = useState(null)
  const [sessionId, setSessionId] = useState(() => localStorage.getItem('session_id') || '')
  const [gpsStatus, setGpsStatus] = useState('') // UX only

  // Step 1
  const [textInput, setTextInput] = useState('')
  const [rawText, setRawText] = useState('')
  const [cleanText, setCleanText] = useState('')
  const [tags, setTags] = useState([])
  const [needImg, setNeedImg] = useState(false)
  const [eyeFile, setEyeFile] = useState(null)
  const [skinFile, setSkinFile] = useState(null)
  const [eyeResult, setEyeResult] = useState(null)
  const [skinResult, setSkinResult] = useState(null)

  // Audio record
  const mediaRecorderRef = useRef(null)
  const chunksRef = useRef([])
  const [isRecording, setIsRecording] = useState(false)
  const [audioBlob, setAudioBlob] = useState(null)

  // Step 6
  const [painLevel, setPainLevel] = useState('none')
  const [duration, setDuration] = useState('<1 day')
  const [worsening, setWorsening] = useState(false)
  const [dangerSigns, setDangerSigns] = useState([])
  const [dailyActivityAffected, setDailyActivityAffected] = useState(false)

  // Result (Step 8)
  const [urgency, setUrgency] = useState(null)
  const [score, setScore] = useState(0)
  const [ashaMessage, setAshaMessage] = useState('')
  const [redirectNote, setRedirectNote] = useState('')

  const canSubmitStep0 = useMemo(() => {
    const hasDistrict = district.trim().length > 0
    const hasGps = latitude != null && longitude != null
    return hasDistrict || hasGps
  }, [district, latitude, longitude])

  const stepLabel = useMemo(() => {
    if (step === 0) return 'Step 0'
    if (step === 1) return 'Step 1'
    if (step === 5) return 'Step 5'
    if (step === 6) return 'Step 6'
    return 'Step 8'
  }, [step])

  async function onCreateSession(e) {
    e.preventDefault()
    if (!supabaseConfigured || !supabase) {
      alert('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.')
      return
    }
    const payload = {
      language,
      district: district.trim() || null,
      latitude,
      longitude,
      created_at: new Date().toISOString(),
    }
    const { data, error } = await supabase
      .from('sessions')
      .insert({
        language: payload.language,
        district: payload.district,
        latitude: payload.latitude,
        longitude: payload.longitude,
        created_at: payload.created_at,
      })
      .select('session_id')
      .single()
    if (error) {
      const msg = error.message || 'Supabase error.'
      if (msg.includes("Could not find the table 'public.sessions'")) {
        alert(
          "Supabase table not found.\n\nRun `supabase/schema.sql` in Supabase SQL editor, then in Supabase Dashboard go to Settings → API and click Reload schema (schema cache), then retry."
        )
      } else {
        alert(msg)
      }
      return
    }
    localStorage.setItem('session_id', data.session_id)
    setSessionId(data.session_id)
    setStep(1)
  }

  async function onUseGps() {
    if (!navigator.geolocation) {
      setGpsStatus('GPS not available in this browser.')
      return
    }
    if (!window.isSecureContext) {
      setGpsStatus('GPS requires a secure context (https) or localhost.')
      return
    }
    setGpsStatus('Requesting location permission…')
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords
        setLatitude(latitude)
        setLongitude(longitude)
        setDistrict('')
        setGpsStatus('GPS saved (latitude + longitude).')
        try {
          // Best-effort reverse geocode (free). If blocked, fall back to coords.
          const url = new URL('https://nominatim.openstreetmap.org/reverse')
          url.searchParams.set('format', 'jsonv2')
          url.searchParams.set('lat', String(latitude))
          url.searchParams.set('lon', String(longitude))
          const res = await fetch(url.toString(), {
            headers: { Accept: 'application/json' },
          })
          if (!res.ok) throw new Error(`reverse geocode failed (${res.status})`)
          const json = await res.json()
          const addr = json.address || {}
          const guessed =
            addr.state_district || addr.county || addr.district || addr.city_district || addr.city
          if (guessed) {
            setGpsStatus(`GPS saved. Detected: ${String(guessed)}`)
          } else {
            setGpsStatus('GPS saved. District name not detected.')
          }
        } catch {
          setGpsStatus('GPS saved. District name not detected.')
        }
      },
      (err) => {
        if (err.code === 1) setGpsStatus('Permission denied. Allow location access and retry.')
        else if (err.code === 2) setGpsStatus('Location unavailable. Try again.')
        else if (err.code === 3) setGpsStatus('Location timed out. Try again.')
        else setGpsStatus(err.message || 'GPS error.')
      },
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 }
    )
  }

  function clearGps() {
    setLatitude(null)
    setLongitude(null)
    setGpsStatus('')
  }

  function openHealthCentreRedirect() {
    const hasGps = latitude != null && longitude != null
    let url = ''
    if (hasGps) {
      url = 'https://www.google.com/maps/search/hospital+near+me'
    } else {
      const d = district.trim()
      const enc = encodeURIComponent(d).replace(/%20/g, '+')
      url = `https://www.google.com/maps/search/hospital+in+${enc}`
    }
    window.open(url, '_blank', 'noopener,noreferrer')
    setRedirectNote('Redirecting to Google Maps in a new tab.')
  }

  async function startRecording() {
    setAudioBlob(null)
    chunksRef.current = []
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
    const mr = new MediaRecorder(stream)
    mediaRecorderRef.current = mr
    mr.ondataavailable = (evt) => {
      if (evt.data && evt.data.size > 0) chunksRef.current.push(evt.data)
    }
    mr.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' })
      setAudioBlob(blob)
      stream.getTracks().forEach((t) => t.stop())
      setIsRecording(false)
    }
    mr.start()
    setIsRecording(true)
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop()
    }
  }

  async function onSubmitInput(e) {
    e.preventDefault()
    if (!sessionId) {
      alert('Missing session.')
      return
    }
    if (!textInput.trim() && !audioBlob) {
      alert('Enter text or record audio.')
      return
    }

    try {
      const t = await transcribe({ text: textInput.trim(), audioBlob })
      setRawText(t.raw_text || '')

      const n = await normalize(t.raw_text || '')
      setCleanText(n.clean_text || '')

      const ex = await extractTags(n.clean_text || '')
      setTags(ex.tags || [])

      const ni = await needImage(ex.tags || [])
      setNeedImg(Boolean(ni.need_image))

      setEyeFile(null)
      setSkinFile(null)
      setEyeResult(null)
      setSkinResult(null)

      if (ni.need_image) setStep(5)
      else setStep(6)
    } catch (err) {
      alert(err.message || String(err))
    }
  }

  async function onSubmitImages(e) {
    e.preventDefault()
    try {
      const tagSet = new Set(tags || [])
      const needsEye = tagSet.has('eye_redness') || tagSet.has('vision_problem')
      const needsSkin = tagSet.has('skin_lesion') || tagSet.has('swelling') || tagSet.has('bleeding')

      let eye = null
      let skin = null

      if (needsEye) {
        if (!eyeFile) {
          alert('Please upload an eye image.')
          return
        }
        eye = await analyzeEye(eyeFile)
        setEyeResult(eye)
      }

      if (needsSkin) {
        if (!skinFile) {
          alert('Please upload a skin/lesion image.')
          return
        }
        skin = await analyzeSkin(skinFile)
        setSkinResult(skin)
      }

      if (!needsEye && !needsSkin) {
        // need_image may be triggered by bleeding/swelling; proceed without model calls
      }

      setStep(6)
    } catch (err) {
      alert(err.message || String(err))
    }
  }

  async function onSubmitFollowups(e) {
    e.preventDefault()
    try {
      const result = await scoreUrgency({
        session_id: sessionId,
        raw_text: rawText,
        clean_text: cleanText,
        tags,
        need_image: needImg,
        eye_abnormal: eyeResult?.abnormal ?? null,
        eye_confidence: eyeResult?.confidence ?? null,
        skin_abnormal: skinResult?.abnormal ?? null,
        skin_confidence: skinResult?.confidence ?? null,
        pain_level: painLevel,
        duration,
        worsening,
        danger_signs: dangerSigns,
        daily_activity_affected: dailyActivityAffected,
      })

      setUrgency(result.urgency)
      setScore(result.score)
      setAshaMessage(result.message || '')
      setStep(8)
      setRedirectNote('')
    } catch (err) {
      alert(err.message || String(err))
    }
  }

  function resetAll() {
    localStorage.removeItem('session_id')
    setSessionId('')
    setStep(0)
    setLanguage('English')
    setDistrict('')
    setLatitude(null)
    setLongitude(null)
    setTextInput('')
    setRawText('')
    setCleanText('')
    setTags([])
    setNeedImg(false)
    setEyeFile(null)
    setSkinFile(null)
    setEyeResult(null)
    setSkinResult(null)
    setAudioBlob(null)
    setPainLevel('none')
    setDuration('<1 day')
    setWorsening(false)
    setDangerSigns([])
    setDailyActivityAffected(false)
    setUrgency(null)
    setScore(0)
    setAshaMessage('')
    setRedirectNote('')
  }

  if (step === 0) {
    return (
      <div className="app-shell">
        <AppHeader step={step} stepLabel={stepLabel} onReset={resetAll} />

        <main className="card">
          <h2 className="card-title">Step 0 — Language & Location</h2>

          <form className="form" onSubmit={onCreateSession}>
            {!supabaseConfigured ? (
              <div className="notice">
                Missing frontend env vars: <b>VITE_SUPABASE_URL</b> and <b>VITE_SUPABASE_ANON_KEY</b>.
              </div>
            ) : null}

            <label className="field">
              <div className="label">Language</div>
              <select value={language} onChange={(e) => setLanguage(e.target.value)}>
                <option>Hindi</option>
                <option>Tamil</option>
                <option>Telugu</option>
                <option>English</option>
              </select>
            </label>

            <label className="field">
              <div className="label">Location via GPS (latitude + longitude) OR manual district</div>
              <input
                value={district}
                onChange={(e) => setDistrict(e.target.value)}
                placeholder="e.g. Pune"
              />
              <div className="row">
                <button type="button" className="secondary" onClick={onUseGps}>
                  Use GPS
                </button>
                <button type="button" className="secondary" onClick={clearGps}>
                  Clear GPS
                </button>
                {gpsStatus ? <div className="muted">{gpsStatus}</div> : null}
              </div>
              {latitude != null && longitude != null ? (
                <div className="muted">
                  GPS: {latitude.toFixed(6)}, {longitude.toFixed(6)}
                </div>
              ) : null}
            </label>

            <button type="submit" disabled={!canSubmitStep0 || !supabaseConfigured}>
              Continue
            </button>
          </form>
        </main>
      </div>
    )
  }

  if (step === 1) {
    return (
      <div className="app-shell">
        <AppHeader step={step} stepLabel={stepLabel} onReset={resetAll} />

        <main className="card">
          <h2 className="card-title">Step 1 — User Input (Text or Voice)</h2>

          <form className="form" onSubmit={onSubmitInput}>
            <label className="field">
              <div className="label">Text input</div>
              <textarea
                value={textInput}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="Describe symptoms in your own words"
              />
            </label>

            <div className="row">
              {!isRecording ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => startRecording().catch((e) => alert(e.message || String(e)))}
                >
                  Record audio
                </button>
              ) : (
                <button type="button" className="danger" onClick={stopRecording}>
                  Stop recording
                </button>
              )}

              <div className="muted">
                {audioBlob ? `Audio ready (${Math.round(audioBlob.size / 1024)} KB)` : 'No audio'}
              </div>
            </div>

            <button type="submit">Submit</button>
          </form>
        </main>
      </div>
    )
  }

  if (step === 5) {
    return (
      <div className="app-shell">
        <AppHeader step={step} stepLabel={stepLabel} onReset={resetAll} />

        <main className="card">
          <h2 className="card-title">Step 5 — Image Upload</h2>

          <div className="preview">
            <div className="label">Clean symptom English</div>
            <div className="preview-text">{cleanText || '(empty)'}</div>
          </div>

          <div className="preview">
            <div className="label">Tags</div>
            <div className="preview-text">{(tags || []).join(', ') || '(none)'}</div>
          </div>

          <form className="form" onSubmit={onSubmitImages}>
            {(tags.includes('eye_redness') || tags.includes('vision_problem')) && (
              <label className="field">
                <div className="label">Eye image</div>
                <input type="file" accept="image/*" onChange={(e) => setEyeFile(e.target.files?.[0] || null)} />
              </label>
            )}

            {(tags.includes('skin_lesion') || tags.includes('swelling') || tags.includes('bleeding')) && (
              <label className="field">
                <div className="label">Skin / lesion image</div>
                <input type="file" accept="image/*" onChange={(e) => setSkinFile(e.target.files?.[0] || null)} />
              </label>
            )}

            <button type="submit">Analyze images</button>
          </form>
        </main>
      </div>
    )
  }

  if (step === 6) {
    return (
      <div className="app-shell">
        <AppHeader step={step} stepLabel={stepLabel} onReset={resetAll} />

        <main className="card">
          <h2 className="card-title">Step 6 — Follow-up Questions</h2>

          <div className="preview">
            <div className="label">Clean symptom English</div>
            <div className="preview-text">{cleanText || '(empty)'}</div>
          </div>

          <form className="form" onSubmit={onSubmitFollowups}>
            <label className="field">
              <div className="label">Pain level</div>
              <select value={painLevel} onChange={(e) => setPainLevel(e.target.value)}>
                <option value="none">none</option>
                <option value="mild">mild</option>
                <option value="moderate">moderate</option>
                <option value="severe">severe</option>
              </select>
            </label>

            <label className="field">
              <div className="label">Duration</div>
              <select value={duration} onChange={(e) => setDuration(e.target.value)}>
                <option value="<1 day">&lt;1 day</option>
                <option value="1–3 days">1–3 days</option>
                <option value=">3 days">&gt;3 days</option>
              </select>
            </label>

            <label className="field checkbox">
              <input
                type="checkbox"
                checked={worsening}
                onChange={(e) => setWorsening(e.target.checked)}
              />
              <span>Getting worse? yes / no</span>
            </label>

            <div className="field">
              <div className="label">Danger signs? (checkbox)</div>
              {[
                'trouble breathing',
                'sudden vision loss',
                'uncontrolled bleeding',
                'loss of consciousness',
                'seizure',
                'sudden one-sided weakness',
              ].map((d) => (
                <label key={d} className="field checkbox">
                  <input
                    type="checkbox"
                    checked={dangerSigns.includes(d)}
                    onChange={(e) => {
                      setDangerSigns((prev) => {
                        const next = new Set(prev)
                        if (e.target.checked) next.add(d)
                        else next.delete(d)
                        return Array.from(next)
                      })
                    }}
                  />
                  <span>{d}</span>
                </label>
              ))}
            </div>

            <label className="field checkbox">
              <input
                type="checkbox"
                checked={dailyActivityAffected}
                onChange={(e) => setDailyActivityAffected(e.target.checked)}
              />
              <span>Daily activity affected? yes / no</span>
            </label>

            <button type="submit">Submit answers</button>
          </form>
        </main>
      </div>
    )
  }

  // Step 8
  return (
    <div className="app-shell">
      <AppHeader step={step} stepLabel={stepLabel} onReset={resetAll} />

      <main className="card">
        <h2 className="card-title">Step 8 — Action</h2>

        <div className="badge-row">
          <div className={`badge ${urgency || ''}`}>{urgency || '-'}</div>
          <div className="muted">Score: {score}</div>
        </div>

        {urgency === 'LOW' && (
          <div className="section">
            <div className="section-title">Home advice (static)</div>
            <ul className="list">
              <li>Rest and avoid heavy activity.</li>
              <li>Drink water regularly.</li>
              <li>Monitor symptoms.</li>
              <li>Seek help if danger signs appear.</li>
            </ul>
          </div>
        )}

        {urgency === 'MID' && (
          <div className="section">
            <div className="section-title">Connect to Doctor (static mock list)</div>
            <ul className="list">
              <li>Dr. A — General Physician</li>
              <li>Dr. B — Community Clinic</li>
              <li>Dr. C — Tele-consult</li>
            </ul>
          </div>
        )}

        {urgency === 'HIGH' && (
          <div className="section">
            <div className="section-title">Find nearest health centre</div>
            {ashaMessage ? <div className="notice">{ashaMessage}</div> : null}
            <div className="muted">
              You will be redirected to Google Maps to search for a nearby hospital.
            </div>
            <div className="row">
              <button type="button" onClick={openHealthCentreRedirect}>
                Find nearest health centre
              </button>
              {redirectNote ? <div className="muted">{redirectNote}</div> : null}
            </div>
          </div>
        )}
      </main>
    </div>
  )
}

export default App
