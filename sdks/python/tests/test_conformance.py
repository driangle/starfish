"""Conformance round-trip against the shared language-neutral vector corpus.

For every vector under protocol/schema/vectors/, deserializing its canonical
frame and re-serializing it must reproduce the vector's ``encoded`` wire form
(compared as parsed dicts, so key order is not significant). This is the
frame/envelope guard: it locks the header wire contract — field casing, the
snake_case<->wire mapping (``from_``->``from``, ``reply_to``->``replyTo``,
``exec_at``->``execAt``), null-omission, and the ``to`` str|list[str] union — as
a single source shared across all SDKs.
"""

import json
from pathlib import Path

import pytest

from starfish import frame_from_dict, frame_to_dict

VECTORS_DIR = Path(__file__).resolve().parents[3] / "protocol" / "schema" / "vectors"


def _load_vectors():
    files = sorted(VECTORS_DIR.rglob("*.json"))
    assert files, f"no vectors found under {VECTORS_DIR}"
    return [(f.relative_to(VECTORS_DIR).as_posix(), json.loads(f.read_text())) for f in files]


@pytest.mark.parametrize("name,vector", _load_vectors())
def test_vector_roundtrips(name, vector):
    expected = vector["encoded"]
    for form in ("decoded", "encoded"):
        src = vector[form]
        frame = frame_from_dict(src)
        assert frame_to_dict(frame) == expected, f"{name} [{form}] round-trip mismatch"
