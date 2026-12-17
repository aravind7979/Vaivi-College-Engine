import os
import json
import bcrypt
import secrets
import shutil

from .models import User, SessionRecord, College, Document, EmailVerification, PushSubscription
from .database import engine, Sessionlocal, Base, get_db
from .security.password import hash_password, verify_password
from .security.email_service import send_otp_email
from .security.push_service import send_push_to_user
from .ingestion.document_processor import (
    extract_text_from_pdfs,
    tokenize_and_clean,
    process_college_content,
    detect_target_audience,
)
from .indexing.indexer import global_index
from .indexing.spellchecker import correct_query
from sqlalchemy.orm import Session
from datetime import datetime, timedelta
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi import Depends, HTTPException, Response, Request, Query, UploadFile, File, Form, BackgroundTasks
from pydantic import BaseModel
from pathlib import Path

app = FastAPI()

is_prod = os.getenv("ENVIRONMENT", "development") == "production"

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://collegeengine.vaivitechnologies.app",
        "https://vaivitechnologies.app",
    ],
    allow_origin_regex=r"https://.*\.(vercel|vaivitechnologies)\.app",
    allow_headers=["*"],
    allow_methods=["*"],
    allow_credentials=True,
)

@app.get('/')
def msg():
    return{
        "message": "Aravind"
    }

Base.metadata.create_all(bind=engine)

CANONICAL_CATEGORIES = [
    "ALL",
    "OFFICIAL CIRCULARS",
    "ACADEMICS",
    "TIMETABLES",
    "TRAINING & PLACEMENTS",
    "EVENTS & OPPORTUNITIES"
]

CATEGORY_MIGRATION_MAP = {
    "ALL": "ALL",
    "OFFICIAL CIRCULARS": "OFFICIAL CIRCULARS",
    "ACADEMICS": "ACADEMICS",
    "TIMETABLES": "TIMETABLES",
    "TRAINING & PLACEMENTS": "TRAINING & PLACEMENTS",
    "EVENTS & OPPORTUNITIES": "EVENTS & OPPORTUNITIES",
}

CATEGORY_ANCHORS = {
    "TIMETABLES": [
        "timetable", "time table", "schedule", "datesheet", "date sheet", "shift",
        "mid exam", "mid examination", "mid exams", "semester exam", "end exam",
        "lab exam", "practical exam", "internal exam", "external exam", "supplementary",
        "regular exam", "hall ticket", "exam schedule", "examination schedule", "seating",
        "internal", "external", "timing", "mini project", "minor project", "major project", "rtrp", "exams", "exam"
    ],
    "TRAINING & PLACEMENTS": [
        "placement", "placements", "campus drive", "pool drive", "recruit", "recruitment",
        "hiring", "interview", "shortlist", "shortlisted", "drive", "tcs", "infosys",
        "wipro", "cognizant", "capgemini", "virtusa", "accenture", "smart interviews",
        "crt", "package", "lpa", "ctc", "resume", "stipend", "intern", "internship",
        "codevita", "assessment", "aptitude", "job offer", "offer letter", "ppo", "drive", "test"
    ],
    "ACADEMICS": [
        "syllabus", "curriculum", "regulation", "regulations", "r18", "r20", "r22", "r23", "r24", "r25",
        "credit", "credits", "attendance", "condonation", "detention", "detained",
        "shortage of attendance", "academic calendar", "class work", "commencement",
        "course structure", "coursework", "lesson plan", "assignments", "lab manual",
        "unit 1", "unit 2", "unit 3", "unit 4", "unit 5", "outcomes", "academic", "academic year"
    ],
    "EVENTS & OPPORTUNITIES": [
        "event", "events", "organizing", "organized", "fest", "symposium", "workshop",
        "conference", "seminar", "webinar", "cultural", "sports", "cricket", "nss",
        "club", "competition", "prize", "celebration", "celebrations", "annual day",
        "traditional day", "freshers", "farewell", "gathering", "invitation", "inauguration",
        "orientation", "guest lecture", "expert lecture", "exhibition", "hackathon",
        "sih", "smart india hackathon", "alumni", "convocation"
    ],
    "OFFICIAL CIRCULARS": [
        "circular", "notice", "order", "notification", "memorandum", "principal", "admin",
        "office", "holiday", "declared holiday", "dasara", "sankranti", "diwali",
        "reopening", "fee", "tuition", "bus", "transport", "hostel", "dues", "challan",
        "scholarship", "guidelines", "instructions", "fee", "fees"
    ]
}

def normalize_category(cat: str) -> str:
    if not cat:
        return "OFFICIAL CIRCULARS"
    upper = cat.strip().upper()
    return CATEGORY_MIGRATION_MAP.get(upper, "OFFICIAL CIRCULARS")

def detect_categories(title: str, text: str, primary_choice: str = None) -> list[str]:
    content_lower = (text or "").lower()
    title_lower = (title or "").lower()

    cat_scores: dict[str, int] = {}
    for cat_name, anchors in CATEGORY_ANCHORS.items():
        score = 0
        for anchor in anchors:
            if anchor in title_lower:
                score += 3
            elif anchor in content_lower:
                score += 1
        cat_scores[cat_name] = score

    detected_cats = {cat for cat, s in cat_scores.items() if s >= 2}

    if primary_choice:
        norm_primary = normalize_category(primary_choice)
        if norm_primary != "ALL":
            primary_score = cat_scores.get(norm_primary, 0)
            if detected_cats:
                if primary_score >= 1:
                    detected_cats.add(norm_primary)
            else:
                detected_cats.add(norm_primary)

    if not detected_cats:
        detected_cats.add("OFFICIAL CIRCULARS")

    sorted_cats = sorted(list(detected_cats), key=lambda c: cat_scores.get(c, 0), reverse=True)
    return sorted_cats

def get_doc_categories(metadata: dict) -> list[str]:
    cats = metadata.get("categories")
    if cats and isinstance(cats, list) and len(cats) > 0:
        return [normalize_category(c) for c in cats]
    single = metadata.get("category")
    if single:
        return [normalize_category(single)]
    return ["OFFICIAL CIRCULARS"]

@app.on_event("startup")
def startup_index_existing_documents():
    db = Sessionlocal()
    try:
        docs = db.query(Document).all()
        count = 0
        for doc in docs:
            extracted_text = doc.extracted_content or ""
            detected_type = doc.content_type or "pdf"
            file_size_display = "Text Notice"

            if doc.file_path:
                file_disk_path = RAW_DATA_DIR / doc.college_code / Path(doc.file_path).name
                if file_disk_path.exists():
                    try:
                        file_size_display = f"{round(file_disk_path.stat().st_size / 1024, 1)} KB"
                        if not extracted_text:
                            extracted_text, detected_type, primary_url = process_college_content(file_path=file_disk_path)
                            doc.extracted_content = extracted_text
                            doc.content_type = detected_type
                            db.commit()
                    except Exception as e:
                        print(f"Error reading {file_disk_path}: {e}")

            content_tokens = tokenize_and_clean(extracted_text)
            title_tokens = tokenize_and_clean(doc.title)
            all_tokens = list(set(content_tokens + title_tokens))

            file_badge = detected_type.upper()

            detected_cats = detect_categories(doc.title, extracted_text, primary_choice=getattr(doc, "category", None))
            norm_cat = detected_cats[0] if detected_cats else "OFFICIAL CIRCULARS"

            global_index.add_document(
                doc_id=doc.id,
                terms=all_tokens,
                metadata={
                    "id": doc.id,
                    "title": doc.title,
                    "college_code": doc.college_code,
                    "file_path": doc.file_path,
                    "url": doc.url,
                    "content_type": detected_type,
                    "category": norm_cat,
                    "categories": detected_cats,
                    "breadcrumb": f"{doc.college_code} › {norm_cat.lower()}",
                    "snippet": extracted_text[:240] + "..." if extracted_text else doc.title,
                    "content": extracted_text,
                    "file_type": file_badge,
                    "file_size": file_size_display,
                    "department": doc.college_code,
                    "target_branch": doc.target_branch or "ALL",
                    "target_year": doc.target_year or "ALL",
                    "target_section": doc.target_section or "ALL",
                    "updated_date": doc.created_at.strftime("%b %d, %Y") if doc.created_at else "Recent"
                }
            )

            count += 1
        print(f"[Vaivi College Engine] Successfully indexed {count} existing documents on startup.")
    finally:
        db.close()

class SendOtpRequest(BaseModel):
    email: str
    college_code: str

@app.post("/auth/send-otp")
def send_otp(data: SendOtpRequest, background_tasks: BackgroundTasks, db: Session = Depends(get_db)):
    email = data.email.strip().lower()
    college_code = data.college_code.strip().upper()

    college = db.query(College).filter(College.college_code == college_code).first()
    if not college:
        raise HTTPException(status_code=400, detail="Invalid college code, College not registered")

    existing = db.query(User).filter(User.college_code == college_code, User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered in this college.")

    otp = f"{secrets.randbelow(900000) + 100000}"
    expiry = datetime.utcnow() + timedelta(minutes=10)

    db.query(EmailVerification).filter(EmailVerification.email == email, EmailVerification.college_code == college_code).delete()

    verification = EmailVerification(email=email, college_code=college_code, otp_code=otp, expires_at=expiry)
    db.add(verification)
    db.commit()

    background_tasks.add_task(send_otp_email, email, otp, college_code)

    return {
        "message": "Verification code sent to your email.", "email": email
    }

class UserRegisterWithOtp(BaseModel):
    name: str
    college_code: str
    email: str
    password: str
    role: str
    faculty_code: str | None = None
    branch: str | None = "ALL"
    year: str | None = "ALL"
    section: str | None = "ALL"
    otp: str

@app.post("/auth/verify-and-register")
def verify_and_register(user_data: UserRegisterWithOtp, db: Session = Depends(get_db)):
    email = user_data.email.strip().lower()
    college_code = user_data.college_code.strip().upper()
    otp = user_data.otp.strip()

    record = db.query(EmailVerification).filter(
        EmailVerification.email == email,
        EmailVerification.college_code == college_code,
        EmailVerification.otp_code == otp
    ).first()

    if not record:
        raise HTTPException(status_code=400, detail="Invalid verification code. Please check and try again.")

    if record.expires_at < datetime.utcnow():
        db.delete(record)
        db.commit()
        raise HTTPException(status_code=400, detail="Verification code has expired. Please request a new code.")

    db.delete(record)

    status = "approved"
    if user_data.role == "faculty":
        if not user_data.faculty_code:
            raise HTTPException(status_code=400, detail="Faculty ID is required for faculty registration.")
        status = "pending"

    user_branch = (user_data.branch or "ALL").strip().upper()
    user_year = "ALL" if user_data.role == "faculty" else (user_data.year or "ALL").strip().upper()
    user_section = "ALL" if user_data.role == "faculty" else (user_data.section or "ALL").strip().upper()

    new_user = User(
        name=user_data.name.strip(),
        college_code=college_code,
        email=email,
        password_hash=hash_password(user_data.password),
        role=user_data.role,
        faculty_code=user_data.faculty_code.strip() if user_data.faculty_code else None,
        branch=user_branch,
        year=user_year,
        section=user_section,
        status=status
    )
    db.add(new_user)
    db.commit()
    db.refresh(new_user)

    return {
        "message": "Email verified! User registered successfully." if status == "approved" else "Email verified! Verification request sent to College Admin.",
        "user": {
            "id": new_user.id,
            "name": new_user.name,
            "college_code": new_user.college_code,
            "email": new_user.email,
            "role": new_user.role,
            "branch": new_user.branch or "ALL",
            "year": new_user.year or "ALL",
            "section": new_user.section or "ALL",
            "status": new_user.status
        }
    }

class LoginRequest(BaseModel):
    college_code: str
    email: str
    password: str

@app.post("/login")
def login(login_data: LoginRequest, response: Response, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.college_code == login_data.college_code, User.email == login_data.email).first()
    if not user or not verify_password(login_data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid  college code, email or password")
    
    if user.role == "faculty" and user.status != "approved":
        raise HTTPException(status_code=403, detail="Your faculty account is pending verification by your College Admin.")
    session_token=secrets.token_hex(32)
    expiry=datetime.utcnow() + timedelta(days=7)

    session_record = SessionRecord(
        id=session_token,
        user_id=user.id,
        college_code=user.college_code,
        role=user.role,
        expires_at=expiry
    )

    db.add(session_record)
    db.commit()

    response.set_cookie(
        key="session_id", 
        value=session_token,
        httponly=True,
        samesite="none" if is_prod else "lax",
        secure=True if is_prod else False,
        max_age=7*24*3600
    )

    return {
        "message": "Login Successful",
        "user":{
            "id": user.id,
            "name": user.name,
            "college_code": user.college_code,
            "email": user.email,
            "role": user.role,
            "branch": user.branch or "ALL",
            "year": user.year or "ALL",
            "section": user.section or "ALL",
            "status": user.status
        }
    }


@app.get("/me")
def get_current_user(request: Request, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    if not session_id:
        raise HTTPException(status_code=401, detail="Not authenticated, Please log in.")

    session_record = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session_record:
        raise HTTPException(status_code=401, detail="Invalid session")

    if session_record.expires_at < datetime.utcnow():
        db.delete(session_record)
        db.commit()
        raise HTTPException(status_code=401, detail="Session expired. Please log in again.")

    if session_record.role == "admin":
        return{
            "id": 0,
            "name": f"{session_record.college_code} Admin",
            "email": f"admin@{session_record.college_code.lower()}.ac.in",
            "role": "admin",
            "college_code": session_record.college_code,
            "branch": "ALL",
            "year": "ALL",
            "section": "ALL"
        }

    user = db.query(User).filter(User.id == session_record.user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found.")

    return {
        "id": user.id,
        "name": user.name,
        "email": user.email,
        "role": user.role,
        "college_code": user.college_code,
        "branch": user.branch or "ALL",
        "year": user.year or "ALL",
        "section": user.section or "ALL",
        "status": user.status
    }

@app.post("/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    if session_id:
        db.query(SessionRecord).filter(SessionRecord.id == session_id).delete()
        db.commit()

    response.delete_cookie(
        key="session_id",
        samesite="none" if is_prod else "lax",
        secure=True if is_prod else False,
    )
    return{
        "message": "Logged out successfully"
    }

#_____________________________________
KEYWORDS=[
    "vaishnavi", "love", "fastapi", "Smart India Hackathon Last Date", "Mid examination time table for 3rd years", "Smart Interview short listed students", "Fee reumbursement payment status"
]

@app.get("/suggestions")
def get_suggestions(q: str = Query("", description="Query String")):
    if not q.strip():
        return []

    matches = [word for word in KEYWORDS if q.lower() in word.lower()]
    return matches[:8]
#_____________________________________

class AdminLoginRequest(BaseModel):
    college_code: str
    password: str

@app.post("/admin/login")
def admin_login(data: AdminLoginRequest, response: Response, db: Session= Depends(get_db)):
    college = db.query(College).filter(College.college_code == data.college_code).first()
    if not college or not verify_password(data.password, college.admin_password_hash):
        raise HTTPException(status_code=401, detail="Invalid College Code or Admin Password")

    session_token=secrets.token_hex(32)
    session_record = SessionRecord(
        id=session_token,
        user_id=None,
        college_code=college.college_code,
        role="admin",
        expires_at=datetime.utcnow() + timedelta(days=1)
    )

    db.add(session_record)
    db.commit()

    response.set_cookie(
        key="session_id",
        value=session_token,
        httponly=True,
        samesite="none" if is_prod else "lax",
        secure=True if is_prod else False,
        max_age=86400
    )

    return{
        "message": "Admin login successfully",
        "user":{
            "id": 0,
            "name": f"{college.name} Admin",
            "role": "admin", 
            "college_code": college.college_code,
            "branch": "ALL",
            "year": "ALL",
            "section": "ALL"
        }
    }

@app.get("/admin/faculty/pending")
def get_pending_faculty(request: Request, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session or session.role != "admin":
        raise HTTPException(status_code=401, detail="Unauthorized")

    pending = db.query(User).filter(User.college_code == session.college_code, User.role == "faculty", User.status == "pending").all()

    return[
        {
            "id": f.id,
            "name": f.name,
            "email": f.email,
            "college_code": f.college_code,
            "faculty_code": f.faculty_code,
            "created_at": f.created_at.strftime("%Y-%m-%d %H:%M")
        }
        for f in pending
    ]

@app.post("/admin/faculty/{user_id}/approve")
def approve_faculty(user_id: int, request: Request, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session or session.role != "admin":
        raise HTTPException(status_code=401, detail="Unauthorized")

    user = db.query(User).filter(User.id == user_id, User.college_code == session.college_code).first()
    if not user:
        raise HTTPException(status_code=404, detail="Faculty request not found")

    user.status = "approved"
    db.commit()
    return {
        "message": f" Faculty {user.name} approved successfully"
    }

@app.post("/admin/faculty/{user_id}/reject")
def reject_faculty(user_id: int, request: Request, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session or session.role != "admin":
        raise HTTPException(status_code=401, detail="Unauthorized")
    user = db.query(User).filter(User.id == user_id, User.college_code == session.college_code).first()
    if not user:
        raise HTTPException(status_code=404, detail="Faculty request not found")
    user.status = "rejected"
    db.commit()
    return {"message": f"Faculty {user.name} rejected"}

RAW_DATA_DIR = Path(__file__).resolve().parent/"data"/"raw"

def is_audience_match(user_val: str | None, doc_target: str | None) -> bool:
    """Return True if a user's branch/year/section satisfies a document's comma-separated target."""
    if not doc_target or doc_target.strip().upper() == "ALL":
        return True
    if not user_val or user_val.strip().upper() == "ALL":
        return True
    allowed = {item.strip().upper() for item in doc_target.split(",") if item.strip()}
    return user_val.strip().upper() in allowed

def matches_user_filters(
    meta: dict,
    user_college: str,
    norm_target: str,
    scope: str,
    current_user: User | None,
) -> bool:
    """Check college isolation, category filter, and optional student My-Stream audience match."""
    if meta.get("college_code") != user_college:
        return False
    doc_cats = get_doc_categories(meta)
    if norm_target != "ALL" and norm_target not in doc_cats:
        return False
    if scope == "my_stream" and current_user and current_user.role == "student":
        return (
            is_audience_match(current_user.branch, meta.get("target_branch", "ALL"))
            and is_audience_match(current_user.year, meta.get("target_year", "ALL"))
            and is_audience_match(current_user.section, meta.get("target_section", "ALL"))
        )
    return True

def resolve_audience_field(override_val: str, detected_val: str) -> str:
    cleaned = (override_val or "AUTO").strip().upper()
    return detected_val if cleaned == "AUTO" else cleaned

def dispatch_push_notifications(
    college_code: str,
    title: str,
    doc_id: int,
    target_branch: str = "ALL",
    target_year: str = "ALL",
    target_section: str = "ALL",
):
    db = Sessionlocal()
    try:
        rows = (
            db.query(PushSubscription, User)
            .outerjoin(User, PushSubscription.user_id == User.id)
            .filter(PushSubscription.college_code == college_code)
            .all()
        )
        audience_parts = []
        if target_year and target_year != "ALL":
            audience_parts.append(f"Year {target_year}")
        if target_branch and target_branch != "ALL":
            audience_parts.append(target_branch)
        if target_section and target_section != "ALL":
            audience_parts.append(f"Sec {target_section}")
        audience_label = " • ".join(audience_parts) if audience_parts else "Campus-Wide"

        payload = {
            "title": f"🔔 New Circular: {title}",
            "body": f"[{audience_label}] New notice published for {college_code}. Tap to view details.",
            "url": f"/?doc_id={doc_id}",
            "badge": "/favicon.ico",
            "icon": "/pwa-192x192.png",
            "tag": f"circular-{doc_id}",
            "data": {
                "url": f"/?doc_id={doc_id}",
                "doc_id": doc_id,
                "college_code": college_code,
                "target_branch": target_branch,
                "target_year": target_year,
                "target_section": target_section,
            }
        }
        for sub, user in rows:
            if user and user.role == "student":
                if not (
                    is_audience_match(user.branch, target_branch)
                    and is_audience_match(user.year, target_year)
                    and is_audience_match(user.section, target_section)
                ):
                    continue
            send_push_to_user(db, sub, payload)
    except Exception as e:
        print(f"Error dispatching push notifications: {e}")
    finally:
        db.close()

@app.post("/documents/upload")
async def upload_document(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(None),
    title: str = Form(...),
    category: str = Form("Circulars"),
    description: str = Form(""),
    raw_text: str = Form(None),
    target_branch: str = Form("AUTO"),
    target_year: str = Form("AUTO"),
    target_section: str = Form("AUTO"),
    request: Request = None,
    db: Session = Depends(get_db)
):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session or session.role != "faculty":
        raise HTTPException(status_code=401, detail="Only approved faculty can publish documents.")
        
    college_code = session.college_code

    college_dir = RAW_DATA_DIR / college_code
    college_dir.mkdir(parents=True, exist_ok=True)

    relative_path = None
    extracted_text = ""
    detected_type = "text"
    primary_url = None

    if file and file.filename:
        file_save_path = college_dir / file.filename
        with open(file_save_path, "wb") as buffer:
            shutil.copyfileobj(file.file, buffer)

        relative_path = f"raw/{college_code}/{file.filename}"
        extracted_text, detected_type, primary_url = process_college_content(file_path=file_save_path)
        file_size_display = f"{round(file_save_path.stat().st_size / 1024, 1)} KB"

    elif raw_text and raw_text.strip():
        extracted_text, detected_type, primary_url = process_college_content(raw_text=raw_text)
        file_size_display = "Text Notice" if not primary_url else "Web Link"

    else:
        raise HTTPException(status_code=400, detail="Please upload a document file or enter text.")

    detected_audience = detect_target_audience(title, extracted_text)
    final_branch = resolve_audience_field(target_branch, detected_audience["target_branch"])
    final_year = resolve_audience_field(target_year, detected_audience["target_year"])
    final_section = resolve_audience_field(target_section, detected_audience["target_section"])

    new_doc = Document(
        title=title.strip() if title.strip() else (file.filename if file else "Campus Announcement"),
        college_code=college_code,
        content_type=detected_type,
        extracted_content=extracted_text,
        file_path=relative_path,
        url=primary_url,
        uploaded_by=session.user_id,
        target_branch=final_branch,
        target_year=final_year,
        target_section=final_section
    )

    db.add(new_doc)
    db.commit()
    db.refresh(new_doc)

    content_tokens = tokenize_and_clean(extracted_text)
    title_tokens = tokenize_and_clean(new_doc.title)
    all_tokens = list(set(content_tokens + title_tokens))

    file_badge = detected_type.upper()

    norm_cat = normalize_category(category)
    detected_cats = detect_categories(new_doc.title, extracted_text, primary_choice=norm_cat)
    best_cat = detected_cats[0] if detected_cats else norm_cat

    global_index.add_document(
        doc_id=new_doc.id,
        terms=all_tokens,
        metadata={
            "id": new_doc.id,
            "title": new_doc.title,
            "college_code": new_doc.college_code,
            "file_path": new_doc.file_path,
            "url": new_doc.url,
            "content_type": detected_type,
            "category": best_cat,
            "categories": detected_cats,
            "breadcrumb": f"{new_doc.college_code} › {best_cat.lower()}",
            "snippet": extracted_text[:240] + "..." if extracted_text else "No preview available",
            "content": extracted_text,
            "file_type": file_badge,
            "file_size": file_size_display,
            "department": new_doc.college_code,
            "target_branch": final_branch,
            "target_year": final_year,
            "target_section": final_section,
            "updated_date": new_doc.created_at.strftime("%b %d, %Y") if new_doc.created_at else "Recent"
        }
    )

    background_tasks.add_task(
        dispatch_push_notifications,
        college_code,
        new_doc.title,
        new_doc.id,
        final_branch,
        final_year,
        final_section,
    )

    return {
        "message": f"Notice published successfully as {file_badge} for {college_code}!",
        "document": {
            "id": new_doc.id,
            "title": new_doc.title,
            "college_code": new_doc.college_code,
            "file_path": new_doc.file_path,
            "url": new_doc.url,
            "target_branch": final_branch,
            "target_year": final_year,
            "target_section": final_section
        }
    }

@app.get("/documents/{doc_id}/file")
def get_document_file(doc_id: int, request: Request, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session:
        raise HTTPException(status_code=401, detail="Please sign in to view documents.")

    doc = db.query(Document).filter(Document.id == doc_id).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    if doc.college_code != session.college_code:
        raise HTTPException(status_code=403, detail="Access denied. Document belongs to another college.")

    if not doc.file_path:
        raise HTTPException(status_code=400, detail="This is a text announcement with no attached file.")

    disk_path = RAW_DATA_DIR / doc.college_code / Path(doc.file_path).name
    if not disk_path.exists():
        raise HTTPException(status_code=404, detail="File not found on server disk.")

    return FileResponse(disk_path)

@app.get("/search")
def search_documents(
    q: str = "",
    category: str = Query("ALL", description="Category filter"),
    scope: str = Query("campus_hub", description="campus_hub or my_stream"),
    request: Request = None,
    db: Session = Depends(get_db)
):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()

    if not session:
        raise HTTPException(status_code=401, detail="Please sign in to continue your search.")

    user_college = session.college_code
    norm_target = normalize_category(category)
    current_user = (
        db.query(User).filter(User.id == session.user_id).first()
        if scope == "my_stream" and session.user_id
        else None
    )

    query_tokens = tokenize_and_clean(q)
    if not query_tokens:
        return {"query": q, "category": category, "scope": scope, "suggestion": None, "user_college": user_college, "documents": []}

    candidate_doc_ids = global_index.search_candidates(query_tokens)
    isolated_doc_ids = [
        doc_id
        for doc_id in candidate_doc_ids
        if matches_user_filters(global_index.doc_metadata.get(doc_id, {}), user_college, norm_target, scope, current_user)
    ]

    ranked_documents = global_index.rank_documents(query_tokens, isolated_doc_ids)

    vocabulary = global_index.get_vocabulary()
    suggested_query, corrected_tokens = correct_query(query_tokens, vocabulary)
    if not ranked_documents and suggested_query:
        corrected_candidates = global_index.search_candidates(corrected_tokens)
        corrected_isolated = [
            doc_id
            for doc_id in corrected_candidates
            if matches_user_filters(global_index.doc_metadata.get(doc_id, {}), user_college, norm_target, scope, current_user)
        ]
        ranked_documents = global_index.rank_documents(corrected_tokens, corrected_isolated)

    return {
        "query": q,
        "category": category,
        "scope": scope,
        "suggestion": suggested_query,
        "user_college": user_college,
        "documents": ranked_documents
    }


@app.get("/documents/latest")
def get_latest_documents(
    category: str = Query("ALL", description="Category filter"),
    scope: str = Query("my_stream", description="my_stream or campus_hub"),
    limit: int = Query(7, ge=1, le=20),
    request: Request = None,
    db: Session = Depends(get_db)
):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session:
        raise HTTPException(status_code=401, detail="Please sign in to view documents.")

    user_college = session.college_code
    norm_target = normalize_category(category)
    current_user = (
        db.query(User).filter(User.id == session.user_id).first()
        if scope == "my_stream" and session.user_id
        else None
    )

    docs = db.query(Document).filter(
        Document.college_code == user_college
    ).order_by(Document.created_at.desc()).all()

    results = []
    for doc in docs:
        meta = global_index.doc_metadata.get(doc.id)
        if not meta:
            detected_cats = detect_categories(doc.title, doc.extracted_content or "")
            norm_cat = detected_cats[0] if detected_cats else "OFFICIAL CIRCULARS"
            file_badge = (doc.content_type or "pdf").upper()
            meta = {
                "id": doc.id,
                "title": doc.title,
                "college_code": doc.college_code,
                "file_path": doc.file_path,
                "url": doc.url,
                "content_type": doc.content_type,
                "category": norm_cat,
                "categories": detected_cats,
                "breadcrumb": f"{doc.college_code} › {norm_cat.lower()}",
                "snippet": (doc.extracted_content[:240] + "...") if doc.extracted_content else doc.title,
                "content": doc.extracted_content or "",
                "file_type": file_badge,
                "file_size": "Document",
                "department": doc.college_code,
                "target_branch": doc.target_branch or "ALL",
                "target_year": doc.target_year or "ALL",
                "target_section": doc.target_section or "ALL",
                "updated_date": doc.created_at.strftime("%b %d, %Y") if doc.created_at else "Recent"
            }

        if matches_user_filters(meta, user_college, norm_target, scope, current_user):
            results.append(meta)
            if len(results) >= limit:
                break

    return {
        "category": category,
        "scope": scope,
        "user_college": user_college,
        "count": len(results),
        "documents": results
    }

@app.get("/notifications/vapid-public-key")
def get_vapid_public_key():
    key = os.getenv("VAPID_PUBLIC_KEY")
    if not key:
        raise HTTPException(status_code=500, detail="VAPID keys not configured")
    return {"public_key": key}

class PushSubscriptionPayload(BaseModel):
    endpoint: str
    keys: dict

@app.post("/notifications/subscribe")
def subscribe_push(data: PushSubscriptionPayload, request: Request, db: Session = Depends(get_db)):
    session_id = request.cookies.get("session_id")
    session = db.query(SessionRecord).filter(SessionRecord.id == session_id).first()
    if not session:
        raise HTTPException(status_code=401, detail="Please sign in to enable notifications.")
    p256dh = data.keys.get("p256dh")
    auth = data.keys.get("auth")

    existing = db.query(PushSubscription).filter(PushSubscription.endpoint == data.endpoint).first()
    if existing:
        existing.user_id = session.user_id
        existing.college_code = session.college_code
        existing.p256dh = p256dh
        existing.auth = auth
    else:
        new_sub = PushSubscription(
            user_id=session.user_id,
            college_code=session.college_code,
            endpoint=data.endpoint,
            p256dh=p256dh,
            auth=auth
        )
        db.add(new_sub)
    db.commit()
    return {"message": "Push notification subscription saved successfully"}