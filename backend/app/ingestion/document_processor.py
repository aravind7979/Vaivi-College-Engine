import re
import io
import shutil
import pytesseract
import docx
import openpyxl
import urllib.request

from asyncio import windows_events
from pathlib import Path
from pypdf import PdfReader
from PIL import Image
from html import unescape



STOP_WORDS = {
    "a", "about", "above", "after", "again", "against", "all", "am", "an", "and",
    "any", "are", "aren't", "as", "at", "be", "because", "been", "before", "being",
    "below", "between", "both", "but", "by", "can", "can't", "cannot", "could",
    "did", "do", "does", "doing", "down", "during", "each", "few", "for", "from",
    "further", "had", "has", "have", "having", "he", "her", "here", "hers", "herself",
    "him", "himself", "his", "how", "i", "if", "in", "into", "is", "it", "its",
    "itself", "me", "more", "most", "my", "myself", "no", "nor", "not", "of",
    "off", "on", "once", "only", "or", "other", "ought", "our", "ours", "ourselves",
    "out", "over", "own", "same", "she", "should", "so", "some", "such", "than",
    "that", "the", "their", "theirs", "them", "themselves", "then", "there", "these",
    "they", "this", "those", "through", "to", "too", "under", "until", "up", "very",
    "was", "we", "were", "what", "when", "where", "which", "while", "who", "whom",
    "why", "with", "would", "you", "your", "yours", "yourself", "yourselves"
}

def extract_text_from_pdfs(pdf_path: str | Path) -> str:
    reader = PdfReader(pdf_path)
    full_text =''

    for page_num, page in enumerate(reader.pages):
        page_text = page.extract_text() or ""
        if page_text:
            full_text += page_text +"\n"

    return full_text

# pdf_path = Path(r"C:\CampusIQ\backend\app\data\raw\BTech_III_Year_Mid-1_Timetable_Oct_2026.pdf")
# text = extract_text_from_pdfs(pdf_path)
# print(text)


def tokenize_and_clean(text: str) -> list[str]:
    normalized = re.sub(r'([a-zA-Z]+)(\d+)', r'\1 \2', text)
    words = re.findall(r'\b[a-zA-Z0-9]+\b', normalized.lower())

    clean_terms=[w for w in words if w not in STOP_WORDS and len(w) > 1]

    return clean_terms


# print(tokenize_and_clean(text))


def extract_user_suggestions(text: str):
    suggestions = set()
    lines = [line.strip() for line in text.split('\n') if line.strip()]

    for line in lines[:10]:
        clean_line = re.sub(r'[^a-zA-Z0-9\s\-]', '', line).strip()
        words = clean_line.split()
        if 2 <= len(words) <= 7:
            suggestions.add(clean_line)

    return suggestions

# suggestions = extract_user_suggestions(text)
# print("\n")
# print(suggestions)
TESSERACT_PATH = Path(r"C:\Program Files\Tesseract-OCR\tesseract.exe")
if TESSERACT_PATH.exists():
    pytesseract.pytesseract.tesseract_cmd = str(TESSERACT_PATH)
elif shutil.which("tesseract"):
    pytesseract.pytesseract.tesseract_cmd = shutil.which("tesseract")

def extract_text_from_image(image_path: str | Path) -> str:
    try:
        image = Image.open(image_path)
        text = pytesseract.image_to_string(image)
        return text.strip()
    except Exception as e:
        print(f"[OCR Error] Failed to extract text from image {image_path}: {e}")
    return ""

def extract_text_from_scanned_pdf(pdf_path: str | Path) -> str:
    full_text  = ""
    try:
        reader = PdfReader(pdf_path)
        for page_num, page in enumerate(reader.pages):
            for img_file in page.images:
                try:
                    image = Image.open(io.BytesIO(img_file.data))
                    page_text = pytesseract.image_to_string(image)
                    if page_text.strip():
                        full_text += page_text.strip() + "\n"
                except Exception as img_err:
                    print(f"[OCR Page {page_num}] Image reead error: {img_err}")
    except Exception as e:
        print(f"[OCR Error] Scanned PDF processing failed for {pdf_path}: {e}")
    return full_text.strip()

def extract_text_from_docx(file_path: str | Path) -> str:
    try:
        doc = docx.Document(file_path)
        lines = []

        for p in doc.paragraphs:
            if p.text.strip():
                lines.append(p.text.strip())

        for table in doc.tables:
            for row in table.rows:
                row_cells = [cell.text.strip() for cell in row.cells if cell.text.strip()]
                if row_cells:
                    deduped = []
                    for c in row_cells:
                        if not deduped or deduped[-1] != c:
                            deduped.append(c)
                    lines.append(" | ".join(deduped))

        return "\n".join(lines).strip()
    except Exception as e:
        print(f"[Docx Error] Failed to extract from {file_path}: {e}")
        return ""

def extract_text_from_xlsx(file_path: str | Path) -> str:
    try:
        wb = openpyxl.load_workbook(file_path, data_only = True)
        lines = []

        for sheet_name in wb.sheetnames:
            sheet = wb[sheet_name]
            lines.append(f"[Sheet: {sheet_name}]")

            for row in sheet.iter_rows(values_only = True):
                row_cells = [str(val).strip() for val in row if val is not None and str(val).strip()]
                if row_cells:
                    lines.append(" | ".join(row_cells))

        return "\n".join(lines).strip()

    except Exception as e:
        print(f"[XLSX Error] Failed to extract from {file_path}: {e}")
        return ""

URL_REGEX = r'(?:https?://[^\s<>"\'\)]+|www\.[^\s<>"\'\)]+)'

def extract_urls(text: str) -> list[str]:
    if not text:
        return []

    raw = re.findall(URL_REGEX, text)
    return [re.sub(r'[.,:!*]+$', '', u) for u in raw]

def classify_url(url: str) -> tuple[str, str]:
    u = url.lower()
    if any(k in u for k in ['forms.gle', 'forms.google.com', 'docs.google.com/forms']):
        return 'google_form', 'Google Form'
    elif 'drive.google.com' in u:
        return 'drive_link', 'Google Drive Link'
    elif 'docs.google.com' in u:
        return 'google_doc', 'Google Doc'

    return 'web_link', 'Web Link'

def fetch_url_title(url: str, timeout: float = 2.0) -> str:
    try:
        req = urllib.request.Request(url, headers = { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"})
        with urllib.request.urlopen(req, timeout=timeout) as response:
            html = response.read(32768).decode("utf-8", errors = "ignore")
            title_match = re.search(r"<title[^>]*>(.*?)</title>", html, re.IGNORECASE | re.DOTALL)
            return unescape(title_match.group(1)).strip() if title_match else ""
    except Exception:
        return ""

def process_college_content(file_path: Path = None, raw_text: str = None) -> tuple[str, str]:
    if raw_text and not file_path:
        text = raw_text.strip()
        found_urls = extract_urls(text)
        primary_url = found_urls[0] if found_urls else None

        if primary_url and len(text) == len(primary_url):
            url_type, _ = classify_url(primary_url)
            page_title = fetch_url_title(primary_url)
            full_content = f"{page_title}\n{text}" if page_title else text
            return full_content, url_type, primary_url
        
        if primary_url:
            url_type, _ = classify_url(primary_url)
            return text, url_type, primary_url

        return text, "text", None
    
    if not file_path:
        return "", "unknown", None

    file_path = Path(file_path)
    if not file_path.exists():
        return "", "unknown", None

    ext = file_path.suffix.lower()
    extracted_text = ""
    detected_type = "unknown"

    if ext == ".pdf":
        digital_text = extract_text_from_pdfs(file_path)

        if len(digital_text.strip())< 30:
            print(f"[OCR Fallback] Scanned PDF detected for {file_path.name}. Running OCR...")
            extracted_text = extract_text_from_scanned_pdf(file_path)

        else:
            extracted_text = digital_text
        detected_type = ".pdf"

    elif ext in [".png", ".jpg", ".jpeg", ".webp"]:
        print(f"[OCR] Processing image: {file_path.name}...")
        extracted_text = extract_text_from_image(file_path)
        detected_type = "image"

    elif ext == ".txt":
        with open(file_path, "r", encoding="utf-8") as f:
            extracted_text = f.read()
        detected_type = "text"

    elif ext in [".docx", ".doc"]:
        print(f"[DOCX] Processing Word document: {file_path.name}...")
        extracted_text = extract_text_from_docx(file_path)
        detected_type = "docx"

    elif ext in [".xlsx", ".xls"]:
        print(f"[XLSX] Processing Excel spreadsheet: {file_path.name}...")
        extracted_text = extract_text_from_xlsx(file_path)
        detected_type = "xlsx"

    doc_urls = extract_urls(extracted_text)
    primary_url = doc_urls[0] if doc_urls else None

    return extracted_text, detected_type, primary_url
        