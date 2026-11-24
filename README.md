# 🎓 Vaivi College Engine (CampusIQ)
> **A High-Performance, Multi-Tenant College Document Retrieval & Notification Engine with a Custom In-Memory Inverted Index and OCR Ingestion.**

[![Live Demo](https://img.shields.io/badge/Live_App-vaivi--college--engine.vercel.app-2ea44f?style=for-the-badge&logo=vercel)](https://vaivi-college-engine.vercel.app)
[![FastAPI](https://img.shields.io/badge/Backend-FastAPI_0.141-009688?style=for-the-badge&logo=fastapi)](https://fastapi.tiangolo.com)
[![React 19](https://img.shields.io/badge/Frontend-React_19_+_TypeScript-61DAFB?style=for-the-badge&logo=react)](https://react.dev)
[![AWS EC2](https://img.shields.io/badge/Cloud-AWS_EC2_Ubuntu-FF9900?style=for-the-badge&logo=amazon-aws)](https://aws.amazon.com/ec2/)
[![PWA](https://img.shields.io/badge/Mobile-Progressive_Web_App-5A0FC8?style=for-the-badge&logo=pwa)](https://web.dev/progressive-web-apps/)

---

## 📌 Executive Overview

**Vaivi College Engine** is a production-grade, multi-tenant academic document search and real-time notification platform designed for engineering colleges. It eliminates information fragmentation across WhatsApp groups and paper notice boards by providing:
1. **Sub-10ms Full-Text Search**: Built on a custom in-memory inverted index using normalized TF-IDF ranking with field boosting and bigram Jaccard typo tolerance.
2. **Multi-Format Document Ingestion**: Ingests born-digital PDFs, Word documents (`.docx`), Excel spreadsheets (`.xlsx`), standalone URLs, and scanned paper photocopies via a Tesseract OCR fallback heuristic.
3. **Multi-Tenant Institutional Isolation**: Data and query candidate partitioning by `college_code`, ensuring cross-institutional privacy.
4. **VAPID Web Push Notifications**: Device-level push alerts delivered via browser Service Workers adhering to the IETF Web Push Standard (RFC 8292).
5. **Decoupled Cloud Architecture**: React PWA edge-served via Vercel's Global CDN with reverse-proxy rewrites to an AWS EC2 backend.

---

## 🏛️ System Architecture

```mermaid
flowchart TD
    subgraph Client ["Client Layer (Edge CDN)"]
        A["React 19 + TypeScript PWA\n(Vercel Edge Network)"]
    end

    subgraph Gateway ["Edge Routing"]
        B["Vercel Reverse Proxy\n(vercel.json /api/* rewrite)"]
    end

    subgraph Server ["Application Server (AWS EC2 Ubuntu)"]
        C["FastAPI Async REST API\n(Uvicorn Daemon)"]
        D["In-Memory Inverted Index\n(global_index / TF-IDF)"]
        E["Document Ingestion & OCR\n(pypdf + Tesseract OCR)"]
        F["Security & Auth\n(bcrypt + Gmail SMTP OTP)"]
        G["SQLite Database\n(SQLAlchemy ORM)"]
        H["Web Push Dispatcher\n(pywebpush / VAPID)"]
    end

    A <-->|HTTP / HTTPS| B
    B <-->|Reverse Proxy| C
    C <--> D
    C <--> E
    C <--> F
    C <--> G
    C --> H
    H -->|Push Service| A
```

---

## ⚡ Information Retrieval (IR) Engine

Instead of executing slow, unranked database scans (`LIKE '%query%'`), Vaivi College Engine runs an **In-Memory Inverted Index** loaded during server startup (`@app.on_event("startup")`).

### 1. Inverted Index Data Structure
* Vocabulary terms are mapped to posting lists of document IDs using Python's `defaultdict(list)`, achieving $O(1)$ candidate retrieval per query token.

### 2. Relevance Scoring Formula
Documents are scored using a normalized **TF-IDF + Title Boost** model:

$$\text{TF}(t, d) = \frac{f_{t, d}}{|d|}$$

$$\text{IDF}(t) = \ln\left(1 + \frac{N}{\text{DF}(t)}\right)$$

$$\text{Score}_{\text{raw}}(q, d) = \sum_{t \in q} \Big( \text{TF}(t, d) \times \text{IDF}(t) \times \text{FieldBoost}(t, d) \Big)$$

* **Title Field Boost:** $2.5\times$ multiplier if the search term occurs within the document title.
* **Length Normalization:** Prevents lengthy academic regulations from dominating over concise single-page circulars.
* **Human-Centric Score Normalization:** Scaled into an intuitive $60\% - 98\%$ relevance match pill for UI rendering:

$$\text{Score}_{\text{UI}} = \text{round}\left(0.60 + 0.38 \times \frac{\text{Score}_{\text{raw}}}{\text{Score}_{\text{max}}}, 2\right)$$

### 3. Bigram Jaccard Spellchecking (Typo Tolerance)
If a search produces zero candidates, the query triggers an n-gram fuzzy correction engine:
* Words are transformed into boundary-padded 2-grams: `"exam"` $\to$ `{"#e", "ex", "xa", "am", "m#"}`.
* Scored using Jaccard Set Similarity with length-delta pruning ($\Delta L \le 3$), returning dynamic "Did you mean?" corrections in sub-millisecond time without external dictionary dependencies.

---

## 🛠️ Multi-Format Ingestion Pipeline

| Format | Library | Engineering Strategy / Optimization |
| :--- | :--- | :--- |
| **Digital PDF** | `pypdf` (`PdfReader`) | Page-by-page digital text stream extraction in $<50\text{ms}$. |
| **Scanned Notices** | `pytesseract` + `PIL` | **30-Character Heuristic:** If digital text $<30$ chars, triggers OCR over in-memory image streams (`io.BytesIO`) without disk thrashing. |
| **Word (.docx)** | `python-docx` | Paragraph extraction + consecutive table cell deduplication across merged timetable cells. |
| **Excel (.xlsx)** | `openpyxl` | Parsed with `data_only=True` to index evaluated cell values instead of raw formulas. |
| **Web Links / Forms** | `urllib` + `html` | Scrapes `<title>` and decodes HTML entities (`unescape`) to make raw Google Forms searchable. |
| **Alphanumeric Regex**| `re` | Splits joined codes (`Mid1` $\to$ `Mid 1`, `BTech` $\to$ `B Tech`) so search matches both words and numbers. |

---

## 🚀 Tech Stack

### Frontend
* **Core:** React 19, TypeScript, Vite
* **PWA:** `vite-plugin-pwa`, Service Workers, Web App Manifest
* **Styling:** Modular CSS3 with responsive design
* **Hosting:** Vercel Global Edge Network

### Backend
* **Framework:** FastAPI, Uvicorn (ASGI)
* **Language:** Python 3.10 / 3.11
* **ORM & Database:** SQLAlchemy, SQLite (with `check_same_thread=False`)
* **Security:** `bcrypt` (password salting & hashing), CSPRNG `secrets.randbelow`
* **Communications:** Gmail SMTP TLS (Email OTP verification), `pywebpush` (VAPID Push Notifications)
* **Cloud Hosting:** AWS EC2 (Ubuntu 24.04 LTS), `systemd` process management

---

## 📂 Repository Structure

```text
Vaivi-College-Engine/
├── backend/
│   ├── app/
│   │   ├── data/raw/              # Partitioned document storage per college
│   │   ├── indexing/
│   │   │   ├── indexer.py         # Inverted Index & TF-IDF ranking logic
│   │   │   └── spellchecker.py    # Bigram Jaccard typo tolerance engine
│   │   ├── ingestion/
│   │   │   └── document_processor.py # PDF, OCR, DOCX, XLSX, URL parsers
│   │   ├── security/
│   │   │   ├── email_service.py   # Gmail SMTP OTP verification
│   │   │   ├── password.py        # bcrypt hashing and validation
│   │   │   └── push_service.py    # VAPID Web Push delivery
│   │   ├── database.py            # SQLite connection & get_db generator
│   │   ├── main.py                # FastAPI routes, lifecycle hooks, CORS
│   │   └── models.py              # SQLAlchemy schemas (User, Document, etc.)
│   ├── requirements.txt           # Python dependencies
│   └── campusiq.db                # SQLite database file
├── frontend/
│   ├── src/
│   │   ├── assets/                # App icons, hero images
│   │   ├── App.tsx                # Single-Page Application & PWA logic
│   │   ├── App.css                # Component styling
│   │   └── main.tsx               # Entrypoint & Service Worker registration
│   ├── package.json               # Node.js dependencies
│   └── vite.config.ts             # Vite build & PWA manifest configuration
├── vercel.json                    # Edge reverse proxy configuration
└── README.md                      # Project documentation
```

---

## ⚙️ Local Development Setup

### Prerequisites
* **Python**: 3.10 or 3.11
* **Node.js**: 18 LTS or 20 LTS
* **Tesseract OCR**: Installed and added to system PATH

### 1. Backend Setup
```bash
cd backend

# Create and activate virtual environment
python -m venv venv
# On Windows:
venv\Scripts\activate
# On Linux/macOS:
source venv/bin/activate

# Install dependencies
pip install -r requirements.txt

# Run the development server
uvicorn app.main:app --reload --port 8000
```
API Documentation will be live at `http://127.0.0.1:8000/docs`.

### 2. Frontend Setup
```bash
cd frontend

# Install packages
npm install

# Start Vite dev server
npm run dev
```
Access the application at `http://localhost:5173`.

---

## 🌐 Production Deployment Guide

### Frontend (Vercel)
The frontend auto-deploys via GitHub Integration on commits to `main`. `vercel.json` rewrites all `/api/*` requests directly to the AWS EC2 IPv4 address, eliminating CORS preflight friction:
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
Running as a persistent `systemd` daemon:
```bash
# Connect to EC2
ssh -i "campusiq-key.pem" ubuntu@16.192.90.125

# Pull latest updates & restart
cd ~/Vaivi-College-Engine
git pull origin main
sudo systemctl restart campusiq
```

---

## 📄 License
This project is licensed under the Apache License 2.0.
