from asyncio import windows_events
import re
from pathlib import Path
from pypdf import PdfReader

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