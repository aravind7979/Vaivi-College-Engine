import json
import math

from pathlib import Path
from collections import defaultdict

class InvertedIndex:
    def __init__(self):
        self.index: dict[str, list[int]] = defaultdict(list)
        self.doc_metadata: dict[int, dict] = {}
        self.doc_term_freqs: dict[int, dict[str, int]] = {}
        self.doc_lengths: dict[int, int] = {}

    def add_document(self, doc_id: int, terms: list[str], metadata: dict):
        self.doc_metadata[doc_id] = metadata
        self.doc_lengths[doc_id] = max(len(terms), 1)

        term_counts = defaultdict(int)
        for term in terms:
            term_counts[term] += 1

        self.doc_term_freqs[doc_id] = dict(term_counts)
        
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

    def get_vocabulary(self) -> set[str]:
        return set(self.index.keys())

    def compute_idf(self, term: str) -> float:
        total_docs = len(self.doc_metadata)
        if total_docs == 0:
            return 0.0

        df = len(self.index.get(term, []))
        if df == 0:
            return 0.0
        
        return math.log(1.0 + (total_docs / df))

    def rank_documents(self, query_terms: list[str], candidate_doc_ids: list[int]) -> list[dict]:
        if not candidate_doc_ids or not query_terms:
            return []

        doc_scores: dict[int, float] = defaultdict(float)

        for doc_id in candidate_doc_ids:
            term_freqs = self.doc_term_freqs.get(doc_id, {})
            doc_len = self.doc_lengths.get(doc_id, 1)
            title = self.doc_metadata.get(doc_id, {}).get("title", "").lower()

            for term in query_terms:
                if term in term_freqs:
                    tf = term_freqs[term] / doc_len

                    idf = self.compute_idf(term)
                    field_boost = 2.5 if term in title else 1.0
                    doc_scores[doc_id] += tf*idf*field_boost

        if not doc_scores:
            return [self.doc_metadata[doc_id] for doc_id in candidate_doc_ids if doc_id in self.doc_metadata]

        max_score = max(doc_scores.values()) or 1.0

        sorted_doc_ids = sorted(candidate_doc_ids, key = lambda d_id: doc_scores.get(d_id, 0.0), reverse=True)
        ranked_results = []
        for doc_id in sorted_doc_ids:
            meta = dict(self.doc_metadata.get(doc_id, {}))
            raw_score = doc_scores.get(doc_id, 0.0)

            normalized_score = round(0.60 + 0.38 * (raw_score / max_score), 2)
            meta["score"] = normalized_score
            ranked_results.append(meta)
        
        return ranked_results

    def save_to_disk(self, file_path: str = "app/data/index.json"):
        data = {
            "index": dict(self.index),
            "doc_metadata": self.doc_metadata,
            "doc_term_freqs": self.doc_term_freqs,
            "doc_lengths": self.doc_lengths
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
                self.doc_term_freqs = {int(k): v for k, v in data.get("doc_term_freqs", {}).items()}
                self.doc_lengths = {int(k): v for k, v in data.get("doc_lengths", {}).items()}

global_index = InvertedIndex()

