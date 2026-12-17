# 🎓 Vaivi College Engine (CampusIQ)
> **A High-Performance, Multi-Tenant College Document Retrieval & Targeted Notification Engine with an In-Memory Inverted Index, OCR Ingestion, and Zero-Friction Audience Routing.**

[![Live Demo](https://img.shields.io/badge/Live_App-collegeengine.vaivitechnologies.app-2ea44f?style=for-the-badge&logo=vercel)](https://collegeengine.vaivitechnologies.app)
[![Video Demo](https://img.shields.io/badge/Watch_Demo-YouTube-FF0000?style=for-the-badge&logo=youtube)](https://youtu.be/Czfq-G4_CGI?si=OCvAicOUbNXNrASV)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI_0.141-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com)
[![React 19](https://img.shields.io/badge/Frontend-React_19_+_TypeScript-61DAFB?style=for-the-badge&logo=react)](https://react.dev)
[![Selenium](https://img.shields.io/badge/E2E_Tests-Selenium_+_Pytest-43B02A?style=for-the-badge&logo=selenium)](https://www.selenium.dev)
[![AWS EC2](https://img.shields.io/badge/Cloud-AWS_EC2_Ubuntu-FF9900?style=for-the-badge&logo=amazon-aws)](https://aws.amazon.com/ec2/)
[![PWA](https://img.shields.io/badge/Mobile-Progressive_Web_App-5A0FC8?style=for-the-badge&logo=pwa)](https://web.dev/progressive-web-apps/)

---

## 🎥 Live Video Demo
Because the live platform uses college-verified multi-tenant accounts, watch the full end-to-end walkthrough (Student Login, **My Stream** vs **Campus-Wide Hub**, Custom IR Search + Typo Correction, PDF/OCR Document Viewing, and Faculty Auto-Audience Upload):

👉 **[Watch Full End-to-End Demo on YouTube](https://youtu.be/Czfq-G4_CGI?si=OCvAicOUbNXNrASV)**

---

## 📌 Executive Overview

**Vaivi College Engine** is a production-grade, multi-tenant academic document search and real-time notification platform built for engineering colleges. It replaces cluttered WhatsApp groups and paper notice boards with:

1. **Sub-10ms Full-Text Search**: Built on a custom in-memory inverted index using normalized TF-IDF ranking with title field boosting and bigram Jaccard typo tolerance.
2. **Smart Auto-Audience & Dual-Feed ("Targeted Feed, Open Search")**: Automatically extracts target **Year**, **Branch**, and **Section** from circular text so students see a noise-free **My Stream** feed while keeping **Campus-Wide Hub** and global search open across the college.
3. **Multi-Format Ingestion + PWA Share Target**: Ingests PDFs, Word (`.docx`), Excel (`.xlsx`), standalone URLs, scanned photocopies (Tesseract OCR fallback), and direct mobile shares from WhatsApp via `sw-share.js`.
4. **Laser-Targeted VAPID Web Push Notifications**: Browser push alerts (RFC 8292) filtered per student's Year, Branch, and Section so devices only buzz for relevant circulars.
5. **Multi-Tenant Institutional Isolation & RBAC**: Strictly isolates data and file serving by `college_code`, with Student, Faculty (Admin-approved), and College Admin roles.
6. **Automated Test Suite**: Fast `pytest` unit tests for IR/audience logic paired with Selenium WebDriver E2E browser tests.

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    subgraph Client ["Client Layer (Edge CDN)"]
        A["React 19 + TypeScript PWA\n(Vercel Edge Network + sw-share.js)"]
    end

    subgraph Gateway ["Edge Routing"]
        B["Vercel Reverse Proxy\n(vercel.json /api/* rewrite)"]
    end

    subgraph Server ["Application Server (AWS EC2 Ubuntu)"]
        C["FastAPI Async REST API\n(Uvicorn Daemon)"]
        D["In-Memory Inverted Index\n(global_index / TF-IDF + Spellcheck)"]
        E["Ingestion, OCR & Auto-Tagging\n(pypdf, Tesseract, Category & Audience Regex)"]
        F["Security & Auth\n(bcrypt, secrets CSPRNG, Gmail SMTP OTP)"]
        G["SQLite Database\n(SQLAlchemy ORM)"]
        H["Targeted Web Push Dispatcher\n(pywebpush / VAPID + User Audience Filter)"]
    end

    A <-->|HTTP / HTTPS| B
    B <-->|Reverse Proxy| C
    C <--> D
    C <--> E
    C <--> F
    C <--> G
    C --> H
    H -->|Targeted Push Service| A
```

---

## 🎯 Smart Audience Targeting & Dual-Feed System

Instead of recreating rigid WhatsApp silos or forcing faculty to fill out tedious forms on every upload, the platform uses **Soft Targeting**:

* **Student Stream Profile**: During signup (`/auth/verify-and-register`), students select their **Branch** (`CSE`, `CSM`, `AIML`, `CSD`, `ECE`, `EEE`, `MECH`, `CIVIL`, `IT`), **Year** (`1`–`4`), and optional **Section** (`A`–`D`).
* **Zero-Friction Faculty Upload (`POST /documents/upload`)**:
  * **✨ Auto-Detect (Default `AUTO`)**: `detect_target_audience()` scans the title and extracted text using boundary-safe regex (`\bIII\s+year\b`, `(?-i:\bIT\b)` to avoid colliding with the English word `"it"`, and explicit `"all students"`/`"all branches"` campus-wide overrides).
  * **🌐 Campus-Wide (`ALL`)** or **🎯 Specific Group**: One-click overrides if faculty want manual control.
* **"Targeted Feed, Open Search"**:
  * **Latest Feed (`GET /documents/latest`)**: Defaults to `scope=my_stream` (matching student's Branch/Year/Section + Campus-Wide notices), with a centered segmented pill switcher to toggle **`My Stream`** vs **`Campus-Wide Hub`**.
  * **Search (`GET /search`)**: Defaults to `scope=campus_hub` so students can always find any circular across their college, while optionally supporting `scope=my_stream`.
* **Targeted Push Alerts**: `dispatch_push_notifications()` joins `PushSubscription` with `User` and applies `is_audience_match()` so student subscribers are only notified when a circular matches their Year, Branch, and Section.

---

## ⚡ Information Retrieval (IR) & Categorization Engine

Instead of running slow SQL table scans (`LIKE '%query%'`), Vaivi College Engine builds an **In-Memory Inverted Index** at server boot (`@app.on_event("startup")`).

### 1. Inverted Index Data Structure
* Vocabulary terms are mapped to posting lists of document IDs using Python's `defaultdict(list)`, achieving $O(1)$ candidate retrieval per query token.

### 2. Relevance Scoring Formula
Documents are scored using a normalized **TF-IDF + Title Boost** model:

$$\text{TF}(t, d) = \frac{f_{t, d}}{|d|}$$

$$\text{IDF}(t) = \ln\left(1 + \frac{N}{\text{DF}(t)}\right)$$

$$\text{Score}_{\text{raw}}(q, d) = \sum_{t \in q} \Big( \text{TF}(t, d) \times \text{IDF}(t) \times \text{FieldBoost}(t, d) \Big)$$

* **Title Field Boost:** $2.5\times$ multiplier if the search term occurs within the document title.
* **Length Normalization:** Prevents lengthy academic regulations from dominating over concise single-page circulars.
* **Human-Centric Score Normalization:** Scaled into an intuitive $60\% - 98\%$ relevance match badge:

$$\text{Score}_{\text{UI}} = \text{round}\left(0.60 + 0.38 \times \frac{\text{Score}_{\text{raw}}}{\text{Score}_{\text{max}}}, 2\right)$$

### 3. Bigram Jaccard Spellchecking (Typo Tolerance)
If a search produces zero ranked results, the query triggers a character n-gram fuzzy correction engine (`spellchecker.py`):
* Words are transformed into boundary-padded 2-grams: `"exam"` $\to$ `{"#e", "ex", "xa", "am", "m#"}`.
* Scored using Jaccard Set Similarity with length-delta pruning ($\Delta L \le 3$), automatically re-ranking and displaying `"Showing results for ..."` without external dictionary dependencies.

### 4. Anchor-Based Auto-Categorization
`detect_categories()` scores document titles (`+3`) and bodies (`+1`) against curated keyword anchors (`CATEGORY_ANCHORS`) across 5 canonical tabs: `OFFICIAL CIRCULARS`, `ACADEMICS`, `TIMETABLES`, `TRAINING & PLACEMENTS`, and `EVENTS & OPPORTUNITIES`.

---

## 🛠️ Multi-Format Ingestion & PWA Pipeline

| Format / Channel | Library / API | Engineering Strategy / Optimization |
| :--- | :--- | :--- |
| **Digital PDF** | `pypdf` (`PdfReader`) | Page-by-page digital text stream extraction in $<50\text{ms}$. |
| **Scanned Notices** | `pytesseract` + `PIL` | **30-Character Heuristic:** If digital text $<30$ chars, triggers OCR over in-memory image streams (`io.BytesIO`) without temp-file disk I/O. |
| **Word (`.docx`)** | `python-docx` | Paragraph extraction + consecutive table cell deduplication across merged timetable cells. |
| **Excel (`.xlsx`)** | `openpyxl` | Parsed with `data_only=True` to index evaluated cell values instead of raw formulas. |
| **Web Links / Forms** | `urllib` + `html` | Scrapes `<title>` and decodes HTML entities (`unescape`) to make raw Google Forms searchable. |
| **Alphanumeric Regex**| `re` | Splits joined codes (`Mid1` $\to$ `Mid 1`, `BTech` $\to$ `B Tech`) so search matches both words and numbers. |
| **WhatsApp / Mobile Share** | `sw-share.js` (PWA) | Service Worker intercepts `POST /share-target`, caches shared files in `vaivi-share-target`, and pre-fills the Faculty Publish Modal. |

---

## 🚀 Tech Stack

### Frontend
* **Core:** React 19, TypeScript, Vite
* **PWA:** `vite-plugin-pwa`, Workbox Service Worker, custom `sw-share.js` (Web Share Target + Push handler), Web App Manifest
* **Styling:** Modular CSS3 with responsive desktop & mobile design
* **Hosting:** Vercel Global Edge Network (`vercel.json` reverse proxy)

### Backend & Testing
* **Framework:** FastAPI, Uvicorn (ASGI)
* **Language:** Python 3.10 / 3.11
* **ORM & Database:** SQLAlchemy, SQLite (`check_same_thread=False`)
* **Security:** `bcrypt` password hashing, CSPRNG `secrets.randbelow` OTPs, `HttpOnly` environment-aware session cookies (`is_prod`)
* **Communications:** Gmail SMTP TLS (`BackgroundTasks` OTP), `pywebpush` (VAPID Web Push)
* **Testing:** `pytest` (unit tests) + `selenium` (Chrome WebDriver E2E browser tests)
* **Cloud Hosting:** AWS EC2 (Ubuntu), `systemd` (`campusiq` service)

---

## 📂 Repository Structure

```text
Vaivi-College-Engine/
├── backend/
│   ├── app/
│   │   ├── data/raw/                 # Partitioned document storage per college
│   │   ├── indexing/
│   │   │   ├── indexer.py            # Inverted Index & TF-IDF ranking logic
│   │   │   └── spellchecker.py       # Bigram Jaccard typo tolerance engine
│   │   ├── ingestion/
│   │   │   └── document_processor.py # PDF, OCR, DOCX, XLSX, URL & audience parsers
│   │   ├── security/
│   │   │   ├── email_service.py      # Gmail SMTP OTP verification
│   │   │   ├── password.py           # bcrypt hashing and validation
│   │   │   └── push_service.py       # VAPID Web Push delivery
│   │   ├── database.py               # SQLite connection & get_db generator
│   │   ├── main.py                   # FastAPI routes, startup warmup, CORS, push dispatch
│   │   └── models.py                 # SQLAlchemy schemas (College, User, Document, etc.)
│   ├── tests/
│   │   ├── test_main.py              # Unit tests (audience regex, tenant & stream filters)
│   │   └── e2e/
│   │       └── test_college_e2e.py   # Selenium WebDriver E2E browser tests
│   ├── requirements.txt              # Production Python dependencies
│   └── requirements-dev.txt          # Development/testing dependencies (selenium)
├── frontend/
│   ├── public/
│   │   ├── sw-share.js               # PWA Share Target & Push notification Service Worker
│   │   ├── logo.png / favicon.ico    # Circle V brand favicon & PWA icons
│   │   └── pwa-192x192.png / 512x512 # Manifest icons
│   ├── src/
│   │   ├── assets/                   # Static assets
│   │   ├── App.tsx                   # Single-Page Application, Auth, Dual-Feed & Modals
│   │   ├── App.css                   # Responsive styling & segmented pill controls
│   │   └── main.tsx                  # Entrypoint & Service Worker registration
│   ├── index.html                    # Document title, favicons & PWA meta tags
│   ├── package.json                  # Node.js dependencies & scripts
│   └── vite.config.ts                # Vite build & PWA manifest configuration
├── vercel.json                       # Edge reverse proxy configuration (/api/* -> EC2)
└── README.md                         # Project documentation
```

---

## ⚙️ Local Development & Testing

### Prerequisites
* **Python**: 3.10 or 3.11
* **Node.js**: 18 LTS or 20 LTS
* **Tesseract OCR**: Installed and added to system PATH
* **Google Chrome**: For running optional Selenium E2E tests (Selenium Manager handles ChromeDriver automatically)

### 1. Backend Setup
```bash
cd backend

# Create and activate virtual environment
python -m venv venv
# On Windows:
venv\Scripts\activate
# On Linux/macOS:
source venv/bin/activate

# Install production dependencies (and optional dev tools for Selenium)
pip install -r requirements.txt
pip install -r requirements-dev.txt

# Run the development server
uvicorn app.main:app --reload --port 8000
```
API documentation is available at `http://127.0.0.1:8000/docs`.

### 2. Frontend Setup
```bash
cd frontend

# Install packages
npm install

# Start Vite dev server
npm run dev
```
Access the application at `http://localhost:5173`.

### 3. Running Tests
```bash
# Fast unit tests (audience detection, tenant isolation, stream filtering)
backend\venv\Scripts\python.exe -m pytest backend/tests/test_main.py -v

# Selenium E2E browser tests against local servers (requires backend :8000 & frontend :5173 running)
backend\venv\Scripts\python.exe -m pytest backend/tests/e2e -v

# Or run Selenium E2E directly against the live production deployment:
$env:E2E_BASE_URL="https://collegeengine.vaivitechnologies.app"
backend\venv\Scripts\python.exe -m pytest backend/tests/e2e -v
```

---

## 🌐 Production Deployment Guide

### Frontend (Vercel)
The frontend auto-deploys via GitHub integration on commits to `main`. `vercel.json` rewrites `/api/*` requests directly to the AWS EC2 IPv4 address, eliminating CORS preflight overhead:
```json
{
  "rewrites": [
    {
      "source": "/api/:path*",
      "destination": "http://16.192.90.125/:path*"
    },
    {
      "source": "/(.*)",
      "destination": "/index.html"
    }
  ]
}
```

### Backend (AWS EC2)
Running as a persistent `systemd` daemon (`campusiq`):
```bash
# Connect to EC2
ssh -i "campusiq-key.pem" ubuntu@16.192.90.125

# Pull latest updates & restart
cd ~/Vaivi-College-Engine
git pull origin main
sudo systemctl restart campusiq
```
*(If database columns are added in `models.py`, migrate `backend/campusiq.db` on EC2 before restarting `campusiq`.)*

---

## 📄 License
This project is licensed under the Apache License 2.0.
