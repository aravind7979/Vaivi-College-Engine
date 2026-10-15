def get_char_ngrams(word: str, n: int = 2) -> set[str]:
    word = f"#{word.lower().strip()}#"

    if len(word) < n:
        return {word}
    return {word[i: i + n] for i in range(len(word) - n + 1)}

def ngram_similarity(word1: str, word2: str, n: int = 2) -> float:
    grams1 = get_char_ngrams(word1, n)
    grams2 = get_char_ngrams(word2, n)

    intersection = len(grams1 & grams2)
    union = len(grams1 | grams2)

    return (intersection / union) if union > 0 else 0.0

def suggest_correction(word: str, vocabulary: set[str] | list[str], threshold: float = 0.45) ->  str | None:
    clean_word = word.lower().strip()

    if clean_word in vocabulary:
        return None
    best_match = None
    highest_score = 0.0

    for vocab_word in vocabulary:
        if abs(len(vocab_word) - len(clean_word)) > 3:
            continue

        score = ngram_similarity(clean_word, vocab_word, n = 2)
        if score > highest_score and score >= threshold:
            highest_score = score
            best_match = vocab_word

    return best_match

def correct_query(query_terms: list[str], vocabulary: set[str] | list[str], threshold: float = 0.45) -> tuple[str | None, list[str]]:
    corrected_terms = []
    has_correction = False

    for term in query_terms:
        suggestion = suggest_correction(term, vocabulary, threshold)
        if suggestion and suggestion != term:
            corrected_terms.append(suggestion)
            has_correction = True

        else:
            corrected_terms.append(term)

    if has_correction:
        return " ".join(corrected_terms), corrected_terms
    
    return None, query_terms