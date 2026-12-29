"""OCR over carousel slides using RapidOCR (ONNX, no system deps).

Works with rapidocr>=3.x (`from rapidocr import RapidOCR`) and falls back
to the legacy rapidocr_onnxruntime API if that's what's installed.
"""
_engine = None
_legacy = False


def _get_engine():
    global _engine, _legacy
    if _engine is None:
        try:
            from rapidocr import RapidOCR          # v3.x
            _engine = RapidOCR()
        except ImportError:
            from rapidocr_onnxruntime import RapidOCR  # legacy
            _engine = RapidOCR()
            _legacy = True
    return _engine


def ocr_image(path: str) -> str:
    """Return detected text (one line per detected box) or empty string."""
    engine = _get_engine()
    if _legacy:
        result, _ = engine(path)
        if not result:
            return ""
        return "\n".join(line[1] for line in result if line[1])
    result = engine(path)
    if result is None or not getattr(result, "txts", None):
        return ""
    return "\n".join(result.txts)
