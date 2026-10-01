import json

from pathlib import Path
from collections import defaultdict

class InvertedIndex:
    def __init__(self):
        self.index: dict[str, list[int]] = defaultdict(list)
        self.doc_metadata: dict[int, dict] = {}

    def add_document(self, doc_id: int, terms: list[str], metadata: dict):
        self.doc_metadata[doc_id] = metadata
        
        # Use set(terms) so a doc_id is only added once per unique term
        unique_terms = set(terms)
        for term in unique_terms:
            if doc_id not in self.index[term]:
                self.index[term].append(doc_id)

    def search_candidates(self, query_terms: list[str]) -> list[int]:
        matched_doc_ids = set()
        for term in query_terms:
            if term in self.index:
                matched_doc_ids.update(self.index[term])
        
        return list(matched_doc_ids)

    def save_to_disk(self, file_path: str = "app/data/index.json"):
        data = {
            "index": dict(self.index),
            "doc_metadata": self.doc_metadata
        }
        with open(file_path, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=2)

    def load_from_disk(self, file_path: str = "app/data/index.json"):
        path = Path(file_path)
        if path.exists():
            with open(path, "r", encoding="utf-8") as f:
                data = json.load(f)
                self.index = defaultdict(list, data.get("index", {}))
                self.doc_metadata = {int(k): v for k, v in data.get("doc_metadata", {}).items()}

global_index = InvertedIndex()
