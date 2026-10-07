import re
import io
import shutil
import pytesseract

from asyncio import windows_events
from pathlib import Path
from pypdf import PdfReader
from PIL import Image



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

def process_college_content(file_path: Path = None, raw_text: str = None) -> tuple[str, str]:
    if raw_text and not file_path:
        return raw_text.strip(), "text"
    
    if not file_path:
        return "", "unknown"

    file_path = Path(file_path)
    if not file_path.exists():
        return "", "unknown"

    ext = file_path.suffix.lower()
    if ext == ".pdf":
        digital_text = extract_text_from_pdfs(file_path)

        if len(digital_text.strip())< 30:
            print(f"[OCR Fallback] Scanned PDF detected for {file_path.name}. Running OCR...")
            scanned_text = extract_text_from_scanned_pdf(file_path)
            return scanned_text, "pdf"

        return digital_text, "pdf"

    elif ext in [".png", ".jpg", ".jpeg", ".webp"]:
        print(f"[OCR] Processing image: {file_path.name}...")
        image_text = extract_text_from_image(file_path)
        return image_text, "image"

    elif ext == ".txt":
        with open(file_path, "r", encoding="utf-8") as f:
            return f.read(), "text"

    return "", "unknown"
        