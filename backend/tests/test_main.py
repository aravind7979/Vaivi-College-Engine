import sys
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.ingestion.document_processor import detect_target_audience
from app.main import is_audience_match, matches_user_filters


def test_detect_target_audience_specific():
    result = detect_target_audience(
        "B.Tech III Year Mid-1 Timetable CSE & CSM",
        "All classes in Block A, Section B. Bring ID cards.",
    )
    assert result["target_year"] == "3"
    assert result["target_branch"] == "CSE,CSM"
    assert result["target_section"] == "B"


def test_detect_target_audience_avoids_stopword_and_roman_collisions():
    result = detect_target_audience(
        "III Year Circular",
        "It is hereby informed that a seminar will be conducted.",
    )
    assert result["target_year"] == "3"
    assert result["target_branch"] == "ALL"
    assert result["target_section"] == "ALL"


def test_detect_target_audience_case_sensitive_it_and_campus_override():
    it_doc = detect_target_audience("IV Year IT Department Project Review", "Submit reports")
    assert it_doc["target_year"] == "4"
    assert it_doc["target_branch"] == "IT"

    general_doc = detect_target_audience("Dasara Holidays", "All students are informed of holidays")
    assert general_doc == {"target_year": "ALL", "target_branch": "ALL", "target_section": "ALL"}


def test_is_audience_match_and_my_stream_filtering():
    assert is_audience_match("CSE", "CSE,CSM") is True
    assert is_audience_match("ECE", "CSE,CSM") is False
    assert is_audience_match("ALL", "A") is True

    student_cse_3 = SimpleNamespace(role="student", branch="CSE", year="3", section="A")
    student_ece_2 = SimpleNamespace(role="student", branch="ECE", year="2", section="B")
    doc_meta = {
        "college_code": "VITS",
        "category": "TIMETABLES",
        "categories": ["TIMETABLES"],
        "target_branch": "CSE,CSM",
        "target_year": "3",
        "target_section": "ALL",
    }

    assert matches_user_filters(doc_meta, "VITS", "ALL", "my_stream", student_cse_3) is True
    assert matches_user_filters(doc_meta, "VITS", "ALL", "my_stream", student_ece_2) is False
    assert matches_user_filters(doc_meta, "VITS", "ALL", "campus_hub", student_ece_2) is True
    assert matches_user_filters(doc_meta, "OTHER", "ALL", "campus_hub", student_cse_3) is False
