import os
import shutil
import tempfile
from typing import Any, Dict, List, Optional, Set

from fastapi import FastAPI, File, Form, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi import HTTPException
from pydantic import BaseModel

try:
    from supabase import create_client  # type: ignore
except Exception:
    create_client = None  # type: ignore


app = FastAPI()

_default_origins = ["http://localhost:5173", "http://127.0.0.1:5173"]
_origins_raw = os.getenv("FRONTEND_ORIGINS") or os.getenv("FRONTEND_ORIGIN") or ""
FRONTEND_ORIGINS = (
    [o.strip() for o in _origins_raw.split(",") if o.strip()] if _origins_raw else _default_origins
)
app.add_middleware(
    CORSMiddleware,
    allow_origins=FRONTEND_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


SUPABASE_URL = os.getenv("SUPABASE_URL", "")
SUPABASE_KEY = os.getenv("SUPABASE_KEY", "")
supabase = None
if create_client and SUPABASE_URL and SUPABASE_KEY:
    supabase = create_client(SUPABASE_URL, SUPABASE_KEY)


_whisper_model = None


def transcribe_audio_file(path: str) -> str:
    global _whisper_model
    if shutil.which("ffmpeg") is None:
        raise HTTPException(
            status_code=500,
            detail="ffmpeg not found. Install ffmpeg to enable audio transcription.",
        )
    try:
        import whisper  # type: ignore
    except Exception as e:
        raise HTTPException(
            status_code=500,
            detail="Whisper is not available. Install backend dependencies.",
        ) from e

    if _whisper_model is None:
        model_name = os.getenv("WHISPER_MODEL", "base")
        _whisper_model = whisper.load_model(model_name)
    try:
        result = _whisper_model.transcribe(path)
        text = (result.get("text") or "").strip()
        return text
    except HTTPException:
        raise
    except Exception as e:
        raise HTTPException(
            status_code=400,
            detail=f"Audio transcription failed: {e}",
        ) from e


def llm_normalize_symptom_one_sentence(raw_text: str) -> str:
    # Placeholder "LLM" normalization (no paid APIs).
    # Replace this function with a real local/open-source model later.
    text = (raw_text or "").strip().replace("\n", " ").replace("\r", " ")
    while "  " in text:
        text = text.replace("  ", " ")
    if not text:
        return ""
    # Keep one sentence only (best-effort).
    for sep in [".", "!", "?"]:
        idx = text.find(sep)
        if idx != -1:
            text = text[: idx + 1].strip()
            break
    if text and text[-1] not in ".!?":
        text = text + "."
    return text


class NormalizeIn(BaseModel):
    raw_text: str


class ExtractTagsIn(BaseModel):
    clean_text: str


class NeedImageIn(BaseModel):
    tags: List[str]


class AnalyzeOut(BaseModel):
    abnormal: bool
    confidence: float


class ScoreIn(BaseModel):
    session_id: str
    raw_text: str
    clean_text: str
    tags: List[str]
    need_image: bool
    eye_abnormal: Optional[bool] = None
    eye_confidence: Optional[float] = None
    skin_abnormal: Optional[bool] = None
    skin_confidence: Optional[float] = None
    pain_level: str  # none / mild / moderate / severe
    duration: str  # <1 day / 1–3 days / >3 days
    worsening: bool
    danger_signs: List[str]
    daily_activity_affected: bool


@app.post("/transcribe")
async def transcribe(text: Optional[str] = Form(None), audio: Optional[UploadFile] = File(None)):
    if text and text.strip():
        return {"raw_text": text.strip()}
    if audio is None:
        return {"raw_text": ""}

    suffix = os.path.splitext(audio.filename or "")[1] or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp_path = tmp.name
        tmp.write(await audio.read())

    try:
        raw_text = transcribe_audio_file(tmp_path)
        return {"raw_text": raw_text}
    finally:
        try:
            os.remove(tmp_path)
        except Exception:
            pass


@app.post("/normalize")
async def normalize(payload: NormalizeIn):
    clean = llm_normalize_symptom_one_sentence(payload.raw_text)
    return {"clean_text": clean}

ALLOWED_TAGS: Set[str] = {
    "pain",
    "bone_pain",
    "joint_pain",
    "eye_redness",
    "vision_problem",
    "skin_lesion",
    "swelling",
    "bleeding",
    "fever",
    "vomiting",
    "mobility_difficulty",
}


def extract_tags_rules(clean_text: str) -> List[str]:
    t = (clean_text or "").lower()
    found: Set[str] = set()

    def has_any(keywords: List[str]) -> bool:
        return any(k in t for k in keywords)

    if has_any(["pain", "ache", "hurt", "hurts", "aching", "sore"]):
        found.add("pain")
    if has_any(["bone"]):
        if "pain" in found or "bone pain" in t or "pain" in t:
            found.add("bone_pain")
            found.add("pain")
    if has_any(["joint"]):
        if "pain" in found or "joint pain" in t or "pain" in t:
            found.add("joint_pain")
            found.add("pain")

    if has_any(["red eye", "eye redness", "redness in eye", "redness of the eye", "eye is red"]):
        found.add("eye_redness")
    if has_any(["blur", "blurry", "vision", "sight", "vision loss", "cannot see", "can't see"]):
        found.add("vision_problem")

    if has_any(["rash", "lesion", "spots", "spot", "patch", "ulcer", "boil"]):
        found.add("skin_lesion")
    if has_any(["swelling", "swollen", "puffy"]):
        found.add("swelling")
    if has_any(["bleeding", "bleed", "blood"]):
        found.add("bleeding")
    if has_any(["fever", "high temperature", "temperature"]):
        found.add("fever")
    if has_any(["vomit", "vomiting", "throw up"]):
        found.add("vomiting")
    if has_any(["mobility", "walking", "walk", "unable to walk", "hard to walk", "difficulty walking", "movement"]):
        found.add("mobility_difficulty")

    # Only allow explicit tags from the allowed list.
    out = [tag for tag in ALLOWED_TAGS if tag in found]
    # Preserve stable-ish ordering (ALLOWED_TAGS is a set; enforce fixed order):
    order = [
        "pain",
        "bone_pain",
        "joint_pain",
        "eye_redness",
        "vision_problem",
        "skin_lesion",
        "swelling",
        "bleeding",
        "fever",
        "vomiting",
        "mobility_difficulty",
    ]
    out = [t for t in order if t in out]
    return out


@app.post("/extract_tags")
async def extract_tags(payload: ExtractTagsIn):
    return {"tags": extract_tags_rules(payload.clean_text)}


@app.post("/need_image")
async def need_image(payload: NeedImageIn):
    tags = set(payload.tags or [])
    needs = bool(tags.intersection({"eye_redness", "vision_problem", "skin_lesion", "swelling", "bleeding"}))
    return {"need_image": needs}


@app.post("/analyze_eye")
async def analyze_eye(image: UploadFile = File(...)):
    # Placeholder for a real eye model.
    return {"abnormal": False, "confidence": 0.5}


@app.post("/analyze_skin")
async def analyze_skin(image: UploadFile = File(...)):
    # Placeholder for a real skin/lesion model.
    return {"abnormal": False, "confidence": 0.5}


def compute_urgency_and_score(
    pain_level: str,
    duration: str,
    worsening: bool,
    daily_activity_affected: bool,
):
    score = 0
    pain = (pain_level or "").lower().strip()
    if pain == "mild":
        score += 2
    elif pain == "moderate":
        score += 3
    elif pain == "severe":
        score += 4

    dur = (duration or "").strip()
    if dur == "<1 day":
        score += 1
    elif dur == "1–3 days":
        score += 2
    elif dur == ">3 days":
        score += 3

    if worsening:
        score += 2

    if daily_activity_affected:
        score += 3
    if score >= 9:
        return "HIGH", score
    if 5 <= score <= 8:
        return "MID", score
    return "LOW", score


@app.post("/score")
async def score(payload: ScoreIn):
    danger_override = bool(payload.danger_signs)
    vision_override = bool(payload.eye_abnormal is True or payload.skin_abnormal is True)

    urgency, score = compute_urgency_and_score(
        pain_level=payload.pain_level,
        duration=payload.duration,
        worsening=payload.worsening,
        daily_activity_affected=payload.daily_activity_affected,
    )

    if danger_override or vision_override:
        urgency = "HIGH"

    asha_message = "Local health worker notified" if urgency == "HIGH" else None

    if supabase is not None:
        row: Dict[str, Any] = {
            "session_id": payload.session_id,
            "raw_text": payload.raw_text,
            "clean_text": payload.clean_text,
            "tags": payload.tags,
            "need_image": payload.need_image,
            "eye_abnormal": payload.eye_abnormal,
            "eye_confidence": payload.eye_confidence,
            "skin_abnormal": payload.skin_abnormal,
            "skin_confidence": payload.skin_confidence,
            "pain_level": payload.pain_level,
            "duration": payload.duration,
            "worsening": payload.worsening,
            "danger_signs": payload.danger_signs,
            "daily_activity_affected": payload.daily_activity_affected,
            "urgency": urgency,
            "score": score,
            "asha_message": asha_message,
        }
        supabase.table("interactions").insert(row).execute()

    resp: Dict[str, Any] = {"urgency": urgency, "score": score}
    if asha_message:
        resp["message"] = asha_message
    return resp



