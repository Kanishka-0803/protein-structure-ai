import torch
from transformers import AutoTokenizer, AutoModelForMaskedLM

_NAME = "facebook/esm2_t6_8M_UR50D"
_tok = _mlm = None

def _load():
    global _tok, _mlm
    if _mlm is None:
        _tok = AutoTokenizer.from_pretrained(_NAME)
        _mlm = AutoModelForMaskedLM.from_pretrained(_NAME).eval()

def detect_mutations(a: str, b: str):
    if len(a) != len(b):
        return None
    return [(i + 1, x, y) for i, (x, y) in enumerate(zip(a, b)) if x != y]

def mutation_score(seq: str, pos1: int, wt: str, mt: str) -> float:
    _load()
    assert seq[pos1 - 1] == wt
    masked = seq[:pos1 - 1] + _tok.mask_token + seq[pos1:]
    inp = _tok(masked, return_tensors="pt")
    with torch.no_grad():
        logp = torch.log_softmax(_mlm(**inp).logits[0, pos1], -1)
    return (logp[_tok.convert_tokens_to_ids(mt)] - logp[_tok.convert_tokens_to_ids(wt)]).item()